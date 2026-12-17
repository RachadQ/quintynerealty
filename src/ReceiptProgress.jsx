import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'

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
      <small>You can return to Receipts later. Previews expire one hour after upload.</small>}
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
          const rows = await api('/receipts/preview-jobs?ids=' + ids.join(','), { signal: controller.signal })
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
