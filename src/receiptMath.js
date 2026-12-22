export function reviewReceipt(receipt) {
  const items = (receipt.line_items || [])
    .filter(row => row.description !== 'Taxes (adjust to business portion)')
    .map(row => ({ taxable: true, included: true, ...row }))
  // Only a saved receipt has a reviewed rate. OCR rates are suggestions.
  const rate = receipt.id && receipt.hst_rate_bps != null ? receipt.hst_rate_bps / 100 : 13
  return { items, rate, hst_override: receipt.hst_override ?? '' }
}

export function totals({ items, rate, hst_override, use_rate, hstCheck, receiptTotal, scannedItems }) {
  let subtotal = 0, taxable = 0
  for (const row of items) {
    if (row.removed || !row.included) continue
    const cents = Math.round(Number(row.amount) * 100)
    subtotal += cents
    if (row.taxable) taxable += cents
  }
  const bps = Math.round(Number(rate === '' || rate == null ? 13 : rate) * 100)
  // The printed charge belongs to the full receipt only.
  const percentageTax = Math.floor((Math.max(0, taxable) * bps + 5000) / 10000)
  const usePrinted = !use_rate && hstCheck?.verified &&
    percentageTax !== Math.round(hstCheck.tax * 100) && Number(receiptTotal) === hstCheck.total &&
    subtotal === Math.round(hstCheck.subtotal * 100) && bps === 1300 &&
    items.length === scannedItems?.length && items.every((row, index) =>
      row.included && !row.removed && row.taxable === (scannedItems[index].taxable ?? true) &&
      Number(row.amount) === Number(scannedItems[index].amount))
  const automatic = usePrinted ? Math.round(hstCheck.tax * 100) : percentageTax
  const manual = hst_override != null && hst_override !== ''
  const tax = manual ? Math.round(Number(hst_override) * 100) : automatic
  return { manual, taxable: (taxable / 100).toFixed(2), exempt: ((subtotal - taxable) / 100).toFixed(2),
    percentageTax: (percentageTax / 100).toFixed(2), usePrinted: usePrinted && !manual, automaticTax: (automatic / 100).toFixed(2), subtotal: (subtotal / 100).toFixed(2), tax: (tax / 100).toFixed(2),
    total: ((subtotal + tax) / 100).toFixed(2), bps }
}

// Split a corrected tax-inclusive price across selected lines using cumulative
// rounding so cents add up exactly. Leave excluded and removed lines alone.
export function correctBusinessTotal(review, price, manualTax) {
  const current = totals(review)
  const cents = value => Math.round(Number(value) * 100)
  const gross = cents(price)
  const base = cents(current.subtotal)
  const selected = row => row.included && !row.removed
  const rows = review.items.filter(selected)
  if (!rows.length || rows.some(row => row.amount === '') || base < 0 || (!base && rows.length > 1))
    return { error: 'Check the selected item prices before changing the total.' }
  if (price === '' || !Number.isSafeInteger(gross) || gross < 0)
    return { error: 'Enter a business total of zero or more.' }
  const taxable = base ? Math.max(0, cents(current.taxable)) / base : Number(rows[0].taxable)
  const factor = taxable * current.bps
  const tax = manualTax !== '' ? cents(manualTax) : gross === cents(current.total) && !current.manual
    ? cents(current.tax) : Math.round(gross * factor / (10000 + factor))
  if (!(tax >= 0 && tax <= gross)) return { error: 'HST must be between zero and the business total.' }
  let running = 0, allocated = 0
  const items = review.items.map(row => {
    if (!selected(row)) return row
    running += cents(row.amount)
    const next = base ? Math.round(running / base * (gross - tax)) : gross - tax
    const amount = (next - allocated) / 100
    allocated = next
    return { ...row, amount }
  })
  if (items.some(row => selected(row) && Math.abs(row.amount) > 1000000))
    return { error: 'An adjusted price exceeds the item limit.' }
  const next = { ...review, items, hst_override: '' }
  if (manualTax !== '' || cents(totals(next).tax) !== tax) next.hst_override = (tax / 100).toFixed(2)
  return { next, tax: (tax / 100).toFixed(2), subtotal: ((gross - tax) / 100).toFixed(2) }
}

