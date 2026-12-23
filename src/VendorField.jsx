import { createContext, useContext, useId, useMemo, useState } from 'react'

export const VendorHistory = createContext([])
const normalize = name => name.trim().replace(/\s+/g, ' ')
const key = name => normalize(name).toLowerCase()

function vendorNames(receipts) {
  const names = new Map()
  for (const receipt of receipts) {
    if (typeof receipt?.vendor !== 'string' || receipt.deleted_at) continue
    const name = normalize(receipt.vendor)
    if (name && name.length <= 160 && !names.has(key(name))) names.set(key(name), name)
  }
  if (!names.has('meta')) names.set('meta', 'Meta')
  return [...names.entries()]
}

export default function VendorField({ value, onChange, detected }) {
  const receipts = useContext(VendorHistory)
  const names = useMemo(() => vendorNames(receipts), [receipts])
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const query = key(value)
  const matches = open && query ? names
    .filter(([name]) => name.includes(query))
    .sort(([a], [b]) => Number(b.startsWith(query)) - Number(a.startsWith(query)))
    .slice(0, 6) : []
  const close = () => { setOpen(false); setActive(-1) }
  const select = name => {
    onChange(name)
    close()
  }
  const navigate = event => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Enter' && matches[active]) {
      event.preventDefault()
      select(matches[active][1])
    } else if (query && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      setOpen(true)
      const next = event.key === 'ArrowDown' ? active + 1 : active - 1
      const index = !matches.length || next >= matches.length ? 0 : next < 0 ? matches.length - 1 : next
      setActive(index)
      requestAnimationFrame(() => document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' }))
    }
  }
  return <div className="vendor-field">
    <label htmlFor={id}>Vendor {detected && <span>(Auto-detected)</span>}</label>
    <input id={id} name="vendor" role="combobox" aria-autocomplete="list" autoComplete="off"
      aria-expanded={matches.length > 0} aria-controls={matches.length ? id + '-list' : undefined}
      aria-activedescendant={matches[active] ? id + '-' + active : undefined}
      value={value} maxLength={160} placeholder="Type a vendor name"
      onFocus={() => setOpen(true)} onBlur={close} onKeyDown={navigate}
      onChange={event => { onChange(event.target.value); setOpen(true); setActive(-1) }}/>
    {matches.length > 0 && <ul id={id + '-list'} role="listbox" aria-label="Suggested vendors">
      {matches.map(([vendorKey, name], index) => <li key={vendorKey} id={id + '-' + index}
        role="option" aria-selected={active === index}
        onMouseDown={event => event.preventDefault()} onClick={() => select(name)}>{name}</li>)}
    </ul>}
  </div>
}
