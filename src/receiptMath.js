export function reviewReceipt(receipt) {
  const items = (receipt.line_items || [])
    .filter(row => row.description !== 'Taxes (adjust to business portion)')
    .map(row => ({ taxable: true, included: true, ...row }))
  // Only a saved receipt has a reviewed rate. OCR rates are suggestions.
  const rate = receipt.id && receipt.hst_rate_bps != null ? receipt.hst_rate_bps / 100 : 13
  return { items, rate }
}

export function totals({ items, rate }, all = false) {
  let subtotal = 0, taxable = 0
  for (const row of items) {
    if (row.removed || (!all && !row.included)) continue
    const cents = Math.round(Number(row.amount) * 100)
    subtotal += cents
    if (row.taxable) taxable += cents
  }
  const bps = Math.round(Number(rate) * 100)
  const tax = Math.floor((Math.max(0, taxable) * bps + 5000) / 10000)
  return { subtotal: (subtotal / 100).toFixed(2), tax: (tax / 100).toFixed(2),
    total: ((subtotal + tax) / 100).toFixed(2), bps }
}

export function itemPayload(review) {
  return {
    line_items: review.items.filter(row => !row.removed || (row.description.trim() && row.amount !== "")).map(row => ({ ...row, amount: Number(row.amount) })),
    hst_rate_bps: totals(review).bps,
  }
}
