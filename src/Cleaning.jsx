import React, { useEffect, useState } from 'react'
import { api } from './api'
import { useRoomImage } from './roomPhoto'
import { useLiveQuery } from './liveUpdates'
import { sendRoomPhoto } from './roomUploadQueue'

function visitTime(timestamp) {
  // MongoDB may return UTC timestamps without the timezone suffix.
  if (!timestamp) return 'Time unavailable'
  const utc = /Z$|[+-]\d{2}:\d{2}$/.test(timestamp) ? timestamp : timestamp + 'Z'
  return new Date(utc).toLocaleString()
}

function savedTask({ text, items = [] }) {
  const title = text.trim()
  const steps = items.map(item => item.trim()).filter(Boolean)
  return steps.length ? { title, items: steps } : title
}

function TaskItems({ items = [], change, title }) {
  const focus = React.useRef(false)
  const list = React.useRef(null)
  useEffect(() => {
    if (focus.current) list.current.querySelector('.task-item:last-of-type input')?.focus()
    focus.current = false
  }, [items.length])
  function add() {
    focus.current = true
    change([...items, ''])
  }
  return <div className="task-items" ref={list}>
    {items.map((item, i) => <div className="task-item" key={i}>
      <label>Item {i + 1}
        <input maxLength={300} value={item} placeholder="Enter a checklist item"
          onChange={event => change(items.map((value, j) => i === j ? event.target.value : value))}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (i + 1 < items.length) list.current.querySelectorAll('input')[i + 1].focus()
            else if (item.trim() && items.length < 50) add()
          }}/>
      </label>
      <button type="button" className="button secondary" aria-label={'Remove item ' + (i + 1) + ' from ' + title}
        onClick={() => change(items.filter((_, j) => i !== j))}>×</button>
    </div>)}
    {items.length < 50 && <button type="button" className="text-button" onClick={add}>+ Add checklist item</button>}
  </div>
}

function TaskListEditor({ roomId, kind, label, tasks, setTasks, addTask }) {
  const general = roomId === 'general'
  const rows = tasks.filter(task => task.roomId === roomId ||
    (!general && (task.roomId === null || task.kind === kind)))
  function update(key, changes) {
    setTasks(current => current.map(task => task.key === key ? { ...task, ...changes } : task))
  }
  return <div className="room-tasks">
    <strong>{general ? 'General tasks' : 'Room checklist'}</strong>
    {general && <p>Complete once per cleaning, such as wiping down stair handles.</p>}
    <ol>
      {rows.map((row, index) => <li key={row.key}>
        <label>
          <span>Task {index + 1}</span>
          <input name={'tasks' + roomId} maxLength={300} value={row.text}
            onChange={event => update(row.key, { text: event.target.value })}
            autoFocus={row.focus === roomId} placeholder="Enter a task"
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (!row.text.trim()) return
              const next = event.currentTarget.closest('li').nextElementSibling
              if (next) next.querySelector('input').focus()
              else if (rows.length < 50) addTask(roomId)
            }} />
        </label>
        <button type="button" className="button secondary"
          aria-label={row.roomId === null ? 'Remove task ' + (index + 1) + ' from all rooms' : 'Remove task ' + (index + 1)}
          onClick={() => setTasks(current => current.filter(task => task.key !== row.key))}>&times;</button>
        <TaskItems items={row.items} title={row.text || 'task ' + (index + 1)}
          change={items => update(row.key, { items })}/>
        {!general && <label className="task-scope">Applies to
          <select value={row.kind ? 'type' : row.roomId === null ? 'all' : 'room'}
            onChange={event => {
              const scope = event.target.value
              update(row.key, { roomId: scope === 'all' ? null : scope === 'room' ? roomId : undefined,
                kind: scope === 'type' ? kind : undefined })
            }}>
            <option value="room">This room only</option>
            <option value="type">All rooms of type: {label}</option>
            <option value="all">All rooms in this house</option>
          </select>
        </label>}
        {row.roomId === null && <small>Editing or removing this task affects every room.</small>}
        {row.kind && <small>Editing or removing this task affects all rooms of this type in this house.</small>}
      </li>)}
    </ol>
    {rows.length < 50 && <button type="button" className="button secondary" onClick={() => addTask(roomId)}>
      {general ? '+ Add general task' : '+ Add task'}
    </button>}
  </div>
}

function checklistTasks(house, room) {
  return [...(house.shared_tasks || []), ...room.tasks]
}

function checklistSize(house) {
  const count = tasks => tasks.reduce((sum, task) => sum + (task.items?.length || 1), 0)
  return house.rooms.reduce((sum, room) => sum + count(checklistTasks(house, room)), count(house.general_tasks || []))
}

const hasChecklist = house => house.rooms.length > 0 || house.general_tasks?.length > 0

function roomLabel(room) {
  return room?.floor ? `${room.name} (${room.floor})` : room?.name
}

function linkedRooms(rooms, index) {
  const target = rooms[index].washroom
  if (target != null && rooms[target]) return <small>Linked washroom · {roomLabel(rooms[target])}</small>
  return rooms.map((room, i) => room.washroom === index &&
    <small key={i}>Linked bedroom · {roomLabel(room)}</small>)
}

