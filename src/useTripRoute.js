import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { googleMapsConfigured, geocodeGoogleAddress } from './googleMaps.js'

async function resolvePoint(address, selected) {
  if (selected || !googleMapsConfigured) return selected
  try {
    return await geocodeGoogleAddress(address)
  } catch {
    return null // The API can still resolve a typed address.
  }
}

export function useTripRoute(trip, setTrip) {
  const [routeBusy, setRouteBusy] = useState(false)
  const [routeMessage, setRouteMessage] = useState('')
  const [routeError, setRouteError] = useState('')
  const version = useRef(0)
  const [addressRevision, setAddressRevision] = useState(0)
  const timer = useRef()
  const points = useRef({})
  const start = trip.start_location.trim()
  const end = trip.end_location.trim()

  function cancel() {
    clearTimeout(timer.current)
    version.current++
    setRouteBusy(false)
    setRouteMessage('')
    setRouteError('')
  }

  function changeAddress(side, value, point) {
    cancel()
    points.current[side] = point
    setAddressRevision(previous => previous + 1)
    setTrip(current => ({ ...current, [side + '_location']: value, distance_km: '', bookmark: '' }))
  }

  function useSaved(saved) {
    cancel()
    points.current = {}
    const { id, ...fields } = saved
    setTrip(current => ({ ...current, ...fields, bookmark: id, notes: '', save_for_reuse: false }))
    setRouteMessage('Saved distance loaded. Check the date and distance before logging.')
  }

  async function calculateDistance() {
    if (!start || !end) return
    cancel()
    const request = version.current
    setRouteBusy(true)
    setRouteMessage('Calculating driving distance...')
    try {
      const [start_point, end_point] = await Promise.all([
        resolvePoint(start, points.current.start), resolvePoint(end, points.current.end),
      ])
      if (request !== version.current) return
      const result = await api('/vehicles/route-distance', {
        method: 'POST',
        body: JSON.stringify({ start_location: start, end_location: end, start_point, end_point }),
      })
      if (request !== version.current) return
      setTrip(current => ({ ...current, distance_km: String(result.distance_km) }))
      setRouteMessage(result.distance_km + ' km driving distance calculated.')
    } catch (error) {
      if (request !== version.current) return
      setRouteMessage('')
      setRouteError(error.message + ' You can also enter the distance manually.')
    } finally {
      if (request === version.current) setRouteBusy(false)
    }
  }

  useEffect(() => {
    if (!trip.bookmark && start.length >= 3 && end.length >= 3 && !trip.distance_km) {
      timer.current = setTimeout(calculateDistance, 900)
    }
    return () => { clearTimeout(timer.current); version.current++ }
  }, [trip.start_location, trip.end_location, trip.bookmark, addressRevision])

  return { routeBusy, routeMessage, routeError, changeAddress, calculateDistance, cancel, useSaved }
}
