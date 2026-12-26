import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { useLiveQuery } from './liveUpdates'
import { money } from './vendingPricing'

const endpoint = '/vending-machines/stock-review'
const views = { pending: 'Pending', confirmed: 'Confirmed', rejected: 'Rejected' }
const pageSize = 5

function StockLine({ line, onDecision, onPrice }) {
  const [name, setName] = useState(line.name || line.suggestion || line.description.slice(0, 120))
  const [barcode, setBarcode] = useState(line.barcode)
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(line.state === 'pending')
  const [source, setSource] = useState('')
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const lookup = async useAI => {
    setBusy('lookup'); setError(''); setResults(null)
    try {
      setResults(await api(endpoint + '/lookup', {
        method: 'POST', body: JSON.stringify({ name: query.trim(), use_ai: useAI }),
      }))
    } catch (e) { setError(e.message) }
    finally { setBusy('') }
  }
  const decide = async state => {
    setBusy(state); setError('')
    try {
      const saved = await api(endpoint + '/' + line.receipt_id + '/' + line.index, {
        method: 'PUT', body: JSON.stringify({ state, key: line.key, revision: line.revision,
          name: state === 'confirmed' ? name.trim() : null, barcode: barcode || null }),
      })
      onDecision({ ...line, ...saved })
    } catch (e) { setError(e.message); setBusy('') }
  }
  return <article className="stock-line">
    <div>
      <small>{line.vendor || 'Vending purchase'} · {line.date?.slice(0, 10) || 'Date unavailable'} · Line {line.index + 1}</small>
      <h4>{line.description}</h4>
      <strong>{money(line.pack_cents)} CAD before tax</strong>
      {!editing && line.name && <p>{line.name}</p>}
      {barcode && <a href={'https://world.openfoodfacts.org/product/' + barcode} target="_blank" rel="noreferrer">Open Food Facts · {barcode}</a>}
    </div>
    {editing ? <div>
      <label>Suggested product · Check before confirming
        <input maxLength={120} value={name} disabled={!!busy}
          onChange={e => { setName(e.target.value); setBarcode(null); setSource('') }}/>
      </label>
      {source && <small>{source === 'ai' ? 'AI suggestion. Verify the product before confirming.' : 'Catalog selection from Open Food Facts. Check the package.'}</small>}
      {!source && line.conflict && <small>Past purchases have different names. Check the product manually.</small>}
      {!source && !line.conflict && !line.suggestion && line.state === 'pending' && <small>No local match. Edit the receipt name or find a product.</small>}
      {!source && line.suggestion && name === line.suggestion && <small>{line.learned ? 'Suggested from an earlier confirmation' : line.common ? 'Suggested from common products' : 'Suggested from saved products'} · Verify the name.</small>}
      <div className="stock-actions">
        <button className="button" disabled={!!busy || !name.trim()} onClick={() => decide('confirmed')}>
          {busy === 'confirmed' ? 'Saving…' : 'Confirm stock'}
        </button>
        {line.state !== 'rejected' && <button className="button secondary" disabled={!!busy} onClick={() => decide('rejected')}>Reject</button>}
        <button className="text-button" disabled={!!busy} aria-expanded={searching}
          onClick={() => { setSearching(!searching); setQuery(name.replace(/\b\d{5,}\b/g, '').trim()); setResults(null) }}>
          {searching ? 'Close lookup' : 'Find product'}
        </button>
        {line.state !== 'pending' && <button className="text-button" disabled={!!busy} onClick={() => { setEditing(false); setSource(''); setName(line.name || line.description.slice(0, 120)); setBarcode(line.barcode); setSearching(false); setError('') }}>Cancel</button>}
      </div>
      {searching && <div className="stock-search">
        <label>Search name<input maxLength={120} value={query} disabled={!!busy}
          onChange={e => { setQuery(e.target.value); setResults(null) }}/></label>
        <small>Search sends only this name to Open Food Facts and, if no match returns, Gemini. Ask AI sends it directly to Gemini.</small>
        <div className="stock-actions">
          <button className="button secondary" disabled={!!busy || query.trim().length < 2} onClick={() => lookup(false)}>Search catalog</button>
          <button className="button secondary" disabled={!!busy || query.trim().length < 2} onClick={() => lookup(true)}>Ask AI</button>
        </div>
        {busy === 'lookup' && <p role="status">Looking for products…</p>}
        {results && <div role="status">
          <small>{results.source === 'ai' ? 'AI suggestion · Unverified. Check the package.' :
            results.source === 'catalog' ? 'Open Food Facts · Choose a match after checking size and barcode.' :
            'No suggestion available. Try a different name or enter it manually.'}</small>
          {results.matches.map(match => <button key={match.barcode || match.name} className="stock-match"
            onClick={() => { setSource(results.source); setName(match.name); setBarcode(match.barcode || null); setSearching(false) }}>
            {match.name} {match.quantity} {match.barcode && <small>{match.barcode}</small>}
          </button>)}
        </div>}
      </div>}
    </div> : <div className="stock-actions">
      {line.state === 'confirmed' && <button className="button" onClick={() => onPrice(line)}>Use in pricing</button>}
      <button className="button secondary" onClick={() => setEditing(true)}>Review again</button>
    </div>}
    {error && <p className="rfi-error" role="alert">{error}</p>}
  </article>
}

