import type { Order } from './types.ts'
export class Problem extends Error {
  status: number
  code: string
  order?: Order
  fields?: Record<string, string>
  constructor(status: number, code: string, detail: string, order?: Order) {
    super(detail)
    this.status = status
    this.code = code
    this.order = order
  }
}
