import { isIP } from 'node:net'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { STATUS_CODES } from 'node:http'
import express, { type Request, type Response, type NextFunction } from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { parseCookie } from 'cookie'
import contract from '../api/openapi.json' with { type: 'json' }
import { transaction } from './database.ts'
import { Problem } from './problem.ts'
import { authenticate, initializeDemo, login, logout, session } from './sessions.ts'
import { workspace, list, lookup, create, update, reset } from './orders.ts'
import { body, draft, key, id } from './validation.ts'
import type { Workspace } from './types.ts'

type Options = {
  db: DatabaseSync
  secret: string
  origin: string
  demo: boolean
  trustedProxyIps?: string
  now?: () => number
}
const cookie = 'sudu_session'
const tokenOf = (req: Request) => parseCookie(req.headers.cookie ?? '')[cookie] ?? ''
function failure(res: Response, p: Problem) {
  res
    .status(p.status)
    .type('application/problem+json')
    .json({
      type: 'urn:sudu:problem:' + p.code,
      title: STATUS_CODES[p.status],
      status: p.status,
      code: p.code,
      detail: p.message,
      order: p.order,
      fields: p.fields,
    })
}
function checkScope(req: Request, w: Workspace) {
  if (id(req.get('X-Workspace-Id')) !== w.id)
    throw new Problem(409, 'workspace_conflict', 'Sign-in changed. Refresh before continuing.')
  if (id(req.get('X-Generation')) !== w.generation)
    throw new Problem(409, 'generation_conflict', 'Workspace reset. Reload orders.')
}

