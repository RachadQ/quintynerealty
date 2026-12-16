import { useState } from 'react'
import { api } from './api'
import { totals } from './receiptMath'

// Serialize rapid Remove/Add back clicks, including across modal remounts.
const pending = new Map()

export function waitForReview(path) {
  return pending.get(path)
}

export default function ReceiptItems({ draftPath, onDraft, review, onChange, currency, original, reviewed, onReview }) {
  const { items, rate } = review
  const [status, setStatus] = useState('')
  const toggle = index => {
    const next = { ...review, items: items.map((row, i) => i === index ? { ...row, removed: !row.removed } : row) }
    change(next)
    if (!draftPath) {
      setStatus('This change will be saved when you confirm the receipt.')
      return
    }
    onDraft(next)
    setStatus('Saving item selection...')
    const body = JSON.stringify(next)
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
    request.then(() => finish('Item selection saved.'), () => finish('Could not save item selection. Confirm the receipt before closing.'))
  }
  const business = totals(review)
  const full = totals(review, true)
  const change = patch => { onChange({ ...review, ...patch }); onReview(false) }
  const update = (index, patch) => change({ items: items.map((row, i) => i === index ? { ...row, ...patch } : row) })
  return <section className="receipt-item-review">
    <h3>Review purchased items</h3>
    <p>Enter prices before HST and discounts as negative amounts. Uncheck Business for personal items and Taxable for exempt items or tips.</p>
    {status && <p role="status">{status}</p>}
    {items.map((row, i) => <div className={row.removed ? "receipt-item-row is-removed" : "receipt-item-row"} key={i}>
      <div>
        <label className="receipt-item-check"><input type="checkbox" disabled={row.removed} checked={!row.removed && row.included} onChange={e => update(i, { included: e.target.checked })}/>Business</label>
        <label className="receipt-item-check"><input type="checkbox" disabled={row.removed} checked={!row.removed && row.taxable} onChange={e => update(i, { taxable: e.target.checked })}/>Taxable</label>
      </div>
      <label>Description<input disabled={row.removed} required value={row.description} maxLength={300} onChange={e => update(i, { description: e.target.value })}/></label>
      <label>Before HST<input disabled={row.removed} required type="number" min="-1000000" max="1000000" step="0.01" value={row.amount} onChange={e => update(i, { amount: e.target.value })}/></label>
      <button type="button" className="button secondary" onClick={() => toggle(i)}>{row.removed ? "Add back" : "Remove"}</button>
    </div>)}
    <button type="button" className="button secondary" disabled={items.length >= 300}
      onClick={() => change({ items: [...items, { description: '', amount: '', included: true, taxable: true }] })}>Add item / discount</button>
    {items.length > 0 && <>
      <label className="receipt-hst-rate">HST rate (%)<input required type="number" min="0" max="100" step="0.01" value={rate} placeholder="Enter rate" onChange={e => change({ rate: e.target.value })}/>
        <small>The default is 13%. Change it to match the receipt or enter 0 for no HST. List other taxes separately as non-taxable amounts.</small>
      </label>
      <div aria-live="polite">
        <dl className="receipt-totals">
          <div><dt>Business subtotal</dt><dd>{business.subtotal} {currency}</dd></div>
          {rate !== '' && <>
            <div><dt>Business HST</dt><dd>{business.tax} {currency}</dd></div>
            <div className="receipt-grand-total"><dt>Business total</dt><dd>{business.total} {currency}</dd></div>
          </>}
        </dl>
        {rate !== '' && original != null && original !== '' && Number(full.total) !== Number(original) &&
          <p role="status">All items including personal purchases total {full.total} {currency}. Check the difference against the original {Number(original).toFixed(2)} {currency}.</p>}
        {Number(business.subtotal) < 0 && <p role="alert">Discounts exceed the selected purchases.</p>}
      </div>
      <label className="receipt-item-check"><input required type="checkbox" checked={reviewed} onChange={e => onReview(e.target.checked)}/>I checked the items, discounts and business HST.</label>
    </>}
  </section>
}
