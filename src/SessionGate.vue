<script setup lang="ts">
import { ref, shallowRef, onUnmounted } from 'vue'
import { createPinia, disposePinia } from 'pinia'
import { Factory, Check } from '@lucide/vue'
import App from './App.vue'
import ActionButton from './components/controls/ActionButton.vue'
import { request, Failure, type Schema } from './http'
import { useOrders } from './stores/orders'
import { clearDraftMemory } from './stores/drafts'
let scope = createPinia()
const upgradeRequired = ref(false)
const queue = shallowRef<ReturnType<typeof useOrders>>()
const session = shallowRef<Schema['Session']>()
const username = ref(''),
  password = ref(''),
  busy = ref(false),
  error = ref(''),
  warning = ref('')
let epoch = 0,
  lastActivity = 0
let loggingOut = false
const cleanupWarning = ref('')
const channel = new BroadcastChannel('sudu.session')
try {
  document.documentElement.dataset.theme =
    localStorage.getItem('sudu.theme') ??
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
} catch {
  document.documentElement.dataset.theme = 'light'
}
function select(name: string) {
  const demo = session.value?.accounts.find((a) => a.name === name)
  if (demo) {
    username.value = demo.username
    password.value = demo.password
  }
}
function clearWork() {
  clearDraftMemory()
  username.value = password.value = ''
  cleanupWarning.value = ''
  try {
    for (const key of Object.keys(sessionStorage))
      if (
        key.startsWith('sudu.drafts.') ||
        key.startsWith('sudu.undo.') ||
        key.startsWith('sudu.quarantine.')
      )
        sessionStorage.removeItem(key)
  } catch {
    cleanupWarning.value = 'Close this tab to clear local work.'
  }
}
async function load(action: 'login' | 'logout' | 'check' = 'check') {
  // A confirmed sign-out must finish local cleanup before another session can mount.
  if (loggingOut || (busy.value && action !== 'check')) return
  const id = ++epoch
  busy.value = true
  error.value = ''
  warning.value = ''
  const current = session.value
  queue.value = undefined
  disposePinia(scope)
  scope = createPinia()
  try {
    if (action === 'logout') {
      loggingOut = true
      try {
        await request('logout', current!.csrfToken, {})
      } finally {
        loggingOut = false
      }
      if (id !== epoch) return
      clearWork()
      channel.postMessage('logout')
    }
    const { data } =
      action === 'login'
        ? await request<Schema['Session']>('login', current!.csrfToken, {
            username: username.value,
            password: password.value,
          })
        : await request<Schema['Session']>('session')
    if (id !== epoch) return
    if (!data || !data.csrfToken) throw Error('Missing session')
    if (cleanupWarning.value && data.identity) {
      clearWork()
      if (cleanupWarning.value) throw Error('Previous demo work could not be removed')
    }
    if (action === 'login') channel.postMessage('login')
    username.value = password.value = ''
    session.value = data
    if (data.identity) {
      const store = useOrders(scope)
      if (!(await store.open(data.identity.name, data.csrfToken))) throw Error()
      if (id === epoch) {
        queue.value = store
        lastActivity = Date.now()
      }
    } else if (current?.identity && action !== 'logout')
      warning.value = 'Session ended. Sign in again to resume your work.'
  } catch (e) {
    if (id !== epoch) return
    password.value = ''
    if (e instanceof Failure && e.code === 'invalid_login' && !current?.identity)
      error.value = e.message
    else {
      session.value = undefined
      error.value =
        action === 'logout'
          ? 'Sign out could not be confirmed. Check your session.'
          : 'Could not load your workspace. Check your connection and retry.'
    }
  } finally {
    if (id === epoch) busy.value = false
  }
}
function switchTo(name: string) {
  if (busy.value || !session.value?.accounts.some((a) => a.name === name)) return
  select(name)
  void load('login')
}
function check() {
  void load()
}
function onSessionCheck(event: Event) {
  // An old request cannot invalidate a newer sign-in or recursively restart store.open().
  const token = event instanceof CustomEvent ? event.detail : undefined
  if (typeof token === 'string' && token !== session.value?.csrfToken) return
  if (busy.value && !queue.value) return
  check()
}
channel.onmessage = (e) => {
  if (e.data === 'logout') clearWork()
  if (e.data === 'logout' || e.data === 'login') check()
}
async function activity() {
  const id = epoch
  const current = session.value
  if (
    upgradeRequired.value ||
    !queue.value ||
    !current?.identity ||
    Date.now() - lastActivity < 30000
  )
    return
  lastActivity = Date.now()
  try {
    const { data } = await request<Schema['Session']>('login', current.csrfToken, {
      activity: true,
    })
    if (id !== epoch || current !== session.value) return
    if (
      !data?.identity ||
      data.identity.accountId !== current.identity.accountId ||
      data.csrfToken !== current.csrfToken
    )
      return check()
    session.value = data
  } catch {
    if (id === epoch && current === session.value) warning.value = 'Could not extend your session.'
  }
}
function expire() {
  const identity = session.value?.identity
  if (!identity || !queue.value) return
  const left = Math.min(identity.idleExpiresAt, identity.absoluteExpiresAt) - Date.now()
  if (left <= 0) check()
  else
    warning.value =
      left <= 120000 ? 'Session ending soon. Sign in again to recover saved drafts.' : ''
}
function upgrade() {
  try {
    if (
      !sessionStorage.getItem('sudu.upgrade.1') &&
      !document.querySelector('dialog[open], [aria-busy="true"]')
    ) {
      sessionStorage.setItem('sudu.upgrade.1', '1')
      location.reload()
      return
    }
  } catch {
    /* Keep unsaved work on screen. */
  }
  upgradeRequired.value = true
  if (queue.value) queue.value.stale = 'Update required. Save your draft and reload this page.'
}
const timer = setInterval(expire, 1000)
const events = ['keydown', 'pointerdown', 'input', 'wheel']
for (const event of events) window.addEventListener(event, activity, { passive: true })
window.addEventListener('session-check', onSessionCheck)
window.addEventListener('upgrade', upgrade)
onUnmounted(() => {
  ++epoch
  disposePinia(scope)
  channel.close()
  clearInterval(timer)
  for (const event of events) window.removeEventListener(event, activity)
  window.removeEventListener('session-check', onSessionCheck)
  window.removeEventListener('upgrade', upgrade)
})
check()
</script>
<template>
  <p v-if="upgradeRequired" role="alert" class="feedback">
    Update required. Save your draft and reload this page.
  </p>
  <p v-if="cleanupWarning" class="feedback" role="alert">{{ cleanupWarning }}</p>
  <p v-if="warning" class="feedback" role="status">{{ warning }}</p>
  <App v-if="queue" :store="queue" @switch="switchTo" @logout="load('logout')" />
  <main v-else class="login">
    <form @submit.prevent="load('login')">
      <img src="/mark.svg" width="40" height="40" alt="SuDu" />
      <h1>Production orders</h1>
      <template v-if="session && !session.identity">
        <fieldset v-if="session.accounts.length" :disabled="busy">
          <legend>Choose a demo account</legend>
          <button
            type="button"
            v-for="(a, i) in session.accounts"
            :key="a.username"
            class="workspace"
            :aria-pressed="username === a.username"
            @click="select(a.name)"
          >
            <Factory /><span
              >{{ a.name }}<small>Manager {{ i === 0 ? 'B' : 'A' }}</small></span
            ><Check v-if="username === a.username" />
          </button>
        </fieldset>
        <label
          >Username<input autocomplete="username" v-model="username" required :disabled="busy"
        /></label>
        <label
          >Password<input
            type="password"
            autocomplete="current-password"
            v-model="password"
            required
            :disabled="busy"
        /></label>
        <ActionButton variant="primary" type="submit" :busy="busy">Sign in</ActionButton>
      </template>
      <p v-else-if="busy" role="status">Loading workspace…</p>
      <ActionButton v-else @click="check">Retry</ActionButton>
      <p v-if="error" role="alert" class="danger">{{ error }}</p>
    </form>
  </main>
</template>
<style scoped>
.login {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 16px;
}
form {
  display: grid;
  gap: 18px;
  width: min(100%, 400px);
  padding: clamp(18px, 5vw, 32px);
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  box-shadow: var(--raised);
}
h1 {
  font-size: 1.6rem;
  text-align: center;
}
img {
  margin: auto;
}
fieldset,
legend {
  padding: 0;
  margin: 0;
  border: 0;
  min-width: 0;
}
label,
legend {
  font-weight: 550;
}
input {
  display: block;
  margin-top: 6px;
  width: 100%;
  border: 1px solid var(--control-line);
  border-radius: var(--radius-control);
  padding: 10px;
  background: var(--paper);
}
</style>
