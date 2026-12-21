import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { api } from './api'
import { totals, correctBusinessTotal } from './receiptMath'

export const receiptCurrencies = ['CAD', 'USD', 'EUR', 'GBP', 'AUD', 'NZD', 'MXN', 'JPY', 'INR', 'CNY', 'CHF', 'Other']

function TotalEditor({ review, currency, onCurrencyChange, onApply, onClose }) {
  const dialog = useRef(null)
  const business = totals(review)
  const [price, setPrice] = useState(business.total)
  const [code, setCode] = useState(currency)
  const [tax, setTax] = useState(business.manual ? business.tax : '')
  const [editingTax, setEditingTax] = useState(false)
  const result = correctBusinessTotal(review, price, tax)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return createPortal(<dialog className="total-editor" ref={dialog} aria-label="Edit business total" onCancel={onClose}>
    <form className="form" onSubmit={event => {
      event.preventDefault()
      event.stopPropagation()
      if (result.error) return
      if (code !== currency) onCurrencyChange(code)
      onApply(result.next)
    }}>
      <h3>Edit business total</h3>
      <label>Business total including HST
        <input required type="number" min="0" step="0.01" inputMode="decimal" value={price}
          onFocus={e => e.target.select()} onChange={e => setPrice(e.target.value)}/>
      </label>
      {onCurrencyChange && <label>Currency
        <select value={code} onChange={e => setCode(e.target.value)}>
          {receiptCurrencies.map(value => <option key={value}>{value}</option>)}
        </select>
        <small>Changes the currency for the whole receipt. No exchange rate is applied.</small>
      </label>}
      <label>Business HST ({code})
        <input type="number" inputMode="decimal" min="0" step="0.01"
          value={tax || (editingTax ? '' : result.tax ?? '')}
          onFocus={e => e.target.select()} onBlur={() => setEditingTax(false)}
          onChange={e => { setEditingTax(true); setTax(e.target.value) }}/>
        <small>{tax === '' ? 'Calculated from the total. Enter an exact tax amount to override.' : 'Manual HST stays fixed. Clear to recalculate.'}</small>
      </label>
      {result.error ? <p role="alert">{result.error}</p> : <p role="status">Before HST: {result.subtotal} {code}. Selected item prices will adjust proportionally.</p>}
      {code !== 'CAD' && <small>The actual CAD charge and Canadian HST are entered separately below the item review.</small>}
      <footer>
        <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button className="button" disabled={!!result.error}>Apply changes</button>
      </footer>
    </form>
  </dialog>, document.body)
}

// Serialize rapid Remove/Add back clicks, including across modal remounts.
const pending = new Map()

export function waitForReview(path) {
  return pending.get(path)
}

