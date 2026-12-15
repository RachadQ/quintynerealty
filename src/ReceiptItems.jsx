import { totals } from './receiptMath'

export default function ReceiptItems({ review, onChange, currency, original, reviewed, onReview }) {
  const { items, rate } = review
  const business = totals(review)
  const full = totals(review, true)
  const change = patch => { onChange({ ...review, ...patch }); onReview(false) }
  const update = (index, patch) => change({ items: items.map((row, i) => i === index ? { ...row, ...patch } : row) })
  return <section className="receipt-item-review">
    <h3>Review purchased items</h3>
    <p>Enter prices before HST and discounts as negative amounts. Uncheck Business for personal items and Taxable for exempt items or tips.</p>
    {items.map((row, i) => <div className="receipt-item-row" key={i}>
      <div>
        <label className="receipt-item-check"><input type="checkbox" checked={row.included} onChange={e => update(i, { included: e.target.checked })}/>Business</label>
        <label className="receipt-item-check"><input type="checkbox" checked={row.taxable} onChange={e => update(i, { taxable: e.target.checked })}/>Taxable</label>
      </div>
      <label>Description<input required value={row.description} maxLength={300} onChange={e => update(i, { description: e.target.value })}/></label>
      <label>Before HST<input required type="number" min="-1000000" max="1000000" step="0.01" value={row.amount} onChange={e => update(i, { amount: e.target.value })}/></label>
      <button type="button" className="button secondary" onClick={() => change({ items: items.filter((_, j) => j !== i) })}>Remove</button>
    </div>)}
    <button type="button" className="button secondary" disabled={items.length >= 300}
      onClick={() => change({ items: [...items, { description: '', amount: '', included: true, taxable: true }] })}>Add item / discount</button>
    {items.length > 0 && <>
      <label>HST rate (%)<input required type="number" min="0" max="100" step="0.01" value={rate} placeholder="Enter rate" onChange={e => change({ rate: e.target.value })}/>
        <small>Check the suggested rate against the receipt. Enter 0 for no HST. List other taxes separately as non-taxable amounts.</small>
      </label>
      <div aria-live="polite">
        <p>Business subtotal {business.subtotal} {currency}</p>
        {rate !== '' && <>
          <p>Business HST {business.tax} {currency}</p>
          <strong>Business total {business.total} {currency}</strong>
          {original != null && original !== '' && Number(full.total) !== Number(original) &&
            <p role="status">All items including personal purchases total {full.total} {currency}. Check the difference against the original {Number(original).toFixed(2)} {currency}.</p>}
        </>}
        {Number(business.subtotal) < 0 && <p role="alert">Discounts exceed the selected purchases.</p>}
      </div>
      <label className="receipt-item-check"><input required type="checkbox" checked={reviewed} onChange={e => onReview(e.target.checked)}/>I checked the items, discounts and business HST.</label>
    </>}
  </section>
}