export async function createApp({
  db,
  secret,
  origin,
  demo,
  trustedProxyIps,
  now = Date.now,
}: Options) {
  const app = express()
  // Only accept forwarded addresses from explicitly verified ingress peers.
  if (trustedProxyIps !== undefined) {
    const peers = trustedProxyIps.split(',').map((ip) => ip.trim())
    if (peers.some((ip) => !isIP(ip)))
      throw Error('Set TRUSTED_PROXY_IPS to a list of exact proxy IP addresses')
    app.set('trust proxy', peers)
  }
  const accounts = demo ? await initializeDemo(db, secret, now()) : []
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: origin.startsWith('https://'),
    path: '/',
  }
  const csrf = (token: string) =>
    createHmac('sha256', secret)
      .update('csrf:' + token)
      .digest('base64url')
  app.disable('x-powered-by')
  app.disable('etag')
  app.use(
    helmet({
      strictTransportSecurity: cookieOptions.secure ? undefined : false,
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: cookieOptions.secure ? [] : null },
      },
    }),
  )
  app.use(
    '/api',
    (req, res, next) => {
      res.set({ 'Cache-Control': 'private, no-store', 'X-API-Version': contract.info.version })
      if (req.get('X-API-Major') !== undefined && req.get('X-API-Major') !== '1')
        throw new Problem(409, 'incompatible_client', 'Refresh this application before continuing.')
      const write = !['GET', 'HEAD'].includes(req.method)
      if (write || (req.path === '/orders' && req.get('X-CSRF-Token') !== undefined)) {
        const token = tokenOf(req)
        const value = Buffer.from(req.get('X-CSRF-Token') ?? '')
        const expected = Buffer.from(csrf(token))
        if (
          (write && req.get('Origin') !== origin) ||
          !token ||
          value.length !== expected.length ||
          !timingSafeEqual(value, expected)
        )
          throw new Problem(403, 'forbidden', 'Refresh your session before continuing.')
      }
      next()
    },
    express.json({ limit: '8kb', inflate: false }),
  )

  function requireUser(req: Request, touch = false) {
    const user = session(db, tokenOf(req), now(), touch)
    if (!user) throw new Problem(401, 'session_expired', 'Sign in to continue.')
    return user
  }

  app.get('/api/session', (req, res) => {
    let token = tokenOf(req)
    const identity = session(db, token, now(), false)
    if (!token) {
      token = randomBytes(32).toString('base64url')
      res.cookie(cookie, token, cookieOptions)
    }
    res.json({ identity, accounts, csrfToken: csrf(token) })
  })
  const limit = rateLimit({
    windowMs: 60000,
    limit: 15,
    skip: (req) => req.body?.activity === true,
    handler: (_req, res) => failure(res, new Problem(429, 'login_limit', 'Try signing in later.')),
  })
  app.post('/api/login', limit, async (req, res) => {
    const input = body(req, 'Login')
    if ('activity' in input) {
      const identity = transaction(db, () => requireUser(req, true))
      return res.json({ identity, accounts, csrfToken: csrf(tokenOf(req)) })
    }
    const accountId = await authenticate(db, input.username, input.password)
    const token = transaction(db, () => login(db, accountId, tokenOf(req), now()))
    res.cookie(cookie, token, cookieOptions)
    res.json({ identity: session(db, token, now(), false), accounts, csrfToken: csrf(token) })
  })
  app.post('/api/logout', (req, res) => {
    transaction(db, () => logout(db, tokenOf(req)))
    res.clearCookie(cookie, cookieOptions).status(204).end()
  })

  app.get('/api/orders', (req, res) => {
    // A single read transaction couples the counters and returned rows without taking a write lock.
    db.exec('BEGIN')
    try {
      const user = requireUser(req)
      const w = workspace(db, user.accountId, now())
      if (Object.keys(req.query).length || req.get('Idempotency-Key') !== undefined) {
        if (req.query.lookup !== 'creation' || Object.keys(req.query).length !== 1)
          throw new Problem(400, 'invalid_lookup', 'Use lookup=creation.')
        checkScope(req, w)
        return res.json({ workspace: w, order: lookup(db, w, key(req)) })
      }
      const etag =
        '"' +
        [
          contract.info.version,
          user.accountId,
          w.id,
          w.generation,
          w.revision,
          w.timezone,
          w.businessDate,
        ].join(':') +
        '"'
      res.set('ETag', etag)
      // Fetch adds Cache-Control: no-cache on explicit revalidation. Compare the freshly computed validator.
      if (
        req
          .get('If-None-Match')
          ?.split(',')
          .some((tag) => tag.trim().replace(/^W\//, '') === etag) ||
        req.fresh
      )
        return res.status(304).end()
      return res.json({ workspace: w, orders: list(db, w) })
    } finally {
      db.exec('ROLLBACK')
    }
  })

  // Yield between lock attempts. Never retry after a commit or extend the original deadline.
  async function write<T>(req: Request, operation: (w: Workspace) => T) {
    const end = performance.now() + 5000
    let wait = 15
    while (!req.socket.destroyed) {
      try {
        return transaction(db, () => {
          const user = requireUser(req)
          const w = workspace(db, user.accountId, now())
          checkScope(req, w)
          const result = operation(w)
          return { ...result, workspace: workspace(db, user.accountId, now()) }
        })
      } catch (error) {
        if (!busy(error)) throw error
        if (req.socket.destroyed || performance.now() + wait >= end) break
        await delay(wait)
        if (performance.now() >= end || req.socket.destroyed) break
        wait = Math.min(250, wait * 2)
      }
    }
    throw unavailable()
  }
  app.post('/api/orders', async (req, res) => {
    const data = draft(req),
      k = key(req)
    const result = await write(req, (w) => create(db, w, k, data))
    res.status(result.replayed ? 200 : 201).json(result)
  })
  app.patch('/api/orders/:id', async (req, res) => {
    const orderId = id(req.params.id),
      change = body(req, 'Change')
    res.json(await write(req, (w) => update(db, w, orderId, change)))
  })
  app.post('/api/demo/reset', async (req, res) => {
    if (!demo) throw new Problem(403, 'demo_disabled', 'Demo reset unavailable.')
    const { revision } = body(req, 'Reset')
    const result = transaction(db, () => {
      const user = requireUser(req)
      const w = workspace(db, user.accountId, now())
      checkScope(req, w)
      reset(db, w, revision, now())
      const current = workspace(db, user.accountId, now())
      return { workspace: current, orders: list(db, current) }
    })
    res.json(result)
  })
  app.use('/api', (_req, res) => failure(res, new Problem(404, 'not_found', 'Unknown API route.')))
  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error)
    if (error instanceof Problem) return failure(res, error)
    if (busy(error)) return failure(res, unavailable())
    if (
      error instanceof Error &&
      'status' in error &&
      [400, 413, 415].includes(Number(error.status))
    )
      return failure(
        res,
        new Problem(
          Number(error.status),
          'invalid_body',
          'Check the request encoding, size and JSON.',
        ),
      )
    console.error('Unhandled API failure', error instanceof Error ? error.name : 'unknown')
    failure(
      res,
      new Problem(500, 'server_error', 'Unable to complete this request. Check the outcome.'),
    )
  })
  return app
}
function busy(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'errcode' in error &&
    (Number(error.errcode) & 255) === 5
  )
}
function unavailable() {
  return new Problem(503, 'database_busy', 'The database is busy. Review the latest state.')
}
