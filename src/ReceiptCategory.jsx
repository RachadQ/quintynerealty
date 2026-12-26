import { useEffect, useState } from 'react'
import { api } from './api'
import { useLiveQuery } from './liveUpdates'

export default function ReceiptCategory({ defaults, value, onChange, disabled, adding, setAdding }) {
  const [choices, setChoices] = useState(() => defaults.map(([id, label]) => ({ id, label })))
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useLiveQuery('/receipts/categories', rows => {
    setChoices(current => [...new Map([...current, ...rows].map(row => [row.id, row])).values()])
  }, !adding && !saving)

  useEffect(() => {
    const controller = new AbortController()
    api('/receipts/categories', { signal: controller.signal, cache: 'no-store' })
      .then(rows => {
        if (!controller.signal.aborted) setChoices(current => {
          const all = new Map(current.map(row => [row.id, row]))
          for (const row of rows) all.set(row.id, row)
          return [...all.values()]
        })
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [reload])

  const close = () => {
    setAdding(false)
    setName('')
    setError('')
  }
  const create = async () => {
    if (disabled || saving || !name.trim()) return
    setSaving(true)
    setError('')
    try {
      const row = await api('/receipts/categories', { method: 'POST', body: JSON.stringify({ name: name.trim() }) })
      setChoices(current => [...current.filter(item => item.id !== row.id), row])
      onChange(row.id)
      close()
    } catch (err) {
      setError(err.message)
      if (err.status === 409) setReload(n => n + 1)
    } finally {
      setSaving(false)
    }
  }

  return <div className="receipt-category">
    <label>Category
      <select name="category" value={value} disabled={disabled || saving}
        onChange={e => { onChange(e.target.value); close() }}>
        {choices.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
      </select>
    </label>
    {!adding ? <button type="button" className="button secondary" disabled={disabled}
      onClick={() => { setError(''); setAdding(true) }}>+ Add category</button> : <>
      <label>New category name
        <input autoFocus maxLength={60} value={name} disabled={saving || disabled}
          placeholder="e.g. Office supplies" onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); create() } }}/>
      </label>
      <small>New categories are shared and saved immediately.</small>
      <div className="preview-actions">
        <button type="button" className="button" disabled={saving || disabled || !name.trim()}
          onClick={create}>{saving ? 'Saving...' : 'Create category'}</button>
        <button type="button" className="button secondary" disabled={saving} onClick={close}>Cancel</button>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>
}