export default function VendingStockReview({ onPrice }) {
  const [rows, setRows] = useState(null)
  const [version, setVersion] = useState(0)
  const [view, setView] = useState('pending')
  const [page, setPage] = useState(0)
  const [error, setError] = useState('')
  const [last, setLast] = useState(null)
  const start = useRef(null)
  useLiveQuery(endpoint, data => {
    setRows(data)
    const count = data.filter(line => line.state === view).length
    setPage(current => Math.min(current, Math.max(0, Math.ceil(count / pageSize) - 1)))
  }, !!rows)
  useEffect(() => {
    const controller = new AbortController()
    setRows(null); setError(''); setLast(null)
    api(endpoint, { signal: controller.signal, cache: 'no-store' })
      .then(data => { if (!controller.signal.aborted) setRows(data) })
      .catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [version])
  const lines = rows?.filter(line => line.state === view) || []
  const pages = Math.ceil(lines.length / pageSize)
  const changePage = next => {
    setPage(next)
    start.current.scrollIntoView({ block: 'start' })
  }
  const decide = saved => {
    setRows(current => current.map(line => line.receipt_id === saved.receipt_id && line.index === saved.index ? saved : line))
    setLast(saved)
    if (saved.state !== view && lines.length === page * pageSize + 1 && page) setPage(page - 1)
  }
  return <section className="panel stock-review" ref={start} aria-label="Receipt stock review">
    <div className="section-head">
      <div><h3>Receipt stock review</h3>
        <p>Every new purchase stays pending until a super admin confirms or rejects it. Receipt totals stay unchanged.</p></div>
      <button className="button secondary" disabled={!rows && !error}
        onClick={() => { setPage(0); setVersion(v => v + 1) }}>Refresh</button>
    </div>
    {error ? <p role="alert">{error}</p> : !rows ? <p role="status">Loading receipt items…</p> : <>
      <div className="stock-actions" role="group" aria-label="Stock decisions">
        {Object.entries(views).map(([id, label]) => <button key={id} aria-pressed={view === id}
          className={'button' + (view === id ? '' : ' secondary')}
          onClick={() => { setView(id); setPage(0); setLast(null) }}>
          {label} ({rows.filter(line => line.state === id).length})
        </button>)}
      </div>
      {last && <div className="stock-actions stock-result" role="status">
        {last.state === 'confirmed' ? last.name + ' confirmed for stock.' : last.description + ' rejected.'}
        {last.state === 'confirmed' && <button className="button secondary" onClick={() => onPrice(last)}>Use in pricing</button>}
      </div>}
      {!lines.length && <p>{!rows.length ? 'Save a CAD vending expense with itemized purchases to review stock here.' :
        view === 'pending' ? 'All items reviewed.' : 'No items in this list.'}</p>}
      {lines.slice(page * pageSize, (page + 1) * pageSize).map(line =>
        <StockLine key={line.receipt_id + line.key + (line.revision || '')} line={line} onDecision={decide} onPrice={onPrice}/>)}
      {pages > 1 && <div className="stock-actions">
        <button className="button secondary" disabled={!page} onClick={() => changePage(page - 1)}>Previous</button>
        <span>Page {page + 1} of {pages}</span>
        <button className="button secondary" disabled={page + 1 >= pages} onClick={() => changePage(page + 1)}>Next</button>
      </div>}
    </>}
  </section>
}
