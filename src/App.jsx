import VendorField, { VendorHistory } from './VendorField'
import ReportEntries from './ReportEntries'
import ReceiptItems, { receiptCurrencies } from './ReceiptItems'
import { reviewReceipt, totals, itemPayload } from './receiptMath'
import { CadConfirmation } from './CadCharge'
import ReceiptsView from './ReceiptsView.jsx'
import { BusinessTypes, BusinessTypeField, useBusinessTypes } from './BusinessTypes'
import { validateSession } from './session.js'
import { useLiveQuery } from './liveUpdates'
import { releaseView, useRelease } from './useRelease'
import { useCallback, useId, useEffect, useMemo, useRef, useState } from 'react'
import { api, queueReceiptPreview } from './api.js'
import VendingMachines from './VendingMachines.jsx'
import { useRoomUploads } from './roomUploadQueue'
import { RoomUploadStatus } from './RoomUploads.jsx'
import InventoryRequests from './InventoryRequests.jsx'
import { ThumbnailCache } from './roomPhoto'
import Cleaning from './Cleaning.jsx'
import GasVehicles from './GasVehicles.jsx'
import ReceiptImage from './ReceiptImage.jsx'
import { mergePreviews, useReceiptActivity, useReceiptProgress } from './ReceiptProgress.jsx'
import companyLogo from './assets/quintyne-realty-logo.svg'

const NAV = [
  ['receipts', 'Receipts', 'R'],
  ['gas', 'Gas & vehicles', 'G'],
  ['vending', 'Vending machines', 'V'],
  ['airbnb', 'Airbnb', 'A'],
  ['overview', 'Overview', '⌂'],
  ['reports', 'Financial reports', '↗'],
  ['users', 'Users', '♙'],
  ['roles', 'Roles & permissions', '◇'],
  ['audit', 'Audit log', '≡'],
]


const airbnbPages = [['cleaning', 'Cleaning'], ['inventory', 'Inventory requests']]
const ALL_PERMISSIONS = ['CONFIG_USERS_READ', 'CONFIG_ROLES_READ', 'AUDIT_LOG_READ', 'RECEIPTS_READ', 'CLEANING_SUBMIT', 'CLEANING_REVIEW']
const hasCleaning = session => canFrom(session, 'CLEANING_SUBMIT') || canFrom(session, 'CLEANING_REVIEW')
const viewPermissions = { reports: 'RECEIPTS_READ_ALL', users: 'CONFIG_USERS_READ', roles: 'CONFIG_ROLES_READ', audit: 'AUDIT_LOG_READ' }

const initials = (name = '') => name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'U'
const fmtDate = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—'

let googleIdentityScript
let googleIdentityClientId = ''
let googleIdentityCallback

function loadGoogleIdentityScript() {
  if (window.google?.accounts?.id) return Promise.resolve()
  if (!googleIdentityScript) {
    googleIdentityScript = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.defer = true
      script.onload = resolve
      script.onerror = () => reject(new Error('Google sign-in could not be loaded.'))
      document.head.appendChild(script)
    })
  }
  return googleIdentityScript
}

function initializeGoogleIdentity(clientId, callback) {
  googleIdentityCallback = callback
  if (googleIdentityClientId === clientId) return
  window.google.accounts.id.initialize({
    client_id: clientId,
    auto_select: false,
    callback: (response) => googleIdentityCallback?.(response),
  })
  googleIdentityClientId = clientId
}

function Login({ onSignedIn, error }) {
  const buttonRef = useRef(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    const setup = async () => {
      try {
        const { client_id: clientId } = await api('/auth/google/config')
        if (!active) return
        if (!clientId) {
          setMessage('Google sign-in is not configured for this deployment.')
          return
        }
        await loadGoogleIdentityScript()
        if (!active || !buttonRef.current) return
        initializeGoogleIdentity(clientId, async ({ credential }) => {
          if (!credential) {
            setMessage('Google did not return a sign-in credential.')
            return
          }
          setBusy(true)
          setMessage('')
          try {
            const signedIn = await api('/auth/google', { method: 'POST', body: JSON.stringify({ credential }) })
            await onSignedIn(signedIn)
          } catch (error) {
            setMessage(error.message)
          } finally {
            setBusy(false)
          }
        })
        window.google.accounts.id.renderButton(buttonRef.current, {
          theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular',
          width: Math.floor(buttonRef.current.clientWidth),
        })
      } catch (error) {
        if (active) setMessage(error.message)
      }
    }
    setup()
    return () => { active = false }
  }, [onSignedIn])

  return <main className="login-shell">
    <section className="login-card">
      <img className="brand-logo" src={companyLogo} alt="Quintyne Realty inc"/>
      <p className="eyebrow">Quintyne Realty inc</p>
      <h1>Welcome back</h1>
      <p className="muted">Sign in with a Google account enabled by your administrator.</p>
      {error && <p className="login-notice error" role="alert">{error}</p>}
      {error && <button className="button secondary" onClick={onSignedIn}>Retry connection</button>}
      <div className="google-login-button" ref={buttonRef} aria-busy={busy} />
      {busy && <p className="login-notice" role="status">Signing in…</p>}
      {message && <p className="login-notice error" role="alert">{message}</p>}
      <p className="login-foot">Protected access</p>
    </section>
  </main>
}

function Modal({ title, children, onClose, wide = false }) {
  return <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <section className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <header><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close">×</button></header>
      {children}
    </section>
  </div>
}

