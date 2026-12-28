// Sends "Welcome to Adda, <name>!" when someone confirms their account.
// The URL is public, so the request is only a hint: claim_welcome decides who gets an email, once per account.
import nodemailer from 'npm:nodemailer@11.4.1'

const user = Deno.env.get('GMAIL_USER')
const pass = Deno.env.get('GMAIL_APP_PASSWORD')
const secretKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default
// Supabase blocks ports 25 and 587
const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

Deno.serve(async (req) => {
  if (!user || !pass) {
    console.error('Set GMAIL_USER and GMAIL_APP_PASSWORD in Edge Function secrets')
    return new Response('Email is not set up', { status: 500 })
  }
  const { user_id } = await req.json().catch(() => ({}))
  const claim = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/claim_welcome`, {
    method: 'POST',
    headers: { apikey: secretKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ person: user_id }),
  })
  if (!claim.ok) {
    console.error('claim_welcome failed', claim.status, await claim.text())
    return new Response('Failed', { status: 500 })
  }
  const [person] = await claim.json()
  if (person) {
    const name = person.display_name
    await mail.sendMail({
      from: { name: 'Adda', address: user },
      to: { name, address: person.email },
      subject: `Welcome to Adda, ${name}!`,
      text: `Welcome, ${name}!\n\nYour account is ready. Friends can find you by your username: @${person.username}\n\nAdd a friend, and once they accept you can start talking.\n\nAdda`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;color:#13231e">
  <p style="background:#0c6b52;color:#fff;font-size:24px;font-weight:bold;padding:20px 24px;border-radius:12px;margin:0 0 24px">Adda</p>
  <h1 style="font-size:24px">Welcome, ${escapeHtml(name)}!</h1>
  <p>Your account is ready. Friends can find you by your username: <b>@${person.username}</b></p>
  <p>Add a friend, and once they accept you can start talking.</p>
</div>`,
    })
  }
  return new Response('OK')
})
