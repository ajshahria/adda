import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, KeyRound, LogOut, Trash2 } from 'lucide-react'
import { call, supabase, type Account } from '../lib/api'
import { errorText } from '../lib/format'
import { logOut } from '../lib/push'
import { useUi } from './ui'

function Password({ label, name, isNew }: { label: string; name: string; isNew?: boolean }) {
  return (
    <label className="block"><span className="mb-1 block font-semibold">{label}</span>
      <input className="field" type="password" name={name} required minLength={isNew ? 8 : undefined} autoComplete={isNew ? 'new-password' : 'current-password'} />
      {isNew && <span className="mt-1 block text-sm text-muted">At least 8 characters</span>}
    </label>
  )
}

const row = 'flex w-full cursor-pointer list-none items-center gap-4 px-4 py-3.5 text-left hover:bg-ground [&::-webkit-details-marker]:hidden'

export default function AccountSettings({ me }: { me: Account }) {
  const { run } = useUi()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const [note, setNote] = useState<{ about: 'password' | 'delete'; text: string; bad: boolean } | null>(null)

  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>
    setBusy(true); setNote(null)
    try {
      // Supabase checks current_password only if the project requires it, so check it here too.
      const { data } = await supabase.auth.getSession()
      const { error: wrong } = await supabase.auth.signInWithPassword({ email: data.session!.user.email!, password: f.current })
      if (wrong) throw new Error(wrong.code === 'invalid_credentials' ? 'Your current password is not right' : wrong.message)
      const { error } = await supabase.auth.updateUser({ password: f.next, current_password: f.current })
      if (error) throw error
      form.reset()
      setNote({ about: 'password', text: 'Password changed', bad: false })
    } catch (e) { setNote({ about: 'password', text: errorText(e), bad: true }) } finally { setBusy(false) }
  }

  const leave = async () => { await logOut('local'); navigate('/') } // whoever logs in next starts at the chats

  async function deleteAccount(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setNote(null)
    try {
      await call('delete_my_account', { typed_username: typed })
      if (me.avatar_path) void supabase.storage.from('avatars').remove([me.avatar_path])
      await run(leave, 'Your account was deleted')
    } catch (e) { setNote({ about: 'delete', text: errorText(e), bad: true }); setBusy(false) }
  }

  const message = (about: 'password' | 'delete') => note?.about === about &&
    <p role={note.bad ? 'alert' : 'status'} className={`font-semibold ${note.bad ? 'text-danger' : 'text-accent'}`}>{note.text}</p>

  return (
    <section className="card divide-y divide-line">
      <details className="group">
        <summary className={row}><KeyRound size={20} className="text-muted" /><span className="flex-1">Change password</span><ChevronRight size={18} className="text-muted group-open:rotate-90" /></summary>
        <form className="space-y-4 px-4 pb-4" onSubmit={changePassword}>
          <Password label="Current password" name="current" />
          <Password label="New password" name="next" isNew />
          {message('password')}
          <button className="btn-soft w-full" disabled={busy}>Change password</button>
        </form>
      </details>
      <button className={row} onClick={leave}><LogOut size={20} className="text-muted" />Log out</button>
      {!me.is_admin && (
        <details>
          <summary className={`${row} text-danger`}><Trash2 size={20} />Delete my account</summary>
          <form className="space-y-4 px-4 pb-4" onSubmit={deleteAccount}>
            <p className="text-muted">This cannot be undone. Your friends keep the messages you sent, shown as from “Deleted user”.</p>
            <label className="block"><span className="mb-1 block font-semibold">Type your username, {me.username}, to confirm</span>
              <input className="field" required autoCapitalize="none" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
            {message('delete')}
            <button className="btn-danger w-full" disabled={busy || typed.trim().toLowerCase() !== me.username}>Delete my account for good</button>
          </form>
        </details>
      )}
    </section>
  )
}