function RoomSection({ title, floor, links, photo, editorId, resetPhoto, removePhoto, busy, children }) {
  const [preview, setPreview] = useState('')
  const [expanded, setExpanded] = useState(false)
  const thumbnail = useRoomImage(photo, true)
  const full = useRoomImage((editorId != null ? thumbnail.url || thumbnail.error : expanded) && !preview ? photo : null)
  const image = preview || thumbnail.url
  return <details className="room-section" onToggle={event => setExpanded(event.currentTarget.open)} onInvalid={event => { event.currentTarget.open = true }}>
    <summary>
      <span className="room-title">{title}{floor && <small>{floor}</small>}{links}</span>
      {image ? <img src={image} alt="" /> : <span className="room-placeholder">
        {photo ? thumbnail.error ? 'Unavailable' : 'Loading…' : 'No photo'}
      </span>}
    </summary>
    <fieldset disabled={busy} aria-label={title}>
      {expanded && (full.url || image || (editorId != null && photo)) && <div className="room-photo-preview">
        {full.url || image
          ? <img className="room-preview" src={full.url || image} alt={title} />
          : <span className="room-placeholder">Loading photo…</span>}
        {editorId != null && <button type="button" className="room-photo-remove" aria-label={'Remove photo for ' + title}
          title="Remove photo" onClick={removePhoto}>×</button>}
      </div>}
      {expanded && !preview && photo && !full.url && (full.error
        ? <div role="alert">{full.error}</div>
        : <small role="status">Loading larger photo...</small>)}
      {editorId != null && <ReferencePhotoField key={(photo || 'new') + ':' + resetPhoto} photo={photo} id={editorId} setPreview={setPreview} />}
      {children}
    </fieldset>
  </details>
}

const photoTypes = ['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/webp']
const photoAccept = [...photoTypes, '.jpg', '.jpeg', '.png', '.webp'].join(',')

function isRoomPhoto(file) {
  return photoTypes.includes(file.type.toLowerCase()) || /\.(jpe?g|png|webp)$/i.test(file.name)
}

function ReferencePhotoField({ photo, id, setPreview }) {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const input = React.useRef(null)

  function choose(files, dropped = false) {
    if (input.current.matches(':disabled')) return
    if (files.length !== 1 || !isRoomPhoto(files[0])) {
      if (!dropped) {
        input.current.value = ''
        setFile(null)
      }
      setError('Choose one JPEG, PNG or WebP image for this room.')
      return
    }
    // The house form reads each room's native file input when saving.
    if (dropped) input.current.files = files
    setFile(files[0])
    setError('')
  }

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => {
      URL.revokeObjectURL(url)
      setPreview('')
    }
  }, [file, setPreview])

  return <div className="room-reference">
    <label className={dragging ? 'room-drop dragging' : 'room-drop'}
      onDragOver={event => {
        event.preventDefault()
        if (!input.current.matches(':disabled')) setDragging(true)
      }}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false)
      }}
      onDrop={event => {
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        choose(event.dataTransfer.files, true)
      }}>
      <strong>{photo ? 'Replace room photo' : 'Room photo (optional)'}</strong>
      <span>Drag a photo here or choose a file</span>
      <input ref={input} type="file" name={'reference' + id} accept={photoAccept}
        onChange={event => choose(event.target.files)} />
    </label>
    {error && <div role="alert">{error}</div>}
    <small>Cleaners can view this photo to identify the room. It uploads to OneDrive when you save.</small>
    {file && <>
      <small>{file.name}</small>
      <button type="button" className="button secondary" onClick={() => {
        input.current.value = ''
        setFile(null)
        setError('')
      }}>Clear selection</button>
    </>}
  </div>
}

const builtInTypes = [['other', 'Other room'], ['bedroom', 'Bedroom'], ['washroom', 'Washroom']]
const originalLabels = new Map(builtInTypes)

function roomTypeSummary(rooms, defaults) {
  const counts = new Map()
  for (const room of rooms) {
    const kind = room.kind || 'other'
    const label = originalLabels.has(kind) ? defaults[kind] || originalLabels.get(kind) : kind
    counts.set(label, (counts.get(label) || 0) + 1)
  }
  return Array.from(counts, ([label, count]) => `${label} - ${count}`)
}

function RoomTypeSummary({ rooms, defaults }) {
  const items = roomTypeSummary(rooms, defaults)
  return <p className="room-type-summary">
    {items.length
      ? items.map((item, index) => <span className="room-type-count" key={item}>
        {index > 0 && <span className="room-type-divider" aria-hidden="true" />}
        {item}
      </span>)
      : 'No rooms yet'}
  </p>
}

