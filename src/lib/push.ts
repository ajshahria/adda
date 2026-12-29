import { call, supabase } from './api'
import { drafts } from './drafts'

const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const apple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

/** 'install': iPhone and iPad allow notifications only after adding the app to the home screen. */
export type PushState = 'on' | 'off' | 'blocked' | 'install' | 'unsupported' | 'not set up'

const current = async () => supported ? (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() : null

export async function pushState(): Promise<PushState> {
  if (!vapidKey) return 'not set up'
  if (!supported) return apple ? 'install' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  return await current() ? 'on' : 'off'
}

async function save(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON()
  await call('save_push_subscription', { url: endpoint, key: keys!.p256dh, secret: keys!.auth })
}

export async function turnOnPush() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications were not allowed')
  await navigator.serviceWorker.register('/sw.js')
  const { pushManager } = await navigator.serviceWorker.ready
  await (await pushManager.getSubscription())?.unsubscribe() // it may belong to an older key
  const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey })
    .catch(() => { throw new Error('This browser could not turn on notifications') })
  try { await save(sub) } catch (e) { await sub.unsubscribe(); throw e }
}

/** Never fails, so it cannot stop someone logging out. */
export async function turnOffPush() {
  const sub = await current().catch(() => null)
  if (sub) await Promise.allSettled([call('remove_push_subscription', { url: sub.endpoint }), sub.unsubscribe()])
}

/** A device notifies whoever is logged in on it now, not whoever turned notifications on. */
export async function syncPush() {
  const sub = await current()
  if (sub) await save(sub)
}

export async function logOut(scope: 'local' | 'global') {
  drafts.clear()
  await turnOffPush()
  await supabase.auth.signOut({ scope })
}
