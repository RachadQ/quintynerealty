import { useEffect, useRef } from 'react'
import { hasPendingWrites } from './api'

const key = 'qr-release-return'

export function releaseView(userId) {
  try {
    const state = JSON.parse(sessionStorage.getItem(key))
    if (state?.userId === userId && state.to === __QR_RELEASE__) {
      sessionStorage.removeItem(key)
      return state.view
    }
  } catch { /* Storage may be disabled. */ }
}

export function useRelease(userId, view, blocked) {
  const current = useRef()
  current.current = { view, blocked }
  useEffect(() => {
    if (!import.meta.env.PROD || !userId) return
    const controller = new AbortController()
    const dirty = new Set()
    let checking = false
    let lastInteraction = Date.now()
    function interact(event) {
      lastInteraction = Date.now()
      if (event.type === 'input' || event.type === 'change') dirty.add(event.target)
    }
    function safe() {
      for (const field of dirty) if (!field.isConnected) dirty.delete(field)
      return !document.hidden && navigator.onLine && !current.current.blocked && !hasPendingWrites() &&
        !dirty.size && !document.querySelector('.modal-backdrop, [role="dialog"], [aria-busy="true"], .upload-spinner') &&
        !document.activeElement?.matches('input, select, textarea, [contenteditable]') &&
        Date.now() - lastInteraction > 5000
    }
    async function check() {
      if (checking || !safe()) return
      checking = true
      try {
        // Public static build metadata lives outside the authenticated /api proxy.
        const response = await fetch('/release.json', { cache: 'no-store', signal: controller.signal })
        if (!response.ok) return
        const { release } = await response.json()
        if (typeof release !== 'string' || !release || release === __QR_RELEASE__) return
        if (controller.signal.aborted || !safe()) return
        const previous = JSON.parse(sessionStorage.getItem(key))
        if (previous?.to === release && Date.now() - previous.at < 300000) return
        sessionStorage.setItem(key, JSON.stringify({ to: release, at: Date.now(), userId, view: current.current.view }))
        location.reload()
      } catch { /* Retry when the site is reachable again. */ }
      finally { checking = false }
    }
    const events = ['input', 'change', 'pointerdown', 'keydown', 'scroll']
    for (const type of events) document.addEventListener(type, interact, true)
    const timer = setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    return () => {
      controller.abort()
      clearInterval(timer)
      for (const type of events) document.removeEventListener(type, interact, true)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [userId])
}
