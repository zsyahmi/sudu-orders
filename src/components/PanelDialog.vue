<script setup lang="ts">
import { onMounted, ref, watch, useId } from 'vue'
import { X } from '@lucide/vue'
const props = defineProps<{ title: string; docked?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLDialogElement>()
const titleId = useId()
onMounted(() => {
  if (props.docked) {
    panel.value?.show()
    panel.value?.querySelector('button')?.focus({ preventScroll: true })
  } else panel.value?.showModal()
})
watch(
  () => props.title,
  () => panel.value?.querySelector<HTMLElement>('[autofocus]')?.focus(),
  { flush: 'post' },
)
const drag = ref(0)
let start: number | undefined
function begin(event: PointerEvent) {
  if (
    !event.isPrimary ||
    event.button !== 0 ||
    (event.target as HTMLElement).closest('button') ||
    !matchMedia('(max-width:620px)').matches
  )
    return
  start = event.clientY
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function move(event: PointerEvent) {
  if (start !== undefined && event.isPrimary) drag.value = Math.max(0, event.clientY - start)
}
function release(event: PointerEvent) {
  if (!event.isPrimary) return
  if (event.type === 'pointerup' && drag.value > 80) panel.value?.close()
  start = undefined
  drag.value = 0
}
</script>
<template>
  <dialog
    ref="panel"
    :class="{ docked }"
    :style="{ translate: drag ? '0 ' + drag + 'px' : undefined }"
    :aria-labelledby="titleId"
    @close="emit('close')"
    @click.self="panel?.close()"
  >
    <div class="panel">
      <header
        class="panel-head"
        @pointerdown="begin"
        @pointermove="move"
        @pointerup="release"
        @pointercancel="release"
      >
        <h2 :id="titleId">{{ title }}</h2>
        <button type="button" class="icon" aria-label="Close" @click="panel?.close()"><X /></button>
      </header>
      <slot :close="() => panel?.close()" />
    </div>
  </dialog>
</template>
