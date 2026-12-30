import { Ajv } from 'ajv'
import type { Request } from 'express'
import schema from '../api/openapi.json' with { type: 'json' }
import type { components } from '../api/generated.ts'
import { Problem } from './problem.ts'

const ajv = new Ajv({ allErrors: true })
const { Login, Draft, Change, Reset } = schema.components.schemas
const validators = {
  Login: ajv.compile(Login),
  Draft: ajv.compile(Draft),
  Change: ajv.compile(Change),
  Reset: ajv.compile(Reset),
}
export function body<K extends keyof typeof validators>(
  req: Request,
  name: K,
): components['schemas'][K] {
  if (!req.is('application/json')) throw new Problem(415, 'media_type', 'Use application/json.')
  const validate = validators[name]
  if (!validate(req.body)) {
    const error = new Problem(422, 'invalid_input', 'Check the submitted fields.')
    error.fields = Object.fromEntries(
      (validate.errors ?? []).map((e) => [
        e.instancePath.slice(1) || e.params.missingProperty || 'body',
        e.message ?? 'Invalid input',
      ]),
    )
    throw error
  }
  return req.body as unknown as components['schemas'][K]
}
export function draft(req: Request) {
  const d = body(req, 'Draft')
  if (!Number.isFinite(Date.parse(d.due)) || new Date(d.due).toISOString().slice(0, 10) !== d.due) {
    const error = new Problem(422, 'invalid_input', 'Choose a valid calendar date.')
    error.fields = { due: error.message }
    throw error
  }
  if (d.product.includes('\0') || d.product.length > 80)
    throw new Problem(422, 'invalid_input', 'Use a valid product name up to 80 characters.')
  return d
}
export function key(req: Request) {
  const value = req.get('Idempotency-Key')
  if (!value || !/^[A-Za-z0-9_-]{16,128}$/.test(value))
    throw new Problem(400, 'invalid_key', 'Supply a 16–128 character creation key.')
  return value
}
export function id(value: string | undefined) {
  if (!value || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Problem(400, 'invalid_id', 'A positive integer identifier is required.')
  return Number(value)
}
