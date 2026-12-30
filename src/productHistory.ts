import type { Order } from './orders'

export const productKey = (name: string) => name.trim().toLowerCase()

// A workspace snapshot can arrive in any order. Only permanent IDs establish recency.
export function recentProducts(orders: readonly Order[], query: string) {
  const term = productKey(query)
  if (term.length < 2) return []
  const newest = new Map<string, Order>()
  for (const order of orders) {
    const name = productKey(order.product)
    if (!name.includes(term)) continue
    const prior = newest.get(name)
    if (!prior || prior.id < order.id) newest.set(name, order)
  }
  return [...newest.values()].sort((a, b) => b.id - a.id).slice(0, 3)
}