function UserForm({ roles, user, onSave, onClose }) {
  const [form, setForm] = useState({ full_name: user?.full_name || '', email: user?.email || '', is_active: user?.is_active ?? true, is_super_admin: user?.is_super_admin || false, role_ids: user?.role_ids || [] })
  const [busy, setBusy] = useState(false)
  const submit = async (e) => { e.preventDefault(); setBusy(true); try { await onSave(form) } finally { setBusy(false) } }
  return <form onSubmit={submit} className="form">
    <label>Full name<input name="full_name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></label>
    {!user && <label>Email address<input name="email" required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@example.com" /></label>}
    <label>Roles<select name="role_ids" multiple value={form.role_ids} onChange={(e) => setForm({ ...form, role_ids: [...e.target.selectedOptions].map(o => o.value) })}>{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select><small>Hold Ctrl or Cmd to select more than one.</small></label>
    <label className="check"><input name="is_active" type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active account</label>
    <label className="check"><input name="is_super_admin" type="checkbox" checked={form.is_super_admin} onChange={(e) => setForm({ ...form, is_super_admin: e.target.checked })} /> Super administrator</label>
    <footer><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button" disabled={busy}>{busy ? 'Saving…' : 'Save user'}</button></footer>
  </form>
}

function RoleForm({ role, onSave, onClose }) {
  const [form, setForm] = useState({ code: role?.code || '', name: role?.name || '', permissions: role?.permissions?.filter(p => ALL_PERMISSIONS.includes(p)) || [], is_active: role?.is_active ?? true })
  const toggle = (p) => setForm({ ...form, permissions: form.permissions.includes(p) ? form.permissions.filter(x => x !== p) : [...form.permissions, p] })
  return <form className="form role-editor" onSubmit={(e) => { e.preventDefault(); onSave(form) }}>
    <label>Role name<input name="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
    {!role && <label>Role code<input name="code" required pattern="[A-Z][A-Z0-9_]{1,63}" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} placeholder="TEAM_MANAGER" /></label>}
    <fieldset><legend>Permissions</legend>
      {form.code === 'EMPLOYEE' && <p>Employees can add records and see only their own receipts. Financial reports and the audit log are unavailable.</p>}
      <p>Only super administrators can edit or delete saved records.</p><div className="permission-grid">{ALL_PERMISSIONS.filter(p => form.code !== 'EMPLOYEE' || p !== 'AUDIT_LOG_READ').map(p => <label className="check" key={p}><input name={`permissions[${p}]`} type="checkbox" checked={form.permissions.includes(p)} onChange={() => toggle(p)} /> {p === 'CLEANING_SUBMIT' ? 'Submit Airbnb checklists and inventory requests' : p === 'CLEANING_REVIEW' ? 'Review all Airbnb cleanings and inventory requests' : p === 'RECEIPTS_READ' ? (form.code === 'EMPLOYEE' ? 'Own receipts, vehicles and vending' : 'Receipts, reports, vehicles and vending') : p.replaceAll('_', ' ').toLowerCase()}</label>)}</div></fieldset>
    {role && <label className="check"><input name="is_active" type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active role</label>}
    <footer><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button">Save role</button></footer>
  </form>
}

const CATEGORIES = [
  ['gas', 'Gas'], ['client_meals', 'Restaurant / client expenses'], ['maintenance', 'Maintenance'],
  ['job_expense', 'Business expenses'], ['other', 'Other'],
]

export function DropZone({
  onFilesSelected,
  multiple = true,
  accept = "image/*,application/pdf,.heic,.heif,.jpg,.jpeg,.png,.webp",
  title = "Drop files here or tap to browse",
  subtitle = "Supports images, camera photos & PDF",
  compact = false,
  allowCamera = true,
  currentFileName = "",
  icon = "⬆️",
}) {
  const uploadId = useId()
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef(null)
  const cameraInputRef = useRef(null)

  const handleDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesSelected(e.dataTransfer.files)
    }
  }

  const handleDragOver = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!dragging) setDragging(true)
  }

  const handleDragLeave = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(false)
  }

  return (
    <div
      className={`app-dropzone ${compact ? 'app-dropzone-compact' : ''} ${dragging ? 'dragging' : ''}`}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => fileInputRef.current?.click()}
    >
      <input id={`${uploadId}-files`}
        ref={fileInputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFilesSelected(e.target.files)
            e.target.value = ''
          }
        }}
      />
      {allowCamera && (
        <input id={`${uploadId}-camera`}
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onFilesSelected(e.target.files)
              e.target.value = ''
            }
          }}
        />
      )}

      {currentFileName ? (
        <div className="app-dropzone-file-selected" onClick={(e) => e.stopPropagation()}>
          <span className="app-dropzone-icon" style={{ width: '36px', height: '36px', fontSize: '18px' }}>📄</span>
          <div className="app-dropzone-file-info">
            <strong>{currentFileName}</strong>
            <small>File selected · Tap Replace to change</small>
          </div>
          <button
            type="button"
            className="button secondary"
            style={{ padding: '6px 12px', fontSize: '11px', minHeight: '32px' }}
            onClick={(e) => {
              e.stopPropagation()
              fileInputRef.current?.click()
            }}
          >
            Replace
          </button>
        </div>
      ) : (
        <>
          <div className="app-dropzone-icon">
            <span>{icon}</span>
          </div>
          <div>
            <strong>{title}</strong>
            <small>{subtitle}</small>
          </div>
          {allowCamera && (
            <div className="app-dropzone-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="app-dropzone-chip"
                onClick={() => cameraInputRef.current?.click()}
              >
                📷 Take photo
              </button>
              <button
                type="button"
                className="app-dropzone-chip"
                onClick={() => fileInputRef.current?.click()}
              >
                🖼️ Choose files
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function UploadForm({ type, onSave, onClose, onJobQueued, onBatch, backgroundJob, vehicles = [] }) {
  const [addingType, setAddingType] = useState(false)
  const restored = backgroundJob?.preview || {}
  const [form, setForm] = useState({
    document_type: type,
    transaction_type: restored.suggested_transaction_type || 'expense',
    category: '',
    incurred_at: restored.suggested_date || new Date().toISOString().slice(0, 10),
    amount: restored.suggested_amount ?? '',
    hst_amount: restored.suggested_hst_amount ?? '',
    hst_reviewed: true,
    vendor: restored.suggested_vendor || '',
    currency: restored.suggested_currency || 'CAD',
    purchase_kind: restored.purchase_kind || 'receipt',
    invoice_number: restored.invoice_number || '',
    business_activity: '',
    memo: '',
    vehicle_id: vehicles.find(vehicle => vehicle.is_default)?.id || '',
    fuel_litres: restored.suggested_fuel_litres || restored.suggested_litres || '',
    ocr_text_override: restored.ocr_text || '',
  })
  const [file, setFile] = useState(backgroundJob?.file || null)
  const [busy, setBusy] = useState(false)
  const [previewing, setPreviewing] = useState(['queued', 'processing'].includes(backgroundJob?.status))
  const [batchErrors, setBatchErrors] = useState([])
  const [ocrMessage, setOcrMessage] = useState(backgroundJob?.retry_error || (backgroundJob?.status === 'completed' ? 'OCR is ready. Review the fields before confirming.' : backgroundJob?.error || ''))
  const [ocrFailed, setOcrFailed] = useState(Boolean(backgroundJob?.retry_error || backgroundJob?.status === 'failed'))
  const [previewReady, setPreviewReady] = useState(!backgroundJob || ['completed', 'failed'].includes(backgroundJob.status))
  const [detectedFields, setDetectedFields] = useState({})
  const [scan, setScan] = useState(restored)
  const [previewId, setPreviewId] = useState(backgroundJob?.job_id)
  const [selection, setSelection] = useState(() => backgroundJob?.review_draft || reviewReceipt(restored))
  const review = { ...selection, receiptTotal: form.amount, scannedItems: scan.line_items, hstCheck: scan.hst_check }
  const business = totals(review)
  const itemized = review.items.length > 0
  const foreign = form.currency !== 'CAD'
  const [confirmingCad, setConfirmingCad] = useState(false)
  const changeCurrency = currency => {
    setConfirmingCad(false)
    setForm(current => ({ ...current, currency }))
  }
  const invalidReview = itemized && Number(business.subtotal) < 0
  const previewRequest = useRef(0)

  useEffect(() => () => { previewRequest.current += 1 }, [])
  const selectFiles = async (selectedList) => {
    if (!selectedList || selectedList.length === 0) return
    const filesArray = Array.from(selectedList)
    if (!hasUpload && (form.amount !== '' || form.hst_amount !== '' || itemized || form.vendor || form.memo || form.invoice_number || form.category || form.business_activity)
      && !confirm('Scanning a file will replace the details you entered. Continue?')) return
    const primaryFile = filesArray[0]
    const remainingFiles = filesArray.slice(1)

    const requestId = ++previewRequest.current
    setBatchErrors([])
    if (remainingFiles.length) {
      onBatch(remainingFiles, 19).then(errors => {
        if (requestId === previewRequest.current) setBatchErrors(errors)
      })
    }
    setPreviewId(undefined)
    setScan({})
    setSelection(reviewReceipt({}))
    setConfirmingCad(false)
    setForm(current => ({ ...current, business_activity: '', memo: '', amount: '', hst_amount: '', currency: 'CAD', purchase_kind: 'receipt',
      invoice_number: '', ocr_text_override: '', vendor: '', fuel_litres: '',
      category: '', transaction_type: 'expense',
      incurred_at: new Date().toISOString().slice(0, 10) }))
    setFile(primaryFile)
    setDetectedFields({})
    setPreviewing(true)
    setPreviewReady(false)
    setOcrMessage(remainingFiles.length ? 'Reading the first file. Check Pending Reviews for the others.' : 'Reading receipt and extracting details…')

    return runPreview(requestId, primaryFile)
  }

  const retryPreview = () => {
    if (busy || previewing || (!previewId && !file)) return
    if ((form.ocr_text_override || form.vendor || form.amount !== '' || itemized) &&
        !confirm('Re-extract this receipt? A successful scan replaces extracted fields and item edits. Your business type, category and memo will stay.')) return
    setConfirmingCad(false)
    setPreviewing(true)
    setPreviewReady(false)
    setOcrMessage(previewId ? 'Re-extracting receipt...' : 'Retrying upload...')
    return runPreview(++previewRequest.current, file, true)
  }

  const runPreview = async (requestId, primaryFile, retry = false) => {
    setOcrFailed(false)
    try {
      const queued = retry && previewId
        ? await api(`/receipts/preview/${previewId}/re-extract`, { method: 'POST' })
        : await queueReceiptPreview(primaryFile)
      onJobQueued?.({ ...queued, documentType: type, file: primaryFile, filename: queued.filename || primaryFile?.name })
      if (requestId !== previewRequest.current) return
      setPreviewId(queued.job_id)
      let job = queued
      let attempts = 0
      while (requestId === previewRequest.current && ['queued', 'processing'].includes(job.status) && attempts < 300) {
        attempts += 1
        setOcrMessage(job.status === 'processing' ? `Reading ${'receipt'} in the background…` : 'Processing OCR…')
        await new Promise(resolve => setTimeout(resolve, 800))
        if (requestId !== previewRequest.current) return
        job = await api(`/receipts/preview/${queued.job_id}`, { cache: 'no-store' })
      }
      if (requestId !== previewRequest.current) return
      if (['queued', 'processing'].includes(job.status)) throw new Error('OCR preview timed out.')
      if (job.retry_error) throw new Error(job.retry_error)
      if (job.status === 'failed') throw new Error(job.error || 'OCR preview failed')
      const result = job.preview || {}
      setScan(result)
      setSelection(reviewReceipt(result))
      const extractedLitres = result.suggested_fuel_litres || result.suggested_litres || ''

      setDetectedFields({
        vendor: result.suggested_vendor,
        amount: result.suggested_amount,
        hst_amount: result.suggested_hst_amount,
        fuel_litres: extractedLitres,
      })

      setForm(current => ({
        ...current,
        ocr_text_override: result.ocr_text || '',
        vendor: (!retry && current.vendor) || result.suggested_vendor || '',
        amount: result.suggested_amount ?? '',
        hst_amount: !retry && current.hst_amount !== '' ? current.hst_amount : (result.suggested_hst_amount ?? ''),
        incurred_at: result.suggested_date || current.incurred_at,
        currency: result.suggested_currency || 'CAD',
        purchase_kind: result.purchase_kind || 'receipt',
        invoice_number: result.invoice_number || '',
        fuel_litres: (!retry && current.fuel_litres) || extractedLitres,
        transaction_type: result.suggested_transaction_type || current.transaction_type,
      }))
      setPreviewReady(true)
      const successMsg = extractedLitres
        ? `OCR extracted successfully (${extractedLitres} L detected). Review fields below.`
        : (result.ocr_text ? 'OCR extracted successfully. Review fields below.' : 'OCR finished with no detected text. You can enter details manually.')
      setOcrMessage(result.message || successMsg)
    } catch (error) {
      if (requestId === previewRequest.current) {
        setPreviewReady(true)
        setOcrFailed(true)
        setOcrMessage(retry ? error.message : `${error.message} You can enter details manually.`)
      }
    } finally {
      if (requestId === previewRequest.current) setPreviewing(false)
    }
  }

  const submit = event => {
    event.preventDefault()
    if (addingType || busy || previewing || !previewReady || invalidReview || !form.business_activity || !form.category) return
    if (foreign) setConfirmingCad(true)
    else saveReview()
  }

  const saveReview = async converted => {
    if (busy || !form.business_activity || !form.category || (foreign && !converted)) return
    setBusy(true)
    const data = new FormData()
    Object.entries(form).forEach(([key, value]) => (value !== '' || key === 'ocr_text_override') && data.append(key, value))
    if (form.document_type !== 'receipt' || form.category !== 'gas') {
      data.delete('vehicle_id')
      data.delete('fuel_litres')
    }
    if (foreign) {
      data.set('source_total', form.amount)
      data.set('source_currency', form.currency)
      data.set('currency', 'CAD')
    }
    if (form.amount !== '') data.set('receipt_total', form.amount)
    const reviewed = foreign ? converted : itemized
      ? { ...itemPayload(review), amount: business.total, hst_amount: business.tax } : {}
    for (const [key, value] of Object.entries(reviewed)) {
      if (value != null) data.set(key, key === 'line_items' ? JSON.stringify(value) : value)
    }
    if (!hasUpload) data.set('manual_entry', 'true')
    if (file && !previewId) data.append('file', file)
    try {
      await onSave(data, previewId)
    } finally {
      setConfirmingCad(false)
      setBusy(false)
    }
  }

  const hasUpload = Boolean(file || backgroundJob)
  const uploadMime = file?.type || backgroundJob?.mime_type || ''
  const uploadName = file?.name || backgroundJob?.filename

  return <form className="form receipt-entry-form" onSubmit={submit}>
    {hasUpload && <div className="receipt-preview" role="region" aria-label="Document preview">
      <ReceiptImage file={file} jobId={previewId} pdf={uploadMime === 'application/pdf' || /\.pdf$/i.test(uploadName)}/>
    </div>}
    <div className="receipt-review-fields">
    <DropZone
      multiple
      currentFileName={uploadName}
      title={hasUpload ? 'Drop receipt images or PDFs here' : 'Attach a receipt or invoice (optional)'}
      subtitle={'Choose photos or PDFs for automatic scanning, or enter the details below.'}
      icon={'🧾'}
      allowCamera={true}
      onFilesSelected={selectFiles}
    />

    {batchErrors.length > 0 && <div className="receipt-image-error" role="alert">
      Could not queue these files. Select them again to retry.
      <ul>{batchErrors.map((message, i) => <li key={i}>{message}</li>)}</ul>
    </div>}
    {hasUpload && <div className="ocr-actions">
      <div role={ocrFailed ? 'alert' : 'status'} className={`ocr-state ${previewing ? 'working' : ''}`}>
        <i/>{ocrMessage || 'Review the extracted details.'}
      </div>
      <button type="button" className="button secondary" disabled={busy || previewing || (!previewId && !file)}
        onClick={retryPreview}>{previewing ? 'Reading...' : previewId ? 'Re-extract' : 'Retry upload'}</button>
    </div>}

    {hasUpload && (
      <details className="ocr-details-toggle">
        <summary className="ocr-toggle-summary">
          <span>🔍 Extracted text</span>
          <small className="ocr-toggle-badge">{previewing ? 'Reading…' : form.ocr_text_override ? 'Text captured' : 'Tap to collapse / expand'}</small>
        </summary>
        <section className="ocr-review">
          <div className="ocr-fields">
            <label>
              Extracted text <small>Edit this if OCR read anything incorrectly</small>
              <textarea name="ocr_text_override"
                rows="9"
                value={form.ocr_text_override}
                onChange={e => setForm({ ...form, ocr_text_override: e.target.value })}
                placeholder={'No text detected—type receipt details here'}
              />
            </label>
          </div>
        </section>
      </details>
    )}

    {type === 'receipt' && previewReady && !previewing && <>
      {hasUpload && <small>Detected currency: {scan.suggested_currency || 'Not detected'}</small>}
      {!itemized && <label>Currency
        <select name="currency" value={form.currency} onChange={e => changeCurrency(e.target.value)}>
          {receiptCurrencies.map(code => <option key={code}>{code}</option>)}
        </select>
      </label>}
      {(!hasUpload || !itemized || (foreign && !(Number(scan.suggested_amount) > 0))) && <label>Original total ({form.currency})
        <input name="amount" required={foreign || (!hasUpload && !itemized)} min={foreign ? '0.01' : '0'} step="0.01" type="number" inputMode="decimal"
          value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })}/>
      </label>}
      <ReceiptItems key={previewId} review={review} onChange={setSelection} currency={form.currency}
        original={form.amount} onCurrencyChange={changeCurrency}/>
      {confirmingCad && foreign && <CadConfirmation review={review} original={form.amount}
        currency={form.currency} detectedHst={scan.suggested_hst_amount} busy={busy}
        onCancel={() => setConfirmingCad(false)} onConfirm={saveReview}/>}
      {!foreign && !itemized && <label>HST included (CAD)
        <input name="hst_amount" type="number" min="0" max={form.amount || undefined} step="0.01"
          value={form.hst_amount} onChange={e => setForm({ ...form, hst_amount: e.target.value })} placeholder="Not recorded"/>
      </label>}
    </>}

    <BusinessTypeField value={form.business_activity} disabled={busy} adding={addingType} setAdding={setAddingType}
      onChange={value => setForm(current => ({ ...current, business_activity: value }))}/>

    <div className="form-row">
      <label>Date<input name="incurred_at" required type="date" value={form.incurred_at} onChange={e => setForm({ ...form, incurred_at: e.target.value })}/></label>
      <label>Category (required)
        <select required autoComplete="off" name="category" value={form.category}
          onChange={e => setForm({ ...form, category: e.target.value })}>
          <option value="" disabled>Select a category</option>
          {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>

    {type === 'receipt' && form.category === 'gas' && (
      <div className="form-row">
        <label>Vehicle<select name="vehicle_id" required value={form.vehicle_id} onChange={e => setForm({ ...form, vehicle_id: e.target.value })}><option value="">Select vehicle</option>{vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.name}</option>)}</select></label>
        <label>
          Litres purchased {detectedFields.fuel_litres && <span style={{ color: '#21a977', fontWeight: 'normal', fontSize: '10px' }}>(✨ Auto-detected)</span>}
          <input name="fuel_litres" required type="number" min="0.01" max="10000" step="0.01" placeholder="e.g. 45.20" value={form.fuel_litres} onChange={e => setForm({ ...form, fuel_litres: e.target.value })}/>
          <small>Required to calculate vehicle range</small>
        </label>
      </div>
    )}

    {type === 'receipt' && (
      <>
        <div className="form-row">
          <label>Record as<select name="transaction_type" value={form.transaction_type} onChange={e => setForm({ ...form, transaction_type: e.target.value })}><option value="expense">Expense</option><option value="income">Income</option></select></label>
          <label>Purchase type
            <select value={form.purchase_kind} onChange={e => setForm({ ...form, purchase_kind: e.target.value })}>
              <option value="unknown">Unknown</option><option value="receipt">Receipt</option><option value="invoice">Invoice</option>
            </select>
          </label>
        </div>
        {form.purchase_kind === 'invoice' && <label>Invoice number
          <input maxLength={80} value={form.invoice_number} onChange={e => setForm({ ...form, invoice_number: e.target.value })}/>
        </label>}
        <VendorField value={form.vendor} detected={Boolean(detectedFields.vendor && form.vendor === detectedFields.vendor)}
          onChange={vendor => setForm(current => ({ ...current, vendor }))}/>
        <label>Memo (optional)
          <textarea className="receipt-memo" name="memo" rows={3} maxLength={1000}
            placeholder="Add a note about this entry" value={form.memo}
            onChange={e => setForm({ ...form, memo: e.target.value })}/>
        </label>
      </>
    )}





    <footer>
      <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
      <button className="button" disabled={addingType || busy || previewing || !previewReady || invalidReview}>
        {busy ? 'Saving…' : previewing ? 'Reading…' : foreign ? 'Continue to confirmation' : hasUpload ? 'Confirm & upload receipt' : 'Save manual entry'}
      </button>
    </footer>
    </div>
  </form>
}


