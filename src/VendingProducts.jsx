import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { useLiveQuery } from './liveUpdates'
import VendingStockReview from './VendingStockReview'
import { blankProduct, money, priceProduct, productForm, productPayload } from './vendingPricing'

const endpoint = '/vending-machines/products'
const percent = n => n.toFixed(1) + '%'

function PriceSummary({ calculation, product, choose }) {
  if (!calculation) return <div className="price-summary price-empty">
    <h3>What should I charge?</h3>
    <p>Enter a pack price and quantity to see your cost, suggested price and profit per sale.</p>
  </div>
  const { paid, tax, unitCost, suggested, selected, options } = calculation
  return <div className="price-summary">
    <div aria-live="polite">
      <div className="price-suggestion">Suggested machine price<strong>{money(suggested)}</strong>
        <small>Includes sales tax. Rounded up to $0.25 increments for a {product.margin_bps / 100}% target margin.</small>
      </div>
      <dl>
        <div><dt>Purchase tax</dt><dd>{money(tax)}</dd></div>
        <div><dt>Pack paid incl. tax</dt><dd>{money(paid)}</dd></div>
        <div><dt>Paid per item</dt><dd>{money(paid / product.units)}</dd></div>
        <div><dt>Cost per item incl. extras</dt><dd>{money(unitCost)}</dd></div>
      </dl>
      <h3>At {money(selected.price)} per sale</h3>
      <dl>
        <div><dt>Revenue before sales tax</dt><dd>{money(selected.revenue)}</dd></div>
        <div><dt>Profit per item</dt><dd>{money(selected.profit)}</dd></div>
        <div><dt>Profit margin</dt><dd>{percent(selected.margin)}</dd></div>
        <div className={selected.profit < 0 ? 'loss' : 'income'}><dt>Profit if all {product.units} sell</dt><dd>{money(selected.packProfit)}</dd></div>
      </dl>
      {selected.profit < 0 && <p role="alert">This price loses money on each sale.</p>}
    </div>
    <h3>Compare prices</h3>
    <table><thead><tr><th>Price</th><th>Profit each</th><th>Margin</th></tr></thead>
      <tbody>{options.map(option => <tr key={option.price}>
        <td><button type="button" aria-pressed={option.price === selected.price}
          onClick={() => choose(option.price)}>{money(option.price)}</button></td>
        <td>{money(option.profit)}</td><td>{percent(option.margin)}</td>
      </tr>)}</tbody>
    </table>
    <small>Choose a price to try it. Profit assumes every item sells and only includes costs entered. Pack profit uses unrounded amounts.</small>
  </div>
}

