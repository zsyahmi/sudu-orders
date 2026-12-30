<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Plus,
  FilePenLine,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Clock3,
  CalendarDays,
  CircleDotDashed,
  Moon,
  Sun,
  ChevronDown,
  ChevronRight,
  Check,
  RotateCcw,
  Factory,
  Layers,
  List,
  SearchX,
  TriangleAlert,
  X,
} from '@lucide/vue'
import {
  accounts,
  displayDate,
  priority,
  statuses,
  type Order,
  type Draft,
  type Status,
  type Account,
} from './orders'
import OrderFeedback from './components/OrderFeedback.vue'
import { useDrafts } from './stores/drafts'
import type { useOrders } from './stores/orders'
import ActionButton from './components/controls/ActionButton.vue'
import SearchField from './components/controls/SearchField.vue'
import ChoiceField from './components/controls/ChoiceField.vue'
import OrderInspector from './components/OrderInspector.vue'
import PartIcon from './components/PartIcon.vue'
import QueuePager from './components/QueuePager.vue'
import OrderList from './components/OrderList.vue'
import NewOrder from './components/NewOrder.vue'
import PanelDialog from './components/PanelDialog.vue'
import { useHistory } from './stores/history'
const preferenceError = 'Preferences could not be saved.'
const { store } = defineProps<{ store: ReturnType<typeof useOrders> }>()
const emit = defineEmits<{ switch: [name: string]; logout: [] }>()
const {
  drafts,
  select: selectDraft,
  protect,
  releaseSubmission,
  hold,
  correct,
  fail: failDraft,
  current: unfinished,
  warning: draftWarning,
  save: saveDraft,
  createError,
} = useDrafts(store)
const localDemo = ['127.0.0.1', 'localhost'].includes(location.hostname)
const offline = ref(!navigator.onLine)
const lock = computed(() =>
  offline.value
    ? 'Offline. You can review orders and work on drafts. Reconnect to save changes.'
    : store.stale,
)
const pending = ref<Record<number, Status>>({})
const conflict = ref<{ order: Order; target: Status }>()
const recent = ref<{ order: Order; previous?: Status }>()
const failed = ref<{ order: Order; target: Status; undo: boolean }>()
const feedbackOrder = computed(
  () => conflict.value?.order ?? failed.value?.order ?? recent.value?.order,
)
const preview = ref<number>()
const message = computed(() => {
  if (conflict.value) {
    const { order } = conflict.value
    return (
      'MO-' +
      order.id +
      ' · ' +
      order.product +
      ' changed in another tab to “' +
      order.status +
      '”.'
    )
  }
  if (failed.value) {
    const { order, target } = failed.value
    return `MO-${order.id} · ${order.product} — Could not save “${target}”. Check your connection.`
  }
  const event = recent.value
  if (!event) return ''
  const { order } = event
  const label = 'MO-' + order.id + ' · ' + order.product
  if (event.previous) return label + ' → ' + order.status
  return (
    label +
    ' created' +
    (rows.value.some((o) => o.id === order.id) ? '' : ' · Outside current results')
  )
})
const feedbackAction = computed(() =>
  conflict.value
    ? 'Apply ' + conflict.value.target
    : failed.value
      ? 'Retry'
      : recent.value?.previous
        ? 'Undo'
        : 'View order',
)

function preference(name: string) {
  try {
    return localStorage.getItem('sudu.' + name)
  } catch {
    return null
  }
}
function remember(name: string, value: string) {
  try {
    localStorage.setItem('sudu.' + name, value)
  } catch {
    report(preferenceError)
  }
}

const history = useHistory(store)
watch(
  history.latest,
  (value) => {
    if (!recent.value || recent.value.previous) recent.value = value
  },
  { immediate: true },
)
watch([() => store.account, () => store.generation], () => {
  if (!resetting.value) {
    mode.value = null
    report('Workspace reset in another tab. Showing current orders.')
  }
  failed.value = recent.value = undefined
  preview.value = undefined
  pending.value = {}
  conflict.value = undefined
  selected.value = undefined
})
function disconnect() {
  offline.value = true
}
function reconnect() {
  offline.value = false
  syncCalendar()
}
let quietUntil = 0
function interact() {
  quietUntil = performance.now() + 900
}
const activity = ['input', 'keydown', 'pointerdown', 'wheel']
async function reconcile() {
  if (offline.value || mode.value === 'Reset demo data') return
  const deferred = () => !store.stale && performance.now() < quietUntil
  if (await store.refresh(deferred)) {
    if (detached) return
    recoverCreations()
  } else if (!detached && !store.stale) {
    clearTimeout(idle)
    idle = window.setTimeout(() => {
      if (!document.hidden) reconcile()
    }, 950)
  }
}
let idle: number
const dark = ref(
  preference('theme')
    ? preference('theme') === 'dark'
    : matchMedia('(prefers-color-scheme: dark)').matches,
)
watch(
  dark,
  (v) => {
    document.documentElement.dataset.theme = v ? 'dark' : 'light'
  },
  { immediate: true },
)
const views = ['Active', 'Completed', 'All orders', 'Past due', 'Due today', 'In progress'] as const
type View = (typeof views)[number]
const indicators = { 'Past due': Clock3, 'Due today': CalendarDays, 'In progress': CircleDotDashed }
const reversed = ref(false)
const view = ref<View>('Active'),
  query = ref(''),
  filter = ref('All statuses'),
  sort = ref('Priority'),
  grouped = ref(preference('group') !== 'list')
