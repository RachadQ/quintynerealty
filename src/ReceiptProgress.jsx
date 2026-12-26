import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { updates } from './changeEvents'

const labels = {
  waiting: 'Waiting to upload',
  uploading: 'Uploading receipt',
  storing: 'Saving the uploaded file',
  queued: 'Waiting for extraction',
  loading: 'Opening the uploaded file',
  staging: 'Saving temporary copy to OneDrive',
  processing: 'Extracting receipt details',
  ocr: 'Reading text from the image',
  items: 'Extracting items and checking totals',
  confirming: 'Saving the reviewed receipt',
  deleting: 'Deleting preview and temporary file',
}

export function LoadingIndicator() {
  return <span className="upload-spinner" aria-hidden="true"/>
}

export function ReceiptProgress({ job }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (['completed', 'failed', 'upload_failed'].includes(job.status)) return
    const start = Date.now() - (job.elapsed_seconds || 0) * 1000
    const tick = () => setSeconds(Math.floor((Date.now() - start) / 1000))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [job.job_id, job.status, job.elapsed_seconds])
  if (job.status === 'completed' && job.retry_error) return <span role="alert">{job.retry_error}</span>
  if (job.status === 'completed') return <span role="status">Ready for review</span>
  if (job.status === 'failed' || job.status === 'upload_failed') return <span role="alert">{job.error || 'Enter details manually'}</span>
  const stage = job.stage || job.status
  const percent = stage === 'uploading' ? job.percent : undefined
  return <div className="receipt-progress">
    <span role="status"><LoadingIndicator/>{job.offline ? 'Checking connection. Retrying automatically' : labels[stage] || labels.processing}
      {percent != null && ' ' + percent + '%'}
      {!job.offline && stage === 'items' && job.attempt > 1 && ' (attempt ' + job.attempt + ')'}</span>
    {percent != null && <progress aria-label={'Upload progress for ' + job.filename} max="100" value={percent}/>}
    <small>{Math.floor(seconds / 60)}m {seconds % 60}s elapsed</small>
    {seconds >= 15 && !job.offline && ['queued', 'processing'].includes(job.status) &&
      <small>You can return to Pending review later.</small>}
  </div>
}

// Keep long-running extraction requests separate from lightweight status reads.
export function useReceiptProgress(jobs, setJobs) {
  const running = useRef(new Set())
  // Upload byte updates should not postpone polling other receipts.
  const pollKey = JSON.stringify(jobs.filter(job => ['queued', 'processing', 'confirming'].includes(job.status))
    .map(({ job_id, status, needs_processing, offline }) => ({ job_id, status, needs_processing, offline })))
  useEffect(() => {
    const active = JSON.parse(pollKey)
    if (!active.length) return
    function startPending() {
      for (const job of active) {
        if (running.current.size >= 2) break
        if (job.offline || (!job.needs_processing && job.status !== 'queued') || running.current.has(job.job_id)) continue
        running.current.add(job.job_id)
        api('/receipts/preview/' + job.job_id + '/process', { method: 'POST' })
          .catch(() => {
            setJobs(current => current.map(row => row.job_id === job.job_id && row.status === 'queued'
              ? { ...row, offline: true } : row))
          })
          .finally(() => running.current.delete(job.job_id))
      }
    }
    startPending()
    const controller = new AbortController()
    let timer
    async function poll() {
      const updates = new Map()
      for (let i = 0; i < active.length; i += 50) {
        const ids = active.slice(i, i + 50).map(job => job.job_id)
        try {
          const rows = await api('/receipts/preview-jobs?ids=' + ids.join(','), { signal: controller.signal, cache: 'no-store' })
          for (const id of ids) updates.set(id, null)
          for (const row of rows) updates.set(row.job_id, { ...row, offline: false })
        } catch {
          if (controller.signal.aborted) return
          for (const id of ids) updates.set(id, { offline: true })
        }
      }
      if (!controller.signal.aborted) setJobs(current => current
        .filter(job => updates.get(job.job_id) !== null)
        .map(job => updates.has(job.job_id) ? { ...job, ...updates.get(job.job_id) } : job))
      if (!controller.signal.aborted) timer = setTimeout(() => { startPending(); poll() }, 1500)
    }
    timer = setTimeout(poll, active.some(job => job.offline) ? 4000 : 1500)
    return () => { clearTimeout(timer); controller.abort() }
  }, [pollKey, setJobs])
}


const localUpload = row => ['waiting', 'uploading', 'storing', 'upload_failed', 'deleting'].includes(row.status)

export function mergePreviews(current, saved, preserveActive = false) {
  const existing = new Map(current.map(row => [row.job_id, row]))
  const ids = new Set(saved.map(row => row.job_id))
  const local = current.filter(row => localUpload(row) || (preserveActive && row.file &&
    ['queued', 'processing'].includes(row.status) && !ids.has(row.job_id)))
  return [...local, ...saved.map(row => ({ ...row, file: existing.get(row.job_id)?.file }))]
}

// The fast poll above handles known jobs. Discover uploads from other devices
// even when this tab has no jobs, without resetting the open review form.
export function useReceiptActivity(session, canRead, canCreate, jobs, setJobs, receipts, setReceipts) {
  const latest = useRef()
  latest.current = { jobs, receipts }
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    if (!session || !canRead) return
    const controller = new AbortController()
    const options = { signal: controller.signal, cache: 'no-store' }
    let pending = false
    async function refresh() {
      if (pending || document.hidden || controller.signal.aborted) return
      pending = true
      const before = latest.current
      try {
        const activity = await api('/receipts/activity', options)
        if (controller.signal.aborted) return
        const known = before.jobs.filter(row => !localUpload(row))
        const changed = known.length !== Object.keys(activity.previews).length ||
          known.some(row => activity.previews[row.job_id] !== row.status)
        const lastUpdate = before.receipts.reduce((last, row) => Math.max(last, Date.parse(row.updated_at) || 0), 0)
        const savedChanged = activity.count !== before.receipts.length || (Date.parse(activity.latest) || 0) !== lastUpdate
        await Promise.all([
          canCreate && changed && api('/receipts/preview-jobs', options).then(rows => {
            if (!controller.signal.aborted) setJobs(current => current === before.jobs ? mergePreviews(current, rows) : current)
          }),
          savedChanged && api('/receipts', options).then(rows => {
            if (!controller.signal.aborted) setReceipts(current => current === before.receipts ? rows : current)
          }),
        ])
        if (!controller.signal.aborted) setOffline(false)
      } catch {
        if (!controller.signal.aborted) setOffline(true)
      } finally {
        pending = false
      }
    }
    let queued
    function afterSave(event) {
      if (event.detail !== 'receipts') return
      clearTimeout(queued)
      queued = setTimeout(refresh, 350)
    }
    updates.addEventListener('saved', afterSave)
    const timer = setInterval(refresh, 10000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      controller.abort()
      updates.removeEventListener('saved', afterSave)
      clearTimeout(queued)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [session, canRead, canCreate, setJobs, setReceipts])
  return offline
}
