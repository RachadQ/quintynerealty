import TripHistory from './TripHistory.jsx'
import { LoadingIndicator } from './ReceiptProgress.jsx'
import { useTripRoute } from './useTripRoute.js'
import { useEffect, useState } from 'react'
import { api } from './api.js'
import PlaceInput from './PlaceInput.jsx'

const vehicleCatalogCache = new Map()
export default function GasVehicles({ vehicles, receipts, ownFuel, canCreate, canEdit, canDelete, onRefresh, onAddReceipt }) {
  const [vehicleForm, setVehicleForm] = useState({ name: '', make: '', model: '', year: '', fuel_efficiency_l_per_100km: '' })
  const [trip, setTrip] = useState({ vehicle_id: vehicles.find(vehicle => vehicle.is_default)?.id || vehicles[0]?.id || '', receipt_id: '', distance_km: '', purpose: 'business', occurred_at: new Date().toISOString().slice(0, 10), notes: '', start_location: '', end_location: '' })
  const [busy, setBusy] = useState(false)
  const { routeBusy, routeMessage, routeError, changeAddress, calculateDistance, cancel, useSaved } = useTripRoute(trip, setTrip)
  const [catalogMakes, setCatalogMakes] = useState([])
  const [catalogModels, setCatalogModels] = useState({})
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [vehicleSaving, setVehicleSaving] = useState(false)
  const [vehicleError, setVehicleError] = useState('')
  const [catalogVehicles, setCatalogVehicles] = useState([])
  const [manualVehicle, setManualVehicle] = useState(false)
  const [catalogSelection, setCatalogSelection] = useState('')
  const [insuranceDrafts, setInsuranceDrafts] = useState({})
  useEffect(() => {
    const year = Number(vehicleForm.year)
    setCatalogMakes([]); setCatalogModels({}); setCatalogError(''); setCatalogLoading(false)
    if (manualVehicle || year < 1995 || year > 2026) return undefined
    const controller = new AbortController()
    const apply = data => { setCatalogMakes(data.makes || []); setCatalogModels(data.models_by_make || {}) }
    if (vehicleCatalogCache.has(year)) { apply(vehicleCatalogCache.get(year)); return undefined }
    setCatalogLoading(true)
    api(`/vehicles/catalog?year=${year}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) { vehicleCatalogCache.set(year, data); apply(data) } })
      .catch(error => { if (!controller.signal.aborted) setCatalogError(error.message) })
      .finally(() => { if (!controller.signal.aborted) setCatalogLoading(false) })
    return () => controller.abort()
  }, [vehicleForm.year, manualVehicle])
  useEffect(() => {
    setCatalogVehicles(catalogModels[vehicleForm.make] || [])
  }, [vehicleForm.make, catalogModels])
  useEffect(() => { if (!trip.vehicle_id && vehicles.length) setTrip(current => ({ ...current, vehicle_id: vehicles.find(vehicle => vehicle.is_default)?.id || vehicles[0].id })) }, [vehicles, trip.vehicle_id])
  const setDefault = async vehicle => { setBusy(true); try { await api(`/vehicles/${vehicle.id}/default`, { method: 'PATCH' }); setTrip(current => ({ ...current, vehicle_id: vehicle.id, receipt_id: '' })); await onRefresh() } finally { setBusy(false) } }
  const removeVehicle = async vehicle => {
    if (!window.confirm(`Remove ${vehicle.name}?`)) return
    setBusy(true)
    try {
      await api(`/vehicles/${vehicle.id}`, { method: 'DELETE' })
      if (trip.vehicle_id === vehicle.id) setTrip(current => ({ ...current, vehicle_id: '' }))
      await onRefresh()
    } finally { setBusy(false) }
  }
  const saveInsurance = async (event, vehicle) => {
    event.preventDefault()
    const draft = insuranceDrafts[vehicle.id] || {}
    setBusy(true)
    try {
      await api(`/vehicles/${vehicle.id}/insurance`, { method: 'PATCH', body: JSON.stringify({
        monthly_insurance_cost: Number(draft.monthly_insurance_cost ?? vehicle.insurance?.monthly_cost ?? 0),
      }) })
      await onRefresh()
    } finally { setBusy(false) }
  }
  const createVehicle = async event => {
    event.preventDefault(); setVehicleSaving(true); setVehicleError('')
    try {
      await api('/vehicles', { method: 'POST', body: JSON.stringify({ ...vehicleForm, name: vehicleForm.name.trim() || [vehicleForm.year, vehicleForm.make, vehicleForm.model].filter(Boolean).join(' '), year: vehicleForm.year ? Number(vehicleForm.year) : null, fuel_efficiency_l_per_100km: Number(vehicleForm.fuel_efficiency_l_per_100km) }) })
      setVehicleForm({ name: '', make: '', model: '', year: '', fuel_efficiency_l_per_100km: '' }); setCatalogSelection(''); await onRefresh()
    } catch (error) { setVehicleError(error.message) }
    finally { setVehicleSaving(false) }
  }
  const savedTrips = vehicles.flatMap(vehicle => (vehicle.saved_trips || []).map(saved => ({
    ...saved, vehicle_id: vehicle.id,
  })))
  const forgetTrip = async () => {
    const saved = savedTrips.find(row => row.id === trip.bookmark)
    if (!saved || !window.confirm('Remove this shortcut? The logged trip will stay in your records.')) return
    setBusy(true)
    try {
      await api(`/vehicles/${saved.vehicle_id}/trips/${saved.id}/bookmark`, { method: 'DELETE' })
      cancel()
      setTrip(current => ({ ...current, bookmark: '' }))
      await onRefresh()
    } catch (error) { setTripError(error.message) }
    finally { setBusy(false) }
  }
  const selectedVehicle = vehicles.find(vehicle => vehicle.id === trip.vehicle_id)
  const activeFuel = selectedVehicle?.receipt_usage?.find(item => item.remaining_litres > 0)
  const activeReceipt = receipts.find(item => item.id === activeFuel?.receipt_id)
  const hasGasReceipts = receipts.some(item => item.vehicle_id === trip.vehicle_id)
  const [tripError, setTripError] = useState('')
  const [spreadsheetSync, setSpreadsheetSync] = useState(null)
  const [lastSavedTrip, setLastSavedTrip] = useState(null)
  const retrySpreadsheet = async () => {
    if (!lastSavedTrip) return
    setBusy(true)
    try { setSpreadsheetSync(await api(`/vehicles/${lastSavedTrip.vehicle_id}/trips/${lastSavedTrip.id}/sync-spreadsheet`, { method: 'POST' })) }
    catch (error) { setTripError(error.message) }
    finally { setBusy(false) }
  }
  const createTrip = async event => {
    event.preventDefault(); setBusy(true); setTripError(''); setSpreadsheetSync({status:'syncing', message:'Saving trip and updating the OneDrive spreadsheet...'})
    try {
      const saved = await api(`/vehicles/${trip.vehicle_id}/trips`, { method: 'POST', body: JSON.stringify({ ...trip, distance_km: Number(trip.distance_km), vehicle_id: undefined, receipt_id: undefined, bookmark: undefined }) })
      setLastSavedTrip(saved); setSpreadsheetSync(saved.spreadsheet_sync)
      cancel()
      setTrip(current => ({ ...current, notes: '', start_location: '', end_location: '', distance_km: '', save_for_reuse: false, bookmark: '' }))
      await onRefresh()
    } catch (error) { setTripError(error.message); setSpreadsheetSync(null) }
    finally { setBusy(false) }
  }
  return <section className="gas-vehicles">
    <div className="section-head"><div><h2>Gas receipts & vehicles</h2><p>{ownFuel ? 'Fuel totals use your own gas receipts and trips.' : 'Gas receipts add litres. Trips use fuel based on each vehicle’s L/100 km rating.'}</p></div>{canCreate && <button className="button" onClick={onAddReceipt}>+ Add gas receipt</button>}</div>
    {canEdit && vehicles.length > 0 && <div className="panel default-vehicle-picker"><label>Default vehicle<select name="default_vehicle_id" value={vehicles.find(vehicle => vehicle.is_default)?.id || ''} disabled={busy} onChange={e => { const vehicle = vehicles.find(item => item.id === e.target.value); if (vehicle) setDefault(vehicle) }}><option value="">Select default vehicle</option>{vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.name}{vehicle.make || vehicle.model ? ` - ${[vehicle.make, vehicle.model].filter(Boolean).join(' ')}` : ''}</option>)}</select></label><small>New gas receipts and trips will use this vehicle automatically.</small></div>}
    <div className="vehicle-grid">{vehicles.map(vehicle => <article className="panel vehicle-card" key={vehicle.id}><div className="vehicle-title"><h3>{vehicle.name}</h3><div className="vehicle-actions">{vehicle.is_default ? <span className="tag purple">Default vehicle</span> : canEdit && <button type="button" className="text-button" disabled={busy} onClick={() => setDefault(vehicle)}>Set as default</button>}{canDelete && <button type="button" className="danger-link" disabled={busy} onClick={() => removeVehicle(vehicle)}>Remove vehicle</button>}</div></div><p>{[vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Vehicle details not set'}</p><div className="job-budget-stats"><div><span>Efficiency</span><strong>{vehicle.fuel_efficiency_l_per_100km} L/100 km</strong></div><div><span>Fuel balance</span><strong>{vehicle.fuel.remaining_litres} L</strong><small>{vehicle.fuel.gas_receipt_count} gas receipts</small></div><div><span>Estimated range</span><strong>{vehicle.fuel.estimated_range_km} km</strong><small>{vehicle.fuel.trip_distance_km} km logged</small></div></div><section className="vehicle-insurance"><div className="vehicle-insurance-summary"><div><span>Monthly insurance</span><strong>CA${Number(vehicle.insurance?.monthly_cost || 0).toFixed(2)}</strong></div><div><span>{vehicle.insurance?.year} business use</span><strong>{vehicle.insurance?.business_use_percent || 0}%</strong><small>{vehicle.insurance?.business_km || 0} of {vehicle.insurance?.annual_total_km || 0} km</small></div><div><span>Estimated business share of insurance</span><strong>CA${Number(vehicle.insurance?.deductible_amount || 0).toFixed(2)}</strong><small>Annual cost × business use</small></div></div>{canEdit && <form className="vehicle-insurance-form" onSubmit={event => saveInsurance(event, vehicle)}><label><span className="field-caption">Monthly insurance (CAD)</span><input name={`vehicles[${vehicle.id}][monthly_insurance_cost]`} required type="number" min="0" max="100000" step="0.01" value={insuranceDrafts[vehicle.id]?.monthly_insurance_cost ?? vehicle.insurance?.monthly_cost ?? ''} onChange={event => setInsuranceDrafts(current => ({...current, [vehicle.id]: {...current[vehicle.id], monthly_insurance_cost:event.target.value}}))}/></label><label>{vehicle.insurance?.year} logged kilometres<input readOnly value={vehicle.insurance?.annual_total_km || 0} aria-label="Annual kilometres calculated from logged trips"/><small>Updates automatically as you log trips.</small></label><button className="button secondary" disabled={busy}>Save insurance</button></form>}<p className="vehicle-mileage-note">Annual totals include business and personal trips logged for this year. Include all driving for a complete total. Earlier trips count as business trips.</p></section>{vehicle.fuel.overdrawn && <p className="job-budget-alert">Logged trips exceed recorded fuel by {Math.abs(vehicle.fuel.remaining_litres)} L. Add a gas receipt when available.</p>}</article>)}{!vehicles.length && <p className="empty">Add a vehicle to start tracking fuel and trips.</p>}</div>
    {canCreate && <div className="gas-forms"><form className="panel form" onSubmit={createVehicle}><div className="vehicle-title"><h3>Add vehicle</h3><button type="button" className="text-button" onClick={() => setManualVehicle(value => !value)}>{manualVehicle ? 'Use Canadian vehicle library' : 'Enter manually'}</button></div>{manualVehicle ? <><label><span className="field-caption">Vehicle name</span><input name="vehicle_name" required value={vehicleForm.name} onChange={e => setVehicleForm({...vehicleForm, name:e.target.value})} placeholder="Work van"/></label><div className="form-row"><label><span className="field-caption">Make</span><input name="vehicle_make" required value={vehicleForm.make} onChange={e => setVehicleForm({...vehicleForm, make:e.target.value})}/></label><label><span className="field-caption">Model</span><input name="vehicle_model" required value={vehicleForm.model} onChange={e => setVehicleForm({...vehicleForm, model:e.target.value})}/></label></div><div className="form-row"><label>Year<input name="vehicle_year" type="number" min="1981" max="2100" value={vehicleForm.year} onChange={e => setVehicleForm({...vehicleForm, year:e.target.value})}/></label><label><span className="field-caption">Fuel efficiency (L/100 km)</span><input name="vehicle_fuel_efficiency_l_per_100km" required type="number" min="0.1" max="100" step="0.1" value={vehicleForm.fuel_efficiency_l_per_100km} onChange={e => setVehicleForm({...vehicleForm, fuel_efficiency_l_per_100km:e.target.value})}/></label></div></> : <><label><span className="field-caption">Model year</span><select name="vehicle_year" required value={vehicleForm.year} onChange={e => { setCatalogSelection(''); setVehicleForm({...vehicleForm, year:e.target.value, make:'', model:'', fuel_efficiency_l_per_100km:''}) }}><option value="">Select year</option>{Array.from({length:32},(_,index)=>2026-index).map(year => <option key={year} value={year}>{year}</option>)}</select></label><label><span className="field-caption">Make</span><select name="vehicle_make" required disabled={catalogLoading || !vehicleForm.year || !catalogMakes.length} value={vehicleForm.make} onChange={e => { setCatalogSelection(''); setVehicleForm({...vehicleForm, make:e.target.value, model:'', fuel_efficiency_l_per_100km:''}) }}><option value="">{catalogLoading ? 'Loading vehicle makes...' : vehicleForm.year ? 'Select make' : 'Select year first'}</option>{catalogMakes.map(make => <option key={make} value={make}>{make}</option>)}</select></label><label><span className="field-caption">Model and configuration</span><select name="vehicle_catalog_selection" required disabled={!vehicleForm.make || !catalogVehicles.length} value={catalogSelection} onChange={e => { if (e.target.value === '') { setCatalogSelection(''); setVehicleForm({...vehicleForm, model:'', name:'', fuel_efficiency_l_per_100km:''}); return } const option=catalogVehicles[Number(e.target.value)]; setCatalogSelection(e.target.value); if(option) setVehicleForm({...vehicleForm, model:option.model, fuel_efficiency_l_per_100km:String(option.fuel_efficiency_l_per_100km), name:`${vehicleForm.year} ${vehicleForm.make} ${option.model}`}) }}><option value="">{vehicleForm.make ? 'Select model' : 'Select make first'}</option>{catalogVehicles.map((item,index) => <option key={`${item.model}-${item.fuel_efficiency_l_per_100km}-${index}`} value={index}>{item.model} - {item.fuel_efficiency_l_per_100km} L/100 km</option>)}</select></label>{vehicleForm.fuel_efficiency_l_per_100km && <div className="vehicle-rating"><span>Combined fuel rating</span><strong>{vehicleForm.fuel_efficiency_l_per_100km} L/100 km</strong><small>Natural Resources Canada</small></div>}</>}<div aria-live="polite">{catalogLoading && !manualVehicle && <p>Loading Canadian vehicle ratings... The first download can take a moment.</p>}{catalogError && !manualVehicle && <p className="rfi-error" role="alert">{catalogError} You can enter the vehicle manually.</p>}{vehicleError && <p className="rfi-error" role="alert">{vehicleError}</p>}</div><button className="button" disabled={busy || vehicleSaving || (!manualVehicle && (!vehicleForm.model || catalogLoading))}>{vehicleSaving ? 'Saving vehicle...' : 'Add vehicle'}</button></form><form className="panel form" onSubmit={createTrip}><h3>Log trip</h3>
      {savedTrips.length > 0 && <div className="saved-trip-picker">
        <label>Saved trips<select disabled={busy} value={trip.bookmark || ''} onChange={event => {
          const saved = savedTrips.find(row => row.id === event.target.value)
          if (saved) useSaved(saved)
          else {
            cancel()
            setTrip(current => ({ ...current, bookmark: '', start_location: '', end_location: '', distance_km: '', notes: '' }))
          }
        }}>
          <option value="">New trip</option>
          {savedTrips.map(saved => <option key={saved.id} value={saved.id}>
            {saved.start_location} to {saved.end_location} ({saved.distance_km} km, {saved.purpose}, {vehicles.find(v => v.id === saved.vehicle_id)?.name})
          </option>)}
        </select></label>
        {canEdit && trip.bookmark && <button type="button" className="button secondary" disabled={busy} onClick={forgetTrip}>Remove shortcut</button>}
      </div>}
      <label>Trip type<select name="trip_purpose" value={trip.purpose} onChange={e => setTrip({...trip, purpose:e.target.value, bookmark:''})}><option value="business">Business</option><option value="personal">Personal</option></select></label><label><span className="field-caption">Vehicle</span><select name="trip_vehicle_id" required value={trip.vehicle_id} onChange={e => setTrip({...trip, vehicle_id:e.target.value, receipt_id:'', bookmark:''})}><option value="">Select vehicle</option>{vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.name}</option>)}</select></label><label>Gas receipt (automatic)<input readOnly value={activeReceipt ? `${activeReceipt.vendor || activeReceipt.filename} - ${activeFuel.remaining_litres} L remaining` : hasGasReceipts ? 'No fuel remaining' : 'No gas receipt yet'}/><small>{activeReceipt ? 'Uses the oldest available fuel first.' : 'Log the trip now. Add a gas receipt with litres for this vehicle later to update the fuel balance automatically.'}</small></label><div className="form-row"><PlaceInput label="From" value={trip.start_location} required={!!trip.save_for_reuse} onChange={(value, point) => changeAddress('start', value, point)} placeholder="Start typing a place or address"/><PlaceInput label="To" value={trip.end_location} required={!!trip.save_for_reuse} onChange={(value, point) => changeAddress('end', value, point)} placeholder="Start typing a destination"/></div><button type="button" className="button secondary" disabled={routeBusy || !trip.start_location.trim() || !trip.end_location.trim()} onClick={calculateDistance}>{routeBusy ? 'Calculating...' : 'Calculate driving distance'}</button>{routeMessage && <p className="route-success" role="status">{routeMessage}</p>}{routeError && <p className="rfi-error" role="alert">{routeError}</p>}<div className="form-row"><label><span className="field-caption">Distance (km)</span><input name="trip_distance_km" required type="number" min="0.1" step="0.1" value={trip.distance_km} onChange={e => { cancel(); setTrip({...trip, distance_km:e.target.value}) }}/></label><label><span className="field-caption">Date</span><input name="trip_occurred_at" required type="date" value={trip.occurred_at} onChange={e => setTrip({...trip, occurred_at:e.target.value})}/></label></div><label>Notes<input name="trip_notes" maxLength="500" value={trip.notes} onChange={e => setTrip({...trip, notes:e.target.value})}/></label><div aria-live="polite">{spreadsheetSync && <p>{spreadsheetSync.status === 'syncing' && <LoadingIndicator/>}{spreadsheetSync.message}</p>}{spreadsheetSync?.web_url && <a href={spreadsheetSync.web_url} target="_blank" rel="noreferrer">Open trip spreadsheet in OneDrive</a>}{canEdit && ['failed', 'not_connected'].includes(spreadsheetSync?.status) && <button type="button" className="button secondary" disabled={busy} onClick={retrySpreadsheet}>Retry spreadsheet sync</button>}{tripError && <p className="rfi-error" role="alert">{tripError}</p>}</div><label className="check save-trip-check"><input type="checkbox" checked={!!trip.save_for_reuse} onChange={e => setTrip({...trip, save_for_reuse:e.target.checked})}/>Save this trip for reuse</label>
      <button className="button" disabled={busy || routeBusy || !trip.vehicle_id}>{busy ? 'Saving...' : 'Log trip'}</button></form></div>}
    <div className="document-grid">{receipts.map(item => { const usage = vehicles.flatMap(vehicle => vehicle.receipt_usage || []).find(entry => entry.receipt_id === item.id); const curr = (!item.currency || item.currency === 'CHF') ? 'CAD' : item.currency; return <article className="document-card" key={item.id}><div className="doc-main"><h3>{item.vendor || item.filename || (item.storage_provider === 'manual' ? 'Manual entry' : 'Unknown vendor')}</h3><p>{item.fuel_litres || 0} L · {item.amount != null ? `${curr} ${Number(item.amount).toFixed(2)}` : 'Amount unavailable'}</p><div className="receipt-trip-usage"><span>Logged</span><strong>{usage?.distance_km || 0} km</strong><small>{usage?.used_litres || 0} L used · {usage?.remaining_litres ?? item.fuel_litres ?? 0} L remaining · {usage?.trip_count || 0} trip{usage?.trip_count === 1 ? '' : 's'}</small></div></div></article> })}</div>
    <TripHistory vehicles={vehicles} canEdit={canEdit} onRefresh={onRefresh}/>
  </section>
}

