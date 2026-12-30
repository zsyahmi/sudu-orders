import type { Schema } from './http'
export const statuses = ['Pending', 'In progress', 'Completed'] as const
export type Status = (typeof statuses)[number]
export type Order = Schema['Order']
export type Draft = Schema['Draft']
export const accounts = ['Production backlog', 'Routine production'] as const
export type Account = (typeof accounts)[number]
const dateDisplay = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
export function displayDate(iso: string) {
  return dateDisplay.format(new Date(iso))
}
export function draftErrors(d: Draft) {
  const errors: Partial<Record<keyof Draft, string>> = {}
  if (typeof d.product !== 'string' || !d.product.trim()) errors.product = 'Enter a product name.'
  else if (d.product.length > 80) errors.product = 'Use up to 80 characters.'
  if (!Number.isSafeInteger(d.quantity) || d.quantity < 1)
    errors.quantity = 'Enter a positive whole number.'
  if (
    typeof d.due !== 'string' ||
    !/^([1-9]\d{3})-\d\d-\d\d$/.test(d.due) ||
    !Number.isFinite(Date.parse(d.due)) ||
    !new Date(d.due).toISOString().startsWith(d.due)
  )
    errors.due = 'Choose a valid due date.'
  return errors
}
export function validDraft(d: Draft) {
  return Object.keys(draftErrors(d)).length === 0
}
export function priority(order: Order, today: string) {
  const days = (Date.parse(order.due) - Date.parse(today)) / 86400000
  if (order.status === 'Completed') return { days, score: 0, reason: 'Completed' }
  // Tomorrow tops out at 60 + 24. Yesterday starts at 91.
  const volumeCap = days === 0 ? 5 : 24
  const volume = Math.min(volumeCap, Math.floor(order.quantity / 200))
  const urgency = days === 0 ? 85 : Math.max(1, 65 - days * 5)
  const score = days < 0 ? Math.min(100, 90 - days) : urgency + volume
  const reason =
    days < 0
      ? Math.abs(days) + ' day' + (days === -1 ? '' : 's') + ' late'
      : days === 0
        ? 'Due today'
        : days === 1
          ? 'Due tomorrow'
          : volume >= 10
            ? 'Large batch'
            : 'Due in ' + days + ' days'
  return { days, score, reason, urgency, volume, volumeCap }
}