function RoomTypePicker({ value, options, onSelect, register, changeType }) {
  const [mode, setMode] = useState('')
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const select = React.useRef(null)
  const name = draft.trim().replace(/\s+/g, ' ')
  const [managing, setManaging] = useState(false)
  const [target, setTarget] = useState(null)
  const selected = options.find(([code]) => code === value)
  const system = builtInTypes.some(([code]) => code === target?.[0])
  const retired = builtInTypes.filter(([code]) => !options.some(([kind]) => kind === code))
  const fallback = options.find(([code]) => code === 'other')?.[1] || 'No type'
  const deleting = mode === 'delete'
  const editing = mode === 'edit'

  function begin(next, item = selected) {
    setTarget(item)
    setMode(next)
    setDraft(next === 'edit' ? item[1] : '')
    setProblem('')
    setConfirmation('')
  }
  async function commit() {
    if (saving || (!deleting && !name)) return
    const key = name.toLowerCase()
    const existing = options.find(([kind, label]) => kind.toLowerCase() === key || label.toLowerCase() === key)
    if (editing && existing && existing[0] !== target[0]) {
      setProblem('That room type already exists.')
      return
    }
    setSaving(true)
    setProblem('')
    try {
      if (mode === 'add') {
        const saved = existing ? existing[0] : await register(name)
        if (select.current) onSelect(saved)
        setConfirmation(saved + ' is available for all houses.')
      } else {
        await changeType(target[0], deleting ? null : name)
        setConfirmation(deleting ? target[1] + ' removed from room types.' : 'Room type updated across all houses.')
      }
      setMode('')
    } catch (error) {
      setProblem(error.message)
    } finally {
      setSaving(false)
    }
  }

  function actions(item) {
    return <div className="room-type-actions">
      <button type="button" className="button secondary" disabled={saving} onClick={() => begin('edit', item)}>Edit type</button>
      <button type="button" className="button secondary remove-type" disabled={saving} onClick={() => begin('delete', item)}>Delete type</button>
    </div>
  }

  async function restore(code, label) {
    setSaving(true)
    setProblem('')
    try {
      await register(code)
      setConfirmation(label + ' restored.')
    } catch (error) {
      setProblem(error.message)
    } finally {
      setSaving(false)
    }
  }

  return <>
    <div className="room-type-field">
    <label>Room type
      <select ref={select} disabled={saving} value={mode === 'add' ? '' : value} onChange={event => {
        const kind = event.target.value
        if (event.target.selectedOptions[0].dataset.manage) {
          begin('')
          setManaging(true)
          return
        }
        setManaging(false)
        begin(kind ? '' : 'add')
        if (kind) onSelect(kind)
      }}>
        {!options.some(([code]) => code === 'other') && <option value="other">No type</option>}
        {!selected && value !== 'other' && <option disabled value={value}>{retired.find(([code]) => code === value)?.[1] || value} (removed)</option>}
        {options.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        <option value="">+ Add room type</option>
        <option value=" " data-manage="true">Manage room types...</option>
      </select>
    </label>
    {!mode && <button type="button" className="button secondary type-pencil" disabled={saving}
      aria-label={managing ? 'Close room types' : selected ? 'Edit room type' : 'Manage room types'}
      onClick={() => {
        if (!managing && selected) begin('edit', selected)
        else { setManaging(!managing); setProblem('') }
      }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <path d={managing ? 'M6 6l12 12M18 6L6 18' : 'M3 21l1-5L17 3a2.83 2.83 0 014 4L8 20zM14 6l4 4'}/>
      </svg>
    </button>}
    </div>
    {!mode && <>
      {managing && <ul className="room-type-list" aria-label="Manage room types">
        {options.map(item => <li key={item[0]}><strong>{item[1]}</strong>{actions(item)}</li>)}
        {retired.map(([code, label]) => <li key={code}>
          <span>{label} (removed)</span>
          <button className="button secondary" type="button" disabled={saving} onClick={() => restore(code, label)}>Restore</button>
        </li>)}
      </ul>}
      {problem && <span role="alert">{problem}</span>}
    </>}
    {confirmation && <small role="status">{confirmation}</small>}
    {mode && <div className="room-type-entry">
      {deleting ? <p>Delete <strong>{target[1]}</strong> from room types? {system
        ? 'It will no longer be offered for new rooms. Existing room links will stay in place.'
        : 'Rooms using this type will switch to ' + fallback + '. Their photos and tasks will stay in place.'}</p> :
        <label>{editing ? 'Rename room type' : 'New room type'}
          <input autoFocus required disabled={saving} maxLength={60} placeholder="Kitchen" value={draft}
            onChange={event => { setDraft(event.target.value); setProblem('') }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter' || event.key === 'Escape') {
                event.preventDefault()
                if (event.key === 'Enter') commit()
                else begin('')
              }
            }} />
          {editing && <small>This changes the name in every house.</small>}
        </label>}
      {editing && <button type="button" className="button secondary remove-type" disabled={saving} onClick={() => begin('delete', target)}>Delete type</button>}
      <button type="button" className="button secondary" disabled={saving} onClick={() => begin('')}>Cancel</button>
      <button type="button" className={deleting ? 'button confirm-delete-type' : 'button'}
        disabled={saving || (!deleting && !name) || (editing && name === target[1])} onClick={commit}>
        {saving ? 'Saving...' : deleting ? 'Confirm delete' : editing ? 'Save type' : 'Add type'}
      </button>
      {problem && <span role="alert">{problem}</span>}
    </div>}
  </>
}

