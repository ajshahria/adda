import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { call, linkError, supabase } from '../lib/api'
import { errorText } from '../lib/format'
import { APP_NAME } from '../config'
import InstallCard from '../components/InstallCard'
import { markVersionTold } from '../components/UpdateCard'

type Mode = 'login' | 'signup' | 'forgot'

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-full md:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between gap-6 bg-[#0c6b52] p-6 text-white md:p-12">
        <p className="flex items-center gap-3 font-display text-3xl font-bold">
          <img src="/icon.svg" alt="" className="size-10 rounded-xl bg-white p-1" />{APP_NAME}
        </p>
        <div aria-hidden className="hidden max-w-sm flex-col gap-3 text-lg md:flex">
          <p className="self-start rounded-2xl rounded-bl-sm bg-white px-4 py-2 text-[#13231e]">Cha khabi? ☕</p>
          <p className="self-end rounded-2xl rounded-br-sm bg-[#f5b72e] px-4 py-2 text-[#13231e]">Always. Add the others!</p>
        </div>
        <p className="max-w-sm md:text-xl">Add your friends, then talk one to one or in groups.</p>
      </section>
      <section className="grid place-items-center p-6 max-md:items-start">
        <div className="w-full max-w-sm"><h1 className="mb-5 font-display text-3xl font-bold">{title}</h1>{children}</div>
      </section>
    </main>
  )
}

function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block"><span className="mb-1 block font-semibold">{label}</span>
      <input className="field" required {...input} />
      {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  )
}

/** Shown after sign-up (`sent`), and when someone logs in before confirming. */
function ConfirmEmail({ email, sent, onBack }: { email: string; sent: boolean; onBack: () => void }) {
  const [wait, setWait] = useState(sent ? 60 : 0) // Supabase allows one email a minute
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  useEffect(() => {
    if (!wait) return
    const t = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  async function resend() {
    setWait(60); setError(''); setInfo('')
    const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: location.origin } })
    if (error) setError(error.message); else setInfo('Sent. The newest link is the one that works.')
  }
  return (
    <Shell title={sent ? 'Check your email' : 'Confirm your email'}>
      <div role="status" className="space-y-3">
        <p>{sent ? 'We sent a confirmation link to' : 'Before you can log in, open the confirmation link we sent to'} <b className="break-words">{email}</b>.</p>
        <p>Open it on any device to confirm your sign-up and log in. If you can't find it, check your spam folder.</p>
        {info && <p className="rounded-lg border border-brand p-3">{info}</p>}
      </div>
      {error && <p role="alert" className="mt-3 font-semibold text-danger">{error}</p>}
      <button className="btn-soft mt-5 w-full" disabled={wait > 0} onClick={resend}>{wait ? `Resend email in ${wait}s` : 'Resend email'}</button>
      <button className="mt-6 font-semibold text-brand" onClick={onBack}>Back to log in</button>
    </Shell>
  )
}

export default function Auth() {
  useEffect(markVersionTold, [])
  const [mode, setMode] = useState<Mode>('login')
  const [error, setError] = useState(linkError ? 'This link has expired or was already used. Try logging in, or ask for a new link.' : '')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<{ email: string; sent: boolean } | null>(null)
  const go = (m: Mode) => { setMode(m); setError(''); setInfo('') }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    setBusy(true); setError(''); setInfo('')
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: f.email, password: f.password })
        if (error?.code === 'email_not_confirmed') setConfirming({ email: f.email, sent: false })
        else if (error) throw error
      } else if (mode === 'signup') {
        const username = f.username.toLowerCase()
        if (!(await call<boolean>('username_available', { name: username }))) throw new Error('That username is taken')
        const { data, error } = await supabase.auth.signUp({
          email: f.email, password: f.password,
          options: { data: { username, display_name: f.display_name }, emailRedirectTo: location.origin },
        })
        if (error) throw error
        if (!data.session) setConfirming({ email: f.email, sent: true })
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(f.email, { redirectTo: location.origin })
        if (error) throw error
        setInfo(`If ${f.email} has an account, a reset link is on its way.`)
      }
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  if (confirming) return <ConfirmEmail {...confirming} onBack={() => { setConfirming(null); go('login') }} />

  return (
    <Shell title={{ login: 'Log in', signup: 'Create account', forgot: 'Reset password' }[mode]}>
      <form onSubmit={submit} className="space-y-4">
        {mode === 'signup' && <>
          <Field label="Your name" name="display_name" maxLength={40} autoComplete="name" />
          <Field label="Username" name="username" pattern="[A-Za-z0-9_]{3,20}" autoCapitalize="none" autoComplete="off"
            title="3 to 20 letters, numbers or _" hint="Friends find you by this. 3 to 20 letters, numbers or _" />
        </>}
        <Field label="Email" name="email" type="email" autoComplete="email" />
        {mode !== 'forgot' && <Field label="Password" name="password" type="password" minLength={mode === 'signup' ? 8 : undefined}
          hint={mode === 'signup' ? 'At least 8 characters' : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />}
        {error && <p role="alert" className="font-semibold text-danger">{error}</p>}
        {info && <p role="status" className="rounded-lg border border-brand p-3">{info}</p>}
        <button className="btn-main w-full" disabled={busy}>
          {{ login: 'Log in', signup: 'Create account', forgot: 'Send reset link' }[mode]}
        </button>
        {mode === 'signup' && <p className="text-sm text-muted">Chats are private. If someone reports a message, an admin can read it and the messages around it.</p>}
      </form>
      <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 font-semibold text-brand">
        {mode !== 'login' && <button onClick={() => go('login')}>Log in instead</button>}
        {mode !== 'signup' && <button onClick={() => go('signup')}>Create account</button>}
        {mode === 'login' && <button onClick={() => go('forgot')}>Forgot password?</button>}
      </div>
      <InstallCard className="mt-8 rounded-xl border bg-panel" />
    </Shell>
  )
}

export function NewPassword({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState('')
  return (
    <Shell title="Choose a new password">
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        const password = String(new FormData(e.currentTarget).get('password'))
        const { error } = await supabase.auth.updateUser({ password })
        if (error) setError(error.message); else onDone()
      }}>
        <Field label="New password" name="password" type="password" minLength={8} autoComplete="new-password" hint="At least 8 characters" />
        {error && <p role="alert" className="font-semibold text-danger">{error}</p>}
        <button className="btn-main w-full">Save password</button>
      </form>
    </Shell>
  )
}
