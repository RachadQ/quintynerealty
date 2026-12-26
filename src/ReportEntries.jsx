import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { useLiveQuery } from './liveUpdates'
import { useBusinessTypes } from './BusinessTypes'
import { ReceiptDetails } from './ReceiptsView'

const cad = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' })
const amount = value => value == null ? 'Unknown' : cad.format(value)
const emptyFilters = { search: '', from: '', to: '', category: '', type: '', min: '', max: '' }

export default function ReportEntries({ year, activity, canEdit, Modal, categories, onSaved }) {
  const { businessActivityLabel } = useBusinessTypes()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState(null)
  const [filters, setFilters] = useState(emptyFilters)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const listStart = useRef(null)
  const params = new URLSearchParams()
  if (year !== 'all') params.set('year', year)
  if (activity) params.set('business_activity', activity)
  const path = '/receipts?' + params
  const reportRows = items => items.filter(item =>
    item.document_type === 'receipt' && (!item.currency || item.currency === 'CAD'))
  useLiveQuery(path, items => setRows(reportRows(items)), !!rows && !selected)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    setRows(null)
    api(path, { signal: controller.signal, cache: 'no-store' })
      .then(items => {
        if (!controller.signal.aborted) setRows(reportRows(items))
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [year, activity, revision])

  const reload = () => setRevision(value => value + 1)
  if (error) return <div role="alert">{error} <button className="button secondary" onClick={reload}>Retry</button></div>
  if (!rows) return <p role="status">Loading entries…</p>
  const choices = new Map(categories)
  for (const row of rows) {
    if (row.category) choices.set(row.category, row.category_label || choices.get(row.category) || row.category)
  }
  const field = name => ({
    value: filters[name],
    onChange: event => {
      setFilters({ ...filters, [name]: event.target.value })
      setPage(1)
    },
  })
  const { search, from, to, category, type, min, max } = filters
  const query = search.trim().toLowerCase()
  const invalidDates = from && to && from > to
  const invalidAmounts = min !== '' && max !== '' && Number(min) > Number(max)
  const matches = rows.filter(row => {
    const date = row.incurred_at?.slice(0, 10)
    if (from && (!date || date < from)) return false
    if (to && (!date || date > to)) return false
    if (category && row.category !== category) return false
    if (type && (row.transaction_type || 'expense') !== type) return false
    if (min !== '' && (row.amount == null || Number(row.amount) < Number(min))) return false
    if (max !== '' && (row.amount == null || Number(row.amount) > Number(max))) return false
    return !query || [row.vendor, row.filename, row.invoice_number, choices.get(row.category), row.memo]
      .some(value => value?.toLowerCase().includes(query))
  })
  const pages = Math.ceil(matches.length / size)
  const activePage = Math.min(page, pages || 1)
  const start = (activePage - 1) * size
  const shown = matches.slice(start, start + size)
  const goTo = next => {
    setPage(next)
    listStart.current.focus({ preventScroll: true })
    listStart.current.scrollIntoView({ block: 'start' })
  }
  const current = rows.find(row => row.id === selected)
  return <section className="report-entries panel" aria-label="Report entries">
    <label>Search entries
      <input type="search" placeholder="Vendor, invoice, category or memo" {...field('search')}/>
    </label>
    <div className="entry-filters">
      <label>From date<input type="date" {...field('from')}/></label>
      <label>To date<input type="date" {...field('to')}/></label>
      <label>Category<select {...field('category')}>
        <option value="">All categories</option>
        {[...choices].map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Transaction<select {...field('type')}>
        <option value="">Income & expenses</option>
        <option value="income">Income</option>
        <option value="expense">Expenses</option>
      </select></label>
      <label>Min total (CAD)<input type="number" inputMode="decimal" step="0.01" {...field('min')}/></label>
      <label>Max total (CAD)<input type="number" inputMode="decimal" step="0.01" {...field('max')}/></label>
      <label>Per page<select value={size} onChange={event => { setSize(Number(event.target.value)); setPage(1) }}>
        {[10, 25, 50].map(n => <option key={n}>{n}</option>)}
      </select></label>
      <button className="button secondary" type="button" onClick={() => { setFilters(emptyFilters); setPage(1) }}>Clear filters</button>
    </div>
    {invalidDates && <p role="alert">The end date must be on or after the start date.</p>}
    {invalidAmounts && <p role="alert">The maximum total must be at least the minimum.</p>}
    {year !== 'all' && (from || to) && <p>Showing dates within {year}. Select All years for a range across years.</p>}
    <p ref={listStart} tabIndex={-1} role="status" className="entry-count">
      {matches.length ? `${start + 1}–${start + shown.length} of ` : ''}{matches.length} {matches.length === 1 ? 'entry' : 'entries'} · CAD · Profit and loss uses amounts before HST.
    </p>
    {!shown.length && !invalidDates && !invalidAmounts && <p>{query ? 'No entries match your search.' : 'No saved entries for these filters.'}</p>}
    {shown.map(item => <button key={item.id} type="button" className="report-entry" onClick={() => setSelected(item.id)}>
      <span>
        <strong>{item.vendor || item.filename || (item.storage_provider === 'manual' ? 'Manual entry' : 'Unknown vendor')}</strong>
        <span>{item.incurred_at?.slice(0, 10) || 'No date'}{item.invoice_number && ' · Invoice ' + item.invoice_number}</span>
        <span>{businessActivityLabel(item.business_activity)} · {choices.get(item.category) || 'Uncategorized'}</span>
        {item.memo && <span className="report-entry-memo">Memo: {item.memo}</span>}
      </span>
      <span>
        <strong className={item.transaction_type === 'income' ? 'income' : 'loss'}>
          {item.transaction_type === 'income' ? 'Income' : 'Expense'} {amount(item.business_subtotal)}
        </strong>
        <span>HST {amount(item.hst_amount)} · Total {amount(item.amount)}</span>
      </span>
      <b>{canEdit ? 'View & edit' : 'View'}</b>
    </button>)}
    {pages > 1 && <div className="entry-pages" role="group" aria-label="Entry pages">
      <button type="button" className="button secondary" disabled={activePage === 1} onClick={() => goTo(activePage - 1)}>Previous</button>
      <span>Page {activePage} of {pages}</span>
      <button type="button" className="button secondary" disabled={activePage === pages} onClick={() => goTo(activePage + 1)}>Next</button>
    </div>}
    {current && <ReceiptDetails key={current.id} item={current} onReceipts={setRows}
      canEdit={canEdit} Modal={Modal} reportCategories={[...choices]} onClose={() => setSelected(null)}
      onRefresh={saved => {
        onSaved({ ...saved, category_label: choices.get(saved.category) })
        reload()
      }}/>}
  </section>
}
