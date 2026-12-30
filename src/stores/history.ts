import { computed, ref, watch } from 'vue'
import { statuses, type Order, type Status } from '../orders'
import type { useOrders } from './orders'
type Entry = {
  id: number
  version: number
  mutation: string
  previous: Status
  target: Status
  undoMutation?: string
}
export function useHistory(store: ReturnType<typeof useOrders>) {
  const items = ref<Entry[]>([])
  const warning = ref('')
  const key = computed(() => 'sudu.undo.' + store.account)
  function matches(e: Entry, o: Order) {
    return (
      e.id === o.id &&
      o.version === e.version &&
      o.lastMutationId === e.mutation &&
      o.status === e.target &&
      statuses.includes(e.previous)
    )
  }
  function persist() {
    try {
      sessionStorage.setItem(
        key.value,
        JSON.stringify({ generation: store.generation, items: items.value }),
      )
      warning.value = ''
    } catch {
      warning.value = 'Undo is available only until this page reloads.'
    }
  }
  function forget(id: number) {
    items.value = items.value.filter((e) => e.id !== id)
    persist()
  }
  // Keep the last confirmed inverse alongside an unconfirmed replacement.
  // Only a matching server version and mutation can make an inverse eligible.
  function begin(order: Order, target: Status, undo: boolean) {
    const confirmed = lookup(order)
    if (undo) {
      if (!confirmed || confirmed.previous !== target) throw Error('Undo is no longer applicable')
      confirmed.undoMutation ??= crypto.randomUUID()
      persist()
      return confirmed.undoMutation
    }
    const prior = items.value.find(
      (e) =>
        e.id === order.id &&
        e.version === order.version + 1 &&
        e.target === target &&
        e.previous === order.status,
    )
    const mutation = prior?.mutation ?? crypto.randomUUID()
    items.value = [
      { id: order.id, previous: order.status, target, mutation, version: order.version + 1 },
      ...items.value.filter((e) => e.id !== order.id || matches(e, order)),
    ]
    persist()
    return mutation
  }
  function commit(order: Order) {
    items.value = items.value.filter((e) => e.id !== order.id || matches(e, order))
    persist()
  }
  function lookup(order: Order) {
    return items.value.find((e) => matches(e, order))
  }
  const latest = computed(() => {
    for (const item of items.value) {
      const order = store.orders.find((o) => matches(item, o))
      if (order) return { order, previous: item.previous }
    }
    return undefined
  })
  watch(
    [() => store.account, () => store.generation],
    () => {
      items.value = []
      try {
        const data = JSON.parse(sessionStorage.getItem(key.value) ?? 'null')
        if (data?.generation === store.generation && Array.isArray(data.items)) {
          items.value = data.items.filter(
            (e: Entry) =>
              e &&
              typeof e.mutation === 'string' &&
              statuses.includes(e.target) &&
              store.orders.some(
                (o) =>
                  matches(e, o) ||
                  (e.id === o.id && e.version === o.version + 1 && e.previous === o.status),
              ),
          )
        }
      } catch {
        warning.value = 'Undo history could not be read.'
      }
    },
    { immediate: true },
  )
  return { begin, commit, forget, lookup, latest, warning }
}
