import { describe, expect, it, vi } from 'vitest'

import { h, render, nextTick } from 'vue'

import { accounts, priority, validDraft, type Order, type Draft } from '../orders'
import NewOrder from '../components/NewOrder.vue'
const order: Order = {
  id: 1,
  version: 1,
  lastMutationId: null,
  product: 'Pump',
  due: '2026-12-30',
  quantity: 20,
  status: 'Pending',
}
describe('priority and validation', () => {
  it('ranks overdue work ahead of large batches and removes completed work', () => {
    const today = '2026-12-31'
    const late = priority(order, today)
    const large = priority({ ...order, quantity: 5000, due: '2027-01-03' }, today)
    expect(late.score).toBeGreaterThan(large.score)
    expect(large.score).toBeGreaterThan(priority({ ...order, due: '2027-01-01' }, today).score)
    expect(priority({ ...order, status: 'Completed' }, today).score).toBe(0)
  })
  it('keeps today between the smallest late job and largest future batch at midnight', () => {
    const job = { ...order, quantity: 5000 }
    expect(priority(job, '2026-12-29').score).toBe(84)
    expect(priority(order, order.due).score).toBe(85)
    expect(priority({ ...order, quantity: 200 }, order.due).score).toBe(86)
    expect(priority(job, job.due).score).toBe(90)
    expect(priority(order, '2026-12-31').score).toBe(91)
    expect(priority(job, '2027-01-15').score).toBe(100)
    expect(priority({ ...job, status: 'Completed' }, job.due).score).toBe(0)
  })
  it('rejects rollover dates and invalid quantities', () => {
    for (const bad of [{ quantity: 0 }, { quantity: 2.3 }, { product: ' ' }, { due: '2026-02-29' }])
      expect(validDraft({ ...order, ...bad })).toBe(false)
  })
  it('keeps invalid form input for correction', async () => {
    const container = document.createElement('div')
    const onSave = vi.fn<(draft: Draft) => void>()
    render(h(NewOrder, { error: '', today: order.due, account: accounts[0], onSave }), container)
    async function fill(selector: string, value: string) {
      const input = container.querySelector<HTMLInputElement>(selector)!
      input.value = value
      input.dispatchEvent(new Event('input'))
      await nextTick()
    }
    const form = container.querySelector('form')!
    await fill('input', ' Valve ')
    await fill('[type=number]', '-1')
    await fill('[type=date]', order.due)
    form.dispatchEvent(new SubmitEvent('submit'))
    await nextTick()
    expect(container.querySelector('[role=alert]')?.textContent).toContain('positive')
    expect(onSave).not.toHaveBeenCalled()
    expect(form.textContent).not.toContain('Priority on creation')
    await fill('[type=number]', '2')
    expect(form.textContent).toContain('85 · Due today')
    form.dispatchEvent(new SubmitEvent('submit'))
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      product: 'Valve',
      quantity: 2,
      due: order.due,
    })
    render(null, container)
  })
})
it('prevents a pending action from being submitted twice', async () => {
  const { default: ActionButton } = await import('../components/controls/ActionButton.vue')
  const onClick = vi.fn<() => void>()
  const container = document.createElement('div')
  const mount = (busy: boolean) =>
    render(
      h(ActionButton, { busy, onClick }, () => 'Save'),
      container,
    )
  mount(true)
  const button = container.querySelector('button')!
  expect(button.getAttribute('aria-busy')).toBe('true')
  button.click()
  expect(onClick).not.toHaveBeenCalled()
  mount(false)
  button.click()
  expect(onClick).toHaveBeenCalledOnce()
  render(null, container)
})
