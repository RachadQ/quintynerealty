import React, { useEffect, useState } from 'react'
import { api } from './api'
import { useRoomImage } from './roomPhoto'
import { sendRoomPhoto } from './RoomUploads.jsx'

function visitTime(timestamp) {
  // MongoDB may return UTC timestamps without the timezone suffix.
  if (!timestamp) return 'Time unavailable'
  const utc = /Z$|[+-]\d{2}:\d{2}$/.test(timestamp) ? timestamp : timestamp + 'Z'
  return new Date(utc).toLocaleString()
}

function TaskListEditor({ roomId, tasks, setTasks, addTask }) {
  const rows = tasks.filter(task => task.roomId === null || task.roomId === roomId)
  function update(key, changes) {
    setTasks(current => current.map(task => task.key === key ? { ...task, ...changes } : task))
  }
  return <div className="room-tasks">
    <strong>Room checklist</strong>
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
        <label className="task-scope">Applies to
          <select value={row.roomId === null ? 'all' : 'room'}
            onChange={event => update(row.key, { roomId: event.target.value === 'all' ? null : roomId })}>
            <option value="room">This room only</option>
            <option value="all">All rooms in this house</option>
          </select>
        </label>
        {row.roomId === null && <small>Editing or removing this task affects every room.</small>}
      </li>)}
    </ol>
    {rows.length < 50 && <button type="button" className="button secondary" onClick={() => addTask(roomId)}>+ Add task</button>}
  </div>
}

function checklistTasks(house, room) {
  return [...(house.shared_tasks || []), ...room.tasks]
}

function roomLabel(room) {
  return room?.floor ? `${room.name} (${room.floor})` : room?.name
}

function RoomSection({ title, floor, photo, editorId, busy, children }) {
  const [preview, setPreview] = useState('')
  const [expanded, setExpanded] = useState(false)
  const thumbnail = useRoomImage(photo, true)
  const full = useRoomImage(expanded && !preview ? photo : null)
  const image = preview || thumbnail.url
  return <details className="room-section" onToggle={event => setExpanded(event.currentTarget.open)} onInvalid={event => { event.currentTarget.open = true }}>
    <summary>
      <span className="room-title">{title}{floor && <small>{floor}</small>}</span>
      {image ? <img src={image} alt="" /> : <span className="room-placeholder">
        {photo ? thumbnail.error ? 'Unavailable' : 'Loading…' : 'No photo'}
      </span>}
    </summary>
    <fieldset disabled={busy} aria-label={title}>
      {expanded && (full.url || image) && <img className="room-preview" src={full.url || image} alt={title} />}
      {expanded && !preview && photo && !full.url && (full.error
        ? <div role="alert">{full.error}</div>
        : <small role="status">Loading larger photo...</small>)}
      {editorId != null && <ReferencePhotoField key={photo || 'new'} photo={photo} id={editorId} setPreview={setPreview} />}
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

function RoomTypePicker({ value, options, onSelect, register }) {
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const select = React.useRef(null)
  const name = draft?.trim().replace(/\s+/g, ' ')
  function choose(kind) {
    setProblem('')
    setDraft(null)
    onSelect(kind)
    select.current.focus()
  }
  async function add() {
    if (!name || saving) return
    const key = name.toLowerCase()
    const existing = options.find(([kind, label]) => kind.toLowerCase() === key || label.toLowerCase() === key)
    const kind = existing ? existing[0] : name
    if (builtInTypes.some(([code]) => code === kind)) return choose(kind)
    setSaving(true)
    setProblem('')
    try {
      const saved = await register(kind)
      if (select.current) {
        choose(saved)
        setConfirmation(saved + ' is available for all houses.')
      }
    } catch (error) {
      setProblem(error.message)
    } finally {
      setSaving(false)
    }
  }
  return <>
    <label>Room type
      <select ref={select} disabled={saving} value={draft === null ? value : ''} onChange={event => {
        setConfirmation('')
        if (event.target.value) choose(event.target.value)
        else setDraft('')
      }}>
        {options.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        <option value="">+ Add room type</option>
      </select>
    </label>
    {confirmation && <small role="status">{confirmation}</small>}
    {draft !== null && <div className="room-type-entry">
      <label>New room type
        <input autoFocus required disabled={saving} maxLength={60} placeholder="Kitchen" value={draft}
          onChange={event => { setDraft(event.target.value); setProblem('') }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault()
              if (event.key === 'Enter') add()
              else choose(value)
            }
          }} />
      </label>
      <button type="button" className="button secondary" disabled={saving} onClick={() => choose(value)}>Cancel</button>
      <button type="button" className="button" disabled={!name || saving} onClick={add}>{saving ? 'Saving type…' : 'Add type'}</button>
      {problem && <span role="alert">{problem}</span>}
    </div>}
  </>
}

