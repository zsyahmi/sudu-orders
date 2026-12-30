<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { displayDate, draftErrors, validDraft, priority, type Order, type Draft } from '../orders'
import type { LocalDraft } from '../stores/drafts'
import { recentProducts, productKey } from '../productHistory'
import PartIcon from './PartIcon.vue'
import FormField from './controls/FormField.vue'
import ActionButton from './controls/ActionButton.vue'
const props = defineProps<{
  locked?: boolean
  error: string
  today: string
  saving?: boolean
  timezone?: string
  account: string
  orders?: Order[]
  initial?: LocalDraft
  warning?: string
}>()
const emit = defineEmits<{
  save: [draft: Draft]
  cancel: []
  edit: [input: Pick<LocalDraft, 'product' | 'quantity' | 'due'>, source?: number]
  discard: []
}>()
const resumed = !!props.initial
const sourceId = ref(props.initial?.source)
const source = computed(() =>
  props.orders?.find(
    (o) => o.id === sourceId.value && productKey(o.product) === productKey(product.value),
  ),
)
const matches = computed(() =>
  quantity.value !== '' || source.value ? [] : recentProducts(props.orders ?? [], product.value),
)
async function useProduct(order: Order) {
  sourceId.value = order.id
  product.value = order.product
  quantity.value = order.quantity
  await nextTick()
  formPanel.value?.querySelector<HTMLInputElement>('input[type=number]')?.focus()
}
const confirming = ref(false)
const discardPanel = ref<HTMLElement>()
const formPanel = ref<HTMLFormElement>()
watch(
  confirming,
  (value) => {
    if (value) discardPanel.value?.querySelector('button')?.focus()
    else formPanel.value?.querySelector('input')?.focus()
  },
  { flush: 'post' },
)
const product = ref(props.initial?.product ?? ''),
  quantity = ref<string | number>(props.initial?.quantity ?? ''),
  due = ref(props.initial?.due ?? ''),
  attempted = ref(false)
const dirty = computed(() => !!product.value || quantity.value !== '' || !!due.value)
watch([product, quantity, due], ([product, quantity, due]) => {
  if (!source.value) sourceId.value = undefined
  emit('edit', { product, quantity, due }, sourceId.value)
})
const draft = computed(() => ({
  product: product.value.trim(),
  quantity: Number(quantity.value),
  due: due.value,
}))
const estimate = computed(() =>
  validDraft(draft.value)
    ? priority(
        { ...draft.value, id: 0, version: 1, lastMutationId: null, status: 'Pending' },
        props.today,
      )
    : null,
)
const errors = computed(() => (attempted.value ? draftErrors(draft.value) : {}))
async function submit(event: SubmitEvent) {
  const form = event.currentTarget as HTMLFormElement
  attempted.value = true
  if (Object.keys(errors.value).length) {
    await nextTick()
    form.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus()
    return
  }
  emit('save', draft.value)
}
</script>
<template>
  <div ref="discardPanel" v-if="confirming">
    <p>
      Discard this draft? Its details will be removed from
      <b>{{ account }}</b>
      in this tab.
    </p>
    <footer>
      <ActionButton autofocus @click="confirming = false">Keep editing</ActionButton>
      <ActionButton variant="destructive" @click="$emit('discard')">Discard draft</ActionButton>
    </footer>
  </div>
  <form
    :inert="saving"
    :aria-busy="saving"
    ref="formPanel"
    v-else
    novalidate
    @submit.prevent="submit"
  >
    <div class="destination">{{ account }} · Pending</div>
    <p v-if="initial?.original" class="draft-impact">
      Original request for {{ initial.original.product }}, {{ initial.original.quantity }} units due
      {{ displayDate(initial.original.due) }}. Only the first version saved will become an order.
    </p>
    <div class="draft-info" v-if="!initial?.original && (dirty || warning)">
      <span aria-live="polite">
        <template v-if="warning">{{ warning }}</template>
        <template v-else-if="source">
          From MO-{{ source.id }} · {{ source.quantity.toLocaleString('en-US') }} units
          <small>{{ resumed ? 'Draft restored' : 'Draft saved' }} in this tab</small>
        </template>
        <template v-else>
          {{ resumed ? 'Draft restored in this tab' : 'Draft saved in this tab' }}
        </template>
      </span>
      <ActionButton v-if="dirty" variant="ghost" @click="confirming = true">Discard</ActionButton>
    </div>
    <FormField
      label="Product name"
      v-model="product"
      :autofocus="!source"
      required
      maxlength="80"
      placeholder="e.g. Valve housing"
      :error="errors.product"
    />
    <div v-if="matches.length" class="suggestions" role="group" aria-label="Recent products">
      <span role="status">Reuse product and latest quantity</span>
      <button type="button" v-for="o in matches" :key="o.id" @click="useProduct(o)">
        <PartIcon :product="o.product" />
        <span>
          {{ o.product }}
          <small>MO-{{ o.id }}</small>
        </span>
        <small>{{ o.quantity.toLocaleString('en-US') }} units</small>
      </button>
    </div>
    <div class="pair-fields">
      <FormField
        label="Quantity"
        v-model="quantity"
        required
        type="number"
        inputmode="numeric"
        min="1"
        step="1"
        placeholder="Number of units"
        :error="errors.quantity"
      />
      <FormField
        label="Due date"
        v-model="due"
        required
        type="date"
        :autofocus="!!source"
        min="1000-01-01"
        max="9999-12-31"
        :error="errors.due"
      />
    </div>
    <div class="date-context" role="status">
      <span
        >Today in {{ timezone && timezone !== 'Asia/Kuala_Lumpur' ? timezone : 'Malaysia' }} ·
        {{ displayDate(today) }}</span
      >
      <strong v-if="due && due < today && !draftErrors(draft).due">
        This order will start overdue. The original date will be kept.
      </strong>
    </div>
    <div v-if="estimate" class="estimate" aria-live="polite">
      <span>Priority on creation</span>
      <strong>{{ estimate.score }} · {{ estimate.reason }}</strong>
    </div>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>
    <footer>
      <ActionButton @click="emit('cancel')">{{ dirty ? 'Save for later' : 'Cancel' }}</ActionButton>
      <ActionButton :busy="saving" :disabled="locked" type="submit" variant="primary">
        {{
          saving
            ? 'Saving…'
            : initial?.original
              ? 'Submit correction'
              : error
                ? 'Retry creation'
                : 'Create order'
        }}
      </ActionButton>
    </footer>
  </form>
</template>
