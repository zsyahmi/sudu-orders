import { computed, ref, watch } from 'vue'
import { draftErrors, validDraft, type Draft, type Account } from '../orders'

export type OrderInput = { product: string; quantity: number | string; due: string }
export type LocalDraft = OrderInput & {
  id: string
  request: string
  source?: number
  original?: Draft
  correcting?: boolean
  submitted?: { values: Draft; deadline: number }
}

// Survives a session remount in this tab only. This never authorizes a POST.
const unsaved = new Map<Account, { generation: string; drafts: LocalDraft[] }>()
const memoryWarning = 'Draft changes are only in memory. Reloading may restore older drafts.'

export function clearDraftMemory() {
  unsaved.clear()
}

function valid(input: LocalDraft) {
  return (
    (!input?.submitted ||
      (validDraft(input.submitted.values) && Number.isFinite(input.submitted.deadline))) &&
    (!input?.original || validDraft(input.original)) &&
    typeof input?.product === 'string' &&
    input.product.length <= 80 &&
    (input.quantity === '' || Number.isFinite(input.quantity)) &&
    (input.due === '' || !draftErrors({ ...input, quantity: Number(input.quantity) }).due) &&
    typeof input.id === 'string' &&
    !!input.id &&
    typeof input.request === 'string' &&
    !!input.request &&
    (input.source === undefined || Number.isSafeInteger(input.source))
  )
}
export function useDrafts(store: { account: Account; generation: string; ready: boolean }) {
  const drafts = ref<LocalDraft[]>([])
  const active = ref('')
  const warning = ref('')
  const errors = new Map<string, string>()
  const createError = ref('')
  const key = computed(() => 'sudu.drafts.v2.' + store.account)
  const fallback = computed(() => key.value + '.pending.')
  function protect(values: Draft) {
    const d = current.value
    if (!d) return false
    const previous = d.submitted
    d.submitted = { values, deadline: d.submitted?.deadline ?? Date.now() + 5000 }
    if (persist()) {
      clearFallback(d)
      return true
    }
    try {
      sessionStorage.setItem(
        fallback.value + d.request,
        JSON.stringify({ generation: store.generation, draft: d }),
      )
      return true
    } catch {
      d.submitted = previous
      return false
    }
  }
  function releaseSubmission() {
    const d = current.value
    if (!d || d.original) return
    delete d.submitted
    clearFallback(d)
    persist()
  }
  function clearFallback(d: LocalDraft) {
    try {
      sessionStorage.removeItem(fallback.value + d.request)
    } catch {
      warning.value = 'An older recovery record may remain in this tab.'
    }
  }
  function select(id = '') {
    active.value = id
    createError.value = errors.get(id) ?? ''
  }
  const current = computed(() => drafts.value.find((d) => d.id === active.value))
  function persist() {
    try {
      if (drafts.value.length)
        sessionStorage.setItem(
          key.value,
          JSON.stringify({ generation: store.generation, drafts: drafts.value }),
        )
      else sessionStorage.removeItem(key.value)
      unsaved.delete(store.account)
      warning.value = ''
      return true
    } catch {
      // Keep the live list, including rollback of a failed protect() and pending corrections.
      unsaved.set(store.account, { generation: store.generation, drafts: drafts.value })
      warning.value = memoryWarning
      return false
    }
  }
  watch(
    [() => store.account, () => store.generation, () => store.ready],
    () => {
      if (!store.ready) return
      errors.clear()
      select()
      drafts.value = []
      warning.value = ''
      const local = unsaved.get(store.account)
      if (local && local.generation !== store.generation) unsaved.delete(store.account)
      if (local?.generation === store.generation) {
        // Includes any compact records loaded before the latest edit, plus intentional deletions.
        drafts.value = local.drafts
        warning.value = memoryWarning
      } else {
        try {
          const saved = sessionStorage.getItem(key.value)
          if (saved) {
            const data = JSON.parse(saved)
            if (data.generation !== store.generation) {
              sessionStorage.removeItem(key.value)
            } else {
              if (
                !Array.isArray(data.drafts) ||
                !data.drafts.every(valid) ||
                new Set(data.drafts.map((d: LocalDraft) => d.id)).size !== data.drafts.length
              )
                throw Error()
              drafts.value = data.drafts
            }
          }
        } catch {
          warning.value = 'Could not read the saved drafts in this tab.'
        }
        try {
          for (const k of Object.keys(sessionStorage)) {
            if (!k.startsWith(fallback.value)) continue
            const record = JSON.parse(sessionStorage.getItem(k)!)
            if (record.generation !== store.generation) {
              sessionStorage.removeItem(k)
              continue
            }
            const d = record.draft
            if (!valid(d) || !d.submitted || k !== fallback.value + d.request) throw Error()
            drafts.value = [d, ...drafts.value.filter((x) => x.request !== d.request)]
          }
        } catch {
          warning.value = 'Some pending orders could not be read.'
        }
      }
      for (const draft of drafts.value) {
        if (draft.submitted && !draft.original) draft.original = { ...draft.submitted.values }
      }
    },
    { immediate: true },
  )
  function save(input?: OrderInput, source?: number) {
    const prior = current.value
    errors.delete(active.value)
    drafts.value = drafts.value.filter((d) => d.id !== active.value)
    if (input && (prior?.original || input.product || input.quantity !== '' || input.due)) {
      const id = prior?.id ?? crypto.randomUUID()
      drafts.value.unshift({
        ...prior,
        ...input,
        source,
        id,
        request: prior?.request ?? crypto.randomUUID(),
      })
      select(id)
    } else select()
    const stored = persist()
    if (prior && (stored || !input)) clearFallback(prior)
  }
  function hold(original: Draft) {
    if (!current.value) return
    current.value.original = { ...original }
    persist()
  }
  function correct() {
    if (!current.value?.original) return
    current.value.correcting = true
    persist()
  }
  function fail(message: string) {
    errors.set(active.value, message)
    createError.value = message
  }
  return {
    protect,
    releaseSubmission,
    drafts,
    hold,
    correct,
    current,
    warning,
    save,
    select,
    fail,
    createError,
  }
}
