import { useEffect, useState } from 'react'
import { api } from './api'
import { businessActivityLabel } from './businessActivities'
import { ReceiptDetails } from './ReceiptsView'

const cad = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' })
const amount = value => value == null ? 'Unknown' : cad.format(value)

export default function ReportEntries({ year, activity, canEdit, Modal, categories, onSaved }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState(null)
  const [search, setSearch] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams()
    if (year !== 'all') params.set('year', year)
    if (activity) params.set('business_activity', activity)
    setError('')
    setRows(null)
    api('/receipts?' + params, { signal: controller.signal, cache: 'no-store' })
      .then(items => {
        if (!controller.signal.aborted) setRows(items.filter(item =>
          item.document_type === 'receipt' && (!item.currency || item.currency === 'CAD')))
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
  const query = search.trim().toLowerCase()
  const shown = rows.filter(row => [row.vendor, row.filename, row.invoice_number, choices.get(row.category), row.memo]
    .some(value => !query || value?.toLowerCase().includes(query)))
  const current = rows.find(row => row.id === selected)
  return <section className="report-entries panel" aria-label="Report entries">
    <label>Search entries
      <input type="search" placeholder="Vendor, invoice, category or memo" value={search} onChange={e => setSearch(e.target.value)}/>
    </label>
    <p role="status">{shown.length} {shown.length === 1 ? 'entry' : 'entries'} · CAD · Profit and loss uses amounts before HST.</p>
    {!shown.length && <p>{query ? 'No entries match your search.' : 'No saved entries for these filters.'}</p>}
    {shown.map(item => <button key={item.id} type="button" className="report-entry" onClick={() => setSelected(item.id)}>
      <span>
        <strong>{item.vendor || item.filename || 'Unknown vendor'}</strong>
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
    {current && <ReceiptDetails key={current.id} item={current} onReceipts={setRows}
      canEdit={canEdit} Modal={Modal} reportCategories={[...choices]} onClose={() => setSelected(null)}
      onRefresh={saved => {
        onSaved({ ...saved, category_label: choices.get(saved.category) })
        reload()
      }}/>}
  </section>
}