export default function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState('receipts')
  const [users, setUsers] = useState([])
  const [vehicles, setVehicles] = useState([])
  const [roles, setRoles] = useState([])
  const [logs, setLogs] = useState([])
  const [receipts, setReceipts] = useState([])
  const [receiptJobs, setReceiptJobs] = useState([])
  const [summary, setSummary] = useState(null)
  const [reportRevision, setReportRevision] = useState(0)
  const [reportError, setReportError] = useState('')
  const [openMenu, setOpenMenu] = useState(null)
  const [entries, setEntries] = useState(false)
  const [reportYear, setReportYear] = useState('all')
  const [reportActivity, setReportActivity] = useState('')
  const [modal, setModal] = useState(null)
  const [notice, setNotice] = useState(null)
  const [query, setQuery] = useState('')
  const [mobileMenu, setMobileMenu] = useState(false)
  const status = new URLSearchParams(location.search).get('status')

  const can = useCallback((permission) => canFrom(session, permission), [session])
  const thumbnails = useMemo(() => new Map(), [
    session?.user?.id, session?.user?.is_super_admin, can('CLEANING_SUBMIT'), can('CLEANING_REVIEW')
  ])
  const roomUploads = useRoomUploads(session?.user?.is_super_admin ? session.user.id : null)
  useRelease(session?.user?.id, view, loading || !!modal || !!roomUploads.jobs.length ||
    receiptJobs.some(job => job.file || !['completed', 'failed'].includes(job.status)))
  const live = !!session && !modal && !loading
  useLiveQuery('/configuration/users', setUsers, live && can('CONFIG_USERS_READ') && ['users', 'overview'].includes(view))
  useLiveQuery('/configuration/roles', setRoles, live && can('CONFIG_ROLES_READ') && ['roles', 'users', 'overview'].includes(view))
  useLiveQuery('/audit-logs?limit=100', setLogs, live && can('AUDIT_LOG_READ') && ['audit', 'overview'].includes(view))
  useLiveQuery('/vehicles', rows => setVehicles(old => JSON.stringify(old) === JSON.stringify(rows) ? old : rows),
    live && can('RECEIPTS_READ') && ['gas', 'receipts'].includes(view))
  const summaryPath = `/receipts/reports/summary?year=${reportYear}${reportActivity ? `&business_activity=${encodeURIComponent(reportActivity)}` : ''}`
  useLiveQuery(summaryPath, result => { setSummary(result); setReportError('') },
    live && view === 'reports' && can('RECEIPTS_READ_ALL'))
  useReceiptProgress(receiptJobs, setReceiptJobs)
  useReceiptActivity(session, can('RECEIPTS_READ'), can('RECEIPTS_CREATE'), receiptJobs, setReceiptJobs, receipts, setReceipts)
  const load = useCallback(async (silent = false, afterGoogleLogin = false) => {
    if (silent !== true) { setLoading(true); setNotice(null) }
    try {
      const bootstrap = validateSession(await api('/auth/bootstrap'))
      setSession(bootstrap)
      const previous = releaseView(bootstrap.user.id)
      if (airbnbPages.some(([id]) => id === previous) ? hasCleaning(bootstrap)
        : NAV.some(([id]) => id === previous) && (previous === 'overview' || canFrom(bootstrap, viewPermissions[previous] || 'RECEIPTS_READ'))) {
        setView(previous)
      }
      if (afterGoogleLogin || !canFrom(bootstrap, 'RECEIPTS_READ_ALL')) {
        setSummary(null)
        setOpenMenu(null)
        setView(current => !canFrom(bootstrap, 'RECEIPTS_READ') && hasCleaning(bootstrap) && (afterGoogleLogin || current === 'receipts' || current === 'reports')
          ? 'cleaning' : afterGoogleLogin || current === 'reports' ? 'receipts' : current)
      }
      if (afterGoogleLogin) {
        setReceipts([]); setVehicles([]); setReceiptJobs([]); setLogs([])
        setModal(null)
      }
      if (!canFrom(bootstrap, 'RECEIPTS_CREATE')) {
        setReceiptJobs([])
        setModal(null)
      }
      setLoading(false)
      // Fast initial load: only fetch essential active workspace data
      const primaryRequests = [
        canFrom(bootstrap, 'RECEIPTS_READ') ? api('/receipts') : [],
        canFrom(bootstrap, 'RECEIPTS_READ') ? api('/vehicles') : [],
      ]
      const results = await Promise.allSettled(primaryRequests)
      const value = (index, fallback) => results[index].status === 'fulfilled' ? results[index].value : fallback
      setReceipts(value(0, [])); setVehicles(value(1, []))
      let dataUnavailable = results.some(result => result.status === 'rejected')
      if (canFrom(bootstrap, 'RECEIPTS_CREATE')) {
        try {
          const savedJobs = await api('/receipts/preview-jobs')
          setReceiptJobs(current => mergePreviews(current, savedJobs))
        } catch {
          dataUnavailable = true
        }
      }
      if (dataUnavailable) {
        setNotice({ type: 'error', text: 'Signed in, but some data could not be loaded. Retry the connection.' })
      }
    } catch (error) {
      if (afterGoogleLogin && error.status === 401) {
        setNotice({ type: 'error', text: 'Google sign-in succeeded, but your browser did not restore the app session. Allow cookies for this site and confirm the backend uses secure SameSite=None cookies.' })
      } else if (error.status !== 401) setNotice({ type: 'error', text: error.message })
      setSession(null)
    } finally { if (silent !== true) setLoading(false) }
  }, [])

  const finishGoogleSignIn = useCallback(async result => {
    if (!result?.user) { await load(); return }
    validateSession(result)
    await load(false, true)
  }, [load])

  // Lazy load tab data on demand to eliminate initial query queuing
  useEffect(() => {
    if (!session) return
    let cancelled = false
    if (view === 'reports' && canFrom(session, 'RECEIPTS_READ_ALL')) {
      setSummary(null)
      setReportError('')
      api(summaryPath)
        .then(result => { if (!cancelled) setSummary(result) })
        .catch(error => { if (!cancelled) setReportError(error.message) })
    }
    if ((view === 'users' || view === 'overview') && canFrom(session, 'CONFIG_USERS_READ')) {
      api('/configuration/users').then(rows => { if (!cancelled) setUsers(rows) }).catch(() => {})
    }
    if ((view === 'roles' || view === 'users' || view === 'overview') && canFrom(session, 'CONFIG_ROLES_READ')) {
      api('/configuration/roles').then(rows => { if (!cancelled) setRoles(rows) }).catch(() => {})
    }
    if ((view === 'audit' || view === 'overview') && canFrom(session, 'AUDIT_LOG_READ')) {
      api('/audit-logs?limit=100').then(rows => { if (!cancelled) setLogs(rows) }).catch(() => {})
    }
    return () => { cancelled = true }
  }, [view, session, summaryPath, reportRevision])

  useEffect(() => { load() }, [load])
  useEffect(() => { if (!session) return; const timer = setInterval(() => api('/auth/heartbeat', { method: 'POST' }).catch(() => setSession(null)), 10 * 60 * 1000); return () => clearInterval(timer) }, [session])
  const filteredUsers = useMemo(() => users.filter(u => `${u.full_name} ${u.email}`.toLowerCase().includes(query.toLowerCase())), [users, query])
  const flash = (text, type = 'success') => { setNotice({ text, type }); setTimeout(() => setNotice(null), 3500) }
  const saveUser = async (form) => { try { if (modal.user) await api(`/configuration/users/${modal.user.id}`, { method: 'PATCH', body: JSON.stringify(form) }); else await api('/configuration/users', { method: 'POST', body: JSON.stringify(form) }); setModal(null); flash('User saved successfully.'); const u = await api('/configuration/users'); setUsers(u) } catch (e) { flash(e.message, 'error') } }
  const saveRole = async (form) => { try { if (modal.role) { const { code, ...body } = form; await api(`/configuration/roles/${modal.role.id}`, { method: 'PATCH', body: JSON.stringify(body) }) } else await api('/configuration/roles', { method: 'POST', body: JSON.stringify(form) }); setModal(null); flash('Role saved successfully.'); const r = await api('/configuration/roles'); setRoles(r) } catch (e) { flash(e.message, 'error') } }
  const queueReceiptJob = job => setReceiptJobs(current => [...current.filter(item => item.job_id !== job.job_id), job])
  const startBackgroundReceipts = async (selectedFiles, limit = 20) => {
    const selected = Array.from(selectedFiles || [])
    const files = selected.slice(0, limit)
    let queuedCount = 0; const failures = []
    let blocked = false
    const hold = (file, message) => {
      failures.push(`${file.name}: ${message}`)
      queueReceiptJob({ job_id: crypto.randomUUID(), file, filename: file.name, status: 'upload_failed', error: message })
    }
    for (let index = 0; index < files.length; index += 3) {
      if (blocked) {
        for (const file of files.slice(index)) hold(file, 'Not sent because an earlier upload was blocked. Retry when ready.')
        break
      }
      await Promise.all(files.slice(index, index + 3).map(async file => {
        try {
          const queued = await queueReceiptPreview(file)
          queueReceiptJob({ ...queued, documentType: 'receipt', file, filename: file.name, mime_type: file.type })
          queuedCount += 1
        } catch (error) {
          if (error.status === 403) {
            blocked = true
            hold(file, error.message)
          } else failures.push(`${file.name}: ${error.message}`)
        }
      }))
    }
    if (queuedCount) flash(`${queuedCount} receipt${queuedCount > 1 ? 's' : ''} uploaded. OCR is running in the background.`)
    for (const file of selected.slice(limit)) failures.push(`${file.name}: Upload up to 20 files at once.`)
    if (failures.length) flash(`${failures.length} receipt${failures.length > 1 ? 's' : ''} could not be queued. ${failures[0]}`, 'error')
    return failures
  }
  const uploadDocument = async (form, previewJobId) => { try { await api(previewJobId ? `/receipts/from-preview/${previewJobId}` : '/receipts', { method: 'POST', body: form }); if (previewJobId) setReceiptJobs(current => current.filter(job => job.job_id !== previewJobId)); setModal(null); flash(form.has('manual_entry') ? 'Manual entry saved.' : 'Upload saved with the reviewed OCR details.'); await load(true) } catch (e) { flash(e.message, 'error') } }
  const removeReceipt = async (item) => { if (!confirm(`Delete ${item.filename || item.vendor || 'this manual entry'}?`)) return; try { await api(`/receipts/${item.id}`, { method: 'DELETE' }); flash('Document deleted.'); await load() } catch (e) { flash(e.message, 'error') } }
  const removeUser = async (user) => { if (!confirm(`Delete ${user.full_name}? This action disables their access.`)) return; try { await api(`/configuration/users/${user.id}`, { method: 'DELETE' }); flash('User deleted.'); await load() } catch (e) { flash(e.message, 'error') } }
  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST' }) }
    finally {
      setReceiptJobs([]); setReceipts([]); setVehicles([])
      setUsers([]); setRoles([]); setLogs([]); setSummary(null)
      setModal(null); setSession(null)
    }
  }

  if (loading) return <div className="loading"><div className="spinner"/><span>Loading Quintyne Realty inc…</span></div>
  if (!session?.user) return <Login onSignedIn={finishGoogleSignIn} error={notice?.type === 'error' ? notice.text : null} />

  const changeView = (next) => { setView(next); setOpenMenu(null); setMobileMenu(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const airbnbPage = airbnbPages.find(([id]) => id === view)
  const title = airbnbPage ? 'Airbnb / ' + airbnbPage[1] : NAV.find(n => n[0] === view)?.[1]
  const sectionMenu = (id, mobile, label, icon) => {
    const menuId = (mobile ? 'mobile-' : '') + id + '-links'
    const expanded = openMenu === id
    const selected = id === 'airbnb' ? !!airbnbPage : view === id
    const pages = id === 'airbnb' ? airbnbPages : [['summary', 'Summary'], ['entries', 'Entries']]
    return <>
      <button className={selected ? 'active report-toggle' : 'report-toggle'}
        aria-expanded={expanded} aria-controls={menuId}
        onClick={() => { setMobileMenu(false); setOpenMenu(expanded ? null : id) }}>
        <span aria-hidden="true">{icon}</span>{mobile ? <small>{label}</small> : label}
      </button>
      <div id={menuId} className="report-links" hidden={!expanded}>
        {pages.map(([page, text]) => {
          const active = id === 'airbnb' ? view === page : selected && entries === (page === 'entries')
          return <button key={page} className={active ? 'active' : ''}
            aria-current={active ? 'page' : undefined}
            onClick={() => {
              if (id === 'reports') setEntries(page === 'entries')
              changeView(id === 'reports' ? id : page)
            }}>{text}</button>
        })}
      </div>
    </>
  }

  const navigation = NAV.filter(([id]) => id === 'airbnb' ? hasCleaning(session) : id === 'overview' || can(viewPermissions[id] || 'RECEIPTS_READ'))
  const primary = navigation.filter(([id]) => ['receipts', 'gas', 'airbnb', 'reports'].includes(id))
  if (primary.length < 4) primary.push(navigation.find(([id]) => id === 'overview'))
  const more = navigation.filter(item => !primary.includes(item))
  const shortcuts = navigation.flatMap(item => item[0] === 'airbnb'
    ? airbnbPages.map(([page, text]) => [page, 'Airbnb / ' + text, 'A']) : [item])
  const activeJobCount = receiptJobs.filter(job => ['queued', 'processing'].includes(job.status)).length
  return <BusinessTypes key={session.user.id} admin={session.user.is_super_admin}><VendorHistory.Provider value={receipts}><div className="shell">
    <aside>
      <div className="brand"><img className="brand-logo small" src={companyLogo} alt="Quintyne Realty inc"/><div><strong>Quintyne Realty inc</strong><span>Administration</span></div></div>
      <nav>{navigation.map(([id, label, icon]) => <div className="nav-group" key={id}>{['airbnb', 'reports'].includes(id) ? sectionMenu(id, false, label, icon) : <button className={view === id ? 'active' : ''} onClick={() => changeView(id)}><span>{icon}</span>{label}</button>}</div>)}</nav>
      <div className="account"><div className="avatar">{initials(session.user.full_name)}</div><div><strong>{session.user.full_name}</strong><span>{session.user.email}</span></div><button onClick={logout} title="Sign out">↪</button></div>
    </aside>
    <header className="mobile-header"><img className="brand-logo small" src={companyLogo} alt="Quintyne Realty inc"/><div><strong>Quintyne Realty inc</strong><span>{title}</span></div><button onClick={logout} aria-label="Sign out">↪</button></header>
    <main className="content">
      <header className="topbar"><div><p className="eyebrow">ADMINISTRATION PORTAL</p><h1>{title}</h1></div><div className={`live ${activeJobCount ? 'processing' : ''}`}><i/> {activeJobCount ? `Processing ${activeJobCount} receipt${activeJobCount > 1 ? 's' : ''}…` : 'Secure session'}</div></header>
      {notice && <div className={`notice ${notice.type}`}>{notice.text}<button onClick={() => setNotice(null)}>×</button></div>}
      <RoomUploadStatus uploads={roomUploads}/>
      {view === 'overview' && <Overview users={users} roles={roles} logs={logs} user={session.user} setView={changeView} navigation={shortcuts} />}
      {view === 'users' && <section><div className="section-head"><div><h2>People with access</h2><p>Manage accounts, roles, and activation status.</p></div>{can('CONFIG_USERS_CREATE') && <button className="button" onClick={() => setModal({ type: 'user' })}>+ Add user</button>}</div><div className="toolbar"><input name="user_search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search users…"/><span>{filteredUsers.length} users</span></div><div className="table-wrap"><table><thead><tr><th>User</th><th>Roles</th><th>Status</th><th>Last activity</th><th/></tr></thead><tbody>{filteredUsers.map(u => <tr key={u.id}><td><div className="person"><div className="avatar soft">{initials(u.full_name)}</div><div><strong>{u.full_name}</strong><span>{u.email}</span></div></div></td><td>{u.is_super_admin ? <span className="tag purple">Super admin</span> : u.role_ids?.length ? <span className="tag">{u.role_ids.length} role{u.role_ids.length > 1 ? 's' : ''}</span> : <span className="dim">No role</span>}</td><td><span className={`status ${u.is_active ? 'on' : 'off'}`}>{u.is_active ? 'Active' : 'Inactive'}</span></td><td>{fmtDate(u.last_activity_at)}</td><td className="actions">{can('CONFIG_USERS_UPDATE') && <button onClick={() => setModal({ type: 'user', user: u })}>Edit</button>}{can('CONFIG_USERS_DELETE') && u.id !== session.user.id && <button className="danger-link" onClick={() => removeUser(u)}>Delete</button>}</td></tr>)}</tbody></table>{!filteredUsers.length && <Empty text="No users match your search."/>}</div></section>}
      {view === 'roles' && <section><div className="section-head"><div><h2>Roles & permissions</h2><p>Employees can add records and view their own receipts. They cannot access financial reports. Only super administrators can edit or delete saved records.</p></div>{can('CONFIG_ROLES_CREATE') && <button className="button" onClick={() => setModal({ type: 'role' })}>+ New role</button>}</div><div className="card-grid">{roles.map(r => <article className="role-card" key={r.id}><div className="role-icon">◇</div><div className="role-title"><h3>{r.name}</h3><span className={`status ${r.is_active ? 'on' : 'off'}`}>{r.is_active ? 'Active' : 'Inactive'}</span></div><code>{r.code}</code><p>{r.permissions?.length || 0} permissions assigned</p><div className="chips">{r.permissions?.slice(0, 3).map(p => <span key={p}>{p.replaceAll('_', ' ').toLowerCase()}</span>)}{r.permissions?.length > 3 && <span>+{r.permissions.length - 3} more</span>}</div>{can('CONFIG_ROLES_UPDATE') && <button className="text-button" onClick={() => setModal({ type: 'role', role: r })}>Edit role →</button>}</article>)}{!roles.length && <Empty text="No roles have been created."/>}</div></section>}
      {view === 'receipts' && (can('RECEIPTS_READ') ? <ReceiptsView items={receipts} previews={receiptJobs} can={can} isAdmin={session.user.is_super_admin} reportCategories={CATEGORIES} DropZone={DropZone} Modal={Modal} onUpload={() => setModal({type:'upload', documentType:'receipt'})} onFiles={startBackgroundReceipts} onReview={backgroundJob => setModal({type:'upload', documentType:'receipt', backgroundJob})} onDismiss={(id, message) => { setReceiptJobs(current => current.filter(job => job.job_id !== id)); if (message) flash(message) }} onDeleteStarted={id => setReceiptJobs(current => current.map(job => job.job_id === id ? { ...job, previous_status: job.status, status: 'deleting' } : job))} onDeleteFailed={id => setReceiptJobs(current => current.map(job => job.job_id === id ? { ...job, status: job.previous_status || 'completed', previous_status: undefined } : job))} onReextractAll={async previews => { const results = await Promise.allSettled(previews.map(preview => api(`/receipts/preview/${preview.job_id}/re-extract`, { method: 'POST' }))); const queued = new Map(results.filter(result => result.status === 'fulfilled').map(({ value }) => [value.job_id, value]))
        setReceiptJobs(current => current.map(job => queued.has(job.job_id)
          ? { ...queued.get(job.job_id), file: job.file } : job))
        const failed = results.filter(result => result.status === 'rejected').length; if (failed) flash(`${failed} invoice${failed === 1 ? '' : 's'} could not be re-extracted.`, 'error'); else flash(`Re-extraction started for ${previews.length} invoice${previews.length === 1 ? '' : 's'}.`) }} onDelete={removeReceipt} onRefresh={() => load(true)}/> : <Empty text="You do not have permission to view receipts."/>)}
      {view === 'vending' && can('RECEIPTS_READ') && <VendingMachines can={can} Modal={Modal}/>}
      {view === 'inventory' && hasCleaning(session) && <InventoryRequests admin={session.user.is_super_admin} submit={can('CLEANING_SUBMIT')} review={can('CLEANING_REVIEW')} Modal={Modal}/>}
      {view === 'cleaning' && hasCleaning(session) && <ThumbnailCache.Provider value={thumbnails}><Cleaning uploads={roomUploads} admin={session.user.is_super_admin} submit={can('CLEANING_SUBMIT')} review={can('CLEANING_REVIEW')} Modal={Modal}/></ThumbnailCache.Provider>}
      {view === 'gas' && can('RECEIPTS_READ') && <GasVehicles ownFuel={!can('RECEIPTS_READ_ALL')} canEdit={can('RECEIPTS_UPDATE')} vehicles={vehicles} receipts={receipts.filter(item => item.category === 'gas' && item.vehicle_id)} canCreate={can('RECEIPTS_CREATE')} canDelete={can('RECEIPTS_DELETE')} onRefresh={async () => setVehicles(await api('/vehicles'))} onAddReceipt={() => setModal({type:'upload', documentType:'gas-receipt'})}/>}
      {view === 'reports' && can('RECEIPTS_READ_ALL') && <Reports entries={entries} setEntries={setEntries}
        canEdit={can('RECEIPTS_UPDATE')} error={reportError} retry={() => setReportRevision(n => n + 1)}
        onSaved={saved => {
          setReceipts(rows => rows.map(row => row.id === saved.id ? saved : row))
          setReportRevision(n => n + 1)
          flash('Entry saved. Report updated.')
        }}
        summary={summary} year={reportYear} setYear={setReportYear} receipts={receipts} activity={reportActivity} setActivity={setReportActivity}/>}
      {view === 'audit' && can('AUDIT_LOG_READ') && <section><div className="section-head"><div><h2>Audit log</h2><p>A chronological record of administrative activity.</p></div><button className="button secondary" onClick={() => api('/audit-logs?limit=100').then(setLogs)}>Refresh</button></div><div className="table-wrap"><table><thead><tr><th>Event</th><th>Resource</th><th>Actor</th><th>Date & time</th></tr></thead><tbody>{logs.map(log => <tr key={log.id}><td><strong>{log.action?.replaceAll('_', ' ') || 'EVENT'}</strong></td><td>{log.resource_type || '—'} <span className="dim">{log.resource_id?.slice?.(0, 8)}</span></td><td className="mono">{log.actor_id?.slice?.(0, 8) || 'System'}</td><td>{fmtDate(log.created_at)}</td></tr>)}</tbody></table>{!logs.length && <Empty text="No audit activity to show."/>}</div></section>}
    </main>
    {mobileMenu && <div className="mobile-more" onClick={() => setMobileMenu(false)}><div onClick={e => e.stopPropagation()}><header><strong>Administration</strong><button onClick={() => setMobileMenu(false)}>×</button></header>{more.map(([id,label,icon]) => <button key={id} onClick={() => changeView(id)}><span>{icon}</span>{label}<b>›</b></button>)}</div></div>}
    <nav className="mobile-nav" aria-label="Primary navigation">
      {primary.map(([id,label,icon]) => ['airbnb', 'reports'].includes(id)
        ? <div className="mobile-reports" key={id}>{sectionMenu(id, true, label, icon)}</div>
        : <button key={id} className={view === id ? 'active' : ''} onClick={() => changeView(id)}><span>{icon}</span><small>{label}</small></button>)}
      {more.length > 0 && <button className={more.some(([id]) => id === view) ? 'active' : ''} onClick={() => { setOpenMenu(null); setMobileMenu(true) }}><span>•••</span><small>More</small></button>}
    </nav>
    {modal?.type === 'user' && <Modal title={modal.user ? 'Edit user' : 'Add a user'} onClose={() => setModal(null)}><UserForm roles={roles} user={modal.user} onSave={saveUser} onClose={() => setModal(null)}/></Modal>}
    {modal?.type === 'role' && <Modal title={modal.role ? 'Edit role' : 'Create a role'} onClose={() => setModal(null)}><RoleForm role={modal.role} onSave={saveRole} onClose={() => setModal(null)}/></Modal>}
    {modal?.type === 'upload' && <Modal title={'Add receipt or invoice'} onClose={() => setModal(null)}><UploadForm type={modal.documentType === 'gas-receipt' ? 'receipt' : modal.documentType} vehicles={vehicles} backgroundJob={modal.backgroundJob} onJobQueued={queueReceiptJob} onBatch={startBackgroundReceipts} onSave={uploadDocument} onClose={() => setModal(null)}/></Modal>}
  </div></VendorHistory.Provider></BusinessTypes>
}


function Reports({ entries, setEntries, summary, year, setYear, receipts, activity, setActivity, canEdit, onSaved, error, retry }) {
  const { choices } = useBusinessTypes()
  const reportYears = [...new Set([...(year === 'all' ? [] : [year]), new Date().getFullYear(), ...receipts
    .filter(item => item.document_type === 'receipt' && item.amount != null && item.incurred_at)
    .map(item => new Date(item.incurred_at).getUTCFullYear())
    .filter(Number.isInteger)])].sort((a, b) => b - a)
  const periods = (year === 'all' ? summary?.years : summary?.months)?.filter(m => m.income || m.expenses) || []
  const max = Math.max(1, ...periods.flatMap(m => [m.income, m.expenses]))

  return <section><div className="section-head"><div><h2>Profit & loss</h2><p>Weekly, monthly, and yearly totals from uploaded transactions.</p></div><div className="report-filters"><label>Business / industry type<select name="report_business_activity" value={activity} onChange={e => setActivity(e.target.value)}><option value="">All business types</option>{choices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><label>Year<select name="report_year" value={year} onChange={e => setYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}><option value="all">All years</option>{reportYears.map(value => <option key={value} value={value}>{value}</option>)}</select></label></div></div>
    <div className="report-switch" role="group" aria-label="Report views">
      <button type="button" aria-pressed={!entries} onClick={() => setEntries(false)}>Summary</button>
      <button type="button" aria-pressed={entries} onClick={() => setEntries(true)}>Entries</button>
    </div>
    {entries ? <ReportEntries key={year + '-' + activity} year={year} activity={activity} canEdit={canEdit}
      Modal={Modal} categories={CATEGORIES} onSaved={onSaved}/> :
      error ? <div role="alert">{error} <button className="button secondary" onClick={retry}>Retry</button></div> :
      !summary ? <Empty text="Loading financial report..."/> : <>
    <div className="stats finance-stats"><article><span>Total income</span><strong className="income">{money(summary.income, summary.currency)}</strong><small>{year === 'all' ? 'All years' : year} recorded income</small></article><article><span>Total expenses</span><strong>{money(summary.expenses, summary.currency)}</strong><small>{year === 'all' ? 'All years' : year} categorized spend</small></article><article><span>Net profit / loss</span><strong className={summary.profit_loss >= 0 ? 'income' : 'loss'}>{money(summary.profit_loss, summary.currency)}</strong><small>Income minus expenses</small></article></div><div className="stats finance-stats"><article><span>HST paid on expenses</span><strong>{money(summary.hst_paid || 0, 'CAD')}</strong><small>Recorded CAD HST for tax credit review</small></article><article><span>HST collected on income</span><strong>{money(summary.hst_collected || 0, 'CAD')}</strong><small>Tracked separately from expense HST</small></article><article><span>Expense receipts missing HST</span><strong>{summary.hst_missing_receipts || 0}</strong><small>Open these receipts to enter the tax amount</small></article></div><p className="tax-review-note">These are recorded amounts, not confirmed input tax credits. Retain the original receipts and review eligibility before claiming.{summary.hst_non_cad_receipts > 0 && ` ${summary.hst_non_cad_receipts} non-CAD receipts are excluded from HST totals.`}</p><div className="report-grid"><article className="panel"><h3>{year === 'all' ? 'Yearly overview' : 'Monthly overview'}</h3><p>Income and expenses by {year === 'all' ? 'year' : 'month'}</p><div className="bars">{periods.length ? periods.map(m => <div className="bar-row" key={year === 'all' ? m.year : m.month}><span>{year === 'all' ? m.year : new Intl.DateTimeFormat(undefined,{month:'short'}).format(new Date(2024,m.month-1))}</span><div><i className="expense-bar" style={{width:`${m.expenses/max*100}%`}}/><i className="income-bar" style={{width:`${m.income/max*100}%`}}/></div><strong>{money(m.income-m.expenses, summary.currency)}</strong></div>) : <Empty text="No transactions in this selection."/>}</div></article><article className="panel"><h3>Expense categories</h3><p>{year === 'all' ? 'Spending across all years' : 'Year-to-date spending'}</p><div className="category-totals">{Object.entries(summary.categories || {}).map(([name,value]) => <div key={name}><span>{categoryLabel(name)}</span><strong>{money(value, summary.currency)}</strong></div>)}</div><h3 className="weekly-title">{year === 'all' ? 'Yearly totals' : 'Weekly totals'}</h3><div className="weekly-list">{(year === 'all' ? summary.years : summary.weeks)?.slice(-6).reverse().map(w => <div key={year === 'all' ? w.year : w.week}><span>{year === 'all' ? w.year : `Week ${w.week}`}</span><strong>{money(w.income-w.expenses, summary.currency)}</strong></div>)}{!(year === 'all' ? summary.years : summary.weeks)?.length && <span className="dim">No activity</span>}</div></article></div>
    </>}
  </section>
}

function categoryLabel(value) { return CATEGORIES.find(([id]) => id === value)?.[1] || value?.replaceAll('_',' ') || 'Other' }
function money(value, currency='CAD') { const code = (!currency || currency === 'CHF') ? 'CAD' : currency; return new Intl.NumberFormat(undefined,{style:'currency',currency: code}).format(Number(value || 0)) }

function canFrom(session, permission) {
  return session?.user?.is_super_admin === true ||
    ((permission === 'RECEIPTS_CREATE' || permission === 'RECEIPTS_READ_ALL' || ALL_PERMISSIONS.includes(permission)) && session?.permissions?.includes(permission))
}
function Empty({ text }) { return <div className="empty"><span>◇</span><p>{text}</p></div> }
function Overview({ users, roles, logs, user, setView, navigation }) {
  if (!user.is_super_admin) return <section className="panel quick"><h3>Available sections</h3>
    {navigation.filter(([id]) => id !== 'overview').map(([id, label, icon]) =>
      <button key={id} onClick={() => setView(id)}><span>{icon}</span><strong>{label}</strong></button>)}
  </section>
  const active = users.filter(u => u.is_active).length
  return <section><div className="welcome"><div><p className="eyebrow">WELCOME BACK</p><h2>Good to see you, {user.full_name?.split(' ')[0]}.</h2><p>Here’s what’s happening across your administration workspace.</p></div><div className="date-card"><span>Today</span><strong>{new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}</strong></div></div><div className="stats"><article><span>Managed users</span><strong>{users.length}</strong><small>{active} currently active</small></article><article><span>Access roles</span><strong>{roles.length}</strong><small>{roles.filter(r => r.is_active).length} available</small></article><article><span>Recent events</span><strong>{logs.length}</strong><small>Latest 100 audit entries</small></article></div><div className="overview-grid"><article className="panel"><div className="panel-head"><div><h3>Recent activity</h3><p>Latest administrative events</p></div><button onClick={() => setView('audit')}>View all</button></div><div className="activity">{logs.slice(0, 5).map(log => <div key={log.id}><i/><div><strong>{log.action?.replaceAll('_', ' ')}</strong><span>{log.resource_type || 'System event'}</span></div><time>{fmtDate(log.created_at)}</time></div>)}{!logs.length && <Empty text="No recent activity."/>}</div></article><article className="panel quick"><h3>Quick actions</h3><p>Jump to a common task</p><button onClick={() => setView('users')}><span>♙</span><div><strong>Manage users</strong><small>Add, update, or deactivate access</small></div>→</button><button onClick={() => setView('roles')}><span>◇</span><div><strong>Configure roles</strong><small>Review role permissions</small></div>→</button></article></div></section>
}

