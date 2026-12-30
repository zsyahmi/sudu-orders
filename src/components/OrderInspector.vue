<script setup lang="ts">
import { computed } from 'vue'
import {
  Copy,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Boxes,
  ChartNoAxesColumnIncreasing,
} from '@lucide/vue'
import { displayDate, priority, statuses, type Order, type Status } from '../orders'
import ChoiceField from './controls/ChoiceField.vue'
const props = defineProps<{
  locked: boolean
  pending: Record<number, Status>
  order: Order
  following?: Order
  today: string
  index: number
  total: number
  error: string
}>()
const emit = defineEmits<{ repeat: []; move: [delta: number]; change: [status: Status] }>()
const rank = computed(() => priority(props.order, props.today))
// Explain a deadline inversion only when the next visible job is due sooner.
const comparison = computed(() => {
  const next = props.following
  const current = rank.value
  if (
    !next ||
    current.volume === undefined ||
    current.urgency === undefined ||
    current.days < 0 ||
    next.due >= props.order.due
  )
    return null
  const other = priority(next, props.today)
  if (
    other.volume === undefined ||
    other.urgency === undefined ||
    other.days < 0 ||
    current.score <= other.score
  )
    return null
  return {
    product: next.product,
    score: other.score,
    batch: current.volume - other.volume,
    urgency: other.urgency - current.urgency,
  }
})
</script>
<template>
  <div class="inspection">
    <div aria-live="polite">
      <div class="repeat-line">
        <span class="serial">MO-{{ order.id }}</span>
        <button @click="emit('repeat')">
          <Copy />
          Repeat order
        </button>
      </div>
      <h3>{{ order.product }}</h3>
    </div>
    <dl>
      <dt>Status</dt>
      <dd>
        <ChoiceField
          :disabled="locked"
          :pending="pending[order.id]"
          label="Order status"
          :model-value="order.status"
          :options="statuses"
          @update:model-value="emit('change', $event)"
          :class="{
            progress: order.status === 'In progress',
            completed: order.status === 'Completed',
          }"
        />
      </dd>
      <dt>
        <Boxes />
        Quantity
      </dt>
      <dd>{{ order.quantity.toLocaleString('en-US') }} units</dd>
      <dt>
        <CalendarDays />
        Due (MYT)
      </dt>
      <dd :class="{ danger: rank.days < 0 && rank.score }">{{ displayDate(order.due) }}</dd>
    </dl>
    <slot />
    <p v-if="error" role="alert" class="danger">{{ error }}</p>
    <section v-if="rank.score" class="reason" :class="{ late: rank.days < 0 }">
      <header>
        <ChartNoAxesColumnIncreasing />
        Priority
        <strong>{{ rank.score }}</strong>
      </header>
      <div class="points" v-if="rank.days < 0">
        <span>
          Overdue base
          <b>90</b>
        </span>
        <span>
          {{ rank.reason }}
          <b>+{{ rank.score - 90 }}</b>
        </span>
      </div>
      <div class="points" v-else>
        <span>
          {{ rank.days === 0 ? 'Due today' : 'Urgency' }}
          <b>{{ rank.urgency }}</b>
        </span>
        <span>
          Batch size
          <b>+{{ rank.volume }}</b>
        </span>
      </div>
      <p v-if="rank.days < 0">
        Overdue orders come first. Each late day adds one point, up to 100 total.
      </p>
      <p v-else>
        <template v-if="rank.days === 0">After overdue work, before future orders.</template>
        <template v-else>
          {{ rank.days === 1 ? 'Due tomorrow' : 'Due in ' + rank.days + ' days' }}.
        </template>
        Every 200 units adds one point, up to {{ rank.volumeCap }}.
      </p>
      <div class="comparison" v-if="comparison">
        <b>Ahead of {{ comparison.product }} ({{ comparison.score }})</b>
        <p>Batch size +{{ comparison.batch }} · Urgency −{{ comparison.urgency }}</p>
      </div>
    </section>
    <p v-else>Completed orders have no active priority.</p>
    <p v-if="index < 0">Outside the current results. Close to return to your queue.</p>
    <footer v-else>
      <button
        class="icon"
        aria-label="Previous order"
        :disabled="index === 0"
        @click="emit('move', -1)"
      >
        <ChevronLeft />
      </button>
      <span>{{ index + 1 }} of {{ total }} orders</span>
      <button
        class="icon"
        aria-label="Next order"
        :disabled="index === total - 1"
        @click="emit('move', 1)"
      >
        <ChevronRight />
      </button>
    </footer>
  </div>
</template>
