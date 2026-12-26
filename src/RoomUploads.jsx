import React from 'react'

export function RoomUploadStatus({ uploads }) {
  const { active, jobs, warning, remove, retry } = uploads
  if (!jobs.length) return uploads.finished ? <div className="room-upload-status clean-row panel">
    <div role="status">{uploads.completed?.house ? 'House saved.' : 'Room photos uploaded to OneDrive.'}</div>
    <button className="button secondary" onClick={uploads.dismiss}>Dismiss</button>
  </div> : null
  return <section className="room-upload-status panel" aria-label="Airbnb background saves">
    {active && <div role="status">{active.body ? 'Saving house' : 'Uploading room photo'} ({jobs.filter(job => !job.error).length} remaining) · {active.label}</div>}
    {warning && <div>{warning}</div>}
    {jobs.filter(job => job.error).map(job => <div className="clean-row" key={job.id}>
      <div role="alert"><strong>{job.label}</strong> · {job.error}</div>
      <button className="button secondary" onClick={() => { uploads.dismiss(); remove(job) }}>{job.body ? 'Discard changes' : 'Discard photo'}</button>
      <button className="button" onClick={() => retry(job)}>Retry</button>
    </div>)}
  </section>
}
