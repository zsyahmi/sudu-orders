<script setup lang="ts" generic="T extends string">
import { ChevronDown } from '@lucide/vue'
const props = defineProps<{
  label: string
  options: readonly T[]
  modelValue: T
  compact?: boolean
  disabled?: boolean
  pending?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
function update(event: Event) {
  const field = event.target as HTMLSelectElement
  const selected = props.options[field.selectedIndex]
  // The order store may reject a stale or failed write.
  field.value = props.modelValue
  if (selected !== undefined) emit('update:modelValue', selected)
}
</script>
<template>
  <label :class="compact ? 'pill' : 'choice'">
    <slot />
    {{ modelValue }}
    <span v-if="pending" class="checking" role="status"> Checking {{ pending }}… </span>
    <ChevronDown aria-hidden="true" />
    <select
      :disabled="disabled || !!pending"
      :value="modelValue"
      :aria-label="label"
      @change="update"
    >
      <option v-for="item in options" :key="item" :value="item">{{ item }}</option>
    </select>
  </label>
</template>
