<script setup lang="ts">
import { useId } from 'vue'
import { displayDate } from '../../orders'
import { CalendarDays, CircleAlert } from '@lucide/vue'
defineOptions({ inheritAttrs: false })
defineProps<{ label: string; error?: string; type?: 'date' | 'text' | 'number' }>()
const model = defineModel<string | number>({ required: true })
const id = useId()
</script>
<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <div class="input-wrap">
      <input
        :type="type ?? 'text'"
        v-bind="$attrs"
        v-model="model"
        :id="id"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error ? id + '-error' : undefined"
      />
      <span
        v-if="type === 'date'"
        aria-hidden="true"
        class="date-preview"
        :class="{ placeholder: !model }"
      >
        {{ model ? displayDate(String(model)) : 'Choose a date' }}
        <CalendarDays />
      </span>
    </div>
    <span v-if="error" :id="id + '-error'" class="field-error" role="alert">
      <CircleAlert aria-hidden="true" />
      {{ error }}
    </span>
  </div>
</template>
