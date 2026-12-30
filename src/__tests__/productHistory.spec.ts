import { test, expect } from 'vitest'
import { recentProducts } from '../productHistory'
const source = {
  id: 1005,
  version: 1,
  lastMutationId: null,
  product: 'Steel bracket',
  quantity: 10,
  due: '2026-12-30',
  status: 'Pending' as const,
}
test('most recent matching order is independent of input order, casing, status and quantity', () => {
  const orders = [
    source,
    { ...source, product: ' STEEL bracket ', id: 1050, quantity: 15, status: 'Completed' as const },
    { ...source, id: 1049, quantity: 8000 },
    { ...source, product: 'Steel frame', id: 1052 },
    { ...source, product: 'Steel case', id: 1042 },
    { ...source, product: 'Steel cable', id: 1048 },
    { ...source, product: 'Alloy pin', id: 1060 },
  ]
  let seed = 1607
  for (let n = 0; n < 100; n++) {
    for (let i = orders.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const j = seed % (i + 1)
      ;[orders[i], orders[j]] = [orders[j]!, orders[i]!]
    }
    const rows = recentProducts(orders, ' Ste ')
    expect(rows.map((o) => o.id)).toEqual([1052, 1050, 1048])
    expect(rows[1]?.quantity).toBe(15)
  }
  expect(recentProducts(orders, 's')).toEqual([])
  expect(recentProducts(orders, 'bracket')).toHaveLength(1)
  expect(recentProducts([], 'Steel')).toEqual([])
})
