export const blankProduct = {
  name: '', machine_id: '', pack_cents: '', units: '', purchase_tax_bps: '13', sale_tax_bps: '13',
  recover_tax: false, extra_cents: '0', margin_bps: '50', price_cents: '',
}

export const money = cents => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100)

export function productForm(row) {
  const form = {}
  for (const key of Object.keys(blankProduct)) {
    const value = row[key]
    form[key] = value == null ? '' : /_(cents|bps)$/.test(key) ? String(value / 100) : value
  }
  return form
}

export function productPayload(form) {
  const row = { ...form, name: form.name.trim(), machine_id: form.machine_id || null, units: Number(form.units) }
  for (const key of Object.keys(form)) {
    if (/_(cents|bps)$/.test(key)) row[key] = form[key] === '' ? null : Math.round(Number(form[key]) * 100)
  }
  return row
}

// Retain fractional cents per item. Rounding each unit first distorts a full pack's profit.
export function priceProduct(row) {
  const { pack_cents: pack, units, purchase_tax_bps: buyTax, sale_tax_bps: sellTax,
    margin_bps: margin, extra_cents: extra, price_cents: custom } = row
  if (!(pack > 0 && units > 0 && Number.isInteger(units)) ||
      [buyTax, sellTax, margin, extra].some(v => !Number.isInteger(v) || v < 0) ||
      margin > 9900 || buyTax > 10000 || sellTax > 10000 || (custom != null && !(custom > 0))) return null
  const tax = Math.round(pack * buyTax / 10000)
  const paid = pack + tax
  const cost = (row.recover_tax ? pack : paid) + extra * units
  const unitCost = cost / units
  const grossAtTarget = unitCost * (10000 + sellTax) / (10000 - margin)
  const suggested = Math.ceil(grossAtTarget / 25 - 1e-10) * 25
  function scenario(price) {
    const revenue = price * 10000 / (10000 + sellTax)
    const profit = revenue - unitCost
    return { price, revenue, profit, margin: 100 * profit / revenue, packProfit: profit * units }
  }
  const selected = scenario(custom ?? suggested)
  const options = [suggested - 25, suggested, suggested + 25].filter(price => price > 0).map(scenario)
  return { tax, paid, unitCost, suggested, selected, options }
}