function HouseEditor({ house, houses, defaults, roomTypes, register, changeType, save, busy, error }) {
  const saved = house?.rooms || []
  const [rooms, setRooms] = useState(() => saved.map((_, i) => i))
  const [removedPhotos, setRemovedPhotos] = useState(() => new Set())
  const [photoResets, setPhotoResets] = useState({})
  const [tasks, setTasks] = useState(() => [
    ...(house?.general_tasks || []).map(text => ({ roomId: 'general', text })),
    ...(house?.shared_tasks || []).map(text => ({ roomId: null, text })),
    ...saved.flatMap((room, roomId) => {
      const count = room.type_task_count || 0
      const first = saved.findIndex(item => item.kind === room.kind) === roomId
      return [
        ...(first ? room.tasks.slice(0, count).map(text => ({ kind: room.kind, text })) : []),
        ...room.tasks.slice(count).map(text => ({ roomId, text }))
      ]
    })
  ].map(({ text, ...scope }, key) => typeof text === 'string'
    ? { ...scope, key, text }
    : { ...scope, key, text: text.title, items: text.items }))
  const nextTask = React.useRef(tasks.length)
  function addTask(roomId, focus = true) {
    const task = { roomId, text: '', key: nextTask.current++, focus: focus ? roomId : undefined }
    setTasks(current => [...current, task])
  }
  function addRoom() {
    const id = (rooms.at(-1) ?? -1) + 1
    setRooms([...rooms, id])
    if (!tasks.some(task => task.roomId === null)) addTask(id, false)
  }
  const [names, setNames] = useState(() => saved.map(room => room.name))
  const [floors, setFloors] = useState(() => saved.map(room => room.floor))
  const [types, setTypes] = useState(() => saved.map(room => room.kind))
  const options = React.useMemo(() => {
    const available = new Map(builtInTypes.map(([code]) => [code, defaults[code]]).filter(([, label]) => label))
    for (const name of roomTypes) available.set(name, name)
    for (const item of houses) {
      for (const { kind } of item.rooms) {
        if (kind && !Object.hasOwn(defaults, kind) && !available.has(kind)) available.set(kind, kind)
      }
    }
    return [...available]
  }, [roomTypes, houses, defaults])
  const washrooms = rooms.filter(id => types[id] === 'washroom')
  const [links, setLinks] = useState(() => saved.map(room => room.washroom))
  function clearLinks(id) {
    setLinks(current => Object.fromEntries(Object.entries(current)
      .filter(([key, target]) => Number(key) !== id && target !== id)))
  }
  const draftRooms = rooms.map((id, i) => ({
    name: names[id]?.trim() || 'Room ' + (i + 1),
    floor: floors[id]?.trim(),
    washroom: types[id] === 'bedroom' && washrooms.includes(links[id]) ? rooms.indexOf(links[id]) : null
  }))
  function create(event) {
    event.preventDefault()
    const unfinished = event.currentTarget.querySelector('.room-type-entry')
    if (unfinished) {
      unfinished.closest('details').open = true
      const field = unfinished.querySelector('input, button')
      field.focus()
      field.setCustomValidity('Finish or cancel the room type change before saving.')
      field.reportValidity()
      field.setCustomValidity('')
      return
    }
    const form = new FormData(event.currentTarget)
    const taskNames = roomId => tasks.filter(task => task.roomId === roomId)
      .map(savedTask).filter(Boolean)
    const data = rooms.map((id, i) => {
      const kind = types[id] || 'other'
      const matching = tasks.filter(task => task.kind === kind).map(savedTask).filter(Boolean)
      return {
        kind,
        washroom: draftRooms[i].washroom,
        name: form.get('room' + id).trim(),
        floor: floors[id]?.trim() || '',
        type_task_count: matching.length,
        tasks: [...matching, ...taskNames(id)]
      }
    })
    const files = rooms.map(id => event.currentTarget.elements.namedItem('reference' + id).files[0])
    const body = { name: form.get('house').trim(), rooms: data, general_tasks: taskNames('general'),
      shared_tasks: rooms.length ? taskNames(null) : [] }
    if (house) body.removed_photos = [...removedPhotos]
    save(body, files)
  }
  return <form className="form cleaning" onSubmit={create}>
    <label>House name<input disabled={busy} name="house" defaultValue={house?.name} required maxLength={120} placeholder="Lake cottage" /></label>
    <TaskListEditor roomId="general" tasks={tasks} setTasks={setTasks} addTask={addTask}/>
    {!rooms.length && <p>You can save this house now and add rooms later.</p>}
    {rooms.map((id, i) => <RoomSection key={id} busy={busy} editorId={id} resetPhoto={photoResets[id] || 0}
      removePhoto={() => {
        if (saved[id]?.photo) setRemovedPhotos(current => new Set(current).add(id))
        setPhotoResets(current => ({ ...current, [id]: (current[id] || 0) + 1 }))
      }}
      title={draftRooms[i].name} floor={draftRooms[i].floor} links={linkedRooms(draftRooms, i)}
      photo={removedPhotos.has(id) ? null : saved[id]?.photo}>
      <label>Room name<input required name={'room' + id} defaultValue={saved[id]?.name} maxLength={120} placeholder="Kitchen" onChange={e => setNames({ ...names, [id]: e.target.value })} /></label>
      <label>Floor (optional)
        <input name={'floor' + id} value={floors[id] || ''} maxLength={60} placeholder="Basement, main floor, 2nd floor"
          onChange={e => setFloors({ ...floors, [id]: e.target.value })} />
      </label>
      <RoomTypePicker value={types[id] || 'other'} options={options} register={register}
        changeType={async (previous, next) => {
          const replacement = await changeType(previous, next)
          if (replacement !== previous) {
            setTasks(current => current.flatMap(task => {
              if (task.kind !== previous) return [task]
              if (next) return [{ ...task, kind: replacement }]
              return rooms.filter(id => types[id] === previous).map(roomId =>
                ({ roomId, text: task.text, items: task.items, key: task.key + '-' + roomId }))
            }))
          }
          setTypes(current => Object.fromEntries(Object.entries(current).map(([key, kind]) =>
            [key, kind === previous ? replacement : kind])))
        }}
        onSelect={kind => {
          if (types[id] !== kind) clearLinks(id)
          setTypes(current => ({ ...current, [id]: kind }))
        }} />
      {types[id] === 'bedroom' && <label>Linked washroom (optional)
        <select name={'link' + id} value={links[id] ?? ''} onChange={event => {
          const value = event.target.value
          setLinks(current => ({ ...current, [id]: value === '' ? null : Number(value) }))
        }}>
          <option value="">None</option>
          {washrooms.map(w => <option key={w} value={w}>{roomLabel({ name: names[w] || 'Room ' + (rooms.indexOf(w) + 1), floor: floors[w] })}</option>)}
        </select>
        {!washrooms.length && <small>{defaults.washroom ? 'Add a room with the ' + defaults.washroom + ' type to link it here.' : 'Restore Washroom in Manage types to add a linked washroom.'}</small>}
      </label>}
      <TaskListEditor roomId={id} kind={types[id] || 'other'}
        label={options.find(([code]) => code === (types[id] || 'other'))?.[1] || originalLabels.get(types[id]) || 'Other room'}
        tasks={tasks} setTasks={setTasks} addTask={addTask} />
      {i >= saved.length && <button type="button" className="text-button" onClick={() => {
        setRooms(rooms.filter(r => r !== id))
        clearLinks(id)
        setTasks(current => current.filter(task => task.roomId === 'general' || (task.roomId !== id && rooms.length > 1)))
        setTypes({ ...types, [id]: undefined })
        setNames({ ...names, [id]: '' })
        setFloors({ ...floors, [id]: '' })
      }}>Remove room {i + 1}</button>}
    </RoomSection>)}
    {rooms.length < 40 && <button disabled={busy} type="button" className="button secondary" onClick={addRoom}>+ Add room</button>}
    <footer>{error && <span role="alert">{error}</span>}<button disabled={busy} className="button">{busy ? 'Saving…' : house ? 'Save changes' : 'Save house'}</button></footer>
  </form>
}