export default function VendingProducts({ machines, can }) {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState(blankProduct)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState('')
  const editor = useRef(null)
  useLiveQuery(endpoint, setProducts, !loading && !editing && !busy)
  useEffect(() => {
    const controller = new AbortController()
    api(endpoint, { signal: controller.signal }).then(setProducts)
      .catch(e => { if (!controller.signal.aborted) setError(e.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])
  const product = productPayload(form)
  const calculation = priceProduct(product)
  const update = (key, value) => {
    setNotice('')
    setForm(current => ({ ...current, [key]: value }))
  }
  const open = row => {
    setEditing(row?.id || null)
    setForm(row ? productForm(row) : blankProduct)
    setError(''); setNotice('')
    editor.current?.scrollIntoView({ block: 'start' })
  }
  const priceStock = line => {
    if ((editing || form !== blankProduct) && !window.confirm('Replace the open pricing form with this item?')) return
    setEditing(null)
    setError('')
    setForm({ ...blankProduct, name: line.name, pack_cents: (line.pack_cents / 100).toFixed(2),
      purchase_tax_bps: line.tax_bps == null ? '' : String(line.tax_bps / 100) })
    setNotice('Check the receipt price and purchase tax. Enter the number of sellable items covered by this line before saving.')
    editor.current?.scrollIntoView({ block: 'start' })
  }
  const save = async event => {
    event.preventDefault()
    if (!calculation || busy || !product.name || !can(editing ? 'RECEIPTS_UPDATE' : 'RECEIPTS_CREATE')) return
    setBusy(true); setError(''); setNotice('')
    try {
      const row = await api(editing ? endpoint + '/' + editing : endpoint,
        { method: editing ? 'PUT' : 'POST', body: JSON.stringify(product) })
      setProducts(rows => [...rows.filter(item => item.id !== row.id), row].sort((a, b) => a.name.localeCompare(b.name)))
      setFilter(''); setEditing(null); setForm(blankProduct)
      setNotice(row.name + ' saved at ' + money(calculation.selected.price) + ' per item.')
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  const remove = async row => {
    if (!window.confirm('Remove ' + row.name + ' from saved products?')) return
    setBusy(true); setError(''); setNotice('')
    try {
      await api(endpoint + '/' + row.id, { method: 'DELETE' })
      setProducts(current => current.filter(item => item.id !== row.id))
      if (editing === row.id) open(null)
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  const number = (key, label, max, min = 0, placeholder = '') => <label>{label}
    <input type="number" name={key} inputMode={key === 'units' ? 'numeric' : 'decimal'}
      required={key !== 'price_cents'} step={key === 'units' ? 1 : 0.01} min={min} max={max}
      placeholder={placeholder} value={form[key]} onChange={e => update(key, e.target.value)}/>
  </label>
  const machineOptions = machines.map(m => <option key={m.id} value={m.id}>{m.name}</option>)
  const visible = products.filter(row => !filter || !row.machine_id || row.machine_id === filter)
  return <section className="vending-products">
    {can('RECEIPTS_UPDATE') && <VendingStockReview onPrice={priceStock}/>}
    <div className="section-head" ref={editor}><div><h2>{editing ? 'Edit product' : 'Product pricing'}</h2>
      <p>Compare pack costs and machine prices in Canadian dollars.</p></div>
      {!editing && <button className="button secondary" disabled={busy} onClick={() => {
        setForm({ ...blankProduct, name: 'Coke', pack_cents: '30.99', units: '24' })
        setNotice('Example only. Change any value to try your own prices.')
      }}>Try Coke example</button>}
    </div>
    {notice && <p role="status">{notice}</p>}
    <form className="panel pricing-editor" onSubmit={save}>
      <fieldset className="pricing-fields" disabled={busy}>
        <label>Product name<input required maxLength={120} value={form.name} placeholder="Coke" onChange={e => update('name', e.target.value)}/></label>
        <label>Machine<select value={form.machine_id} onChange={e => update('machine_id', e.target.value)}>
          <option value="">All machines</option>{machineOptions}
          {form.machine_id && !machines.some(m => m.id === form.machine_id) && <option value={form.machine_id} disabled>Unavailable machine</option>}
        </select></label>
        <div>{number('pack_cents', 'Pack price before tax ($)', 1000000, 0.01, '30.99')}{number('units', 'Items per pack', 10000, 1, '24')}</div>
        <div>{number('purchase_tax_bps', 'Purchase tax (%)', 100)}{number('sale_tax_bps', 'Tax in sale price (%)', 100)}</div>
        <label className="price-check"><input type="checkbox" checked={form.recover_tax} onChange={e => update('recover_tax', e.target.checked)}/>Exclude recoverable purchase tax from profit calculations</label>
        <div>{number('extra_cents', 'Extra cost per sale ($)', 10000)}{number('margin_bps', 'Target margin (%)', 99)}</div>
        <small>Include card fees, commissions or other costs per item. Enter 0 for any tax or cost that does not apply.</small>
        {number('price_cents', 'Your machine price incl. tax ($)', 1000000, 0.01, calculation ? money(calculation.suggested) : 'Automatic')}
        <small>Leave blank to use the suggested price. Saving a product does not record an expense or a sale.</small>
      </fieldset>
      <PriceSummary product={product} calculation={calculation} choose={price => update('price_cents', (price / 100).toFixed(2))}/>
      {error && <p className="rfi-error" role="alert">{error}</p>}
      <div className="pricing-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={() => open(null)}>{editing ? 'Cancel edit' : 'Clear'}</button>
        {can(editing ? 'RECEIPTS_UPDATE' : 'RECEIPTS_CREATE') && <button className="button" disabled={busy || loading || !calculation || !product.name}>
          {busy ? 'Saving...' : editing ? 'Update product' : 'Save product'}</button>}
      </div>
    </form>
    <div className="section-head"><h2>Saved products</h2>
      <label>Show products for <select value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">All machines</option>{machineOptions}</select></label>
    </div>
    {loading ? <p role="status">Loading products...</p> : !visible.length && <p>No products saved for this selection.</p>}
    <div className="product-library">{visible.map(row => {
      const { selected, unitCost } = priceProduct(row)
      return <article className="panel" key={row.id}>
        <h3>{row.name}</h3><p>{row.machine_id ? machines.find(m => m.id === row.machine_id)?.name || 'Unavailable machine' : 'All machines'}</p>
        <p>{row.units} for {money(row.pack_cents)} before tax</p>
        <strong>{money(selected.price)} per sale</strong>
        <p>{money(unitCost)} cost / {money(selected.profit)} profit / {percent(selected.margin)} margin</p>
        <div className="pricing-actions">
          <button className="button secondary" disabled={busy} onClick={() => open(row)}>{can('RECEIPTS_UPDATE') ? 'Edit pricing' : 'View pricing'}</button>
          {can('RECEIPTS_DELETE') && <button className="danger-link" disabled={busy} onClick={() => remove(row)}>Remove</button>}
        </div>
      </article>
    })}</div>
  </section>
}
