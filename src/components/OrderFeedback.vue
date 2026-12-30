<script setup lang="ts">
import { CircleCheck, TriangleAlert, X } from '@lucide/vue'
defineProps<{ message: string; action?: string; failed?: boolean }>()
defineEmits<{ act: []; dismiss: [] }>()
</script>
<template>
  <div class="feedback" :class="{ failed }">
    <TriangleAlert v-if="failed" aria-hidden="true" />
    <CircleCheck v-else aria-hidden="true" />
    <span :role="failed ? 'alert' : 'status'">{{ message }}</span>
    <button v-if="action" class="ghost" @click="$emit('act')">{{ action }}</button>
    <button class="icon" aria-label="Dismiss" @click="$emit('dismiss')"><X /></button>
  </div>
</template>
