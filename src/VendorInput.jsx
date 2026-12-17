import { useId, useMemo, useState } from 'react'

const normalize = text => text.trim().replace(/\s+/g, ' ').toLowerCase()

function vendorHistory(receipts) {
  const history = new Map()
  for (const receipt of receipts) {
    const name = receipt.vendor?.trim().replace(/\s+/g, ' ')
    if (!name) continue
    const key = normalize(name)
    if (!history.has(key)) history.set(key, { key, name, count: 0 })
    history.get(key).count++
  }
  return [...history.values()].sort((a, b) => b.count - a.count)
}

export default function VendorInput({ receipts, value, detected, onChange }) {
  const id = useId()
  const history = useMemo(() => vendorHistory(receipts), [receipts])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const query = normalize(value)
  const matches = history.filter(v => v.key.includes(query))
    .sort((a, b) => Number(b.key.startsWith(query)) - Number(a.key.startsWith(query))).slice(0, 5)
  const visible = open && matches.length > 0
  const show = () => { setOpen(true); setActive(-1) }
  const choose = name => { onChange(name); setOpen(false); setActive(-1) }
  function navigate(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && visible) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    } else if (event.key === 'Enter' && visible && matches[active]) {
      event.preventDefault()
      choose(matches[active].name)
    } else if (matches.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      setOpen(true)
      const down = event.key === 'ArrowDown'
      setActive(!visible || active < 0 ? (down ? 0 : matches.length - 1)
        : (active + (down ? 1 : -1) + matches.length) % matches.length)
    }
  }
  return <div className="vendor-field">
    <label htmlFor={id}>Vendor {detected && <small>(Auto-detected)</small>}</label>
    <input id={id} name="vendor" role="combobox" autoComplete="off" aria-autocomplete="list"
      aria-expanded={visible} aria-controls={visible ? id + '-vendors' : undefined}
      aria-activedescendant={visible && matches[active] ? id + active : undefined}
      value={value} maxLength={160} placeholder="e.g. Petro-Canada"
      onFocus={show} onClick={show} onBlur={() => setOpen(false)} onKeyDown={navigate}
      onChange={event => { onChange(event.target.value); show() }}/>
    {visible && <div role="listbox" aria-label="Previous vendors" id={id + '-vendors'}>
      {matches.map(({ name, key }, index) => <div key={key} id={id + index} role="option"
        aria-selected={index === active} onMouseDown={event => event.preventDefault()}
        onClick={() => choose(name)}>{name}</div>)}
    </div>}
  </div>
}