export function itemPayload(review) {
  const business = totals(review)
  return {
    line_items: review.items.filter(row => !row.removed || (row.description.trim() && row.amount !== "")).map(row => ({ ...row, amount: Number(row.amount) })),
    hst_rate_bps: business.bps,
    hst_override: business.manual || business.usePrinted ? Number(business.tax) : null,
  }
}

// Allocate the statement charge in cents, keeping the original item prices for review.
export function cadPurchase(review, sourceTotal, charge, taxMode, enteredTax) {
  const cents = value => Math.round(Number(value) * 100)
  const gross = cents(charge)
  if (!(gross > 0) || !(cents(sourceTotal) > 0)) return { error: 'Enter both the original total and your actual CAD charge.' }
  const rows = review.items.filter(row => !row.removed)
  // Removing every line is different from a manual upload with no scanned items.
  if (!rows.length && review.items.length) {
    const payload = itemPayload({ items: review.items, rate: review.rate, hst_override: 0 })
    if (!payload.line_items.length) return { error: 'Add a valid item or restore a removed item.' }
    return { ...payload, receipt_total: gross / 100, amount: 0, hst_amount: 0 }
  }
  const sum = lines => lines.reduce((n, row) => n + cents(row.amount), 0)
  const base = rows.length ? sum(rows) : 1
  const taxable = rows.length ? Math.max(0, sum(rows.filter(row => row.taxable))) : 1
  if (!(base > 0)) return { error: 'Check the original item amounts before converting.' }
  const selected = rows.filter(row => row.included)
  const full = rows.length === selected.length
  const business = taxMode === 'reviewed' ? totals(review) : null
  const rate = business ? business.bps / 100 : taxMode === 'none' ? 0 : 13
  let tax, businessTax
  if (business) {
    // The reviewed HST belongs only to the selected items. Allocate the posted
    // charge using that exact tax, including manual, printed and zero amounts.
    const selectedTax = selected.length ? cents(business.tax) : 0
    const excludedBase = sum(rows.filter(row => !row.included && row.taxable))
    const excludedTax = Math.round(Math.max(0, excludedBase) * business.bps / 10000)
    const reviewedGross = base + selectedTax + excludedTax
    tax = Math.round(gross * (selectedTax + excludedTax) / reviewedGross)
    businessTax = Math.round(gross * selectedTax / reviewedGross)
  } else {
    tax = taxMode === 'manual' ? cents(enteredTax) :
      Math.round(gross * rate * taxable / (100 * base + rate * taxable))
    businessTax = full ? tax : taxable ? Math.round(tax * Math.max(0, sum(selected.filter(row => row.taxable))) / taxable) : 0
  }
  if ((taxMode === 'manual' && enteredTax === '') || !(tax >= 0 && tax <= gross)) {
    return { error: 'Enter the Canadian HST included in your charge.' }
  }
  let running = 0, allocated = 0
  const items = review.items.map(row => {
    const value = cents(row.amount)
    if (row.removed) return { ...row, amount: Math.round(value * (gross - tax) / base) / 100 }
    running += value
    const next = Math.round(running * (gross - tax) / base)
    const amount = (next - allocated) / 100
    allocated = next
    return { ...row, amount }
  })
  const net = rows.length ? sum(items.filter(row => row.included && !row.removed)) : gross - tax
  if (net < 0) return { error: 'Check the selected business items.' }
  return {
    receipt_total: gross / 100, amount: (net + businessTax) / 100, hst_amount: businessTax / 100,
    ...(rows.length ? itemPayload({ items, rate, hst_override: businessTax / 100 }) : {}),
  }
}
