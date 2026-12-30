import { readFileSync, writeFileSync } from 'node:fs'
import openapiTS, { astToString } from 'openapi-typescript'
const source = new URL('./openapi.json', import.meta.url)
const file = new URL('./generated.ts', source)
const output =
  '// Generated from openapi.json by npm run contract. Do not edit.\n' +
  astToString(await openapiTS(source))
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== output) throw Error('Stale API types. Run npm run contract.')
} else writeFileSync(file, output)
