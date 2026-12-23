import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from './api'

export default function ReceiptImage({ file, jobId, pdf = false }) {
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
        for (const suffix of pdf ? [''] : ['?thumbnail=true', '']) {
          sources.push(() => api(path + suffix, { responseType: 'blob', signal, cache: 'no-store' }))
        }
      }
      let message = 'Could not read this image. Try a JPEG or PNG copy.'
      for (const source of sources) {
        try {
          const blob = await source()
          if (signal.aborted) return
          currentUrl = URL.createObjectURL(blob)
          if (pdf) {
            setUrl(currentUrl)
            return
          }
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
            message = 'Preview unavailable. Select the receipt again.'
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
  }, [file, jobId, attempt, pdf])

  if (error) return <div role="alert" className="receipt-image-error">
    <strong>{error}</strong>
    <button type="button" className="button secondary" onClick={() => setAttempt(n => n + 1)}>Retry preview</button>
  </div>
  if (!url) return <div role="status"><div className="spinner small"/><strong>Loading preview...</strong></div>
  return <ReceiptViewer key={url} url={url} pdf={pdf} previewWidth={1440}/>
}

export function ReceiptViewer({ url, pdf, previewWidth = 640 }) {
  const dialog = useRef(null)
  const [documentPdf, setDocumentPdf] = useState(null)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!pdf) return
    let cancelled = false
    let task
    async function load() {
      const { getDocument, GlobalWorkerOptions, workerSrc } = await import('./pdfReader')
      if (cancelled) return
      GlobalWorkerOptions.workerSrc = workerSrc
      task = getDocument({ url, isEvalSupported: false })
      const result = await task.promise
      if (!cancelled) setDocumentPdf(result)
    }
    load().catch(() => { if (!cancelled) setFailed(true) })
    return () => {
      cancelled = true
      task?.destroy()
    }
  }, [url, pdf])

  if (failed) return <div role="alert">Preview unavailable. <a className="button secondary" href={url} target="_blank" rel="noreferrer">Open original</a></div>
  if (pdf && !documentPdf) return <div role="status">Loading PDF…</div>
  const renderPage = (number, width) => pdf
    ? <PdfPage documentPdf={documentPdf} number={number} width={width} onFailure={setFailed}/>
    : <img src={url} alt="Receipt preview" onError={() => setFailed(true)}/>
  return <>
    <button className="receipt-enlarge" type="button" onClick={() => {
      setOpen(true)
      dialog.current.showModal()
    }}>
      {renderPage(1, previewWidth)}
      <span>Enlarge preview</span>
    </button>
    {createPortal(<dialog className="receipt-reader" ref={dialog} aria-label="Receipt viewer"
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
          event.currentTarget.close()
        }
      }}
      onClose={() => { setOpen(false); setPage(1); setZoom(1) }}>
      <div className="reader-tools">
        <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - .5)}>−</button>
        <output>{zoom * 100}%</output>
        <button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + .5)}>+</button>
        <button type="button" onClick={() => dialog.current.close()}>Close</button>
      </div>
      {open && <div className="reader-scroll" key={page}>
        <div style={{ width: `${zoom * 100}%` }}>{renderPage(page, 2200)}</div>
      </div>}
      {documentPdf?.numPages > 1 && <div className="reader-tools">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <output>{page} / {documentPdf.numPages}</output>
        <button type="button" disabled={page === documentPdf.numPages} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </dialog>, document.body)}
  </>
}

function PdfPage({ documentPdf, number, width, onFailure }) {
  const canvas = useRef(null)
  useEffect(() => {
    let cancelled = false
    let render
    async function draw() {
      const page = await documentPdf.getPage(number)
      if (cancelled) return
      const size = page.getViewport({ scale: 1 })
      const scale = Math.min(width / size.width, 3600 / size.height)
      const viewport = page.getViewport({ scale })
      const target = canvas.current
      target.width = Math.ceil(viewport.width)
      target.height = Math.ceil(viewport.height)
      render = page.render({ canvas: target, viewport })
      await render.promise
    }
    draw().catch(() => { if (!cancelled) onFailure(true) })
    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [documentPdf, number, width, onFailure])
  return <canvas ref={canvas} aria-label={`PDF page ${number}`}/>
}
