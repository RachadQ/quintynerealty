import { createContext, useContext, useEffect, useState } from 'react'
import { api } from './api'
import { useLiveQuery } from './liveUpdates'
import { BUSINESS_ACTIVITIES, normalizeBusinessActivity } from './businessActivities'

const Types = createContext(null)
const path = '/receipts/business-activities'
export const useBusinessTypes = () => useContext(Types)

export function BusinessTypes({ admin, children }) {
  const [choices, setChoices] = useState(BUSINESS_ACTIVITIES)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const reload = () => setRevision(n => n + 1)
  useLiveQuery(path, rows => {
    setChoices([...new Map([...BUSINESS_ACTIVITIES, ...rows.map(row => [row.id, row.label])])])
    setError('')
  })
  useEffect(() => {
    const controller = new AbortController()
    api(path, { signal: controller.signal, cache: 'no-store' }).then(rows => {
      if (controller.signal.aborted) return
      setChoices(current => [...new Map([...current, ...rows.map(row => [row.id, row.label])])])
      setError('')
    }).catch(() => {
      if (!controller.signal.aborted) setError('Could not load shared business types.')
    })
    return () => controller.abort()
  }, [revision])
  const add = row => setChoices(current => [...new Map([...current, [row.id, row.label]])])
  const businessActivityLabel = value =>
    choices.find(([id]) => id === normalizeBusinessActivity(value))?.[1] || 'Custom business type'
  return <Types.Provider value={{ admin, choices, add, businessActivityLabel, error, reload }}>{children}</Types.Provider>
}

export function BusinessTypeField({ value, onChange, disabled, adding, setAdding }) {
  const { admin, choices, add, error, reload } = useBusinessTypes()
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const close = () => { setAdding(false); setName(''); setProblem('') }
  const create = async () => {
    if (saving || disabled || !name.trim()) return
    setSaving(true)
    setProblem('')
    try {
      const row = await api(path, { method: 'POST', body: JSON.stringify({ name: name.trim() }) })
      add(row)
      onChange(row.id)
      close()
    } catch (err) {
      if (err.status === 409) reload()
      setProblem(err.message)
    } finally { setSaving(false) }
  }
  return <div className="receipt-category business-type">
    <label>Business / industry type (required)
      <select required autoComplete="off" name="business_activity" value={value}
        disabled={disabled || adding} onChange={e => onChange(e.target.value)}>
        <option value="" disabled>Select a business / industry type</option>
        {value && !choices.some(([id]) => id === value) && <option value={value}>Custom business type</option>}
        {choices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    {error && <div role="alert">{error} <button type="button" className="button secondary" onClick={reload}>Retry</button></div>}
    {admin && (!adding ? <button type="button" className="button secondary" disabled={disabled}
      onClick={() => setAdding(true)}>+ Add business type</button> : <>
      <label>New business type
        <input autoFocus maxLength={60} value={name} disabled={saving} placeholder="e.g. Landscaping"
          onChange={e => setName(e.target.value)} onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); create() }
          }}/>
      </label>
      <small>Creating a type makes it available to everyone immediately.</small>
      <div className="preview-actions">
        <button type="button" className="button" disabled={saving || !name.trim()} onClick={create}>
          {saving ? 'Saving...' : 'Create business type'}</button>
        <button type="button" className="button secondary" disabled={saving} onClick={close}>Cancel</button>
      </div>
      {problem && <p role="alert">{problem}</p>}
    </>)}
  </div>
}
