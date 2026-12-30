<script setup lang="ts">
import {
  ChevronRight,
  Clock3,
  CalendarDays,
  Layers,
  CheckCircle2,
  CircleDashed,
  CircleDotDashed,
} from '@lucide/vue'
import { displayDate, statuses, type Order, type Status, priority } from '../orders'
import PartIcon from './PartIcon.vue'
import ChoiceField from './controls/ChoiceField.vue'

const props = defineProps<{
  locked: boolean
  pending: Record<number, Status>
  groups: { name: string; total: number; rows: Order[] }[]
  today: string
  selected?: number
}>()
const emit = defineEmits<{ inspect: [order: Order]; change: [id: number, status: Status] }>()
function rank(o: Order) {
  return priority(o, props.today)
}
</script>
<template>
  <table aria-label="Production orders">
    <thead>
      <tr>
        <th>Product</th>
        <th>Order ID</th>
        <th class="qty">Quantity</th>
        <th>Due date</th>
        <th>Priority</th>
        <th>Status</th>
        <th><span class="sr-only">Details</span></th>
      </tr>
    </thead>
    <tbody v-for="group in groups" :key="group.name">
      <tr
        v-if="group.name"
        class="group"
        :class="{ danger: group.name === 'Overdue', today: group.name === 'Due today' }"
      >
        <th colspan="7" scope="rowgroup">
          <div>
            <Clock3 v-if="group.name === 'Overdue'" />
            <CalendarDays v-else-if="group.name === 'Due today'" />
            <Layers v-else />
            {{ group.name }}
            <span>{{ group.total }}{{ group.total > group.rows.length ? ' total' : '' }}</span>
          </div>
        </th>
      </tr>
      <tr
        v-for="o in group.rows"
        :key="o.id"
        class="order"
        :data-order="o.id"
        :aria-current="selected === o.id ? 'true' : undefined"
        @click="emit('inspect', o)"
      >
        <th scope="row">
          <button
            class="product"
            :aria-label="o.product + ' MO-' + o.id"
            @click.stop="emit('inspect', o)"
          >
            <PartIcon :product="o.product" />
            <span>
              {{ o.product }}
              <small class="compact-id">MO-{{ o.id }}</small>
            </span>
          </button>
        </th>
        <td class="id">MO-{{ o.id }}</td>
        <td class="qty">
          {{ o.quantity.toLocaleString('en-US') }}
          <span class="mobile">units</span>
        </td>
        <td class="date" :class="{ danger: rank(o).days < 0 && rank(o).score }">
          <span class="mobile">Due</span>
          {{ displayDate(o.due) }}
        </td>
        <td class="priority">
          <div v-if="rank(o).score" :class="{ danger: rank(o).days < 0 }">
            <b>
              <i
                class="bars"
                :class="rank(o).days < 0 ? 'late' : rank(o).score >= 60 ? 'high' : 'normal'"
              >
                <i />
                <i />
                <i />
              </i>
              {{ rank(o).score }}
            </b>
            <span>{{ rank(o).reason }}</span>
          </div>
          <span v-else aria-label="No active priority">—</span>
        </td>
        <td class="state">
          <ChoiceField
            :disabled="locked"
            :pending="pending[o.id]"
            @click.stop
            compact
            :model-value="o.status"
            :options="statuses"
            :label="'Status for ' + o.product + ' MO-' + o.id"
            @update:model-value="emit('change', o.id, $event)"
            :class="{ progress: o.status === 'In progress', completed: o.status === 'Completed' }"
          >
            <component
              :is="
                o.status === 'Pending'
                  ? CircleDashed
                  : o.status === 'Completed'
                    ? CheckCircle2
                    : CircleDotDashed
              "
            />
          </ChoiceField>
        </td>
        <td class="chev"><ChevronRight /></td>
      </tr>
    </tbody>
  </table>
</template>
