<script setup lang="ts">
import { ref } from 'vue'
import { Search, X } from '@lucide/vue'
defineProps<{ label: string; placeholder: string }>()
const model = defineModel<string>({ required: true })
const field = ref<HTMLInputElement>()
function clear() {
  model.value = ''
  field.value?.focus()
}
</script>
<template>
  <div class="search">
    <Search aria-hidden="true" />
    <input
      type="search"
      v-model="model"
      ref="field"
      :aria-label="label"
      :placeholder="placeholder"
    />
    <button type="button" class="icon" v-if="model" aria-label="Clear search" @click="clear">
      <X />
    </button>
  </div>
</template>
