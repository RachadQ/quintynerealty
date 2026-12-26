import React, { useEffect, useState } from 'react'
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
      if (!controller.signal.aborted) setWarning('Keep this tab open until photo uploads finish.')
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

  async function enqueue(house, files) {
    const batch = []
    files.forEach((file, index) => {
      if (!file) return
      const room = house.rooms[index]
      batch.push({
        id: crypto.randomUUID(), owner, file, index, houseId: house.id,
        label: house.name + ' / ' + room.name, previous: room.photo
      })
    })
    if (!batch.length) return
    setFinished(false)
    try {
      await storage(store => { for (const job of batch) store.put(job) })
    } catch {
      setWarning('Keep this tab open until photo uploads finish.')
    }
    setJobs(current => [...current, ...batch])
  }

  function remove(job) {
    setJobs(current => current.filter(item => item.id !== job.id))
    storage(store => store.delete(job.id)).catch(() => {
      setWarning('Could not clear a queued photo from this browser.')
    })
  }

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const { id, houseId, index, file, previous } = active
    const params = { job: id, owner }
    if (previous) params.previous = previous
    sendRoomPhoto(houseId, index, file, params, controller.signal).then(photo => {
      if (controller.signal.aborted) return
      setCompleted({ owner, houseId, index, photo })
      setFinished(true)
      remove(active)
    }).catch(error => {
      if (controller.signal.aborted) return
      const offline = !navigator.onLine
      setJobs(current => current.map(job => job.id === id ? {
        ...job, offline, error: offline ? 'Waiting for connection.' : error.message
      } : job))
    })
    return () => controller.abort()
  }, [active, owner])

  function retry(job) {
    setJobs(current => current.map(item => item.id === job.id ? { ...item, error: '', offline: false } : item))
  }
  return {
    enqueue, active, jobs: visible, remove, retry, warning,
    completed: completed?.owner === owner ? completed : null,
    finished: finished && completed?.owner === owner,
    dismiss: () => setFinished(false)
  }
}

export function RoomUploadStatus({ uploads }) {
  const { active, jobs, warning, remove, retry } = uploads
  if (!jobs.length) return uploads.finished ? <div className="room-upload-status clean-row panel">
    <div role="status">Room photo uploaded to OneDrive. No uploads pending.</div>
    <button className="button secondary" onClick={uploads.dismiss}>Dismiss</button>
  </div> : null
  return <section className="room-upload-status panel" aria-label="Room photo uploads">
    {active && <div role="status">Uploading room photos ({jobs.filter(job => !job.error).length} remaining) · {active.label}</div>}
    {warning && <div>{warning}</div>}
    {jobs.filter(job => job.error).map(job => <div className="clean-row" key={job.id}>
      <div role="alert"><strong>{job.label}</strong> · {job.error}</div>
      <button className="button secondary" onClick={() => { uploads.dismiss(); remove(job) }}>Discard photo</button>
      <button className="button" onClick={() => retry(job)}>Retry</button>
    </div>)}
  </section>
}
