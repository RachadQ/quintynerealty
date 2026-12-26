import { saved } from './changeEvents'

function apiOrigin() {
  // Keep login, session checks, CSRF and file downloads on the app origin.
  if (import.meta.env.PROD) return '/api'
  const configured = import.meta.env.VITE_API_URL || 'http://localhost:8002'
  const parsed = new URL(configured, window.location.origin)
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error('VITE_API_URL must be a safe HTTP(S) origin')
  }
  return parsed.origin
}

export const API_URL = apiOrigin()

let sessionUserId = ''
let csrfToken = ''
let csrfRequest = null
async function getCsrfToken() {
  if (csrfToken) return csrfToken
  if (!csrfRequest) {
    const expectedUser = sessionUserId
    csrfRequest = api('/auth/csrf', { cache: 'no-store' }).then(data => {
      if (expectedUser !== sessionUserId || (expectedUser && data.user_id !== expectedUser)) {
        throw new Error('The signed-in account changed. Refresh the page before uploading.')
      }
      if (data.dev_auth_bypass) return ''
      if (!data.csrf_token) throw new Error('Could not initialize session security. Please sign in again.')
      csrfToken = data.csrf_token
      return csrfToken
    }).finally(() => { csrfRequest = null })
  }
  return csrfRequest
}

function sanitizeExternalUrls(value) {
  if (Array.isArray(value)) return value.map(sanitizeExternalUrls)
  if (!value || typeof value !== 'object') return value
  const clean = { ...value }
  if ('web_url' in clean) {
    try {
      const url = new URL(clean.web_url)
      const oneDrive = clean.storage_provider === 'onedrive' && (['onedrive.live.com', '1drv.ms'].includes(url.hostname) || url.hostname.endsWith('.sharepoint.com'))
      if (url.protocol !== 'https:' || url.username || url.password || (!oneDrive && !['drive.google.com', 'docs.google.com'].includes(url.hostname))) delete clean.web_url
    } catch { delete clean.web_url }
  }
  return clean
}

// Fetch has no upload progress event. Keep the same session, CSRF and response handling.
function sendUpload(url, method, headers, body, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, url)
    xhr.withCredentials = true
    Object.entries(headers).forEach(([name, value]) => xhr.setRequestHeader(name, value))
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total) onProgress(Math.floor(100 * event.loaded / event.total))
    }
    xhr.upload.onload = () => onProgress(100)
    xhr.onerror = () => reject(new Error('Upload interrupted. Check your connection and try again.'))
    xhr.onabort = () => reject(new Error('Upload cancelled.'))
    xhr.onload = () => resolve(new Response(xhr.status === 204 ? null : xhr.responseText, {
      status: xhr.status, headers: { 'Content-Type': xhr.getResponseHeader('Content-Type') || '' },
    }))
    xhr.send(body)
  })
}

export function queueReceiptPreview(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return api('/receipts/preview', {
      method: 'POST', body: file,
      headers: { 'Content-Type': 'application/pdf', 'X-Upload-Filename': encodeURIComponent(file.name) },
    })
  }
  const body = new FormData()
  body.append('file', file)
  body.append('document_type', 'receipt')
  return api('/receipts/preview', { method: 'POST', body })
}

let writing = 0
export const hasPendingWrites = () => writing > 0

export async function api(path, options = {}) {
  const write = !['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase())
  if (write) writing++
  try {
    const result = await request(path, options)
    if (write && !path.startsWith('/auth/')) saved(path)
    return result
  } finally {
    if (write) writing--
  }
}

async function request(path, options, retryCsrf = true) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) throw new Error('Invalid API path')
  const { responseType, onUploadProgress, ...requestOptions } = options
  const method = options.method || 'GET'
  const headers = { Accept: responseType === 'blob' ? 'application/pdf' : 'application/json', ...options.headers }
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
  const userAtStart = sessionUserId
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) && path !== '/auth/google') {
    const csrf = await getCsrfToken()
    if (csrf) headers['X-CSRF-Token'] = csrf
  }
  const response = onUploadProgress && options.body instanceof FormData
    ? await sendUpload(`${API_URL}${path}`, method, headers, options.body, onUploadProgress)
    : await fetch(`${API_URL}${path}`, { ...requestOptions, method, headers, credentials: 'include' })
  if (response.status === 204) return null
  if (response.ok && responseType === 'blob') return response.blob()
  const contentType = response.headers.get('content-type') || ''
  if (response.status === 403 && !contentType.includes('json')) {
    const id = response.headers.get('x-vercel-id') || response.headers.get('x-request-id')
    const error = new Error('Request blocked (403). Try again without reloading.' + (id ? ' Request ID: ' + id : ''))
    error.status = 403
    throw error
  }
  if (!contentType.includes('application/json') && !contentType.includes('+json')) {
    throw new Error(`The API returned a webpage or non-JSON response (${response.status}). Check the API route and backend deployment.`)
  }
  let data
  try { data = await response.json() }
  catch { throw new Error('The backend returned invalid JSON. Check the backend deployment.') }
  if (response.ok && (path === '/auth/bootstrap' || path === '/auth/google')) {
    sessionUserId = data.user?.id || ''
    csrfToken = data.csrf_token || ''
  }
  if (response.ok && path === '/auth/heartbeat' && data.csrf_token && userAtStart === sessionUserId) {
    csrfToken = data.csrf_token
  }
  if (response.status === 401 || (response.ok && path === '/auth/logout')) {
    csrfToken = ''
    if (path === '/auth/logout') sessionUserId = ''
  }
  // Only a pre-handler rejection is safe to replay. Never retry an ambiguous upload or a role denial.
  if (response.status === 403 && data?.code === 'CSRF_INVALID' && headers['X-CSRF-Token'] &&
      retryCsrf && userAtStart && userAtStart === sessionUserId && !requestOptions.signal?.aborted) {
    if (csrfToken === headers['X-CSRF-Token']) csrfToken = ''
    await getCsrfToken()
    if (userAtStart !== sessionUserId) throw new Error('Session changed. Refresh the page.')
    return request(path, options, false)
  }
  if (!response.ok) {
    const error = new Error(data?.detail || `Request failed (${response.status})`)
    error.status = response.status
    throw error
  }
  if (API_URL === '/api' && path === '/storage/onedrive/status' && data?.connect_url) {
    data.connect_url = '/api/storage/onedrive/connect?via_app=true'
  }
  return sanitizeExternalUrls(data)
}
