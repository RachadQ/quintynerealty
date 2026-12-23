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
        for (const suffix of pdf ? [''] : ['', '?thumbnail=true']) {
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
  return <ReceiptViewer key={url} url={url} pdf={pdf} inline/>
}

export function ReceiptViewer({ url, pdf, inline = false }) {
  const dialog = useRef(null)
  const pane = useRef(null)
  const [magnification, setMagnification] = useState(1)
  const [sheet, setSheet] = useState(1)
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
  const renderPage = (number, width, trim = false) => pdf
    ? <PdfPage documentPdf={documentPdf} number={number} width={width} trim={trim} onFailure={setFailed}/>
    : <img src={url} alt="Receipt preview" onError={() => setFailed(true)}/>
  const enlarge = () => {
    setPage(sheet)
    setOpen(true)
    dialog.current.showModal()
  }
  const resize = next => {
    const view = pane.current
    const ratio = next / magnification
    const left = (view.scrollLeft + view.clientWidth / 2) * ratio - view.clientWidth / 2
    const top = view.scrollTop * ratio
    setMagnification(next)
    requestAnimationFrame(() => view.scrollTo(left, top))
  }
  return <>
    {inline ? <div className="invoice-pane">
      <div className="reader-tools">
        <button type="button" aria-label="Zoom out" disabled={magnification <= 1} onClick={() => resize(magnification - .25)}>-</button>
        <button type="button" title="Fit width" aria-label="Fit width" onClick={() => resize(1)}>{magnification * 100}%</button>
        <button type="button" aria-label="Zoom in" disabled={magnification >= 3} onClick={() => resize(magnification + .25)}>+</button>
        <button type="button" onClick={enlarge}>Enlarge</button>
      </div>
      <div ref={pane} key={sheet} className="reader-scroll" tabIndex={0} aria-label="Scroll document">
        <div style={{ width: `${magnification * 100}%` }}>
          {renderPage(sheet, 2400, true)}
        </div>
      </div>
      {documentPdf?.numPages > 1 && <div className="reader-tools">
        <button type="button" disabled={sheet === 1} onClick={() => setSheet(sheet - 1)}>Previous</button>
        <output>{sheet} / {documentPdf.numPages}</output>
        <button type="button" disabled={sheet === documentPdf.numPages} onClick={() => setSheet(sheet + 1)}>Next</button>
      </div>}
    </div> : <button className="receipt-enlarge" type="button" onClick={enlarge}>
      {renderPage(1, 640)}
      <span>Enlarge preview</span>
    </button>}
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

// Ignore only outer white margins in the inline view. Keep the original page in the dialog.
function trimPage(canvas) {
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')
  const image = ctx.getImageData(0, 0, width, height)
  const pixels = image.data
  let left = width, right = -1, top = height, bottom = -1
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (pixels[i] >= 250 && pixels[i + 1] >= 250 && pixels[i + 2] >= 250) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  if (right < left) return
  // Limit the crop so short lines or logos never fill the whole panel.
  const pad = Math.round(width * .02)
  const x = Math.max(0, Math.min(left - pad, Math.floor(width * .15)))
  const y = Math.max(0, Math.min(top - pad, Math.floor(height * .15)))
  const w = Math.min(width, Math.max(right + pad + 1, Math.ceil(width * .85))) - x
  const h = Math.min(height, bottom + pad + 1) - y
  if (w === width && h === height) return
  canvas.width = w
  canvas.height = h
  ctx.putImageData(image, -x, -y)
}

function PdfPage({ documentPdf, number, width, trim, onFailure }) {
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
      if (!cancelled && trim) trimPage(target)
    }
    draw().catch(() => { if (!cancelled) onFailure(true) })
    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [documentPdf, number, width, trim, onFailure])
  return <canvas ref={canvas} aria-label={`PDF page ${number}`}/>
}
