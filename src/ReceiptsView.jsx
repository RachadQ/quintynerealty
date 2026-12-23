import VendorField from './VendorField'
import { BusinessTypeField, useBusinessTypes } from './BusinessTypes'
import { ReceiptViewer } from './ReceiptImage.jsx'
import CadCharge, { useCadCharge } from './CadCharge'
import { LoadingIndicator, ReceiptProgress } from './ReceiptProgress.jsx'
import ReceiptItems, { waitForReview } from './ReceiptItems'
import { reviewReceipt, totals, itemPayload, correctBusinessTotal } from './receiptMath'
import { useEffect, useRef, useState } from 'react'
import { API_URL, api } from './api.js'
import { normalizeBusinessActivity } from './businessActivities.js'

const money = item => new Intl.NumberFormat(undefined, { style: 'currency', currency: item.currency === 'CHF' ? 'CAD' : item.currency || 'CAD' }).format(item.amount || 0)
const date = value => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value)) : 'Not recorded'
const category = value => value === 'job_expense' ? 'Business expenses' : value?.replaceAll('_', ' ')
const normalizeCompany = value => {
  const company = String(value || '').trim()
  return company.toLowerCase() === 'cibc' ? 'CIBC' : company
}

export function usePreviewDeletion(onDismiss, onDeleteStarted, onDeleteFailed) {
  const [discarding, setDiscarding] = useState(null)
  const [discardMessage, setDiscardMessage] = useState('')
  const [selectedPreviews, setSelectedPreviews] = useState([])
  const [batchDeleting, setBatchDeleting] = useState(false)
  const discard = async preview => {
    if (!window.confirm(`Delete the preview for "${preview.filename}" and its temporary file? This cannot be undone.`)) return
    setDiscarding(preview.job_id)
    setDiscardMessage('')
    onDeleteStarted?.(preview.job_id)
    try {
      const id = preview.job_id
      let result
      try {
        result = await api(`/receipts/preview/${id}`, { method: 'DELETE' })
      } catch (error) {
        // Older servers also report 409 for a preview that no longer exists.
        if (![404, 409].includes(error.status)) throw error
        const jobs = await api(`/receipts/preview-jobs?ids=${encodeURIComponent(id)}`, { cache: 'no-store' })
        if (!Array.isArray(jobs) || jobs.length) throw error
        result = { already_absent: true }
      }
      const message = result.cleanup_pending ? 'Preview removed. File cleanup is pending.'
        : result.already_absent ? 'This preview was already gone. Removed it from Pending review.' : 'Preview deleted.'
      onDismiss(id, message)
      setDiscardMessage(message)
    } catch (error) {
      onDeleteFailed?.(preview.job_id)
      setDiscardMessage(error.message)
    } finally {
      setDiscarding(null)
    }
  }
  const toggleSelected = preview => setSelectedPreviews(current => current.includes(preview.job_id)
    ? current.filter(id => id !== preview.job_id)
    : [...current, preview.job_id])
  const discardSelected = async previews => {
    const removable = previews.filter(preview => selectedPreviews.includes(preview.job_id) && ['completed', 'failed', 'queued'].includes(preview.status))
    if (!removable.length || !window.confirm(`Delete ${removable.length} selected preview${removable.length === 1 ? '' : 's'} and their temporary files? This cannot be undone.`)) return
    setBatchDeleting(true)
    setDiscardMessage('')
    let deleted = 0
    let failed = 0
    await Promise.all(removable.map(async preview => {
      onDeleteStarted?.(preview.job_id)
      try {
        let result
        try {
          result = await api(`/receipts/preview/${preview.job_id}`, { method: 'DELETE' })
        } catch (error) {
          if (![404, 409].includes(error.status)) throw error
          const jobs = await api(`/receipts/preview-jobs?ids=${encodeURIComponent(preview.job_id)}`, { cache: 'no-store' })
          if (!Array.isArray(jobs) || jobs.length) throw error
          result = { already_absent: true }
        }
        deleted += 1
        onDismiss(preview.job_id, result.already_absent ? 'Preview was already gone and removed from Pending review.' : 'Preview deleted.')
      } catch (error) {
        onDeleteFailed?.(preview.job_id)
        failed += 1
        setDiscardMessage(current => current ? `${current} ${error.message}` : error.message)
      }
    }))
    setSelectedPreviews([])
    setBatchDeleting(false)
    if (deleted) setDiscardMessage(`${deleted} preview${deleted === 1 ? '' : 's'} deleted.${failed ? ` ${failed} could not be deleted.` : ''}`)
  }
  return { discard, discarding, discardMessage, selectedPreviews, toggleSelected, discardSelected, batchDeleting }
}