function RoomPhoto({ photo, label }) {
  const [show, setShow] = useState(false)
  const { url, error } = useRoomImage(show ? photo : null)
  return <div>
    {show && (error ? <div role="alert">{error}</div> : url ? <img src={url} alt={label} /> : <span>Loading photo...</span>)}
    <button type="button" className="text-button" aria-expanded={show} onClick={() => setShow(!show)}>
      {show ? 'Hide' : 'View'} {label.toLowerCase()}
    </button>
  </div>
}

function PhotoUpload({ busy, manage, onUpload }) {
  const [sending, setSending] = useState(false)
  return <label>{manage ? 'Reference photo' : 'Cleaning photo (optional)'}
    <input type="file" accept={photoAccept} disabled={busy}
      onChange={async e => {
        const file = e.target.files[0]
        e.target.value = ''
        if (!file) return
        setSending(true)
        try { await onUpload(file) } finally { setSending(false) }
      }} />
    <small role="status">{sending ? 'Uploading to OneDrive...' : 'Selecting a photo uploads it immediately to OneDrive.'}</small>
  </label>
}

function CleaningTeam({ house, start, busy, error }) {
  const [people, setPeople] = useState(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    api('/cleaning/cleaners', { signal: controller.signal, cache: 'no-store' })
      .then(setPeople)
      .catch(e => { if (!controller.signal.aborted) setProblem(e.message) })
    return () => controller.abort()
  }, [])
  return <form className="form cleaning" onSubmit={event => {
    event.preventDefault()
    start(house, new FormData(event.currentTarget).getAll('cleaner'))
  }}>
    <strong>{house.name}</strong>
    <p>You’re included. Select anyone working with you now, or leave the list empty to clean solo.</p>
    <fieldset disabled={busy}>
      <legend>Additional cleaners (optional)</legend>
      {problem ? <p role="alert">{problem}</p> : !people ? <p role="status">Loading cleaners…</p>
        : !people.length ? <p>No other cleaners available.</p>
        : people.map(person => <label key={person.id} className="check">
          <input type="checkbox" name="cleaner" value={person.id}/><span>{person.full_name}</span>
        </label>)}
    </fieldset>
    <small>Everyone selected can update and submit this ticket. The team is fixed once cleaning starts.</small>
    <footer>{error && <span role="alert">{error}</span>}
      <button disabled={busy} className="button">{busy ? 'Starting…' : 'Begin cleaning'}</button>
    </footer>
  </form>
}