function HouseEditor({ house, houses, roomTypes, register, save, busy, error }) {
  const saved = house?.rooms || []
  const [rooms, setRooms] = useState(() => saved.map((_, i) => i))
  const [tasks, setTasks] = useState(() => [
    ...(house?.shared_tasks || []).map(text => ({ roomId: null, text })),
    ...saved.flatMap((room, roomId) => room.tasks.map(text => ({ roomId, text })))
  ].map((task, key) => ({ ...task, key })))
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
    const available = new Map(builtInTypes)
    for (const name of roomTypes) available.set(name, name)
    for (const item of houses) {
      for (const { kind } of item.rooms) {
        if (kind && !available.has(kind)) available.set(kind, kind)
      }
    }
    return [...available]
  }, [roomTypes, houses])
  const washrooms = rooms.filter(id => types[id] === 'washroom')
  function create(event) {
    event.preventDefault()
    const unfinished = event.currentTarget.querySelector('.room-type-entry input')
    if (unfinished) {
      unfinished.closest('details').open = true
      unfinished.focus()
      unfinished.setCustomValidity('Choose Add type or Cancel before saving.')
      unfinished.reportValidity()
      unfinished.setCustomValidity('')
      return
    }
    const form = new FormData(event.currentTarget)
    const taskNames = roomId => tasks.filter(task => task.roomId === roomId)
      .map(task => task.text.trim()).filter(Boolean)
    const data = rooms.map(id => ({
      kind: types[id] || 'other',
      washroom: form.get('link' + id) ? rooms.indexOf(Number(form.get('link' + id))) : null,
      name: form.get('room' + id).trim(),
      floor: floors[id]?.trim() || '',
      tasks: taskNames(id)
    }))
    const files = rooms.map(id => event.currentTarget.elements.namedItem('reference' + id).files[0])
    save({ name: form.get('house').trim(), rooms: data, shared_tasks: rooms.length ? taskNames(null) : [] }, files)
  }
  return <form className="form cleaning" onSubmit={create}>
    <label>House name<input disabled={busy} name="house" defaultValue={house?.name} required maxLength={120} placeholder="Lake cottage" /></label>
    {!rooms.length && <p>You can save this house now and add rooms later.</p>}
    {rooms.map((id, i) => <RoomSection key={id} busy={busy} editorId={id}
      title={names[id]?.trim() || 'Room ' + (i + 1)} floor={floors[id]} photo={saved[i]?.photo}>
      <label>Room name<input required name={'room' + id} defaultValue={saved[id]?.name} maxLength={120} placeholder="Kitchen" onChange={e => setNames({ ...names, [id]: e.target.value })} /></label>
      <label>Floor (optional)
        <input name={'floor' + id} value={floors[id] || ''} maxLength={60} placeholder="Basement, main floor, 2nd floor"
          onChange={e => setFloors({ ...floors, [id]: e.target.value })} />
      </label>
      <RoomTypePicker value={types[id] || 'other'} options={options} register={register}
        onSelect={kind => setTypes(current => ({ ...current, [id]: kind }))} />
      {types[id] === 'bedroom' && <label>Linked washroom (optional)
        <select name={'link' + id} defaultValue={saved[id]?.washroom ?? ''}>
          <option value="">None</option>
          {washrooms.map(w => <option key={w} value={w}>{roomLabel({ name: names[w] || 'Room ' + (rooms.indexOf(w) + 1), floor: floors[w] })}</option>)}
        </select>
        {!washrooms.length && <small>Add a room with the Washroom type to link it here.</small>}
      </label>}
      <TaskListEditor roomId={id} tasks={tasks} setTasks={setTasks} addTask={addTask} />
      {i >= saved.length && <button type="button" className="text-button" onClick={() => {
        setRooms(rooms.filter(r => r !== id))
        setTasks(current => current.filter(task => task.roomId !== id && rooms.length > 1))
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

function Checklist({ house, visit, manage, save, busy, error, upload }) {
  const [photos, setPhotos] = useState({})
  const [checked, setChecked] = useState([])
  const [id] = useState(() => crypto.randomUUID())
  const total = house.rooms.reduce((n, room) => n + checklistTasks(house, room).length, 0)
  let index = 0
  return <div className="form cleaning">
    {visit && <strong>Completed by {visit.cleaner} · {visitTime(visit.submitted_at)}</strong>}
    {house.rooms.map((room, i) => <RoomSection key={i} title={room.name} floor={room.floor} photo={room.photo} busy={busy}>
      {room.washroom != null && <p>Linked washroom · {roomLabel(house.rooms[room.washroom])}</p>}
      {house.rooms.map((other, j) => other.washroom === i && <p key={j}>Linked bedroom · {roomLabel(other)}</p>)}
      {visit?.photos?.[i] && <RoomPhoto photo={visit.photos[i]} label="Cleaning photo" />}
      {photos[i] && <RoomPhoto key={photos[i]} photo={photos[i]} label="Uploaded cleaning photo" />}
      {!visit && <PhotoUpload busy={busy} manage={manage} onUpload={async file => {
        const photo = await upload(i, file, manage ? null : id)
        if (photo && !manage) setPhotos(current => ({ ...current, [i]: photo }))
        return photo
      }} />}
      {!manage && checklistTasks(house, room).map(task => {
        const n = index++
        return <label className="check" key={n}>
          <input type="checkbox" disabled={!!visit || busy} checked={!!visit || checked.includes(n)}
            onChange={e => setChecked(e.target.checked ? [...checked, n] : checked.filter(x => x !== n))} />
          <span>{task}</span>
        </label>
      })}
    </RoomSection>)}
    {!visit && <footer>
      {error && <span role="alert">{error}</span>}
      {manage ? <button className="button" disabled={busy} onClick={() => save(null)}>Done</button> : <>
      <strong aria-live="polite">{checked.length} of {total} done</strong>
      <button className="button" disabled={busy || checked.length !== total} onClick={() => save({ id, completed: checked, photos, revision: house.revision ?? 0 })}>{busy ? 'Sending…' : 'Submit checklist'}</button></>}
    </footer>}
  </div>
}

export default function Cleaning({ uploads, admin, submit, review, Modal }) {
  const [roomTypes, setRoomTypes] = useState([])
  const [typeError, setTypeError] = useState('')
  const [houses, setHouses] = useState([])
  const [visits, setVisits] = useState([])
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [revision, refresh] = useState(0)

  useEffect(() => {
    if (!admin) return
    const controller = new AbortController()
    setTypeError('')
    api('/cleaning/room-types', { signal: controller.signal, cache: 'no-store' })
      .then(names => {
        if (!controller.signal.aborted) setRoomTypes(current => [...new Set([...names, ...current])])
      })
      .catch(error => { if (!controller.signal.aborted) setTypeError(error.message) })
    return () => controller.abort()
  }, [admin, revision])

  async function register(name) {
    const saved = await api('/cleaning/room-types', { method: 'POST', body: JSON.stringify({ name }) })
    setRoomTypes(current => [...new Set([...current, saved.name])])
    return saved.name
  }

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    setBusy(true)
    setError('')
    Promise.all([api('/cleaning/houses', options), review ? api('/cleaning/visits', options) : []])
      .then(([list, history]) => {
        if (!controller.signal.aborted) {
          setHouses(list)
          setVisits(history)
        }
      })
      .catch(e => { if (!controller.signal.aborted) setError(e.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [review, revision])

  useEffect(() => {
    const done = uploads.completed
    if (!done) return
    function withPhoto(house) {
      if (house?.id !== done.houseId) return house
      return { ...house, rooms: house.rooms.map((room, i) => i === done.index ? { ...room, photo: done.photo } : room) }
    }
    setHouses(list => list.map(withPhoto))
    setDialog(current => current?.house && !current.visit ? { ...current, house: withPhoto(current.house) } : current)
  }, [uploads.completed])

  function open(next) {
    setMessage('')
    setError('')
    setDialog(next)
  }

  async function upload(index, file, visit) {
    const house = dialog.house
    setBusy(true)
    setError('')
    try {
      const photo = await sendRoomPhoto(house.id, index, file, visit ? { visit } : {})
      if (!visit) {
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
    if (!house && (!body.name || body.rooms.some(room => {
      const items = checklistTasks(body, room)
      return !room.name || !items.length || items.length > 50 || items.some(t => t.length > 300)
    }))) {
      setError('Name the house and each room. Add 1–50 tasks per room, up to 300 characters each.')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (house) {
        const visit = await api('/cleaning/houses/' + house.id + '/visits', {
          method: 'POST', body: JSON.stringify(body)
        })
        if (review) setVisits([visit, ...visits].slice(0, 100))
        setMessage('Checklist submitted for ' + house.name + '.')
      } else {
        const edit = dialog.edit
        const result = await api('/cleaning/houses' + (edit ? '/' + edit.id : ''), {
          method: edit ? 'PATCH' : 'POST',
          body: JSON.stringify(edit ? { ...body, revision: edit.revision ?? 0 } : body)
        })
        setHouses(list => edit ? list.map(h => h.id === edit.id ? result : h) : [...list, result])
        await uploads.enqueue(result, files)
        setMessage(result.rooms.length ? 'House saved. Cleaners can now use this checklist.' : 'House saved. Choose Edit house to add rooms.')
      }
      setDialog(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const visibleHouses = admin ? houses : houses.filter(h => h.rooms.length)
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
        <div><strong>{house.name}</strong><p>{house.rooms.map(roomLabel).join(' · ') || 'No rooms yet'}</p></div>
        {admin && <button className="button secondary" disabled={busy} onClick={() => open({ edit: house })}>Edit house</button>}
        {admin && house.rooms.length > 0 && <button className="button secondary" disabled={busy} onClick={() => open({ house, manage: true })}>Room photos</button>}
        {house.rooms.length > 0 && <button className="button" disabled={busy} onClick={() => open({ house })}>Start cleaning</button>}
      </div>)}
    </article>}
    {review && <article className="panel">
      <h3>Completed cleanings</h3>
      <p>Latest 100 submissions across all houses</p>
      {!busy && !error && !visits.length && <p>No checklists submitted yet.</p>}
      {visits.map(visit => {
        const house = visit.checklist || houses.find(h => h.id === visit.house_id)
        return <div className="clean-row" key={visit.id}>
          <div><strong>{house?.name || 'House unavailable'}</strong><p>{visit.cleaner} · {visitTime(visit.submitted_at)}</p></div>
          <button className="button secondary" disabled={!house || busy} onClick={() => open({ house, visit })}>View checklist</button>
        </div>
      })}
    </article>}
    {dialog && <Modal title={dialog.edit ? 'Edit house' : dialog.house?.name || 'New house'} onClose={() => !busy && open(null)}>
      {dialog.house ? <Checklist upload={upload} {...dialog} save={save} busy={busy} error={error}/> : <HouseEditor house={dialog.edit} houses={houses} roomTypes={roomTypes} register={register} save={save} busy={busy} error={error}/>}
    </Modal>}
  </section>
}
