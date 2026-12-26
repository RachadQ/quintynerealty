import { useEffect, useState } from 'react'
import { api } from './api'

// Keep the original files only until delivery or explicit dismissal.
function storage(action) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cleaning-room-uploads', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('photos', { keyPath: 'id' }).createIndex('owner', 'owner')
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const tx = db.transaction('photos', 'readwrite')
        const result = action(tx.objectStore('photos'))
        tx.oncomplete = () => resolve(result?.result)
        tx.onabort = () => reject(tx.error)
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

export async function sendRoomPhoto(houseId, index, file, params, signal) {
  const body = new FormData()
  body.append('file', file)
  if (signal?.aborted) throw signal.reason
  const url = '/cleaning/houses/' + houseId + '/rooms/' + index + '/photo'
  const query = new URLSearchParams(params).toString()
  const result = await api(url + (query ? '?' + query : ''), { method: 'POST', body, signal })
  return result.id
}

function jobId() {
  // randomUUID is unavailable on some local-network development origins.
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

async function deliver(job, signal) {
  const { id, houseId, owner, index, previous } = job
  const params = { job: id, owner }
  if (job.body) {
    const path = '/cleaning/houses' + (houseId ? '/' + houseId : '')
    const house = await api(path + '?' + new URLSearchParams(params), {
      method: houseId ? 'PATCH' : 'POST', body: JSON.stringify(job.body), signal
    })
    const next = job.photos.map(photo => ({
      ...photo, owner, houseId: house.id, previous: house.rooms[photo.index].photo,
      label: house.name + ' / ' + house.rooms[photo.index].name
    }))
    return { result: { owner, house }, next }
  }
  if (previous) params.previous = previous
  const photo = await sendRoomPhoto(houseId, index, job.file, params, signal)
  return { result: { owner, houseId, index, photo }, next: [] }
}

export function useRoomUploads(owner) {
  const [jobs, setJobs] = useState([])
  const [completed, setCompleted] = useState(null)
  const [warning, setWarning] = useState('')
  const [finished, setFinished] = useState(false)
  const visible = jobs.filter(job => job.owner === owner)
  const active = visible.find(job => !job.error)

  useEffect(() => {
    setJobs([])
    setCompleted(null)
    setWarning('')
    setFinished(false)
    if (!owner) return
    const controller = new AbortController()
    storage(store => store.index('owner').getAll(owner)).then(saved => {
      if (!controller.signal.aborted) setJobs(current => [
        ...saved.filter(job => !current.some(item => item.id === job.id)), ...current
      ])
    }).catch(() => {
      if (!controller.signal.aborted) setWarning('Keep this tab open until background saves finish.')
    })
    function reconnect() {
      setJobs(current => current.map(job => job.offline ? { ...job, offline: false, error: '' } : job))
    }
    window.addEventListener('online', reconnect)
    return () => {
      controller.abort()
      window.removeEventListener('online', reconnect)
    }
  }, [owner])

  function enqueueHouse(edit, body, files) {
    if (!owner) throw new Error('Sign in as an administrator to save this house.')
    const photos = []
    files.forEach((file, index) => {
      if (file) photos.push({ id: jobId(), file, index })
    })
    const job = {
      id: jobId(), owner, label: body.name, houseId: edit?.id, photos,
      body: edit ? { ...body, revision: edit.revision ?? 0 } : body
    }
    setFinished(false)
    setJobs(current => [...current, job])
    // Start local persistence immediately, even while another job is uploading.
    storage(store => store.put(job)).catch(() => {
      setWarning('Keep this tab open until background saves finish.')
    })
  }

  function remove(job) {
    setJobs(current => current.filter(item => item.id !== job.id))
    storage(store => store.delete(job.id)).catch(() => {
      setWarning('Could not clear a queued save from this browser.')
    })
  }

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const { id } = active
    deliver(active, controller.signal).then(async ({ result, next }) => {
      if (controller.signal.aborted) return
      // Commit the handoff together so reloads resume either the house or its photos.
      try {
        await storage(store => {
          for (const job of next) store.put(job)
          store.delete(id)
        })
      } catch {
        setWarning('Keep this tab open until background saves finish.')
      }
      if (controller.signal.aborted) return
      setCompleted(result)
      setFinished(true)
      setJobs(current => [...current.filter(item => item.id !== id), ...next])
    }).catch(error => {
      if (controller.signal.aborted) return
      const offline = !navigator.onLine
      setJobs(current => current.map(job => job.id === id ? {
        ...job, offline, error: offline ? 'Waiting for connection.' : error.message
      } : job))
    })
    return () => controller.abort()
  }, [active, owner])

  useEffect(() => {
    if (!finished || jobs.length) return
    const timer = setTimeout(() => setFinished(false), 3000)
    return () => clearTimeout(timer)
  }, [finished, jobs.length, completed])

  function retry(job) {
    setJobs(current => current.map(item => item.id === job.id ? { ...item, error: '', offline: false } : item))
  }
  return {
    enqueueHouse, active, jobs: visible, remove, retry, warning,
    completed: completed?.owner === owner ? completed : null,
    finished: finished && completed?.owner === owner,
    dismiss: () => setFinished(false)
  }
}
