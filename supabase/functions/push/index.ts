// Notifies people about a new message. Shows who wrote and where, never the text.
// The URL is public, so the request is only a hint: claim_push decides who is notified, once per message.
import { sendNotification } from 'npm:web-push@4.0.0'

const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
const projectUrl = Deno.env.get('SUPABASE_URL')!
const secretKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default

interface Target { conversation_id: string; sender: string; group_name: string | null; endpoint: string; p256dh: string; auth: string }

const rpc = (fn: string, args: Record<string, unknown>) => fetch(`${projectUrl}/rest/v1/rpc/${fn}`, {
  method: 'POST',
  headers: { apikey: secretKey, 'Content-Type': 'application/json' },
  body: JSON.stringify(args),
})

Deno.serve(async (req) => {
  if (!publicKey || !privateKey) {
    console.error('Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Edge Function secrets')
    return new Response('Notifications are not set up', { status: 500 })
  }
  const { message_id } = await req.json().catch(() => ({}))
  const claim = await rpc('claim_push', { msg: message_id })
  if (!claim.ok) {
    console.error('claim_push failed', claim.status, await claim.text())
    return new Response('Failed', { status: 500 })
  }
  const targets: Target[] = await claim.json()
  const gone: string[] = []
  await Promise.all(targets.map(async (t) => {
    const note = {
      title: t.group_name ?? t.sender,
      body: t.group_name ? `New message from ${t.sender}` : 'New message',
      url: `/chat/${t.conversation_id}`,
    }
    try {
      await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, JSON.stringify(note),
        { TTL: 86400, urgency: 'high', vapidDetails: { subject: projectUrl, publicKey, privateKey } })
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) gone.push(t.endpoint) // turned off or uninstalled
      else console.error('push failed', status, String(e)) // not the whole error: it holds the device's address
    }
  }))
  if (gone.length) await rpc('drop_push_subscriptions', { urls: gone })
  return new Response('OK')
})
