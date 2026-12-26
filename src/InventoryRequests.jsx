import React, { useEffect, useState } from 'react'
import { api } from './api'
import { useLiveQuery } from './liveUpdates'

const endpoint = '/airbnb/inventory-requests'

function RequestForm({ houses, send, busy, error }) {
  const [houseId, setHouseId] = useState(houses.length === 1 ? houses[0].id : '')
  const [id] = useState(() => crypto.randomUUID())
  const house = houses.find(h => h.id === houseId)

  function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    send({
      id, house_id: houseId, room: form.get('room') ? Number(form.get('room')) : null,
      item: form.get('item').trim(), quantity: Number(form.get('quantity')), notes: form.get('notes').trim()
    })
  }

  return <form className="form cleaning inventory-form" onSubmit={submit}>
    <label>House
      <select required value={houseId} onChange={e => setHouseId(e.target.value)}>
        <option value="">Choose a house</option>
        {houses.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
    </label>
    <label>Room (optional)
      <select name="room" key={houseId} disabled={!house?.rooms.length}>
        <option value="">Whole house</option>
        {house?.rooms.map((room, i) => <option key={i} value={i}>{room.name}{room.floor ? ' (' + room.floor + ')' : ''}</option>)}
      </select>
    </label>
    <label>Item<input required name="item" placeholder="Bath towels" maxLength={120} pattern=".*\S.*" /></label>
    <label>Quantity<input required name="quantity" type="number" inputMode="numeric" min="1" max="9999" defaultValue="1" /></label>
    <label>Notes (optional)<textarea name="notes" rows={3} maxLength={500} placeholder="Size, colour or other details" /></label>
    <footer>
      {error && <span role="alert">{error}</span>}
      <button className="button" disabled={busy}>{busy ? 'Submitting...' : 'Submit request'}</button>
    </footer>
  </form>
}

export default function InventoryRequests({ admin, submit, review, Modal }) {
  const [houses, setHouses] = useState([])
  const [requests, setRequests] = useState([])
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState('load')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [revision, refresh] = useState(0)
  useLiveQuery(endpoint, setRequests, !editing && !busy)
  useLiveQuery('/cleaning/houses', setHouses, submit && !editing && !busy)

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    setBusy('load')
    setError('')
    setMessage('')
    Promise.all([api(endpoint, options), submit ? api('/cleaning/houses', options) : []])
      .then(([items, list]) => {
        if (controller.signal.aborted) return
        setRequests(items)
        setHouses(list)
      })
      .catch(e => { if (!controller.signal.aborted) setError(e.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy('') })
    return () => controller.abort()
  }, [revision, submit, review])

  async function save(data, requestId) {
    setBusy(requestId || 'submit')
    setMessage('')
    setError('')
    try {
      const result = await api(endpoint + (requestId ? '/' + requestId + '/fulfill' : ''), {
        method: 'POST', body: JSON.stringify(data)
      })
      setRequests(list => [result, ...list.filter(item => item.id !== result.id)])
      setEditing(false)
      setMessage(requestId ? 'Item marked as supplied.' : 'Request submitted for ' + result.house_name + '.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  function rows(items) {
    return items.map(item => <div className="clean-row" key={item.id}>
      <div>
        <strong>{item.quantity} × {item.item}</strong>
        <p>{[item.house_name, item.room_name, item.floor].filter(Boolean).join(' · ')}</p>
        {item.notes && <div className="inventory-notes">{item.notes}</div>}
        <p>{[item.requester, item.created_at && new Date(item.created_at).toLocaleString()].filter(Boolean).join(' · ')}</p>
      </div>
      {admin && item.status === 'pending' && <button className="button secondary" disabled={!!busy}
        onClick={() => save(undefined, item.id)}>{busy === item.id ? 'Saving...' : 'Mark supplied'}</button>}
    </div>)
  }

  const pending = requests.filter(item => item.status === 'pending')
  const supplied = requests.filter(item => item.status === 'fulfilled')
  return <section className="cleaning inventory">
    <div className="clean-row">
      <h2>Inventory requests</h2>
      <button className="button secondary" disabled={!!busy} onClick={() => refresh(revision + 1)}>Refresh</button>
      {submit && <button className="button" disabled={!!busy || !houses.length} onClick={() => {
        setEditing(true)
        setError('')
        setMessage('')
      }}>+ Request item</button>}
    </div>
    {!editing && error && <div role="alert">{error}</div>}
    <div role="status">{busy === 'load' ? 'Loading requests...' : message}</div>
    {busy !== 'load' && <>
      <article className="panel">
        <h3>{review ? 'Pending requests' : 'My pending requests'} ({pending.length})</h3>
        {!error && submit && !houses.length && <p>An administrator needs to add a house in Cleaning before you can request an item.</p>}
        {!error && !pending.length && <p>No pending requests.</p>}
        {rows(pending)}
      </article>
      {supplied.length > 0 && <article className="panel"><h3>Recently supplied</h3>{rows(supplied)}</article>}
    </>}
    {editing && <Modal title="Request an item" onClose={() => {
      if (!busy) { setEditing(false); setError('') }
    }}>
      <RequestForm houses={houses} send={save} busy={!!busy} error={error} />
    </Modal>}
  </section>
}
