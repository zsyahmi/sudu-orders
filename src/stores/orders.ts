import { defineStore } from 'pinia'
import { ref, shallowRef, computed } from 'vue'
import {
  accounts,
  validDraft,
  statuses,
  type Account,
  type Status,
  type Draft,
  type Order,
} from '../orders'
import { Failure, request, type Schema } from '../http'
const positive = (n: number) => Number.isSafeInteger(n) && n > 0
export function verify(snapshot: Schema['Snapshot']) {
  const { orders, workspace: w } = snapshot
  if (
    !positive(w.id) ||
    !positive(w.generation) ||
    !Number.isSafeInteger(w.revision) ||
    w.revision < 0 ||
    !w.timezone ||
    typeof w.timezone !== 'string' ||
    !validDraft({ product: 'date', quantity: 1, due: w.businessDate })
  )
    throw Error('Invalid workspace')
  new Intl.DateTimeFormat('en', { timeZone: w.timezone })
  if (
    !Array.isArray(orders) ||
    !orders.every(
      (o) =>
        positive(o.id) &&
        positive(o.version) &&
        validDraft(o) &&
        statuses.includes(o.status) &&
        (o.version === 1
          ? o.lastMutationId === null
          : typeof o.lastMutationId === 'string' &&
            /^[A-Za-z0-9_-]{16,128}$/.test(o.lastMutationId)),
    ) ||
    new Set(orders.map((o) => o.id)).size !== orders.length
  )
    throw Error('Invalid orders')
}
export const useOrders = defineStore('orders', () => {
  const account = ref<Account>(accounts[0]),
    orders = shallowRef<Schema['Order'][]>([]),
    workspace = ref<Schema['Workspace']>({
      id: 0,
      generation: 0,
      revision: 0,
      businessDate: '',
      timezone: '',
    })
  const generation = computed(() => String(workspace.value.generation)),
    ready = ref(false),
    error = ref(''),
    stale = ref(''),
    conflict = ref(false)
  let token = '',
    etag: string | null = null,
    sequence = 0
  let verifiedAt = ''
  function verified() {
    verifiedAt = new Date().toLocaleTimeString()
    stale.value = error.value = ''
  }
  const winners = ref<Record<string, number>>({})
  function scope(key?: string): Record<string, string> {
    return {
      'X-Workspace-Id': String(workspace.value.id),
      'X-Generation': generation.value,
      ...(key ? { 'Idempotency-Key': key } : {}),
    }
  }
  function install(data: Schema['Snapshot'], tag: string | null, defer?: () => boolean) {
    verify(data)
    const w = data.workspace,
      old = workspace.value
    if (ready.value && (old.id !== w.id || w.generation < old.generation)) {
      window.dispatchEvent(new CustomEvent('session-check', { detail: token }))
      throw Error('Workspace scope changed')
    }
    const sameGeneration = w.generation === old.generation
    if (
      ready.value &&
      (w.revision < old.revision || (!sameGeneration && w.revision === old.revision))
    )
      throw Error('Invalid counters')
    // In one generation, every create or status change advances the revision
    // exactly once. Calendar rollover changes only the server business date.
    const remaining = new Map(orders.value.map((o) => [o.id, o]))
    let changes = 0
    const next = data.orders.map((o) => {
      const before = remaining.get(o.id)
      if (!sameGeneration) return Object.freeze(o)
      if (!before) {
        changes += o.version
        return Object.freeze(o)
      }
      remaining.delete(o.id)
      if (
        o.version < before.version ||
        before.product !== o.product ||
        before.quantity !== o.quantity ||
        before.due !== o.due
      )
        throw Error('Invalid order revision')
      if (o.version === before.version) {
        if (before.status !== o.status || before.lastMutationId !== o.lastMutationId)
          throw Error('Invalid status revision')
        return before
      }
      changes += o.version - before.version
      return Object.freeze(o)
    })
    if (sameGeneration && (remaining.size || changes !== w.revision - old.revision))
      throw Error('Snapshot revision mismatch')
    if (!sameGeneration) winners.value = {}
    if (sameGeneration && defer?.()) return false
    orders.value = next
    workspace.value = w
    etag = tag
    ready.value = true
    verified()
    return true
  }
  let requiredReads = 0
  async function refresh(defer?: () => boolean, signal?: AbortSignal) {
    // Routine polls retry after the interaction pause. They must never supersede
    // a read needed to confirm a write across a revision gap.
    if (defer && requiredReads) return false
    if (!defer) requiredReads++
    const seq = ++sequence
    try {
      const response = await request<Schema['Snapshot']>(
        'orders',
        token,
        undefined,
        etag ? { 'If-None-Match': etag } : {},
        'GET',
        signal,
      )
      if (seq !== sequence) return false
      if (response.status === 304 && etag && response.etag === etag) {
        verified()
        return true
      }
      if (!response.data) throw Error('Missing snapshot')
      return install(response.data, response.etag, defer)
    } catch {
      if (seq === sequence) {
        etag = null
        stale.value = error.value =
          'Could not verify orders. Changes are paused.' +
          (verifiedAt ? ' Last verified at ' + verifiedAt + '.' : '')
      }
      return false
    } finally {
      if (!defer) requiredReads--
    }
  }
  function open(name: string, csrf: string) {
    const found = accounts.find((a) => a === name)
    if (!found) throw Error('Unknown account')
    account.value = found
    token = csrf
    return refresh()
  }
  const checking = ref(new Set<string>())
  async function lookup(key: string, signal?: AbortSignal) {
    if (checking.value.has(key)) return
    checking.value.add(key)
    try {
      return await findCreation(key, signal)
    } finally {
      checking.value.delete(key)
    }
  }
  async function findCreation(key: string, signal?: AbortSignal) {
    const gen = generation.value
    const { data } = await request<Schema['Lookup']>(
      'orders?lookup=creation',
      token,
      undefined,
      scope(key),
      'GET',
      signal,
    )
    if (
      !data ||
      gen !== generation.value ||
      data.workspace.id !== workspace.value.id ||
      String(data.workspace.generation) !== gen
    )
      return
    if (!data.order) return
    verify({ workspace: data.workspace, orders: [data.order] })
    if (data.workspace.revision > workspace.value.revision) await refresh()
    if (gen === generation.value) winners.value[key] = data.order.id
    return orders.value.find((o) => o.id === data.order?.id)
  }
  async function write(body: Draft | Schema['Change'], id?: number, key?: string) {
    const gen = generation.value,
      signal = AbortSignal.timeout(5000)
    try {
      const { data } = await request<Schema['Result']>(
        id ? 'orders/' + id : 'orders',
        token,
        body,
        scope(key),
        id ? 'PATCH' : 'POST',
        signal,
      )
      if (
        !data ||
        typeof data.replayed !== 'boolean' ||
        data.workspace.id !== workspace.value.id ||
        String(data.workspace.generation) !== gen ||
        (id && data.order.id !== id)
      )
        throw Error()
      verify({ workspace: data.workspace, orders: [data.order] })
      if (gen !== generation.value) return
      if (
        'mutationId' in body
          ? data.order.lastMutationId !== body.mutationId ||
            data.order.version !== body.version + 1 ||
            data.order.status !== body.status
          : data.order.product !== body.product.trim() ||
            data.order.quantity !== body.quantity ||
            data.order.due !== body.due
      )
        throw Error('Unexpected acknowledgement')
      if (data.workspace.revision === workspace.value.revision + 1 && !data.replayed) {
        ++sequence
        install(
          {
            workspace: data.workspace,
            orders: [data.order, ...orders.value.filter((o) => o.id !== data.order.id)].sort(
              (a, b) => b.id - a.id,
            ),
          },
          null,
        )
      } else if (data.workspace.revision > workspace.value.revision) await refresh()
      if (gen !== generation.value) return
      if (key) winners.value[key] = data.order.id
      return orders.value.find((o) => o.id === data.order.id)
    } catch (e) {
      if (gen !== generation.value) return
      if (e instanceof Failure && e.code === 'session_expired') return
      if (e instanceof Failure && e.status === 422) throw e
      if (e instanceof Failure && e.code === 'incompatible_client') {
        stale.value = e.message
        return
      }
      if (key && !(e instanceof Failure && e.code === 'generation_conflict'))
        return lookup(key).catch(() => undefined)
      await refresh()
      return id && gen === generation.value ? orders.value.find((o) => o.id === id) : undefined
    }
  }
  function change(order: Order, status: Status, mutationId: string) {
    return write({ status, version: order.version, mutationId }, order.id)
  }
  async function reset(revision: number) {
    const gen = generation.value
    conflict.value = false
    const signal = AbortSignal.timeout(5000)
    try {
      const { data } = await request<Schema['Snapshot']>(
        'demo/reset',
        token,
        { revision },
        scope(),
        'POST',
        signal,
      )
      if (
        !data ||
        data.workspace.generation !== Number(gen) + 1 ||
        data.workspace.revision !== revision + 1
      )
        throw Error()
      ++sequence
      install(data, null)
      return true
    } catch (e) {
      if (e instanceof Failure && e.code === 'session_expired') return false
      // A timeout ends the write budget. Use an independent read, never replay a reset.
      conflict.value = e instanceof Failure && e.status === 409
      await refresh()
      return !conflict.value && generation.value !== gen
    }
  }
  return {
    open,
    refresh,
    orders,
    account,
    workspace,
    generation,
    ready,
    stale,
    error,
    conflict,
    reset,
    change,
    lookup,
    checking,
    winners,
    add: (draft: Draft, key: string) => write(draft, undefined, key),
  }
})
