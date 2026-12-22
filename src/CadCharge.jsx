import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cadPurchase, totals } from './receiptMath'

export function useCadCharge(review, original, detectedHst) {
  const [charge, setCharge] = useState('')
  const [mode, setMode] = useState('')
  const [tax, setTax] = useState('')
  const treatment = mode || (Number(detectedHst) > 0 ? 'included' : detectedHst === 0 ? 'none' : '')
  const result = treatment ? cadPurchase(review, original, charge, treatment, tax) : { error: 'Choose the Canadian HST treatment.' }
  return { charge, setCharge, treatment, setMode, tax, setTax, result,
    reset() { setCharge(''); setMode(''); setTax('') } }
}

export default function CadCharge({ state }) {
  const { charge, setCharge, treatment, setMode, tax, setTax, result } = state
  return <section className="cad-charge">
    <label>Actual charge in CAD (including tax)
      <input required autoComplete="off" type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="Enter the exact CAD charge"
        value={charge} onChange={e => setCharge(e.target.value)}/>
      <small>Use the posted amount from your statement. No exchange rate is applied.</small>
    </label>
    <label>Canadian HST on the full purchase
      <select required value={treatment} onChange={e => setMode(e.target.value)}>
        <option value="">Choose HST treatment</option>
        <option value="included">13% included on taxable items</option>
        <option value="none">No Canadian HST</option>
        <option value="manual">Enter exact CAD HST</option>
      </select>
    </label>
    {treatment === 'manual' && <label>HST included (CAD)
      <input required type="number" inputMode="decimal" min="0" max={charge || undefined} step="0.01" value={tax} onChange={e => setTax(e.target.value)}/>
    </label>}
    <small>Check the full item list. The CAD charge is split across items by their original prices. Only selected items are recorded.</small>
    <p role="status">{result.error || 'Business total CAD ' + result.amount.toFixed(2) + ' · HST ' + result.hst_amount.toFixed(2) + ' · Before tax ' + (result.amount - result.hst_amount).toFixed(2)}</p>
  </section>
}

export function CadConfirmation({ review, original, currency, detectedHst, busy, onCancel, onConfirm }) {
  const dialog = useRef(null)
  const [charge, setCharge] = useState('')
  const [tax, setTax] = useState('')
  const business = review.items.length ? totals(review) : null
  const mode = business ? 'reviewed' : tax !== '' ? 'manual' : detectedHst === 0 ? 'none' : 'included'
  const result = cadPurchase(review, original, charge, mode, tax)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return createPortal(<dialog className="total-editor" ref={dialog} aria-label="Confirm purchase"
    onCancel={event => { event.preventDefault(); if (!busy) onCancel() }}>
    <form className="form" onSubmit={event => {
      event.preventDefault()
      event.stopPropagation()
      if (!busy && !result.error) onConfirm(result)
    }}>
      <h3>Confirm purchase</h3>
      <p>Original charge: {original} {currency}</p>
      {business && <p>Reviewed business total {business.total} {currency} including {business.tax} {currency} HST.
        Use Back to edit these amounts.</p>}
      <label>Posted total in CAD
        <input required disabled={busy} type="number" min="0.01" step="0.01" inputMode="decimal"
          value={charge} onChange={e => setCharge(e.target.value)}/>
        <small>Enter the full charge from your statement, including tax.</small>
      </label>
      {!business && <label>HST included in CAD
        <input disabled={busy} type="number" min="0" max={charge || undefined} step="0.01" inputMode="decimal"
          required={detectedHst == null} value={tax} onChange={e => setTax(e.target.value)}/>
        <small>{detectedHst == null ? 'Enter the tax amount or zero.' :
          detectedHst === 0 ? 'Leave blank for no HST.' : 'Leave blank for 13% included on taxable items. Enter 0 for no HST.'}</small>
      </label>}
      {charge && <p role="status">{result.error || `Business total ${result.amount.toFixed(2)} CAD including ${result.hst_amount.toFixed(2)} CAD HST`}</p>}
      <footer>
        <button type="button" className="button secondary" disabled={busy} onClick={onCancel}>Back</button>
        <button className="button" disabled={busy || !!result.error}>{busy ? 'Uploading...' : 'Confirm & upload'}</button>
      </footer>
    </form>
  </dialog>, document.body)
}
