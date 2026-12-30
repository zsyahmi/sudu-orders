import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import express from 'express'
import { createApp } from './app.ts'
import { prepareBackups } from './backup.ts'
import { openDatabase } from './database.ts'

const port = Number(process.env.PORT ?? 3000)
const production = process.env.NODE_ENV === 'production'
const origin = process.env.APP_ORIGIN ?? 'http://127.0.0.1:' + port
const url = new URL(origin)
if (url.origin !== origin || (production && url.protocol !== 'https:'))
  throw Error('Configure a canonical APP_ORIGIN (HTTPS in production)')
const testing = process.env.NODE_ENV === 'test'
const directory = resolve(process.env.DATA_DIR ?? '.data')
const demo = process.env.DEMO_MODE === 'true'
if (production && (!process.env.DATA_DIR || !process.env.APP_SECRET))
  throw Error('Set DATA_DIR and APP_SECRET in production')
if (testing && !process.env.DATA_DIR) throw Error('Set isolated test DATA_DIR')
mkdirSync(directory, { recursive: true, mode: 0o700 })
function localSecret() {
  const path = join(directory, 'session.key')
  if (!existsSync(path)) {
    if (existsSync(join(directory, 'orders.sqlite')))
      throw Error('Restore the missing session.key before startup.')
    writeFileSync(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  }
  return readFileSync(path, 'utf8').trim()
}
const secret = testing ? randomBytes(32).toString('hex') : (process.env.APP_SECRET ?? localSecret())
if (secret.length < 32) throw Error('APP_SECRET must be at least 32 characters')
const backups = testing ? null : await prepareBackups(directory)
const db = openDatabase(join(directory, 'orders.sqlite'))
const app = await createApp({
  db,
  origin,
  secret,
  demo,
  trustedProxyIps: process.env.TRUSTED_PROXY_IPS,
})
const stopBackups = backups?.start(db)
if (!production) {
  const require = createRequire(import.meta.url)
  for (const file of ['swagger-ui.css', 'swagger-ui-bundle.js']) {
    app.get('/docs/' + file, (_req, res) =>
      res.sendFile(require.resolve('swagger-ui-dist/' + file)),
    )
  }
  app.get('/openapi.json', (_req, res) => res.sendFile(resolve('api/openapi.json')))
  app.get('/docs/init.js', (_req, res) =>
    res
      .type('js')
      .send(
        "SwaggerUIBundle({url:'/openapi.json',dom_id:'#api',validatorUrl:null,supportedSubmitMethods:[]})",
      ),
  )
  app.get('/docs', (_req, res) =>
    res
      .type('html')
      .send(
        '<!doctype html><html lang="en"><title>SuDu Orders API</title><link rel="stylesheet" href="/docs/swagger-ui.css"><div id="api"></div><script src="/docs/swagger-ui-bundle.js"></script><script src="/docs/init.js"></script></html>',
      ),
  )
}
app.use(express.static(resolve('dist'), { dotfiles: 'deny' }))
const server = app.listen(port, production ? '0.0.0.0' : '127.0.0.1', () =>
  console.log('SuDu API listening at ' + origin),
)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () =>
    server.close(async () => {
      await stopBackups?.()
      db.close()
    }),
  )
