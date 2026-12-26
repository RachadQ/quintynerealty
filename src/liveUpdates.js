import { useEffect, useRef } from 'react'
import { api } from './api'

import { updates } from './changeEvents'

export function useLiveQuery(path, apply, enabled = true) {
  const latest = useRef(apply)
  latest.current = apply
  useEffect(() => {
    if (!path || !enabled) return
    const collection = path.split(/[/?]/)[1]
    let request
    let timer
    async function refresh() {
      if (document.hidden || !navigator.onLine || request) return
      const controller = new AbortController()
      request = controller
      try {
        const data = await api(path, { cache: 'no-store', signal: controller.signal })
        if (!controller.signal.aborted) latest.current(data)
      } catch {
        // Preserve the last good result on transient failures. Retry on the next tick.
      } finally {
        if (request === controller) request = null
      }
    }
    function schedule(event) {
      if (event.type === 'saved') {
        if (event.detail !== collection && collection !== 'audit-logs') return
        request?.abort()
        request = null
      }
      clearTimeout(timer)
      timer = setTimeout(refresh, 350)
    }
    const interval = setInterval(refresh, 30000)
    updates.addEventListener('saved', schedule)
    window.addEventListener('online', schedule)
    window.addEventListener('focus', schedule)
    document.addEventListener('visibilitychange', schedule)
    return () => {
      request?.abort()
      clearInterval(interval)
      clearTimeout(timer)
      updates.removeEventListener('saved', schedule)
      window.removeEventListener('online', schedule)
      window.removeEventListener('focus', schedule)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [path, enabled])
}
