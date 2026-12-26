import { useEffect, useState } from 'react'
import { useLiveQuery } from './liveUpdates'
import { api } from './api'

function TripEditor({ trip, vehicles, onCancel, onSaved }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setSaving(true)
    setError('')
    try {
      const result = await api(`/vehicles/${trip.vehicle_id}/trips/${trip.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...data, distance_km: Number(data.distance_km), updated_at: trip.updated_at ?? null }),
      })
      onSaved(result.spreadsheet_sync)
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return <form onSubmit={save} aria-label="Edit trip">
    <fieldset disabled={saving}>
      <legend>Edit trip</legend>
      <div className="trip-fields">
        <label>Vehicle<select name="vehicle_id" defaultValue={trip.vehicle_id} required>
          {!vehicles.some(v => v.id === trip.vehicle_id) &&
            <option value={trip.vehicle_id}>{trip.vehicle_name} (archived)</option>}
          {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select></label>
        <label>Trip type<select name="purpose" defaultValue={trip.purpose}>
          <option value="business">Business</option><option value="personal">Personal</option>
        </select></label>
        <label>Date<input name="occurred_at" type="date" required defaultValue={trip.occurred_at.slice(0, 10)}/></label>
        <label>Distance (km)<input name="distance_km" type="number" required min="0.001" max="100000" step="any" defaultValue={trip.distance_km}/></label>
        <label>From<input name="start_location" maxLength={300} defaultValue={trip.start_location || ''}/></label>
        <label>To<input name="end_location" maxLength={300} defaultValue={trip.end_location || ''}/></label>
      </div>
      <label>Notes<textarea name="notes" maxLength={500} defaultValue={trip.notes || ''}/></label>
      {error && <p role="alert">{error}</p>}
      <div className="trip-actions">
        <button className="button">{saving ? 'Saving...' : 'Save changes'}</button>
        <button className="button secondary" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </fieldset>
  </form>
}

export default function TripHistory({ vehicles, canEdit, onRefresh }) {
  const [range, setRange] = useState({ start: '', end: '' })
  const [page, setPage] = useState(1)
  const [history, setHistory] = useState(null)
  const [editing, setEditing] = useState(null)
  const [revision, setRevision] = useState(0)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const invalid = range.start && range.end && range.start > range.end
  const params = new URLSearchParams({ page })
  if (range.start) params.set('start', range.start)
  if (range.end) params.set('end', range.end)
  useLiveQuery('/vehicles/trips?' + params, result => {
    if (!result.items.length && page > 1) setPage(page - 1)
    else setHistory(result)
  }, !invalid && !editing && !!history)

  useEffect(() => {
    if (invalid || editing) return
    const controller = new AbortController()
    setHistory(null)
    setError('')
    api('/vehicles/trips?' + params, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return
        if (!result.items.length && page > 1) setPage(page - 1)
        else setHistory(result)
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [range, page, revision, vehicles, editing, invalid])

  function filter(next) {
    setRange(next)
    setPage(1)
    setMessage('')
  }
  async function saved(sync) {
    setEditing(null)
    setMessage(sync?.status === 'synced' ? 'Trip updated and spreadsheet synced.' : sync?.message || 'Trip updated.')
    try { await onRefresh() }
    catch { setMessage(current => current + ' Reload to refresh vehicle totals.') }
  }

  return <section className="panel trip-history" aria-label="Logged trips">
    <h3>Logged trips</h3>
    <div className="trip-actions">
      <label>Start date<input type="date" disabled={!!editing} value={range.start} onChange={e => filter({ ...range, start: e.target.value })}/></label>
      <label>End date<input type="date" disabled={!!editing} value={range.end} onChange={e => filter({ ...range, end: e.target.value })}/></label>
      <button className="button secondary" disabled={!!editing} onClick={() => filter({ start: '', end: '' })}>All dates</button>
    </div>
    {message && <p role="status">{message}</p>}
    {invalid ? <p role="alert">Start date must be on or before end date.</p>
      : error ? <div role="alert">{error} <button className="button secondary" onClick={() => setRevision(n => n + 1)}>Retry</button></div>
      : !history ? <p role="status">Loading trips...</p>
      : !history.items.length ? <p>{range.start || range.end ? 'No trips in this date range.' : 'No trips logged yet.'}</p>
      : history.items.map(trip => <article key={trip.id}>
        {editing === trip.id
          ? <TripEditor trip={trip} vehicles={vehicles} onCancel={() => setEditing(null)} onSaved={saved}/>
          : <div className="trip-row">
            <div>
              <strong>{trip.occurred_at.slice(0, 10)} &middot; {trip.distance_km} km</strong>
              <p>{trip.vehicle_name} &middot; {trip.purpose === 'personal' ? 'Personal' : 'Business'}</p>
              {(trip.start_location || trip.end_location) && <p>{trip.start_location || 'Unknown start'} &rarr; {trip.end_location || 'Unknown destination'}</p>}
              {trip.notes && <p>{trip.notes}</p>}
            </div>
            {canEdit && <button className="button secondary" disabled={!!editing}
              onClick={() => { setMessage(''); setEditing(trip.id) }}>Edit</button>}
          </div>}
      </article>)}
    {!invalid && history && (page > 1 || history.has_more) && <div className="trip-actions">
      <button className="button secondary" disabled={!!editing || page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page}</span>
      <button className="button secondary" disabled={!!editing || !history.has_more} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </section>
}
