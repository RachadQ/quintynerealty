import { useState } from 'react'
import { cadPurchase } from './receiptMath'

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
