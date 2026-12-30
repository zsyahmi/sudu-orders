<script setup lang="ts">
defineProps<{ product: string }>()
</script>
<template>
  <svg
    class="part"
    viewBox="0 0 48 48"
    aria-hidden="true"
    stroke="#64748b"
    stroke-width=".8"
    stroke-linejoin="round"
  >
    <g v-if="/shaft|sleeve|collar/i.test(product)" transform="rotate(-35 24 24)">
      <path d="M8 18h32a4 6 0 0 1 0 12H8Z" fill="#9eafc2" />
      <path d="M8 20h33M10 22h30" stroke="#e9f0fa" stroke-width="2" />
      <ellipse cx="8" cy="24" rx="4" ry="6" fill="#dbe5ef" />
      <path d="M18 13h10a6 11 0 0 1 0 22H18Z" fill="#8596ac" />
      <path d="M18 15h12l3 6H20" fill="#cad6e4" stroke="none" />
      <ellipse cx="18" cy="24" rx="6" ry="11" fill="#c9d4df" />
      <ellipse cx="18" cy="24" rx="3" ry="6" fill="#516379" />
    </g>
    <g v-else-if="/housing|casing|block|bracket|plate/i.test(product)">
      <path d="M5 15 24 5l19 10-19 11Z" fill="#e2e9f2" />
      <path d="M5 15v18l19 10V26Z" fill="#acbbce" />
      <path d="M24 26v17l19-10V15Z" fill="#8093a9" />
      <ellipse cx="24" cy="15" rx="10" ry="5.5" fill="#576980" />
      <path d="M15 17q9-6 18 0-9 7-18 0" fill="#95a6ba" />
      <ellipse cx="15" cy="29" rx="5.5" ry="6.5" transform="rotate(-30 15 29)" fill="#53677f" />
      <path d="m29 28 10-5m-10 9 10-5m-10 9 10-5" stroke="#c6d1df" stroke-width="1.4" />
    </g>
    <g v-else>
      <path d="M5 19v10a19 11 0 0 0 38 0V19Z" fill="#90a2b7" />
      <path d="M9 24v11m5-9v12m6-10v12m7-12v12m7-14v12m5-14v11" stroke="#65788e" stroke-width="2" />
      <ellipse cx="24" cy="19" rx="19" ry="11.5" fill="#d3deea" />
      <ellipse cx="24" cy="19" rx="13" ry="8" fill="#eef3fa" />
      <ellipse cx="24" cy="19" rx="9" ry="5" fill="#5e7088" />
      <path d="M16 21q8-5 16 0-8 6-16 0" fill="#96a8be" />
    </g>
  </svg>
</template>