watch(sort, () => (reversed.value = false))
const descending = computed(() => !['Due date', 'Product'].includes(sort.value) !== reversed.value)
const today = computed(() => store.workspace.businessDate),
  notice = ref(''),
  selected = ref<number>()
const mode = ref<'New order' | 'Drafts' | 'Demo workspaces' | 'Reset demo data' | null>(null)
const docked = ref(false)
const toolsOpen = ref(false)
const compactTools = ref(false)
function resize() {
  const width = document.documentElement.clientWidth
  const rem = width / parseFloat(getComputedStyle(document.documentElement).fontSize)
  docked.value = rem >= 62 && (width >= 1120 || (width >= 992 && width > window.innerHeight))
  compactTools.value = width <= 700 && rem > 19 && rem <= 43.75
}
// Moving the inspector between a dialog and the queue can itself change page height.
let frame = 0
const layoutObserver = new ResizeObserver(() => {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(resize)
})
resize()
const toolSummary = computed(() => {
  const parts = []

  if (reversed.value || sort.value !== (view.value === 'Completed' ? 'Due date' : 'Priority'))
    parts.push(sort.value + (descending.value ? ' ↓' : ' ↑'))
  if (canGroup.value && !grouped.value) parts.push('Ungrouped')
  return parts.join(' · ')
})
function escape(event: KeyboardEvent) {
  if (
    event.key === 'Escape' &&
    docked.value &&
    selected.value &&
    !mode.value &&
    !event.repeat &&
    !event.isComposing &&
    event.target instanceof Element &&
    !event.target.closest('input,textarea,[contenteditable]') &&
    !event.target.closest('option,select:open') &&
    !event.defaultPrevented
  )
    dismiss()
}
let timer: number, clock: number
function syncCalendar() {
  clearTimeout(clock)
  if (document.hidden) return
  reconcile()

  // Align checks to wall time so a visible tab refreshes at Malaysia midnight.
  clock = window.setTimeout(syncCalendar, 30000 - (Date.now() % 30000))
}
watch(
  today,
  () => {
    if (selected.value && view.value === 'Due today' && position.value < 0)
      preview.value = selected.value
  },
  { flush: 'sync' },
)
onMounted(() => {
  layoutObserver.observe(document.documentElement)
  window.addEventListener('resize', resize)
  window.addEventListener('keydown', escape)
  recoverCreations()
  if (!document.hidden) clock = window.setTimeout(syncCalendar, 30000 - (Date.now() % 30000))
  document.addEventListener('visibilitychange', syncCalendar)
  window.addEventListener('pageshow', syncCalendar)
  window.addEventListener('online', reconnect)
  window.addEventListener('offline', disconnect)
  activity.forEach((e) => document.addEventListener(e, interact, { passive: true }))
})
let detached = false
onUnmounted(() => {
  detached = true
  layoutObserver.disconnect()
  cancelAnimationFrame(frame)
  window.removeEventListener('resize', resize)
  window.removeEventListener('keydown', escape)
  clearTimeout(clock)
  document.removeEventListener('visibilitychange', syncCalendar)
  window.removeEventListener('pageshow', syncCalendar)
  window.removeEventListener('online', reconnect)
  window.removeEventListener('offline', disconnect)
  clearTimeout(idle)
  activity.forEach((e) => document.removeEventListener(e, interact))
  clearTimeout(timer)
})
function report(text: string) {
  notice.value = text
  clearTimeout(timer)
  timer = window.setTimeout(() => (notice.value = ''), 4200)
}
function inView(o: Order, v: View) {
  if (v === 'Past due') return o.status !== 'Completed' && o.due < today.value
  if (v === 'Due today') return o.status !== 'Completed' && o.due === today.value
  if (v === 'In progress') return o.status === 'In progress'
  return v === 'All orders' || (v === 'Completed') === (o.status === 'Completed')
}
function chooseView(event: Event) {
  const next = views[(event.target as HTMLSelectElement).selectedIndex]
  if (next && next !== view.value) clear(next)
}
function clear(v: View) {
  reversed.value = false
  view.value = v
  filter.value = 'All statuses'
  query.value = ''
  sort.value = v === 'Completed' ? 'Due date' : 'Priority'
}
const scores = computed(
  () => new Map(store.orders.map((o) => [o.id, priority(o, today.value).score])),
)
const sortOptions = computed(() => [
  ...(view.value === 'Completed' ? [] : ['Priority']),
  'Due date',
  'Quantity',
  'Product',
  'Order ID',
])
const narrowed = computed(() => !!query.value.trim() || filter.value !== 'All statuses')
const viewCounts = computed(
  () => new Map(views.map((v) => [v, store.orders.filter((o) => inView(o, v)).length])),
)
const inScope = computed(() => store.orders.filter((o) => inView(o, view.value)))
const rows = computed(() => {
  const term = query.value.trim().toLowerCase()
  const matches = inScope.value
    .filter(
      (o) =>
        (filter.value === 'All statuses' || filter.value === o.status) &&
        ('MO-' + o.id + ' ' + o.product).toLowerCase().includes(term),
    )
    .sort((a, b) => {
      const due = a.due.localeCompare(b.due)
      switch (sort.value) {
        case 'Product':
          return a.product.localeCompare(b.product)
        case 'Quantity':
          return b.quantity - a.quantity
        case 'Order ID':
          return b.id - a.id
        case 'Due date':
          return due
        default:
          return (
            scores.value.get(b.id)! - scores.value.get(a.id)! ||
            due ||
            b.quantity - a.quantity ||
            a.id - b.id
          )
      }
    })
  return reversed.value ? matches.reverse() : matches
})
const pageSize = 25
const page = ref(1)
const pages = computed(() => Math.ceil(rows.value.length / pageSize))
const position = computed(() => rows.value.findIndex((o) => o.id === selected.value))
function pageFor(index: number) {
  return Math.floor(index / pageSize) + 1
}
watch([view, sort, filter, query, reversed], () => {
  // A matching order may keep the same index, so the position watcher alone can miss this.
  page.value = position.value < 0 ? 1 : pageFor(position.value)
})
watch([() => store.account, () => store.generation], () => {
  page.value = 1
})
watch(pages, (n) => {
  page.value = Math.max(1, Math.min(n, page.value))
})
function reveal(id: number) {
  const index = rows.value.findIndex((o) => o.id === id)
  if (index >= 0) page.value = pageFor(index)
}
async function goToPage(n: number) {
  if (n < 1 || n > pages.value) return
  selected.value = undefined
  page.value = n
  await nextTick()
  const target = list.value
  if (!target) return
  target.querySelector<HTMLSelectElement>('.pager select')?.focus({ preventScroll: true })
  if (target.getBoundingClientRect().top < 0) target.scrollIntoView({ block: 'start' })
}
const deadlines = computed(() =>
  [
    { name: 'Overdue', rows: rows.value.filter((o) => o.due < today.value) },
    { name: 'Due today', rows: rows.value.filter((o) => o.due === today.value) },
    { name: 'Upcoming', rows: rows.value.filter((o) => o.due > today.value) },
  ].filter((group) => group.rows.length),
)
const supportsGrouping = computed(() => view.value === 'Active' || view.value === 'In progress')
const canGroup = computed(
  () =>
    supportsGrouping.value &&
    sort.value === 'Priority' &&
    !reversed.value &&
    deadlines.value.length > 1,
)
const groupHint = computed(() => {
  if (sort.value !== 'Priority' || reversed.value) return 'Grouping needs highest priority first'
  if (!canGroup.value) return 'Grouping needs at least two deadline groups'
  return grouped.value ? 'Use continuous list' : 'Group by urgency'
})
const groups = computed(() => {
  const source =
    grouped.value && canGroup.value ? deadlines.value : [{ name: '', rows: rows.value }]
  let offset = (page.value - 1) * pageSize
  return source
    .map((group) => {
      const start = offset
      offset -= group.rows.length
      return {
        name: group.name,
        total: group.rows.length,
        rows: group.rows.slice(Math.max(0, start), Math.max(0, start + pageSize)),
      }
    })
    .filter((group) => group.rows.length)
})
function openAccount(account: Account, close: () => void) {
  if (account === store.account) return close()
  selected.value = undefined
  recent.value = undefined
  notice.value = ''
  close()
  emit('switch', account)
}
const resume = ref<HTMLButtonElement>()
const newButton = ref<HTMLElement>()
function beginOrder(id?: string) {
  selectDraft(id)
  mode.value = 'New order'
}
function repeatOrder(order: Order) {
  selectDraft()
  saveDraft({ product: order.product, quantity: order.quantity, due: '' }, order.id)
  mode.value = 'New order'
}
async function closePanel() {
  if (saving.value && unfinished.value?.submitted && !unfinished.value.original)
    hold(unfinished.value.submitted.values)
  const editing = mode.value === 'New order'
  mode.value = null
  if (editing) {
    await nextTick()
    ;(resume.value ?? newButton.value?.querySelector('button'))?.focus({ preventScroll: true })
  }
}
function discard(close: () => void) {
  saveDraft()
  close()
}
const saving = ref(false)
const confirmed = computed(() =>
  store.orders.find((o) => o.id === store.winners[unfinished.value?.request ?? '']),
)
function recoverCreations() {
  for (const d of drafts.value)
    if (d.original && !store.winners[d.request])
      void store.lookup(d.request).catch(() => {
        if (d === unfinished.value) failDraft('Confirmation unavailable. Retry with these details.')
      })
}
async function create(draft: Draft, close: () => void) {
  const input = unfinished.value
  if (!input || confirmed.value || lock.value || saving.value || store.checking.has(input.request))
    return
  const payload = input.original && !input.correcting ? input.original : draft
  if (!protect(payload))
    return failDraft(
      'Order not sent. Free up browser storage so this tab can recover your submission, then try again.',
    )
  saving.value = true
  const gen = store.generation
  try {
    const order = await store.add(payload, input.request)
    if (detached || gen !== store.generation || unfinished.value !== input) return
    if (!order) {
      hold(input.original ?? payload)
      return
    }
    if (input.original) return
    failed.value = undefined
    saveDraft()
    if (mode.value === 'New order') close()
    notice.value = ''
    recent.value = { order }
  } catch {
    if (!detached && unfinished.value === input) {
      releaseSubmission()
      failDraft('Check the order details and try again.')
    }
  } finally {
    saving.value = false
  }
}
const list = ref<HTMLElement>()
const restored = ref('')
function dismissRestored() {
  restored.value = ''
  focusResults()
}
async function saveStatus(order: Order, target: Status, undo = false) {
  restored.value = ''
  if (lock.value || pending.value[order.id] || !store.orders.some((o) => o === order)) return false
  conflict.value = failed.value = undefined
  const gen = store.generation
  pending.value[order.id] = target
  try {
    const mutation = history.begin(order, target, undo)
    const updated = await store.change(order, target, mutation)
    if (detached || gen !== store.generation) return false
    if (
      updated?.lastMutationId === mutation &&
      updated.version === order.version + 1 &&
      updated.status === target
    ) {
      if (undo) history.forget(order.id)
      else history.commit(updated)
      return true
    }
    if (updated && updated !== order) {
      if (!undo && target !== updated.status) conflict.value = { order: updated, target }
      else report('Order changed in another session. Review the latest status.')
    } else failed.value = { order, target, undo }
  } catch {
    if (!detached && gen === store.generation) failed.value = { order, target, undo }
  } finally {
    delete pending.value[order.id]
  }
  return false
}
async function change(id: number, status: Status) {
  const active = document.activeElement
  const current = store.orders.find((o) => o.id === id)
  if (!current || current.status === status || !(await saveStatus(current, status))) return
  const previous = current.status
  const order = store.orders.find((o) => o.id === id)
  notice.value = ''
  if (order) recent.value = { order, previous }
  await nextTick()
  if (detached || (document.activeElement !== document.body && document.activeElement !== active))
    return
  if (active instanceof HTMLElement && active.isConnected) active.focus({ preventScroll: true })
  else list.value?.focus()
}
// A refreshed snapshot invalidates an old inverse action even when an ID was reused.
watch(
  () => store.orders,
  (orders) => {
    if (conflict.value && !orders.includes(conflict.value.order)) conflict.value = undefined

    if (failed.value && !orders.includes(failed.value.order)) failed.value = undefined
    if (recent.value && !orders.includes(recent.value.order)) recent.value = undefined
  },
)
function focusResults() {
  if (detail.value) document.querySelector<HTMLElement>('.inspection select')?.focus()
  else list.value?.focus({ preventScroll: true })
}
function dismissEarlier(id: number) {
  history.forget(id)
  focusResults()
}
function dismissFeedback() {
  if (conflict.value) conflict.value = undefined
  else if (failed.value) failed.value = undefined
  else {
    if (recent.value?.previous) history.forget(recent.value.order.id)
    recent.value = history.latest.value
  }
  focusResults()
}
async function act() {
  if (conflict.value) return change(conflict.value.order.id, conflict.value.target)
  const retry = failed.value
  if (retry?.undo) return undoSpecific(retry.order, retry.target)
  if (retry && !retry.undo) return change(retry.order.id, retry.target)
  const event = recent.value
  if (!event) return
  const { order, previous } = event
  if (!previous) {
    recent.value = undefined
    if (!rows.value.includes(order)) preview.value = order.id
    inspect(order)
    return
  }
  return undoSpecific(order, previous)
}
async function undoSpecific(order: Order, previous: Status) {
  const active = document.activeElement
  if (!history.lookup(order) || !(await saveStatus(order, previous, true))) return
  const moved = document.activeElement !== document.body && document.activeElement !== active
  recent.value = history.latest.value
  if (!moved && !detail.value) reveal(order.id)
  await nextTick()
  if (!moved && (document.activeElement === active || document.activeElement === document.body)) {
    if (detail.value) focusResults()
    else (rowButton(order.id) ?? list.value)?.focus()
  }
  const confirmation = 'MO-' + order.id + ' · ' + order.product + ' restored to ' + previous
  if (detail.value) restored.value = confirmation
  else report(confirmation)
}
const toolbar = ref<HTMLElement>()
async function clearCollapsedStatus() {
  filter.value = 'All statuses'
  await nextTick()
  toolbar.value?.querySelector<HTMLButtonElement>('.tool-toggle')?.focus()
}
async function removeFilter() {
  if (compactTools.value) toolsOpen.value = true
  filter.value = 'All statuses'
  await nextTick()
  toolbar.value?.querySelector<HTMLSelectElement>(':scope > .choice select')?.focus()
}
function relax() {
  if (filter.value !== 'All statuses') return removeFilter()
  const input = toolbar.value?.querySelector('input')
  input?.focus()
  input?.select()
}
async function showAll() {
  clear('All orders')
  await nextTick()
  list.value?.focus()
}

