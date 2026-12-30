import type { components } from '../api/generated'
export type Schema = components['schemas']
export class Failure extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}
export async function request<T>(
  path: string,
  token = '',
  body?: unknown,
  headers: Record<string, string> = {},
  method = body ? 'POST' : 'GET',
  signal = AbortSignal.timeout(5000),
) {
  const response = await fetch('/api/' + path, {
    method,
    headers: {
      'X-API-Major': '1',
      ...(token ? { 'X-CSRF-Token': token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
    cache: 'no-store',
  })
  // Proxies may strip the problem body or replace it with HTML.
  if (response.status === 401 || response.status === 403) {
    if (
      response.status === 401 &&
      path === 'login' &&
      body &&
      typeof body === 'object' &&
      'username' in body
    )
      throw new Failure(401, 'invalid_login', 'Incorrect username or password.')
    if (token) window.dispatchEvent(new CustomEvent('session-check', { detail: token }))
    throw new Failure(response.status, 'session_expired', 'Verify your session.')
  }
  if (!response.headers.get('X-API-Version')?.startsWith('1.')) {
    if (response.headers.has('X-API-Version')) window.dispatchEvent(new Event('upgrade'))
    throw Error('Unexpected API version')
  }
  const etag = response.headers.get('etag')
  if (response.status === 304) {
    if (method !== 'GET' || path !== 'orders' || !etag || etag !== headers['If-None-Match'])
      throw Error('Unexpected validator')
    return { status: 304, data: null, etag }
  }
  if (response.status === 204 && path === 'logout') return { status: 204, data: null, etag }
  const data = await response.json()
  if (!response.ok) {
    if (data.code === 'incompatible_client') window.dispatchEvent(new Event('upgrade'))
    throw new Failure(response.status, data.code, data.detail)
  }
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    (response.status !== 200 &&
      !(path === 'orders' && method === 'POST' && response.status === 201))
  )
    throw Error('Unexpected response')
  return { status: response.status, data: data as T, etag }
}
