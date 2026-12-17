export function reviewReceipt(receipt) {
  const items = (receipt.line_items || [])
    .filter(row => row.description !== 'Taxes (adjust to business portion)')
    .map(row => ({ taxable: true, included: true, ...row }))
  // Only a saved receipt has a reviewed rate. OCR rates are suggestions.
  const rate = receipt.id && receipt.hst_rate_bps != null ? receipt.hst_rate_bps / 100 : 13
  return { items, rate, hst_override: receipt.hst_override ?? '' }
}

export function totals({ items, rate, hst_override }) {
  let subtotal = 0, taxable = 0
  for (const row of items) {
    if (row.removed || !row.included) continue
    const cents = Math.round(Number(row.amount) * 100)
    subtotal += cents
    if (row.taxable) taxable += cents
  }
  const bps = Math.round(Number(rate === '' || rate == null ? 13 : rate) * 100)
  const automatic = Math.floor((Math.max(0, taxable) * bps + 5000) / 10000)
  const manual = hst_override != null && hst_override !== ''
  const tax = manual ? Math.round(Number(hst_override) * 100) : automatic
  return { manual, automaticTax: (automatic / 100).toFixed(2), subtotal: (subtotal / 100).toFixed(2), tax: (tax / 100).toFixed(2),
    total: ((subtotal + tax) / 100).toFixed(2), bps }
}

export function itemPayload(review) {
  return {
    line_items: review.items.filter(row => !row.removed || (row.description.trim() && row.amount !== "")).map(row => ({ ...row, amount: Number(row.amount) })),
    hst_rate_bps: totals(review).bps,
    hst_override: review.hst_override === '' || review.hst_override == null ? null : Number(review.hst_override),
  }
}
