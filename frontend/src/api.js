const base = () => (window.NOVA_MEMO_CONFIG?.apiBaseUrl || '/api').replace(/\/$/, '')

const readTimeoutMs = 20_000

async function withReadTimeout(read) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), readTimeoutMs)
  try {
    return await read(controller.signal)
  } catch (cause) {
    if (!controller.signal.aborted) throw cause
    const failure = new Error('The portal server took too long to respond. Check your connection and try again.')
    failure.code = 'NETWORK_UNAVAILABLE'
    failure.cause = cause
    throw failure
  } finally {
    clearTimeout(timer)
  }
}

async function request(path, { token, method = 'GET', body, form } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {}
  if (body) headers['Content-Type'] = 'application/json'
  const send = async signal => {
    let response
    try { response = await fetch(`${base()}${path}`, { method, headers, body: body ? JSON.stringify(body) : form, signal }) }
    catch (cause) { const failure = new Error('The portal cannot reach the server. Check your connection and try again.'); failure.code = 'NETWORK_UNAVAILABLE'; failure.cause = cause; throw failure }
    if (!response.ok) { const error = await response.json().catch(() => ({})); const failure = new Error(error.message || `Request failed (${response.status})`); failure.status = response.status; failure.code = error.code; failure.fieldErrors = error.fieldErrors; throw failure }
    return response.status === 204 ? null : response.json()
  }
  return method === 'GET' ? withReadTimeout(send) : send()
}

const requestPath = value => encodeURIComponent(value)

export const memoApi = {
  routeOptions: token => request('/config/route-options', { token }),
  reviewerWorkspace: token => request('/reviewer-workspace', { token }),
  directoryUnits: token => request('/config/directory-units', { token }),
  session: token => request('/session', { token }),
  list: (token, q, mine) => request(`/memos?${new URLSearchParams({ ...(q ? { q } : {}), ...(mine ? { mine } : {}) })}`, { token }),
  dashboard: token => request('/memos/dashboard', { token }), details: (token, ref) => request(`/memos/${encodeURIComponent(ref)}`, { token }), notificationDeliveries: (token, ref, page = 0, size = 25) => request(`/memos/${requestPath(ref)}/notification-deliveries?${new URLSearchParams({ page, size })}`, { token }), resendNotification: (token, ref, id, recipient) => request(`/memos/${requestPath(ref)}/notification-deliveries/${requestPath(id)}/resend`, { token, method: 'POST', body: { recipient } }),
  create: (token, body) => request('/memos', { token, method: 'POST', body }), legal: (token, ref, body) => request(`/memos/${requestPath(ref)}/legal-decision`, { token, method: 'POST', body }), revise: (token, ref, body) => request(`/memos/${requestPath(ref)}/revision`, { token, method: 'PUT', body }),
  route: (token, ref, body) => request(`/memos/${requestPath(ref)}/route`, { token, method: 'PUT', body }), resubmit: (token, ref) => request(`/memos/${requestPath(ref)}/resubmit`, { token, method: 'POST' }),
  stepDecision: (token, ref, order, body) => request(`/memos/${requestPath(ref)}/route/${order}/decision`, { token, method: 'POST', body }), resume: (token, ref, order) => request(`/memos/${requestPath(ref)}/route/${order}/resume`, { token, method: 'POST' }),
  memberDecision: (token, ref, order, body) => request(`/memos/${requestPath(ref)}/route/${order}/member-decision`, { token, method: 'POST', body }),
  boardMemberDecision: (token, ref, body) => request(`/memos/${requestPath(ref)}/board-member-decision`, { token, method: 'POST', body }),
  visibility: (token, ref, body) => request(`/memos/${requestPath(ref)}/visibility`, { token, method: 'PUT', body }),
  replacement: (token, ref) => request(`/memos/${requestPath(ref)}/replacement`, { token, method: 'POST' }),
  comments: (token, ref) => request(`/memos/${requestPath(ref)}/comments`, { token }),
  addComment: (token, ref, body) => request(`/memos/${requestPath(ref)}/comments`, { token, method: 'POST', body }),
  refineComment: (token, ref, id, body) => request(`/memos/${requestPath(ref)}/comments/${requestPath(id)}/refinement`, { token, method: 'PUT', body }),
  annotations: (token, ref) => request(`/memos/${requestPath(ref)}/annotations`, { token }),
  addAnnotation: (token, ref, body) => request(`/memos/${requestPath(ref)}/annotations`, { token, method: 'POST', body }),
  finalDocument: (token, ref, outcome, note) => request(`/memos/${requestPath(ref)}/final-document?${new URLSearchParams({ outcome, ...(note ? { note } : {}) })}`, { token, method: 'POST' }),
  upload: (token, ref, file, signed = false, supporting = false) => { const form = new FormData(); form.append('file', file); return request(`/memos/${requestPath(ref)}/documents?${new URLSearchParams({ signed, supporting })}`, { token, method: 'POST', form }) },
  download: async (token, ref, id) => {
    let response
    try { response = await fetch(`${base()}/memos/${requestPath(ref)}/documents/${requestPath(id)}/content`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }) }
    catch (cause) { const failure = new Error('The document could not be retrieved because the portal cannot reach the server.'); failure.code = 'NETWORK_UNAVAILABLE'; failure.cause = cause; throw failure }
    if (!response.ok) { const error = await response.json().catch(() => ({})); const failure = new Error(error.message || 'Unable to retrieve document'); failure.status = response.status; failure.code = error.code; throw failure }
    return response.blob()
  },
  readiness: (requireSharePoint = false) => withReadTimeout(async signal => {
    try {
      const response = await fetch(`${base()}/readiness?${new URLSearchParams({ requireSharePoint })}`, { signal })
      const payload = await response.json().catch(error => {
        if (signal.aborted) throw error
        return {}
      })
      return { ...payload, ready: response.ok && payload.ready }
    } catch (cause) {
      const failure = new Error('The portal cannot reach the server.'); failure.code = 'NETWORK_UNAVAILABLE'; failure.cause = cause; throw failure
    }
  }),
  reminders: token => request('/config/reminders', { token }), saveReminder: (token, value) => request(value.id ? `/config/reminders/${value.id}` : '/config/reminders', { token, method: value.id ? 'PUT' : 'POST', body: value }), deleteReminder: (token, id) => request(`/config/reminders/${requestPath(id)}`, { token, method: 'DELETE' }),
  slaPolicy: token => request('/config/sla-policy', { token }), saveSlaPolicy: (token, value) => request('/config/sla-policy', { token, method: 'PUT', body: value }),
  committees: token => request('/config/committees', { token }), directoryUsers: (token, query) => request(`/config/directory-users?${new URLSearchParams({ q: query })}`, { token }), saveCommittee: (token, value) => request(value.id ? `/config/committees/${value.id}` : '/config/committees', { token, method: value.id ? 'PUT' : 'POST', body: value }),
}
