import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AtSign, Bell, Camera, ChevronRight, Copy, Info, Mail, Pencil, Sparkles, UserPlus, UserRound } from 'lucide-react'
import { APP_NAME } from '../config'
import { call, supabase, uploadImage, type Account } from '../lib/api'
import { pushState, turnOffPush, turnOnPush, type PushState } from '../lib/push'
import { release, WHATS_NEW } from '../lib/version'
import AccountSettings from '../components/AccountSettings'
import { Avatar, Page, useUi } from '../components/ui'

function Row({ icon: Icon, label, children, action }: { icon: typeof Bell; label: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <Icon size={20} className="shrink-0 text-muted" />
      <div className="min-w-0 flex-1"><p className="text-sm text-muted">{label}</p><div className="break-words">{children}</div></div>
      {action}
    </div>
  )
}

/** A line of the profile that turns into a text box when you edit it. */
function EditRow({ icon, label, value, empty, max, required, disabled, onSave }: {
  icon: typeof Bell; label: string; value: string; empty?: string; max: number; required?: boolean; disabled: boolean; onSave: (v: string) => Promise<boolean>
}) {
  const [text, setText] = useState<string | null>(null) // null = not editing
  const [busy, setBusy] = useState(false)
  if (text === null) {
    return <Row icon={icon} label={label} action={<button className="icon-btn" aria-label={`Edit ${label.toLowerCase()}`} title="Edit" disabled={disabled} onClick={() => setText(value)}><Pencil size={18} /></button>}>
      {value || <span className="text-muted">{empty}</span>}
    </Row>
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    if (await onSave(text!)) setText(null)
    setBusy(false)
  }
  return (
    <form className="space-y-2 px-4 py-3" onSubmit={submit}>
      <label className="block"><span className="mb-1 flex justify-between text-sm text-muted">{label}<span aria-hidden>{text.length}/{max}</span></span>
        <input autoFocus className="field" required={required} maxLength={max} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-soft" onClick={() => setText(null)}>Cancel</button>
        <button className="btn-main" disabled={busy}>Save</button>
      </div>
    </form>
  )
}

function Notifications() {
  const { run } = useUi()
  const [state, setState] = useState<PushState>()
  const [busy, setBusy] = useState(false)
  useEffect(() => { void pushState().then(setState) }, [])

  async function toggle() {
    setBusy(true)
    await run(state === 'on' ? turnOffPush : turnOnPush, state === 'on' ? 'Notifications are off' : 'Notifications are on')
    setState(await pushState())
    setBusy(false)
  }
  if (!state || state === 'not set up') return null
  const on = state === 'on'
  return (
    <section className="card">
      <Row icon={Bell} label="Notifications on this device" action={(on || state === 'off') && (
        <button role="switch" aria-checked={on} aria-label="Notifications on this device" disabled={busy} onClick={toggle}
          className={`h-7 w-12 shrink-0 rounded-full p-1 transition-colors disabled:opacity-50 ${on ? 'bg-brand' : 'bg-muted/50'}`}>
          <span className={`block size-5 rounded-full bg-white transition-transform ${on ? 'translate-x-5' : ''}`} />
        </button>
      )}>
        {state === 'install' ? 'On iPhone and iPad, tap Share, then Add to Home Screen. Open Adda from there to turn on notifications.'
          : state === 'unsupported' ? 'This browser does not support notifications.'
          : state === 'blocked' ? 'You blocked notifications for this site. Allow them in your browser settings, then open this page again.'
          : 'New messages and updates. Shows who wrote, never the message itself.'}
      </Row>
    </section>
  )
}

export default function Profile({ me, onSaved }: { me: Account; onSaved: () => Promise<void> }) {
  const { run, confirm } = useUi()
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? '')) }, [])
  const locked = me.status !== 'active'

  const save = (change: { name?: string; about?: string; photo?: string | null }, done: string) => run(async () => {
    await call('update_profile', { new_name: change.name ?? me.display_name, new_about: change.about ?? me.about, new_avatar: change.photo === undefined ? me.avatar_path : change.photo })
    if (change.photo !== undefined && me.avatar_path) void supabase.storage.from('avatars').remove([me.avatar_path])
    await onSaved()
  }, done)

  async function changePhoto(file?: File) {
    if (!file) return
    setBusy(true)
    let photo = ''
    if (await run(async () => { photo = await uploadImage('avatars', me.id, file) })) await save({ photo }, 'Photo saved')
    setBusy(false)
  }
  async function removePhoto() {
    if (await confirm('Remove your photo?', 'Friends will see the first letter of your name instead.', 'Remove')) await save({ photo: null }, 'Photo removed')
  }
  const copy = (text: string, done: string) => run(() => navigator.clipboard.writeText(text), done)
  async function invite() {
    const text = `Add me on ${APP_NAME}. My username is @${me.username}`
    if (!navigator.share) return copy(`${text}\n${location.origin}`, 'Invitation copied. Paste it to a friend')
    await navigator.share({ text, url: location.origin }).catch(() => {}) // closed without sharing
  }

  return (
    <Page title="Profile">
      <section className="flex flex-col items-center pt-2 text-center">
        <label className={`relative rounded-full focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-accent ${busy ? 'animate-pulse' : ''}`}>
          <Avatar name={me.display_name} path={me.avatar_path} size={128} />
          {!locked && <span className="absolute right-0 bottom-0 grid size-10 place-items-center rounded-full border-4 border-ground bg-brand text-onbrand"><Camera size={18} /></span>}
          <span className="sr-only">Change photo</span>
          <input type="file" className="sr-only" disabled={busy || locked} accept="image/jpeg,image/png,image/webp" onChange={(e) => { void changePhoto(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        <h2 className="mt-4 max-w-full font-display text-3xl leading-tight font-bold break-words">{me.display_name}</h2>
        <p className="text-muted">@{me.username}</p>
        {me.avatar_path && !locked && <button className="mt-1 text-sm font-semibold text-muted underline" onClick={removePhoto}>Remove photo</button>}
      </section>
      {locked && <p className="rounded-xl bg-sun/20 px-4 py-3">Your account is restricted, so you cannot change your profile.</p>}

      <section className="card divide-y divide-line">
        <EditRow icon={UserRound} label="Name" value={me.display_name} max={40} required disabled={locked} onSave={(name) => save({ name }, 'Name saved')} />
        <EditRow icon={Info} label="About" value={me.about} empty="Say something about yourself" max={139} disabled={locked} onSave={(about) => save({ about }, 'About saved')} />
        <Row icon={AtSign} label="Username" action={<button className="icon-btn" aria-label="Copy username" title="Copy" onClick={() => copy(me.username, 'Username copied')}><Copy size={18} /></button>}>{me.username}</Row>
        <Row icon={Mail} label="Email, only you can see it">{email || '\u00a0'}</Row>
      </section>

      <button className="card flex w-full items-center gap-4 px-4 py-3.5 text-left hover:bg-ground" onClick={invite}>
        <UserPlus size={20} className="shrink-0 text-accent" /><span className="flex-1 font-semibold text-accent">Invite a friend</span>
      </button>

      <Notifications />
      <Link to={WHATS_NEW} className="card flex items-center gap-4 px-4 py-3.5 hover:bg-ground">
        <Sparkles size={20} className="shrink-0 text-muted" /><span className="flex-1">What's new</span>
        <span className="text-muted">{APP_NAME} {release.version}</span><ChevronRight size={18} className="text-muted" />
      </Link>
      <AccountSettings me={me} />
    </Page>
  )
}
