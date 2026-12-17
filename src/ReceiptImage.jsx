import { useEffect, useState } from 'react'
import { api } from './api'

export default function ReceiptImage({ file, jobId }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let currentUrl
    setError('')
    setUrl('')

    async function load() {
      const sources = file ? [() => file] : []
      if (jobId) {
        const path = `/receipts/preview/${jobId}/file`
        for (const suffix of ['?thumbnail=true', '']) {
          sources.push(() => api(path + suffix, { responseType: 'blob', signal, cache: 'no-store' }))
        }
      }
      let message = 'Could not read this image. Try a JPEG or PNG copy.'
      for (const source of sources) {
        try {
          const blob = await source()
          if (signal.aborted) return
          currentUrl = URL.createObjectURL(blob)
          const image = new Image()
          image.src = currentUrl
          await image.decode()
          if (!signal.aborted) setUrl(currentUrl)
          return
        } catch (err) {
          if (signal.aborted) return
          if (currentUrl) URL.revokeObjectURL(currentUrl)
          currentUrl = undefined
          if (err.status === 401 || err.status === 403) {
            message = 'Sign in again to view this receipt.'
            break
          }
          if (err.status === 404) {
            message = 'Preview missing or expired. Select the receipt again.'
            break
          }
          if (err.name !== 'EncodingError') message = 'Could not load the preview. Check your connection and retry.'
        }
      }
      setError(message)
    }
    load()
    return () => {
      controller.abort()
      if (currentUrl) URL.revokeObjectURL(currentUrl)
    }
  }, [file, jobId, attempt])

  if (error) return <div role="alert" className="receipt-image-error">
    <strong>{error}</strong>
    <button type="button" className="button secondary" onClick={() => setAttempt(n => n + 1)}>Retry preview</button>
  </div>
  if (!url) return <div role="status"><div className="spinner small"/><strong>Loading preview...</strong></div>
  return <img src={url} alt="Receipt preview" onError={() => setError('Could not display the receipt image.')}/>
}