function Checklist({ house, visit, ticket, manage, save, busy, error, upload, toggle, close, savingTask }) {
  const record = visit || ticket
  const checked = record?.completed || []
  const active = record?.status === 'in_progress'
  const total = checklistSize(house)
  const completed = new Set(checked)
  const done = n => savingTask?.index === n ? savingTask.checked : !active || completed.has(n)
  let index = 0
  function renderItem(text) {
    const n = index++
    return <label className="check" key={n}>
      <input type="checkbox" disabled={!!visit || busy} checked={done(n)}
        onChange={e => toggle(n, e.target.checked)} />
      <span>{text}{record?.checked_at?.[n] && <small>Checked {visitTime(record.checked_at[n])}</small>}</span>
    </label>
  }
  function renderTask(task) {
    if (typeof task === 'string') return renderItem(task)
    const count = task.items.filter((_, i) => done(index + i)).length
    return <div className="task-group" key={index} role="group" aria-label={task.title}>
      <strong>{task.title}</strong>
      <small>{count === task.items.length ? '✓ Complete' : count + ' of ' + task.items.length + ' done'}</small>
      {task.items.map(renderItem)}
    </div>
  }
  return <div className="form cleaning">
    {active && <strong>Cleaning in progress · {record.cleaner}</strong>}
    {record?.started_at && <p>Started {visitTime(record.started_at)}</p>}
    {visit && !active && <strong>Completed by {visit.cleaner} · {visitTime(visit.submitted_at)}</strong>}
    {!manage && house.general_tasks?.length > 0 && <fieldset>
      <legend>General tasks</legend>
      {house.general_tasks.map(renderTask)}
    </fieldset>}
    {house.rooms.map((room, i) => <RoomSection key={i} title={room.name} floor={room.floor}
      links={linkedRooms(house.rooms, i)} photo={room.photo} busy={busy}>
      {record?.photos?.[i] && <RoomPhoto key={record.photos[i]} photo={record.photos[i]} label="Cleaning photo" />}
      {!visit && <PhotoUpload busy={busy} manage={manage} onUpload={file => upload(i, file, ticket?.id)} />}
      {!manage && checklistTasks(house, room).map(renderTask)}
    </RoomSection>)}
    {!visit && <footer>
      {error && <span role="alert">{error}</span>}
      {manage ? <button className="button" disabled={busy} onClick={() => save(null)}>Done</button> : <>
      <strong aria-live="polite">{savingTask ? 'Saving…' : checked.length + ' of ' + total + ' done'}</strong>
      <button className="button secondary" disabled={busy} onClick={close}>Save &amp; exit</button>
      <button className="button" disabled={busy || checked.length !== total} onClick={() => save({ id: ticket.id, completed: checked })}>Submit checklist</button></>}
    </footer>}
  </div>
}

