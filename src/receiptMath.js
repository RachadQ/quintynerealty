export function reviewReceipt(receipt) {
  const items = (receipt.line_items || [])
    .filter(row => row.description !== 'Taxes (adjust to business portion)')
    .map(row => ({ taxable: true, included: true, ...row }))
  const tax = receipt.suggested_hst_amount ?? receipt.hst_amount
  const total = receipt.suggested_amount ?? receipt.amount
  let rate = ''
  if (receipt.hst_rate_bps != null) rate = receipt.hst_rate_bps / 100
  else if (tax === 0 || receipt.receipt_tax_amount === 0) rate = 0
  else if (tax > 0 && total > tax) {
    const percent = 100 * tax / (total - tax)
    rate = Math.abs(percent - Math.round(percent)) < 0.05 ? Math.round(percent) : Number(percent.toFixed(2))
  }
  return { items, rate }
}

export function totals({ items, rate }, all = false) {
  let subtotal = 0, taxable = 0
  for (const row of items) {
    if (!all && !row.included) continue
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
    line_items: review.items.map(row => ({ ...row, amount: Number(row.amount) })),
    hst_rate_bps: totals(review).bps,
  }
}
