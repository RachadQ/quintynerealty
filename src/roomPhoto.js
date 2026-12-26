import { createContext, useContext, useEffect, useState } from 'react'
import { api } from './api'

// App owns one bounded in-memory cache per authenticated user and permission set.
// Cache blobs, not object URLs, so each mounted image can release its own URL.
export const ThumbnailCache = createContext(null)

function fetchImage(photo, thumbnail, signal) {
  const path = '/cleaning/photos/' + photo + (thumbnail ? '?thumbnail=true' : '')
  return api(path, { responseType: 'blob', headers: { Accept: 'image/*' }, signal })
}

function thumbnailFor(cache, photo) {
  const cached = cache.get(photo)
  if (cached && cached.expires > Date.now()) return cached.request
  cache.delete(photo)
  if (cache.size >= 100) cache.delete(cache.keys().next().value)
  const request = fetchImage(photo, true).catch(error => {
    if (cache.get(photo)?.request === request) cache.delete(photo)
    throw error
  })
  cache.set(photo, { request, expires: Date.now() + 5 * 60_000 })
  return request
}

export function useRoomImage(photo, thumbnail = false) {
  const cache = useContext(ThumbnailCache)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!photo) return
    const controller = new AbortController()
    let url
    const request = thumbnail && cache
      ? thumbnailFor(cache, photo)
      : fetchImage(photo, thumbnail, controller.signal)
    request.then(blob => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      setResult({ photo, cache, url })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ photo, cache, error: error.message })
    })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
      setResult(null)
    }
  }, [photo, thumbnail, cache])
  return result?.photo === photo && result?.cache === cache ? result : {}
}
