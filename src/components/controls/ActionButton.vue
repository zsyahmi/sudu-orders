<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue'
withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'destructive' | 'ghost'
    type?: 'button' | 'submit'
    busy?: boolean
    disabled?: boolean
  }>(),
  { type: 'button', variant: 'secondary' },
)
</script>
<template>
  <button
    :class="['action', variant]"
    :type="type"
    :disabled="disabled || busy"
    :aria-busy="busy || undefined"
  >
    <LoaderCircle v-if="busy" class="spinner" aria-hidden="true" />
    <slot />
  </button>
</template>