const blocked = ref('')
const review = ref<HTMLButtonElement>()
const changedId = ref<number>()
async function reviewOrders(close: () => void) {
  if (store.stale && !(await store.refresh())) {
    blocked.value = 'Still unable to verify current orders. Check your connection and retry.'
    return
  }
  if (!store.ready) return close()
  const id = changedId.value
  selected.value = undefined
  clear('All orders')
  close()
  await nextTick()
  if (id) {
    reveal(id)
    await nextTick()
  }
  const target = id ? rowButton(id) : undefined
  ;(target ?? list.value)?.focus()
}
const resetting = ref(false)
let reviewed = 0
async function restore(close: () => void) {
  if (lock.value || resetting.value || blocked.value) return
  resetting.value = true
  const previous = store.orders
  const done = await store.reset(reviewed)
  if (detached) return
  resetting.value = false
  if (!done) {
    if (store.conflict) {
      const original = new Map(previous.map((order) => [order.id, order]))
      const changed = store.orders.find((order) => {
        const old = original.get(order.id)
        return (
          !old ||
          old.product !== order.product ||
          old.quantity !== order.quantity ||
          old.due !== order.due ||
          old.status !== order.status
        )
      })
      changedId.value = changed?.id
      blocked.value = !store.ready
        ? store.error
        : changed
          ? `Another tab changed this workspace. Review MO-${changed.id} · ${changed.product} before resetting.`
          : 'This workspace changed. Review the refreshed orders before resetting.'

      await nextTick()
      review.value?.focus()
    } else {
      blocked.value = 'Reset unconfirmed. Check the latest orders before trying again.'
    }
    return
  }
  selected.value = undefined
  recent.value = undefined
  clear('Active')
  close()
  report('Demo data restored')
}
function toggleTheme() {
  dark.value = !dark.value
  remember('theme', dark.value ? 'dark' : 'light')
}
function toggleGroup() {
  grouped.value = !grouped.value
  remember('group', grouped.value ? 'groups' : 'list')
}
const detail = computed(
  () =>
    rows.value[position.value] ??
    (preview.value && preview.value === selected.value
      ? store.orders.find((o) => o.id === preview.value)
      : undefined),
)
const earlier = computed(() =>
  detail.value && feedbackOrder.value?.id !== detail.value.id && !failed.value && !conflict.value
    ? history.lookup(detail.value)
    : undefined,
)
watch(selected, (id) => {
  restored.value = ''
  if (id !== preview.value) preview.value = undefined
})
watch(mode, (value) => {
  if (value === 'Reset demo data') reviewed = store.workspace.revision

  blocked.value = ''
  changedId.value = undefined
  if (value === 'New order') selected.value = undefined
})
watch(detail, (value) => {
  if (!value) selected.value = undefined
})
watch(position, (index) => {
  if (index < 0) return
  preview.value = undefined
  page.value = pageFor(index)
})
function inspect(order: Order) {
  reveal(order.id)
  selected.value = order.id
}
function rowButton(id: number) {
  return list.value?.querySelector<HTMLButtonElement>(`[data-order="${id}"] .product`)
}
async function step(delta: number) {
  const order = rows.value[position.value + delta]
  if (!order) return
  inspect(order)
  await nextTick()
  if (docked.value) rowButton(order.id)?.scrollIntoView({ block: 'nearest' })
}
async function dismiss() {
  const id = selected.value
  selected.value = undefined
  await nextTick()
  if (!id) return
  const target = rowButton(id)
  if (target) target.focus()
  else list.value?.focus({ preventScroll: true })
}
</script>
<template>
  <a class="skip" href="#main">Skip to orders</a>
  <div class="top">
    <header class="wrap">
      <img src="/mark.svg" width="32" height="32" alt="SuDu" />
      <strong aria-hidden="true">SuDu</strong>
      <span class="divider"></span>
      <span class="brand">Manufacturing</span>
      <button
        class="icon theme"
        :aria-label="dark ? 'Use light theme' : 'Use dark theme'"
        @click="toggleTheme"
      >
        <Sun v-if="dark" />
        <Moon v-else />
      </button>
      <button class="account" aria-describedby="business-day" @click="mode = 'Demo workspaces'">
        <span class="avatar">{{ store.account === accounts[0] ? 'MB' : 'MA' }}</span>
        <span class="account-label">
          {{ store.account }}
          <time id="business-day" :datetime="today" aria-hidden="true">
            {{ displayDate(today) }} ·
            {{
              store.workspace.timezone === 'Asia/Kuala_Lumpur' ? 'MYT' : store.workspace.timezone
            }}
          </time>
        </span>
        <span class="sr-only">· Demo workspaces</span>
        <ChevronDown />
      </button>
    </header>
  </div>
  <main id="main" class="wrap">
    <header class="title">
      <h1>Production orders</h1>
      <div class="order-actions" ref="newButton">
        <button
          v-if="drafts.length"
          ref="resume"
          class="draft-link"
          :aria-label="drafts.length === 1 ? 'Resume draft' : 'Drafts, ' + drafts.length"
          @click="drafts.length === 1 ? beginOrder(drafts[0]?.id) : (mode = 'Drafts')"
        >
          <FilePenLine />
          {{ drafts.length === 1 ? 'Resume draft' : 'Drafts · ' + drafts.length }}
        </button>
        <ActionButton variant="primary" :disabled="!store.ready" @click="beginOrder()">
          <Plus />
          New order
        </ActionButton>
      </div>
    </header>
    <label class="choice view-picker">
      {{ view }} ({{ viewCounts.get(view) }})
      <ChevronDown aria-hidden="true" />
      <select aria-label="Order view" :value="view" @change="chooseView">
        <option v-for="v in views" :key="v" :value="v">{{ v }} ({{ viewCounts.get(v) }})</option>
      </select>
    </label>
    <nav aria-label="Order views">
      <button
        v-for="v in views"
        :key="v"
        :aria-pressed="view === v"
        @click="view !== v && clear(v)"
      >
        <component
          v-if="v === 'Past due' || v === 'Due today' || v === 'In progress'"
          :is="indicators[v]"
        />
        {{ v }}
        <span>{{ viewCounts.get(v) }}</span>
      </button>
    </nav>
    <section ref="toolbar" class="toolbar" aria-label="Order tools">
      <div class="find">
        <SearchField
          v-model="query"
          label="Search orders"
          :placeholder="compactTools ? 'Product or ID' : 'Search product or ID'"
        />
        <button
          v-if="compactTools"
          class="tool-toggle"
          :class="{ applied: toolSummary || filter !== 'All statuses' }"
          aria-label="Filters and sort"
          :aria-expanded="toolsOpen"
          @click="toolsOpen = !toolsOpen"
        >
          <SlidersHorizontal aria-hidden="true" />
          Filters
        </button>
      </div>
      <template v-if="!compactTools || toolsOpen">
        <ChoiceField
          v-if="view !== 'Completed' && view !== 'In progress'"
          :class="{ selected: filter !== 'All statuses' }"
          v-model="filter"
          label="Filter by status"
          :options="[
            'All statuses',
            ...statuses.filter((x) => x !== 'Completed' || view === 'All orders'),
          ]"
        >
          <SlidersHorizontal />
        </ChoiceField>
        <button
          v-if="filter !== 'All statuses'"
          class="icon remove"
          aria-label="Clear status filter"
          @click="removeFilter"
        >
          <X />
        </button>
        <div class="sort">
          <ChoiceField v-model="sort" label="Sort orders" :options="sortOptions" />
          <button
            class="icon"
            :aria-label="descending ? 'Sort ascending' : 'Sort descending'"
            :aria-description="sort + (descending ? ', descending' : ', ascending')"
            :title="descending ? 'Sort ascending' : 'Sort descending'"
            @click="reversed = !reversed"
          >
            <ArrowDown v-if="descending" />
            <ArrowUp v-else />
          </button>
        </div>
        <button
          v-if="supportsGrouping"
          :disabled="!canGroup"
          class="layout"
          aria-label="Group by urgency"
          :aria-pressed="canGroup && grouped"
          :title="groupHint"
          :aria-description="groupHint"
          @click="toggleGroup"
        >
          <Layers v-if="grouped && canGroup" />
          <List v-else />
          Group
          <span>by urgency</span>
        </button>
      </template>
    </section>
    <div class="scope" v-if="narrowed || (compactTools && !toolsOpen && toolSummary)">
      <span v-if="narrowed" role="status">
        {{ view }} · {{ rows.length }} of {{ inScope.length }} orders
      </span>
      <template v-if="compactTools && !toolsOpen">
        <button
          v-if="filter !== 'All statuses'"
          class="clear-status"
          :aria-label="'Clear status filter, ' + filter"
          @click="clearCollapsedStatus"
        >
          {{ filter }}
          <X aria-hidden="true" />
        </button>
        <span v-if="toolSummary" class="sort-summary">{{ toolSummary }}</span>
      </template>
    </div>
    <p v-if="lock && !mode && !detail" role="alert" class="feedback failed">
      <span>{{ lock }}</span>
      <button class="ghost" v-if="!offline" @click="syncCalendar">Check again</button>
    </p>
    <p v-if="history.warning.value" role="status" class="danger">{{ history.warning.value }}</p>

    <p class="danger" role="alert" v-if="draftWarning && !mode">{{ draftWarning }}</p>
    <OrderFeedback
      v-if="feedbackOrder && !mode && (!detail || (docked && feedbackOrder.id !== detail.id))"
      :failed="!!failed || !!conflict"
      :message="message"
      :action="lock || pending[feedbackOrder.id] ? undefined : feedbackAction"
      @act="act"
      @dismiss="dismissFeedback"
    />
    <div class="queue" :class="{ split: detail && docked }">
      <section v-if="store.ready" ref="list" class="list" tabindex="-1" aria-label="Order results">
        <QueuePager
          v-if="pages > 1"
          :page="page"
          :size="pageSize"
          :total="rows.length"
          @move="goToPage"
        />
        <OrderList
          :pending="pending"
          :locked="!!lock"
          v-if="rows.length"
          :groups="groups"
          :selected="selected"
          :today="today"
          @change="change"
          @inspect="inspect"
        />
        <div v-else class="empty">
          <SearchX />
          <h2>
            {{
              query || filter !== 'All statuses' ? 'No matching orders' : 'No orders in this view'
            }}
          </h2>
          <p v-if="query || filter !== 'All statuses'">
            {{ view }} · {{ filter }}
            <template v-if="query">· “{{ query }}”</template>
          </p>
          <div class="recovery">
            <ActionButton
              v-if="query || filter !== 'All statuses'"
              variant="primary"
              @click="relax"
            >
              {{ filter !== 'All statuses' ? 'Remove status filter' : 'Edit search' }}
            </ActionButton>
            <button @click="showAll">Show all orders</button>
          </div>
        </div>
        <QueuePager
          v-if="pages > 1"
          bottom
          :page="page"
          :size="pageSize"
          :total="rows.length"
          @move="goToPage"
        />
      </section>
      <PanelDialog
        v-if="detail"
        :key="String(docked)"
        title="Order details"
        :docked="docked"
        @close="dismiss"
      >
        <OrderInspector
          :pending="pending"
          :locked="!!lock"
          @repeat="repeatOrder(detail)"
          :order="detail"
          :today="today"
          :error="lock || store.error"
          :total="rows.length"
          :index="position"
          :following="
            position >= 0 && sort === 'Priority' && !reversed ? rows[position + 1] : undefined
          "
          @move="step"
          @change="change(detail.id, $event)"
        >
          <OrderFeedback
            v-if="earlier && !lock"
            :message="'Status changed to ' + detail.status"
            action="Undo"
            @act="undoSpecific(detail, earlier.previous)"
            @dismiss="dismissEarlier(detail.id)"
          />
          <OrderFeedback v-else-if="restored" :message="restored" @dismiss="dismissRestored" />
          <OrderFeedback
            v-else-if="
              feedbackOrder &&
              !mode &&
              (feedbackOrder.id === detail.id || !docked) &&
              (conflict || failed || recent?.previous || feedbackOrder.id !== detail.id)
            "
            :failed="!!failed || !!conflict"
            :message="
              !conflict && !failed && feedbackOrder.id === detail.id
                ? 'Status changed to ' + detail.status
                : message
            "
            :action="lock || pending[feedbackOrder.id] ? undefined : feedbackAction"
            @act="act"
            @dismiss="dismissFeedback"
          />
        </OrderInspector>
      </PanelDialog>
    </div>
    <footer class="note">
      <span v-if="!narrowed && pages <= 1" aria-live="polite">
        {{ rows.length }} {{ rows.length === 1 ? 'order' : 'orders' }}
      </span>
      <span
        >{{ localDemo ? 'Local demo' : 'Demo' }} · Manager
        {{ store.account === accounts[0] ? 'B' : 'A' }}</span
      >
    </footer>
  </main>
  <PanelDialog
    v-if="mode"
    :title="
      mode === 'New order' && unfinished?.original
        ? confirmed
          ? 'Submission result'
          : unfinished.correcting
            ? 'Correction draft'
            : 'Check submission'
        : mode
    "
    :class="{
      chooser: mode === 'Demo workspaces',
      creation: mode === 'New order' || mode === 'Drafts',
    }"
    @close="closePanel"
    v-slot="{ close }"
  >
    <section
      v-if="mode === 'New order' && unfinished?.original && (confirmed || !unfinished.correcting)"
      class="submission"
    >
      <span class="destination">{{ store.account }}</span>
      <h3 role="status">{{ confirmed ? 'Saved as MO-' + confirmed.id : 'Save unconfirmed' }}</h3>
      <p v-if="confirmed">
        <strong>{{ confirmed.product }} · {{ confirmed.quantity }} units</strong>
        <br />
        {{ displayDate(confirmed.due) }} · {{ confirmed.status }}
      </p>
      <p v-else>
        The original request may still finish. A correction can only create the order if the
        original has not been saved.
      </p>
      <div class="draft-impact">
        Original · {{ unfinished.original.product }} · {{ unfinished.original.quantity }} units ·
        {{ displayDate(unfinished.original.due) }}
      </div>
      <div v-if="unfinished.correcting" class="draft-impact">
        Correction · {{ unfinished.product }} · {{ unfinished.quantity }} units ·
        {{ unfinished.due ? displayDate(unfinished.due) : 'No date' }}
      </div>
      <p v-if="confirmed">Only one order was saved. These details are read-only.</p>
      <p v-if="(lock || createError) && !confirmed" role="alert">{{ lock || createError }}</p>
      <footer v-if="confirmed">
        <ActionButton @click="close">Keep comparison</ActionButton>
        <ActionButton variant="primary" @click="discard(close)">Finish review</ActionButton>
      </footer>
      <footer v-else :inert="saving || store.checking.has(unfinished.request)">
        <ActionButton @click="correct">Draft correction</ActionButton>
        <ActionButton
          :disabled="!!lock"
          variant="primary"
          @click="create(unfinished.original, close)"
        >
          Retry unchanged
        </ActionButton>
      </footer>
    </section>
    <NewOrder
      :locked="!!lock || saving"
      :saving="saving"
      :timezone="store.workspace.timezone"
      v-else-if="mode === 'New order'"
      :today="today"
      :account="store.account"
      :error="lock || createError"
      :initial="unfinished"
      :orders="store.orders"
      :warning="draftWarning"
      @edit="saveDraft"
      @discard="discard(close)"
      @cancel="close"
      @save="create($event, close)"
    />
    <template v-else-if="mode === 'Drafts'">
      <button
        v-for="(d, i) in drafts"
        :key="d.id"
        :autofocus="i === 0"
        class="draft-row"
        @click="beginOrder(d.id)"
      >
        <PartIcon :product="d.product" />
        <span>
          {{ d.product.trim() || 'Untitled order' }}
          <small v-if="d.source">From MO-{{ d.source }}</small>
          <small v-if="d.original">
            {{
              store.winners[d.request]
                ? 'Saved · Review only'
                : d.correcting
                  ? 'Correction draft'
                  : 'Save unconfirmed'
            }}
          </small>
          <small>
            {{
              d.quantity !== ''
                ? Number(d.quantity).toLocaleString('en-US') + ' units'
                : 'No quantity'
            }}
            · {{ d.due ? 'Due ' + displayDate(d.due) : 'No deadline' }}
          </small>
        </span>
        <ChevronRight />
      </button>
    </template>
    <template v-else-if="mode === 'Demo workspaces'">
      <button
        v-for="(a, i) in accounts"
        :key="a"
        class="workspace"
        :aria-pressed="store.account === a"
        @click="openAccount(a, close)"
      >
        <Factory />
        <span>
          {{ a }}
          <small>
            Manager {{ i === 0 ? 'B' : 'A' }} ·
            {{ i === 0 ? 'Backlog scenario' : 'Regular schedule' }}
          </small>
        </span>
        <Check v-if="a === store.account" />
      </button>
      <p>Workspace time is {{ store.workspace.timezone }}. Today is {{ displayDate(today) }}.</p>
      <p>
        Switching accounts keeps drafts in this tab. Signing out clears drafts and Undo for both
        accounts across open tabs.
      </p>
      <footer>
        <ActionButton @click="emit('logout')">Sign out</ActionButton>
        <ActionButton
          class="danger"
          :disabled="saving || !!Object.keys(pending).length"
          @click="mode = 'Reset demo data'"
        >
          <RotateCcw />
          Reset demo data
        </ActionButton>
      </footer>
    </template>
    <template v-else-if="mode === 'Reset demo data'">
      <template v-if="blocked">
        <h3>Reset stopped</h3>
        <p role="alert">{{ blocked }}</p>
        <p v-if="drafts.length">Your drafts are still available in this tab.</p>
        <footer>
          <button type="button" class="primary action" ref="review" @click="reviewOrders(close)">
            {{ store.ready ? 'Review orders' : 'Close' }}
          </button>
        </footer>
      </template>
      <template v-else>
        <p>
          Resetting
          <b>{{ store.account }}</b>
          replaces its orders with sample data for everyone using this account. The other workspace
          stays unchanged.
        </p>
        <div v-if="drafts.length" class="draft-impact">
          This also discards {{ drafts.length }} {{ drafts.length === 1 ? 'draft' : 'drafts' }} in
          this tab.
          <ul>
            <li v-for="d in drafts" :key="d.id">{{ d.product.trim() || 'Untitled order' }}</li>
          </ul>
        </div>
        <p class="danger" role="alert" v-if="lock">{{ lock }}</p>
        <footer>
          <ActionButton autofocus @click="close">Cancel</ActionButton>
          <ActionButton
            variant="destructive"
            :busy="resetting"
            :disabled="!!lock"
            @click="restore(close)"
          >
            Reset orders
          </ActionButton>
        </footer>
      </template>
    </template>
  </PanelDialog>
  <div role="status" class="notice" v-if="notice">
    <TriangleAlert v-if="notice === preferenceError" />
    <Check v-else />
    {{ notice }}
    <button class="icon" aria-label="Dismiss" @click="notice = ''"><X /></button>
  </div>
</template>