export default function ReceiptItems({ draftPath, onDraft, review, onChange, currency, original, onCurrencyChange }) {
  const [editingTotal, setEditingTotal] = useState(false)
  const { items, rate } = review
  const [status, setStatus] = useState('')
  const saveSelection = items => {
    const next = { ...review, rate: business.bps / 100, items }
    change(next)
    if (!draftPath) {
      setStatus('This change will be saved when you confirm the receipt.')
      return
    }
    const draft = { items: next.items, rate: next.rate, use_rate: next.use_rate, hst_override: next.hst_override }
    onDraft(draft)
    setStatus('Saving item selection...')
    const body = JSON.stringify(draft)
    const save = async () => {
      await api(draftPath, { method: 'PATCH', body, keepalive: body.length < 30000 })
    }
    const request = (pending.get(draftPath) || Promise.resolve()).then(save, save)
    pending.set(draftPath, request)
    const finish = message => {
      if (pending.get(draftPath) !== request) return
      pending.delete(draftPath)
      setStatus(message)
    }
    request.then(() => finish(draftPath.startsWith('/receipts/preview/') ? 'Draft saved. Select Confirm & upload to include this receipt in financial reports.' : 'Selection saved as a draft. Select Save receipt details to update financial reports.'), () => finish('Could not save item selection. Confirm the receipt before closing.'))
  }
  const [taxCleared, setTaxCleared] = useState(false)
  const [editingRate, setEditingRate] = useState(false)
  const business = totals(review)
  const check = review.hstCheck
  const canMatch = ['unique', 'ai'].includes(check?.item_match) && items.length === review.scannedItems?.length &&
    items.every((row, i) => row.description === review.scannedItems[i].description &&
      Number(row.amount) === Number(review.scannedItems[i].amount))
  const matched = canMatch && items.every((row, i) => row.taxable === review.scannedItems[i].taxable)
  const applyMatch = () => saveSelection(items.map((row, i) => ({ ...row, taxable: review.scannedItems[i].taxable })))
  const toggle = index => saveSelection(items.map((row, i) => i === index ? { ...row, removed: !row.removed } : row))
  const change = patch => onChange({ ...review, ...patch })
  const update = (index, patch) => change({ items: items.map((row, i) => i === index ? { ...row, ...patch } : row) })
  return <section className="receipt-item-review">
    <h3>Review purchased items</h3>
    {check && <div className="receipt-tax-check" role="status">
      <strong>Check the HST breakdown</strong>
      <div>{check.rows.map(row => row.base.toFixed(2) + ' ' + currency + ' at ' + row.rate + '%').join(' + ')}
        {check.subtotal != null && <> / Receipt subtotal {check.subtotal.toFixed(2)} {currency}</>}</div>
      {!check.verified ? 'Could not verify the tax against the receipt total. Check the taxable items and enter the actual HST.' :
        <>Receipt HST is {check.tax.toFixed(2)} {currency}. {business.usePrinted ? 'Applied to the full receipt.' :
          items.length ? 'Check Business HST for your selected items.' : 'Check the HST amount below.'}</>}
      {check.exempt_amount != null && <div>
        <strong>{check.exempt_amount.toFixed(2)} {currency} without HST on the original receipt.</strong>
        {canMatch ? <>
          <div>{check.item_match === 'ai' ? 'AI matched the tax marks in the image to the printed amounts. ' :
            check.match_source === 'codes' ? 'Receipt codes and prices match. ' : 'Only one combination of prices matches. '}{matched ? 'Taxable is unchecked for these items.' : 'Review these suggested non-taxable items.'} Verify against the original.</div>
          <ul>{check.exempt_indices.map(i => <li key={i}>{items[i].description} ({Number(items[i].amount).toFixed(2)} {currency})</li>)}</ul>
          {!matched && <button type="button" className="button secondary" onClick={applyMatch}>Apply suggested tax settings</button>}
        </> : check.item_match === 'ambiguous'
          ? ' Several combinations match. Check the tax codes on the original before changing Taxable.'
          : ' Review the Taxable boxes against the original.'}
      </div>}
    </div>}
    <p>Enter prices before HST and discounts as negative amounts. Select Business for items to include in the total. Uncheck Taxable for exempt items or tips.</p>
    <div role="status" className="receipt-selection-status">{status || "Removed items stay gray until you select Add back."}</div>
    {items.map((row, i) => <div className={row.removed ? "receipt-item-row is-removed" : "receipt-item-row"} key={i}>
      <div>
        <label className="receipt-item-check"><input type="checkbox" disabled={row.removed} checked={!row.removed && row.included} onChange={e => update(i, { included: e.target.checked })}/>Business</label>
        <label className="receipt-item-check"><input type="checkbox" disabled={row.removed} checked={!row.removed && row.taxable} onChange={e => update(i, { taxable: e.target.checked })}/>Taxable</label>
      </div>
      <label><span className="field-caption">Description</span>{row.removed && <span className="removed-note">Removed from totals</span>}<input disabled={row.removed} required value={row.description} maxLength={300} onChange={e => update(i, { description: e.target.value })}/></label>
      <label><span className="field-caption">Before HST ({currency})</span><input disabled={row.removed} required type="number" min="-1000000" max="1000000" step="0.01" value={row.amount} onChange={e => update(i, { amount: e.target.value })}/></label>
      <button type="button" className="button secondary" onClick={() => toggle(i)}>{row.removed ? "Add back" : "Remove"}</button>
    </div>)}
    <button type="button" className="button secondary" disabled={items.length >= 300}
      onClick={() => change({ items: [...items, { description: '', amount: '', included: true, taxable: true }] })}>Add item / discount</button>
    {items.length > 0 && <>
      <label className="receipt-hst-rate"><span className="field-caption">HST rate (%)</span><input required type="number" min="0" max="100" step="0.01" disabled={business.manual} value={editingRate ? rate : business.bps / 100} placeholder="13" onFocus={() => setEditingRate(true)} onBlur={() => setEditingRate(false)} onChange={e => change({ rate: e.target.value, use_rate: true })}/>
        <small>{business.manual ? 'Manual HST replaces the rate calculation.' : business.usePrinted ? 'Using receipt HST. Change the rate to recalculate from items.' : 'Defaults to 13%. Enter 0 for no HST.'}</small>
      </label>
      <label className="receipt-hst-rate receipt-hst-amount">
        <span className="field-caption">Business HST ({currency})</span>
        <input type="number" inputMode="decimal" min="0" step="0.01"
          value={business.manual ? review.hst_override : taxCleared ? '' : business.tax}
          onFocus={e => e.target.select()}
          onBlur={() => setTaxCleared(false)}
          onChange={e => { setTaxCleared(e.target.value === ''); change({ hst_override: e.target.value }) }}/>
        <small>{business.manual ? 'Manual override active. This amount stays fixed when you change items.' :
          'Enter an amount, including 0, to override the calculated HST.'}</small>
      </label>
      {(business.manual || business.usePrinted) && <button type="button" className="button secondary"
        onClick={() => change({ hst_override: '', use_rate: true })}>
        Use {business.bps / 100}% ({business.percentageTax} {currency})
      </button>}
      <div aria-live="polite">
        <dl className="receipt-totals">
          <div><dt>Business subtotal</dt><dd>{business.subtotal} {currency}</dd></div>
          <div><dt>Taxable items</dt><dd>{business.taxable} {currency}</dd></div>
          <div><dt>Non-taxable items</dt><dd>{business.exempt} {currency}</dd></div>
          <div><dt>Business HST ({business.manual ? 'manual' : business.usePrinted ? 'receipt' : `${business.bps / 100}%`})</dt><dd>{business.tax} {currency}</dd></div>
          <div className="receipt-grand-total"><dt>Business total</dt><dd>
            <button type="button" className="edit-business-total" onClick={() => setEditingTotal(true)}>
              {business.total} {currency} · Edit
            </button>
          </dd></div>
        </dl>
        {editingTotal && <TotalEditor review={review} currency={currency} onCurrencyChange={onCurrencyChange}
          onClose={() => setEditingTotal(false)} onApply={next => {
            onChange(next)
            setEditingTotal(false)
            setStatus(`Updated from ${business.total} ${currency} (HST ${business.tax} ${currency}). Save or confirm to record changes.`)
          }}/>}
        {original != null && original !== '' && Number(business.total) !== Number(original) &&
          <p role="status">Business total is {Math.abs(Number(business.total) - Number(original)).toFixed(2)} {currency} {Number(business.total) < Number(original) ? "below" : "above"} the original receipt total of {Number(original).toFixed(2)} {currency}.</p>}
        {Number(business.subtotal) < 0 && <p role="alert">Discounts exceed the selected purchases.</p>}
      </div>
    </>}
  </section>
}
