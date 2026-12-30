<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import ChoiceField from './controls/ChoiceField.vue'
const props = defineProps<{ page: number; total: number; size: number; bottom?: boolean }>()
const emit = defineEmits<{ move: [page: number] }>()
const pages = computed(() =>
  Array.from({ length: Math.ceil(props.total / props.size) }, (_, i) => 'Page ' + (i + 1)),
)
</script>
<template>
  <div class="pager" role="navigation" :aria-label="bottom ? 'More order pages' : 'Order pages'">
    <span :aria-live="bottom ? 'off' : 'polite'">
      {{ ((page - 1) * size + 1).toLocaleString('en-US') }}–{{
        Math.min(total, page * size).toLocaleString('en-US')
      }}
      of
      {{ total.toLocaleString('en-US') }}
    </span>
    <div>
      <button
        class="icon"
        :aria-label="bottom ? 'Previous results page' : 'Previous page'"
        :disabled="page === 1"
        @click="emit('move', page - 1)"
      >
        <ChevronLeft />
      </button>
      <ChoiceField
        :label="bottom ? 'Jump to order page' : 'Order results page'"
        :options="pages"
        :model-value="'Page ' + page"
        @update:model-value="emit('move', pages.indexOf($event) + 1)"
      />
      <button
        class="icon"
        :aria-label="bottom ? 'Next results page' : 'Next page'"
        :disabled="page === pages.length"
        @click="emit('move', page + 1)"
      >
        <ChevronRight />
      </button>
    </div>
  </div>
</template>
<style scoped>
.pager,
.pager > div {
  display: flex;
  align-items: center;
}
.pager {
  gap: 4px;
  flex-wrap: wrap;
  justify-content: space-between;
  padding: 4px 6px 4px var(--md);
  color: var(--sub);
  font-size: var(--caption);
  font-weight: var(--medium);
  font-variant-numeric: tabular-nums;
}
.pager:first-child {
  border-bottom: 1px solid var(--line);
}
.pager:last-child {
  border-top: 1px solid var(--line);
}
.pager > div {
  margin-left: auto;
}
.pager .choice {
  font-size: var(--caption);
  box-shadow: none;
  border-color: transparent;
  padding: 0 6px;
}
.pager button:enabled {
  color: var(--accent);
}
.pager button:disabled {
  opacity: 0.4;
}
</style>