const RECEIPTS_PER_PAGE = 10

export default function ReceiptsView({ items, onReceipts, previews, onDismiss, onDeleteStarted, onDeleteFailed, onReextractAll, can, isAdmin, reportCategories, DropZone, Modal, onUpload, onFiles, onReview, onDelete, onRefresh }) {
  const { choices, businessActivityLabel } = useBusinessTypes()
  const { discard, discarding, discardMessage, selectedPreviews, toggleSelected, discardSelected, batchDeleting } = usePreviewDeletion(onDismiss, onDeleteStarted, onDeleteFailed)
  const [cloud, setCloud] = useState(null)
  const [cloudError, setCloudError] = useState('')
  useEffect(() => {
    let active = true
    api('/storage/onedrive/status').then(value => { if (active) setCloud(value) }).catch(error => { if (active) setCloudError(error.message) })
    return () => { active = false }
  }, [])
  const pending = items.filter(item => item.onedrive_pending)
  const [onlyPending, setOnlyPending] = useState(false)
  const [syncing, setSyncing] = useState(false)
  useEffect(() => {
    if (!pending.length) {
      setSyncing(false)
      setOnlyPending(false)
      return
    }
    let active = true
    let timer
    let syncTimer
    async function refresh() {
      try {
        const status = await api('/storage/onedrive/status')
        if (!active) return
        setCloud(status)
        setCloudError('')
        if (status.connected) {
          if (isAdmin) {
            setSyncing(true)
            // Only update matching pending rows while the server processes a batch.
            syncTimer = setInterval(async () => {
              try {
                const rows = await api('/receipts')
                if (active) onReceipts(current => current.map(row => row.onedrive_pending
                  ? rows.find(updated => updated.id === row.id) || row : row))
              } catch { /* The next refresh will retry. */ }
            }, 5000)
            try {
              await api('/storage/onedrive/sync', { method: 'POST' })
            } catch (error) {
              // A timed-out batch may already have completed individual receipts.
              if (active) setCloudError(error.message)
            }
          }
          clearInterval(syncTimer)
          const updated = await api('/receipts')
          if (active) onReceipts(updated)
        }
      } catch (error) {
        if (active) setCloudError(error.message)
      } finally {
        if (active) {
          setSyncing(false)
          timer = setTimeout(refresh, 30000)
        }
      }
    }
    refresh()
    return () => { active = false; clearTimeout(timer); clearInterval(syncTimer) }
  }, [pending.length, isAdmin, onReceipts])
  const [activity, setActivity] = useState('')
  const [companySearch, setCompanySearch] = useState('')
  const [transaction, setTransaction] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [receiptYear, setReceiptYear] = useState('')
  const [receiptCategory, setReceiptCategory] = useState('')
  const [subtotalMin, setSubtotalMin] = useState('')
  const [subtotalMax, setSubtotalMax] = useState('')
  const [hstMin, setHstMin] = useState('')
  const [hstMax, setHstMax] = useState('')
  const [totalMin, setTotalMin] = useState('')
  const [totalMax, setTotalMax] = useState('')
  const [activeFilter, setActiveFilter] = useState('')
  const [reextracting, setReextracting] = useState(false)
  const [selected, setSelected] = useState(null)
  const currentReceipt = items.find(row => row.id === selected?.id)
  const filterArea = useRef(null)
  const companyChoices = [...new Set(items.map(item => normalizeCompany(item.vendor)).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const categoryChoices = [...new Map(items.filter(item => item.category).map(item => [item.category, item.category_label || category(item.category)])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const yearChoices = [...new Set(items.map(item => String(item.incurred_at || '').slice(0, 4)).filter(year => /^\d{4}$/.test(year)))].sort().reverse()
  const matchesAmountRange = (value, minimum, maximum) => {
    if (minimum === '' && maximum === '') return true
    if (value == null) return false
    const cents = Math.round(Number(value) * 100)
    return (minimum === '' || cents >= Math.round(Number(minimum) * 100)) &&
      (maximum === '' || cents <= Math.round(Number(maximum) * 100))
  }
  const shown = (onlyPending ? pending : items).filter(item => {
    const matchesActivity = !activity || normalizeBusinessActivity(item.business_activity) === activity
    const searchText = companySearch.trim().toLowerCase()
    const searchable = `${normalizeCompany(item.vendor)} ${item.filename || ''}`.toLowerCase()
    const matchesCompany = !searchText || searchable.includes(searchText)
    const matchesTransaction = !transaction || (item.transaction_type || 'expense') === transaction
    const incurredDate = String(item.incurred_at || '').slice(0, 10)
    const matchesDate = (!dateFrom || incurredDate >= dateFrom) && (!dateTo || incurredDate <= dateTo) &&
      (!receiptYear || incurredDate.startsWith(receiptYear))
    const matchesCategory = !receiptCategory || item.category === receiptCategory
    const matchesAmounts = matchesAmountRange(item.business_subtotal, subtotalMin, subtotalMax) &&
      matchesAmountRange(item.hst_amount, hstMin, hstMax) && matchesAmountRange(item.amount, totalMin, totalMax)
    return matchesActivity && matchesCompany && matchesTransaction && matchesDate && matchesCategory && matchesAmounts
  })
  const [page, setPage] = useState(1)
  const listStart = useRef(null)
  const pageCount = Math.max(1, Math.ceil(shown.length / RECEIPTS_PER_PAGE))
  const currentPage = Math.min(page, pageCount)
  const offset = (currentPage - 1) * RECEIPTS_PER_PAGE
  const pageItems = shown.slice(offset, offset + RECEIPTS_PER_PAGE)

  useEffect(() => { setPage(1) }, [activity, companySearch, transaction, dateFrom, dateTo, receiptYear, receiptCategory, subtotalMin, subtotalMax, hstMin, hstMax, totalMin, totalMax, onlyPending])
  useEffect(() => { setPage(previous => Math.min(previous, pageCount)) }, [pageCount])

  useEffect(() => {
    if (!activeFilter) return undefined
    const closeOnOutside = event => {
      if (!filterArea.current?.contains(event.target)) setActiveFilter('')
    }
    const closeOnEscape = event => {
      if (event.key === 'Escape') setActiveFilter('')
    }
    document.addEventListener('pointerdown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [activeFilter])

  function clearFilters() {
    setActivity('')
    setCompanySearch('')
    setTransaction('')
    setDateFrom('')
    setDateTo('')
    setReceiptYear('')
    setReceiptCategory('')
    setSubtotalMin('')
    setSubtotalMax('')
    setHstMin('')
    setHstMax('')
    setTotalMin('')
    setTotalMax('')
    setActiveFilter('')
  }

  function amountRangeFilter(label, min, setMin, max, setMax) {
    return <div className="receipt-filter-fields receipt-amount-filter">
      <label>{label} from (CAD)<input type="number" step="0.01" inputMode="decimal" value={min}
        onChange={event => setMin(event.target.value)} placeholder="No minimum"/></label>
      <label>{label} to (CAD)<input type="number" step="0.01" inputMode="decimal" value={max}
        onChange={event => setMax(event.target.value)} placeholder="No maximum"/></label>
      <small>Use the same value in both fields to match an exact amount.</small>
    </div>
  }

  const filterContents = {
    company: <div className="receipt-filter-fields">
      <label>Company search
        <input type="search" role="combobox" aria-autocomplete="list" list="receipt-company-options"
          value={companySearch} onChange={event => setCompanySearch(event.target.value)}
          placeholder="Search company or filename"/>
      </label>
      <datalist id="receipt-company-options">{companyChoices.map(name => <option key={name} value={name}/>)}</datalist>
    </div>,
    date: <div className="receipt-filter-fields receipt-date-filter">
      <label>From<input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)}/></label>
      <label>To<input type="date" value={dateTo} onChange={event => setDateTo(event.target.value)}/></label>
      <label>Year<select value={receiptYear} onChange={event => setReceiptYear(event.target.value)}>
        <option value="">All years</option>{yearChoices.map(year => <option key={year} value={year}>{year}</option>)}
      </select></label>
      <small>Use the same date for From and To to filter one day.</small>
    </div>,
    activity: <div className="receipt-filter-fields">
      <label>Business type<select value={activity} onChange={event => setActivity(event.target.value)}>
        <option value="">All business types</option>{choices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>,
    category: <div className="receipt-filter-fields">
      <label>Category<select value={receiptCategory} onChange={event => setReceiptCategory(event.target.value)}>
        <option value="">All categories</option>{categoryChoices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>,
    transaction: <div className="receipt-filter-fields">
      <label>Transaction<select value={transaction} onChange={event => setTransaction(event.target.value)}>
        <option value="">All transactions</option><option value="expense">Expense</option><option value="income">Income</option>
      </select></label>
    </div>,
    subtotal: amountRangeFilter('Subtotal', subtotalMin, setSubtotalMin, subtotalMax, setSubtotalMax),
    hst: amountRangeFilter('HST', hstMin, setHstMin, hstMax, setHstMax),
    total: amountRangeFilter('Total', totalMin, setTotalMin, totalMax, setTotalMax),
  }

  function changePage(next) {
    setPage(next)
    listStart.current.focus({ preventScroll: true })
    listStart.current.scrollIntoView({ block: 'start' })
  }

  const pagination = pageCount > 1 && (
    <div className="receipt-pagination" role="group" aria-label="Receipt pages">
      <button className="button secondary" disabled={currentPage === 1} onClick={() => changePage(currentPage - 1)}>Previous</button>
      <span>Page {currentPage} of {pageCount}</span>
      <button className="button secondary" disabled={currentPage === pageCount} onClick={() => changePage(currentPage + 1)}>Next</button>
    </div>
  )
  const filterHeaders = [
    ['company', 'Company'], ['date', 'Date'], ['activity', 'Business type'], ['category', 'Category'],
    ['transaction', 'Transaction'], ['subtotal', 'Subtotal'], ['hst', 'HST'], ['total', 'Total'],
  ]
  const filtersWithValues = {
    company: !!companySearch.trim(),
    date: !!(dateFrom || dateTo || receiptYear),
    activity: !!activity,
    category: !!receiptCategory,
    transaction: !!transaction,
    subtotal: !!(subtotalMin || subtotalMax),
    hst: !!(hstMin || hstMax),
    total: !!(totalMin || totalMax),
  }

  return <section>
    <div className="section-head"><div><h2>{can('RECEIPTS_READ_ALL') ? 'Business receipts' : 'My receipts'}</h2><p>{can('RECEIPTS_READ_ALL') ? 'Track receipts by business activity and expense category.' : 'Only receipts and invoices you entered appear here.'}</p></div>{can('RECEIPTS_CREATE') && <button className="button" onClick={onUpload}>+ Add receipt</button>}</div>
    {isAdmin && <div className="onedrive-status panel"><div><strong>OneDrive receipt storage</strong><p>{cloud?.configuration_error ? 'OneDrive configuration needs attention.' : cloud?.connected ? 'Connected. Receipts save to Quintyne Realty / year / category / month in OneDrive.' : cloud?.configured ? 'Ready to connect your Microsoft account.' : cloud ? 'Microsoft app credentials are not configured in the backend.' : 'Checking storage connection...'}</p>{(cloudError || cloud?.configuration_error) && <p role="alert">{cloudError || cloud.configuration_error}</p>}</div>{cloud?.connect_url && !cloud.connected && <a className="button secondary" href={cloud.connect_url}>Connect OneDrive</a>}</div>}
    {pending.length > 0 && <div className="onedrive-status panel">
      <div role="status">
        <strong>OneDrive queue ({pending.length})</strong>
        <p role="status">{syncing && <LoadingIndicator/>}{!cloud?.connected ? 'Saved in the app. Uploads will start when OneDrive connects.'
          : pending.some(item => item.sync_failed) ? 'Upload delayed. We will retry automatically.'
          : syncing ? 'Uploading saved receipts...' : 'Saved in the app and waiting to upload.'}</p>
      </div>
      <button type="button" className="button secondary" aria-pressed={onlyPending}
        onClick={() => { setOnlyPending(!onlyPending); clearFilters() }}>
        {onlyPending ? 'Show all receipts' : 'Show queued receipts'}
      </button>
    </div>}
    {can('RECEIPTS_CREATE') && <DropZone multiple icon="🧾" title="Scan or drop receipts here" subtitle="Upload up to 20 receipts, review OCR, then confirm" onFilesSelected={onFiles}/>}
    {discardMessage && <p role="status">{discardMessage}</p>}
    {can('RECEIPTS_CREATE') && previews.length > 0 && <section className="receipt-previews panel"><div className="receipt-previews-header"><h3>Pending review ({previews.length})</h3><div className="receipt-preview-actions">{previews.some(preview => ['completed', 'failed'].includes(preview.status)) && <button type="button" className="button secondary" disabled={reextracting || batchDeleting} onClick={async event => { event.stopPropagation(); setReextracting(true); await onReextractAll?.(previews.filter(preview => ['completed', 'failed'].includes(preview.status))); setReextracting(false) }}>{reextracting ? 'Re-extracting...' : 'Re-extract all ready'}</button>}{selectedPreviews.length > 0 && <button type="button" className="button danger-button" disabled={batchDeleting || reextracting} onClick={(event) => { event.stopPropagation(); discardSelected(previews) }}>{batchDeleting ? 'Deleting...' : `Delete selected (${selectedPreviews.length})`}</button>}</div></div><p>Queued receipts stay here until you confirm or delete them. Blocked files are kept only in this tab until you reload. Select Review, then Confirm &amp; upload to include a receipt in financial reports.</p>{previews.map(preview => <div className={`background-job ${preview.status} ${preview.status === 'deleting' ? 'status-deleting' : ''}`} key={preview.job_id}>{['completed', 'failed', 'queued'].includes(preview.status) ? <label className="preview-select" onClick={event => event.stopPropagation()}><input type="checkbox" checked={selectedPreviews.includes(preview.job_id)} disabled={batchDeleting} onClick={event => event.stopPropagation()} onChange={() => toggleSelected(preview)} aria-label={`Select ${preview.filename}`}/></label> : null}<div><strong>{preview.filename}</strong><ReceiptProgress job={preview}/>
        {preview.staged && <small>Temporary OneDrive copy</small>}</div> {preview.status === 'upload_failed' ? <div className="upload-retry">
        <button className="button secondary" onClick={() => { onDismiss(preview.job_id); onFiles([preview.file]) }}>Retry</button>
        <button className="button secondary" onClick={() => onDismiss(preview.job_id)}>Dismiss</button>
      </div> : <div className="upload-retry">
        <button type="button" className="button secondary review-preview" aria-label={`Review ${preview.filename}`} disabled={discarding === preview.job_id || !['completed', 'failed'].includes(preview.status)} onClick={() => onReview(preview)}>Review</button>
        {preview.status === 'failed' && <button type="button" className="button secondary"
          disabled={reextracting || batchDeleting || !!discarding}
          aria-label={`Re-extract ${preview.filename}`} onClick={async () => {
            setReextracting(true)
            try { await onReextractAll([preview]) } finally { setReextracting(false) }
          }}>Re-extract</button>}
        {['completed', 'failed', 'queued'].includes(preview.status) && <button type="button"
          className="button secondary discard-preview" disabled={!!discarding}
          aria-label={`Delete preview for ${preview.filename}`} onClick={() => discard(preview)}>{discarding === preview.job_id ? 'Deleting...' : 'Delete'}</button>}
      </div>}</div>)}</section>}
    <div className="saved-receipts">
      <div className="saved-receipts-header"><div><h3>Saved receipts</h3><p>{shown.length} result{shown.length === 1 ? '' : 's'}</p></div><button type="button" className="button secondary" onClick={clearFilters}>Clear filters</button></div>
    </div>
    {pagination && <div className="receipt-page-start" ref={listStart} tabIndex={-1} aria-live="polite">{pagination}</div>}
    {items.length > 0 && <div className="receipt-table-wrap" role="region" aria-label="Saved receipts" ref={filterArea}><table className="receipt-table">
      <thead>
        <tr>{filterHeaders.map(([key, label]) => <th key={key} scope="col">
          <div className="receipt-column-heading"><span>{label}</span><button type="button"
            className={`receipt-filter-button ${activeFilter === key ? 'active' : ''} ${filtersWithValues[key] ? 'has-filter' : ''}`}
            aria-label={`Filter by ${label.toLowerCase()}`} aria-expanded={activeFilter === key}
            aria-controls={activeFilter === key ? 'receipt-filter-panel' : undefined}
            onClick={() => setActiveFilter(current => current === key ? '' : key)}>
            <span className="receipt-filter-icon" aria-hidden="true"/>
          </button>
          </div>
        </th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr>
        {activeFilter && <tr className="receipt-filter-panel-row" id="receipt-filter-panel"><th colSpan="9">
          <div className="receipt-filter-panel">
            <div className="receipt-filter-panel-content"><strong>Filter by {filterHeaders.find(([key]) => key === activeFilter)?.[1]}</strong>{filterContents[activeFilter]}</div>
            <button type="button" className="button secondary" onClick={() => setActiveFilter('')}>Done</button>
          </div>
        </th></tr>}
      </thead>
      <tbody>{pageItems.map(item => <tr key={item.id}><td data-label="Company"><button type="button" className="receipt-company-button" onClick={() => setSelected(item)}>{normalizeCompany(item.vendor) || item.filename || 'Manual entry'}</button></td><td data-label="Date">{date(item.incurred_at)}</td><td data-label="Business type">{businessActivityLabel(item.business_activity)}</td><td data-label="Category">{item.category_label || category(item.category) || 'Not recorded'}</td><td data-label="Transaction"><span className={`receipt-transaction ${item.transaction_type === 'income' ? 'income' : 'expense'}`}>{item.transaction_type === 'income' ? 'Income' : 'Expense'}</span></td><td data-label="Subtotal" className="receipt-money">{item.business_subtotal == null ? 'Not recorded' : money({ ...item, amount: item.business_subtotal })}</td><td data-label="HST" className="receipt-money">{item.hst_amount == null ? 'Not recorded' : money({ ...item, amount: item.hst_amount })}</td><td data-label="Total" className="receipt-money receipt-total">{item.amount == null ? 'Not recorded' : money(item)}</td><td className="receipt-actions"><button type="button" className="button secondary receipt-view-button" onClick={() => setSelected(item)}>View</button>{can('RECEIPTS_DELETE') && <button type="button" className="receipt-delete-button" onClick={() => onDelete(item)} aria-label={`Delete ${normalizeCompany(item.vendor) || item.filename || 'Manual entry'}`}>Delete</button>}</td></tr>)}</tbody></table></div>}
    {pagination}
    {!shown.length && <div className="empty"><p>{items.length ? 'No receipts match these filters.' : 'Add your first business receipt.'}</p></div>}
    {currentReceipt && <ReceiptDetails onReceipts={onReceipts} key={currentReceipt.id} item={currentReceipt} canEdit={can('RECEIPTS_UPDATE')} reportCategories={reportCategories} Modal={Modal} onClose={() => setSelected(null)} onRefresh={onRefresh}/>}
    {can('RECEIPTS_CREATE') && <button className="mobile-fab" onClick={onUpload}><span>＋</span>Add receipt</button>}
  </section>
}

export function ReceiptDetails({ onReceipts, item, canEdit, Modal, onClose, onRefresh, reportCategories = [] }) {
  const { businessActivityLabel } = useBusinessTypes()
  const [addingType, setAddingType] = useState(false)
  const [changes, setChanges] = useState({})
  const field = (name, initial) => ({
    name, value: changes[name] ?? initial ?? '',
    onChange: event => setChanges({ ...changes, [name]: event.target.value }),
  })
  const [activity, setActivity] = useState(normalizeBusinessActivity(item.business_activity))
  const [memo, setMemo] = useState(item.memo || '')
  const [review, setReview] = useState(() => item.review_draft || reviewReceipt(item))
  const foreign = !!item.currency && item.currency !== 'CAD'
  const [editing, setEditing] = useState(canEdit && (!!item.review_draft || foreign))
  const draftPath = `/receipts/${item.id}/review`
  const [original, setOriginal] = useState(item.receipt_total ?? item.amount ?? '')
  const cad = useCadCharge(review, original, item.hst_amount)
  const [hst, setHst] = useState(item.hst_amount ?? '')
  const [subtotal, setSubtotal] = useState(null)
  const [total, setTotal] = useState(null)
  const itemized = !!item.line_items?.length || item.hst_rate_bps != null
  const taxCents = Math.round(Number(hst) * 100)
  const shownTotal = subtotal === null ? total ?? item.amount ?? '' :
    subtotal === '' ? '' : ((Math.round(Number(subtotal) * 100) + taxCents) / 100).toFixed(2)
  const shownSubtotal = subtotal ?? (shownTotal === '' ? '' : ((Math.round(Number(shownTotal) * 100) - taxCents) / 100).toFixed(2))
  const adjustment = !editing && itemized && subtotal !== null
    ? correctBusinessTotal(review, shownTotal, hst === '' ? 0 : hst) : null
  const [preview, setPreview] = useState('')
  const [previewError, setPreviewError] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (item.storage_provider === 'manual') return
    setPreviewError(false)
    setPreview('')
    let disposed = false, url = ''
    api(`/receipts/${item.id}/file`, { responseType: 'blob' }).then(blob => {
      if (disposed) return
      url = URL.createObjectURL(blob); setPreview(url)
    }).catch(() => { if (!disposed) setPreviewError(true) })
    return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
  }, [item.id, item.web_url, item.onedrive_pending, item.storage_provider])
  const save = async event => {
    event.preventDefault()
    if (addingType || adjustment?.error || (foreign && cad.result.error)) return
    setBusy(true); setError('')
    try {
      await waitForReview(draftPath)?.catch(() => {})
      const saved = await api(`/receipts/${item.id}`, { method: 'PATCH', body: JSON.stringify({
        ...changes,
        ...(!editing && !itemized && subtotal !== null ? { business_subtotal: Number(subtotal) } : {}),
        ...(!editing && total !== null ? { amount: Number(total) } : {}),
        ...(activity !== normalizeBusinessActivity(item.business_activity) ? { business_activity: activity } : {}),
        ...(memo !== (item.memo || '') ? { memo } : {}),
        ...(foreign ? { ...cad.result, source_currency: item.currency, source_total: Number(original) }
          : editing ? itemPayload(review)
          : adjustment ? itemPayload(adjustment.next)
          : item.hst_rate_bps == null && String(hst) !== String(item.hst_amount ?? '')
            ? { hst_amount: hst === '' ? null : Number(hst) } : {}),
      }) })
      await onRefresh(saved)
      onClose()
    }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  const hasAttachment = item.storage_provider !== 'manual'
  const isPdf = item.mime_type === 'application/pdf' || /\.pdf$/i.test(item.filename || '')
  return <Modal title="Receipt details" wide={hasAttachment} onClose={onClose}>
    <div className={`receipt-info receipt-details-layout ${hasAttachment ? 'has-preview' : ''}`}>
      <div className="receipt-details-fields">
        <h3>{item.vendor || item.filename || 'Manual entry'}</h3>
        {!canEdit && <dl>
          {item.source_currency && <div><dt>Original charge</dt><dd>{item.source_total} {item.source_currency}</dd></div>}
          {item.purchase_kind === 'invoice' && <div><dt>Invoice</dt><dd className="invoice-number">{item.invoice_number || 'No number'}</dd></div>}
          <div><dt>Business type</dt><dd>{businessActivityLabel(item.business_activity)}</dd></div>
          <div><dt>Date</dt><dd>{date(item.incurred_at)}</dd></div>
          <div><dt>Business subtotal</dt><dd>{item.business_subtotal == null ? 'Unknown' : money({ ...item, amount: item.business_subtotal })}</dd></div>
          <div><dt>Business HST</dt><dd>{item.hst_amount == null ? 'Not recorded' : money({ ...item, amount: item.hst_amount })}</dd></div>
          <div><dt>Business total</dt><dd>{item.amount == null ? 'Not recorded' : money(item)}</dd></div>
          <div><dt>Transaction</dt><dd>{item.transaction_type === 'income' ? 'Income' : 'Expense'}</dd></div>
          <div><dt>Category</dt><dd>{item.category_label || category(item.category)}</dd></div>
        </dl>}
        {!canEdit && item.memo && <section><h4>Memo</h4><p className="receipt-memo">{item.memo}</p></section>}
        {canEdit && <form className="form receipt-entry-form" onSubmit={save}>
          <div className="receipt-details-purchase">
            <label>Record as<select {...field('transaction_type', item.transaction_type || 'expense')}>
              <option value="expense">Expense</option><option value="income">Income</option>
            </select></label>
            <label>Purchase type<select {...field('purchase_kind', item.purchase_kind || 'unknown')}>
              <option value="unknown">Unknown</option><option value="receipt">Receipt</option><option value="invoice">Invoice</option>
            </select></label>
          </div>
          {(changes.purchase_kind ?? item.purchase_kind) === 'invoice' && <label>Invoice number
            <input maxLength={80} {...field('invoice_number', item.invoice_number)}/>
          </label>}
          <VendorField value={changes.vendor ?? item.vendor ?? ''}
            onChange={vendor => setChanges(current => ({ ...current, vendor }))}/>
          <BusinessTypeField value={activity} onChange={setActivity} disabled={busy} adding={addingType} setAdding={setAddingType}/>
          <label>Category<select required {...field('category', item.category)}>
            {reportCategories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            {!reportCategories.some(([key]) => key === item.category) && item.category && <option value={item.category}>{item.category_label || category(item.category)}</option>}
          </select></label>
          <label>Date<input required type="date" {...field('incurred_at', item.incurred_at?.slice(0, 10))}/></label>
          {!editing && !foreign && <>
            <label>Business subtotal (CAD)
              <input name="business_subtotal" type="number" inputMode="decimal" min="0" step="0.01"
                required={subtotal !== null} value={shownSubtotal}
                onChange={event => { setSubtotal(event.target.value); setTotal(null) }}/>
            </label>
            {itemized && <small>Changing the subtotal adjusts selected item prices proportionally and keeps the HST amount.</small>}
            {!itemized && <label>Business HST (CAD)
              <input type="number" inputMode="decimal" min="0" step="0.01" value={hst}
                onChange={event => setHst(event.target.value)} placeholder="Not recorded"/>
            </label>}
            {!itemized && <label>Business total (CAD)<input required type="number" inputMode="decimal" step="0.01" min={Number(hst)} value={shownTotal}
              onChange={event => { setTotal(event.target.value); setSubtotal(null) }}/></label>}
            {itemized && <p aria-live="polite">Business total: {shownTotal === '' ? 'Not recorded' : money({ ...item, amount: shownTotal })}</p>}
            {adjustment?.error && <p role="alert">{adjustment.error}</p>}
          </>}
          <label>Memo (optional)
            <textarea className="receipt-memo" name="memo" rows={3} maxLength={1000} placeholder="What was this purchase for?"
              value={memo} onChange={e => setMemo(e.target.value)}/>
          </label>
          {editing ? <ReceiptItems draftPath={draftPath}
            onDraft={draft => onReceipts(rows => rows.map(row => row.id === item.id ? { ...row, review_draft: draft } : row))}
            review={review} onChange={setReview} currency={item.currency} original={item.receipt_total ?? item.amount}/> : <>
            <button type="button" disabled={!!adjustment?.error} className="button secondary" onClick={() => {
              if (adjustment) setReview(adjustment.next)
              setSubtotal(null)
              setTotal(null)
              setEditing(true)
            }}>Edit purchased items</button>
          </>}
          {foreign && <>
            <label>Original charge ({item.currency})<input required type="number" step="0.01" min="0.01" value={original} onChange={e => setOriginal(e.target.value)}/></label>
            <CadCharge state={cad}/>
          </>}
          {error && <p role="alert">{error}</p>}
          <footer><button className="button" disabled={addingType || busy || !!adjustment?.error || !!(foreign && cad.result.error) || (editing && (!review.items.length || Number(totals(review).subtotal) < 0))}>{busy ? 'Saving…' : 'Save receipt details'}</button></footer>
        </form>}
        {!canEdit && !editing && item.line_items?.length > 0 && <section><h3>Reviewed items</h3>{item.line_items.map((line, index) => <p key={index} className={line.removed ? 'is-removed' : ''}>{line.removed ? 'Removed' : line.included ? 'Business' : 'Excluded'}: {line.description}: {money({ ...item, amount: line.amount })}</p>)}{item.receipt_total != null && <p>Original receipt total: {money({ ...item, amount: item.receipt_total })}</p>}</section>}
        {item.ocr_text && <details><summary>Extracted text</summary><pre>{item.ocr_text}</pre></details>}
        {!hasAttachment && <p>Manual entry without an attachment.</p>}
      </div>
      {hasAttachment && <div className="receipt-info-preview">
        {preview && !previewError ? <ReceiptViewer key={preview} url={preview} pdf={isPdf} inline/> :
          <p>{previewError ? 'Preview unavailable. Open the original receipt.' : item.web_url && !item.onedrive_pending && item.storage_provider !== 'onedrive' ? 'Open the original receipt to view this file.' : 'Loading preview…'}</p>}
        <a className="button secondary" href={item.web_url || `${API_URL}/receipts/${item.id}/file`} target="_blank" rel="noreferrer">Open original receipt</a>
      </div>}
    </div>
  </Modal>
}