export default function Cleaning({ uploads, admin, submit, review, Modal }) {
  const [defaults, setDefaults] = useState(() => Object.fromEntries(builtInTypes))
  const [roomTypes, setRoomTypes] = useState([])
  const [typeError, setTypeError] = useState('')
  const [houses, setHouses] = useState([])
  const [visits, setVisits] = useState([])
  const [tickets, setTickets] = useState([])
  const [savingTask, setSavingTask] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [revision, refresh] = useState(0)
  const live = !busy && !dialog
  useLiveQuery('/cleaning/houses', setHouses, live)
  const reviewing = dialog?.visit?.status === 'in_progress'
  useLiveQuery('/cleaning/progress', rows => {
    setTickets(rows)
    if (!reviewing) return
    const visit = rows.find(row => row.id === dialog.visit.id)
    if (visit) setDialog({ house: visit.checklist, visit })
    else {
      setDialog(null)
      refresh(n => n + 1)
    }
  }, live || reviewing)
  useLiveQuery('/cleaning/visits', setVisits, live)
  useLiveQuery('/cleaning/room-types?include_defaults=true', data => {
    setRoomTypes(data.names || data)
    setDefaults(data.defaults || Object.fromEntries(builtInTypes))
    setTypeError('')
  }, live && admin)

  useEffect(() => {
    if (!admin) return
    const controller = new AbortController()
    setTypeError('')
    api('/cleaning/room-types?include_defaults=true', { signal: controller.signal, cache: 'no-store' })
      .then(data => {
        if (controller.signal.aborted) return
        setRoomTypes(data.names || data)
        setDefaults(data.defaults || Object.fromEntries(builtInTypes))
      })
      .catch(error => { if (!controller.signal.aborted) setTypeError(error.message) })
    return () => controller.abort()
  }, [admin, revision])

  async function changeType(previous, next) {
    const saved = await api('/cleaning/room-types?current=' + encodeURIComponent(previous), {
      method: next ? 'PATCH' : 'DELETE',
      body: next ? JSON.stringify({ name: next }) : undefined
    })
    if (Object.hasOwn(defaults, previous)) {
      setDefaults(current => ({ ...current, [previous]: saved.label }))
      return previous
    }
    setRoomTypes(current => {
      const remaining = current.filter(name => name !== previous)
      return next ? [...remaining, saved.name] : remaining
    })
    setHouses(list => list.map(item => ({
      ...item, rooms: item.rooms.map(room => room.kind === previous
        ? { ...room, kind: saved.name, type_task_count: next ? room.type_task_count : 0 } : room)
    })))
    return saved.name
  }

  async function register(name) {
    const saved = await api('/cleaning/room-types', { method: 'POST', body: JSON.stringify({ name }) })
    if (Object.hasOwn(defaults, saved.name)) {
      setDefaults(current => ({ ...current, [saved.name]: saved.label }))
    } else {
      setRoomTypes(current => [...new Set([...current, saved.name])])
    }
    return saved.name
  }

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    setBusy(true)
    setError('')
    Promise.all([api('/cleaning/houses', options), api('/cleaning/visits', { ...options, cache: 'no-store' }),
      api('/cleaning/progress', { ...options, cache: 'no-store' })])
      .then(([list, history, progress]) => {
        if (!controller.signal.aborted) {
          setHouses(list)
          setVisits(history)
          setTickets(progress)
        }
      })
      .catch(e => { if (!controller.signal.aborted) setError(e.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [review, revision])

  useEffect(() => {
    const done = uploads.completed
    if (!done) return
    if (done.house) {
      setHouses(list => list.some(item => item.id === done.house.id)
        ? list.map(item => item.id === done.house.id ? done.house : item)
        : [...list, done.house])
      return
    }
    function withPhoto(house) {
      if (house?.id !== done.houseId) return house
      return { ...house, rooms: house.rooms.map((room, i) => i === done.index ? { ...room, photo: done.photo } : room) }
    }
    setHouses(list => list.map(withPhoto))
    setDialog(current => current?.manage ? { ...current, house: withPhoto(current.house) } : current)
  }, [uploads.completed])

  function open(next) {
    setMessage('')
    setError('')
    setDialog(next)
  }

  function showTicket(ticket) {
    setTickets(list => [ticket, ...list.filter(item => item.id !== ticket.id &&
      !(item.mine && item.house_id === ticket.house_id))])
    open({ ticket, house: { ...ticket.checklist, id: ticket.house_id } })
  }

  function finishTicket(visit, name) {
    setVisits(list => [visit, ...list.filter(item => item.id !== visit.id)].slice(0, 100))
    setTickets(list => list.filter(ticket => ticket.id !== visit.id))
    setMessage('Checklist submitted for ' + name + '.')
    setDialog(null)
    setError('')
  }

  const teamTicket = dialog?.ticket?.team_size > 1 ? dialog.ticket.id : null
  useEffect(() => {
    if (!teamTicket || busy) return
    const controller = new AbortController()
    let timer
    async function sync() {
      try {
        const current = await api('/cleaning/progress/' + teamTicket, {
          signal: controller.signal, cache: 'no-store'
        })
        if (controller.signal.aborted) return
        if (current.status === 'completed') return finishTicket(current, current.checklist.name)
        setDialog(previous => previous?.ticket?.id === teamTicket ? { ...previous, ticket: current } : previous)
        setTickets(list => list.map(item => item.id === teamTicket ? current : item))
        setError(previous => previous.startsWith('Team sync failed.') ? '' : previous)
      } catch (e) {
        if (controller.signal.aborted) return
        setError('Team sync failed. ' + e.message)
      }
      timer = setTimeout(sync, 8000)
    }
    timer = setTimeout(sync, 8000)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [teamTicket, busy])

  async function start(house, cleaners = []) {
    setBusy(true)
    setError('')
    try {
      const existing = mine.get(house.id)
      const current = existing
        ? await api('/cleaning/progress/' + existing.id, { cache: 'no-store' })
        : await api('/cleaning/houses/' + house.id + '/start', {
          method: 'POST', body: JSON.stringify({ cleaners })
        })
      if (current.status === 'completed') finishTicket(current, house.name)
      else showTicket(current)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggle(index, checked) {
    const { ticket } = dialog
    setBusy(true)
    setSavingTask({ index, checked })
    setError('')
    try {
      const update = await api('/cleaning/progress/' + ticket.id + '/tasks/' + index, {
        method: 'PATCH', body: JSON.stringify({ checked })
      })
      showTicket({ ...ticket, ...update, checked_at: update.checked_at })
    } catch (e) {
      setError('Could not confirm this change. ' + e.message)
    } finally {
      setBusy(false)
      setSavingTask(null)
    }
  }

  async function upload(index, file, visit) {
    const house = dialog.house
    setBusy(true)
    setError('')
    try {
      const photo = await sendRoomPhoto(house.id, index, file, visit ? { visit } : {})
      if (visit) {
        showTicket({ ...dialog.ticket, photos: { ...dialog.ticket.photos, [index]: photo } })
      } else {
        const updated = { ...house, rooms: house.rooms.map((room, i) => i === index ? { ...room, photo } : room) }
        setHouses(list => list.map(h => h.id === updated.id ? updated : h))
        setDialog({ house: updated, manage: true })
      }
      return photo
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function save(body, files = []) {
    if (dialog.manage) return open(null)
    const house = dialog.house
    const missingTitle = task => task.items && !task.title
    if (!house && (body.general_tasks.some(missingTitle) ||
        body.rooms.some(room => checklistTasks(body, room).some(missingTitle)))) {
      setError('Give each task with checklist items a name.')
      return
    }
    if (!house && checklistSize(body) > 2000) {
      setError('A house can have up to 2,000 checkboxes across all rooms.')
      return
    }
    if (!house && (!body.name || body.rooms.some(room => {
      const items = checklistTasks(body, room)
      return !room.name || !items.length || items.length > 50 || items.some(t => t.length > 300)
    }))) {
      setError('Name the house and each room. Add 1–50 tasks per room, up to 300 characters each.')
      return
    }
    if (!house) {
      try {
        uploads.enqueueHouse(dialog.edit, body, files)
        open(null)
      } catch (e) {
        setError(e.message)
      }
      return
    }
    setBusy(true)
    setError('')
    try {
      const visit = await api('/cleaning/houses/' + house.id + '/visits', {
        method: 'POST', body: JSON.stringify(body)
      })
      finishTicket(visit, house.name)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const savingHouses = new Set(uploads.jobs.filter(job => job.body).map(job => job.houseId))
  const visibleHouses = admin ? houses : houses.filter(hasChecklist)
  const mine = new Map(tickets.filter(t => t.mine).map(t => [t.house_id, t]))
  return <section className="cleaning">
    <div className="clean-row">
      <h2>Airbnb cleaning</h2>
      <button className="button secondary" disabled={busy} onClick={() => refresh(revision + 1)}>Refresh</button>
      {admin && <button className="button" disabled={busy} onClick={() => open({})}>+ New house</button>}
    </div>
    {!dialog && error && <div role="alert">{error}</div>}
    {admin && typeError && <div role="alert">Could not load shared room types. {typeError}</div>}
    <div role="status">{busy && !dialog ? 'Loading checklists…' : message}</div>
    {submit && <article className="panel">
      <h3>House checklists</h3>
      {!busy && !error && !visibleHouses.length && <p>{admin ? 'No houses yet. Create a house to get started.' : 'No checklists are ready yet.'}</p>}
      {visibleHouses.map(house => <div className="clean-row" key={house.id}>
        <div><strong>{house.name}</strong><RoomTypeSummary rooms={house.rooms} defaults={defaults}/>
          {mine.has(house.id) && <strong className="clean-progress">Cleaning in progress · {mine.get(house.id).completed.length} of {mine.get(house.id).total} done</strong>}
        </div>
        {admin && <button className="button secondary" disabled={busy || savingHouses.has(house.id)} onClick={() => open({ edit: house })}>Edit house</button>}
        {admin && house.rooms.length > 0 && <button className="button secondary" disabled={busy || savingHouses.has(house.id)} onClick={() => open({ house, manage: true })}>Room photos</button>}
        {hasChecklist(house) && <button className="button" disabled={busy || savingHouses.has(house.id)}
          onClick={() => mine.has(house.id) ? start(house) : open({ team: house })}>{mine.has(house.id) ? 'Resume cleaning' : 'Start cleaning'}</button>}
      </div>)}
    </article>}
    {review && tickets.length > 0 && <article className="panel">
      <h3>Cleanings in progress</h3>
      {tickets.map(ticket => <div className="clean-row" key={ticket.id}>
        <div><strong>{ticket.checklist.name}</strong><p>{ticket.cleaner} · {ticket.completed.length} of {ticket.total} done</p></div>
        <button className="button secondary" disabled={busy} onClick={() => open({ house: ticket.checklist, visit: ticket })}>View progress</button>
      </div>)}
    </article>}
    {(review || submit) && <article className="panel">
      <h3>{review ? 'Completed cleanings' : 'My completed cleanings'}</h3>
      {review && <p>Latest 100 submissions across all houses</p>}
      {!busy && !error && !visits.length && <p>No checklists submitted yet.</p>}
      {visits.map(visit => {
        const house = visit.checklist || houses.find(h => h.id === visit.house_id)
        return <div className="clean-row" key={visit.id}>
          <div><strong>{house?.name || 'House unavailable'}</strong><p>{visit.cleaner} · {visitTime(visit.submitted_at)}</p></div>
          <button className="button secondary" disabled={!house || busy} onClick={() => open({ house, visit })}>View checklist</button>
        </div>
      })}
    </article>}
    {dialog?.team && <Modal title="Who’s cleaning?" onClose={() => !busy && open(null)}>
      <CleaningTeam house={dialog.team} start={start} busy={busy} error={error}/>
    </Modal>}
    {dialog && !dialog.team && <Modal title={dialog.edit ? 'Edit house' : dialog.house?.name || 'New house'} onClose={() => !busy && open(null)}>
      {dialog.house ? <Checklist upload={upload} {...dialog} save={save} busy={busy} error={error}
        savingTask={savingTask} toggle={toggle} close={() => open(null)}/> : <HouseEditor defaults={defaults} house={dialog.edit} houses={houses} roomTypes={roomTypes} register={register} changeType={changeType} save={save} busy={busy} error={error}/>}
    </Modal>}
  </section>
}
