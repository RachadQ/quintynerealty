// Signal only the affected collection. Each tab reads with its own permissions.
export const updates = new EventTarget()
let channel
try { channel = new BroadcastChannel('qr-saved') } catch { /* Single-tab mode. */ }
function notify(collection) {
  updates.dispatchEvent(new CustomEvent('saved', { detail: collection }))
}
if (channel) channel.onmessage = event => notify(event.data)
if (import.meta.hot) import.meta.hot.dispose(() => channel?.close())

export function saved(path) {
  const collection = path.split(/[/?]/)[1]
  notify(collection)
  try { channel?.postMessage(collection) } catch { /* A closed channel cannot undo the save. */ }
}
