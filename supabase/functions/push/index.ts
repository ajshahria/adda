// Notifies people about a new message, or about a new version of the app. For messages: who wrote and where, never the text.
// The URL is public, so the request is only a hint: the claim_ functions decide who is notified, once per message or version.
import { sendNotification } from 'npm:web-push@4.0.0'

const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
const projectUrl = Deno.env.get('SUPABASE_URL')!
const appUrl = Deno.env.get('APP_URL') ?? 'https://adda-roan-sigma.vercel.app'
const secretKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default

interface Device { endpoint: string; p256dh: string; auth: string }
interface Target extends Device { conversation_id: string; sender: string; group_name: string | null }
interface Note { title: string; body: string; url: string }

const rpc = (fn: string, args: Record<string, unknown>) => fetch(`${projectUrl}/rest/v1/rpc/${fn}`, {
  method: 'POST',
  headers: { apikey: secretKey, 'Content-Type': 'application/json' },
  body: JSON.stringify(args),
})

async function claim<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
  const res = await rpc(fn, args)
  if (!res.ok) throw new Error(`${fn} failed: ${res.status} ${await res.text()}`)
  return res.json()
}

async function newMessage(msg: unknown): Promise<[Device, Note][]> {
  return (await claim<Target>('claim_push', { msg })).map((t) => [t, {
    title: t.group_name ?? t.sender,
    body: t.group_name ? `New message from ${t.sender}` : 'New message',
    url: `/chat/${t.conversation_id}`,
  }])
}

/** Reads the version from the live app, so a caller cannot make one up. */
async function newVersion(): Promise<[Device, Note][]> {
  const { version, whatsNew } = await (await fetch(`${appUrl}/version.json`)).json()
  return (await claim<Device>('claim_release', { ver: version })).map((d) => [d, { title: `Adda ${version} is here`, body: whatsNew, url: '/whats-new' }])
}

Deno.serve(async (req) => {
  if (!publicKey || !privateKey) {
    console.error('Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Edge Function secrets')
    return new Response('Notifications are not set up', { status: 500 })
  }
  const { message_id, release } = await req.json().catch(() => ({}))
  let notes: [Device, Note][]
  try {
    notes = release ? await newVersion() : await newMessage(message_id)
  } catch (e) {
    console.error(String(e))
    return new Response('Failed', { status: 500 })
  }
  const gone: string[] = []
  await Promise.all(notes.map(async ([d, note]) => {
    try {
      await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(note),
        { TTL: release ? 604800 : 86400, urgency: release ? 'normal' : 'high', vapidDetails: { subject: projectUrl, publicKey, privateKey } })
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) gone.push(d.endpoint) // turned off or uninstalled
      else console.error('push failed', status, String(e)) // not the whole error: it holds the device's address
    }
  }))
  if (gone.length) await rpc('drop_push_subscriptions', { urls: gone })
  return new Response(release ? `Told ${notes.length} devices` : 'OK')
})
