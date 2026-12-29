import { useEffect, useState } from 'react'
import { APP_NAME } from '../config'
import { call, supabase, uploadImage, type Account } from '../lib/api'
import { pushState, turnOffPush, turnOnPush, type PushState } from '../lib/push'
import AccountSettings from './AccountSettings'
import { Avatar, Modal, useUi } from './ui'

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
  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="font-semibold">Notifications on this device</h3>
      <p className="mb-3 text-muted">
        {state === 'install' ? 'On iPhone and iPad, tap Share, then Add to Home Screen. Open Adda from there to turn on notifications.'
          : state === 'unsupported' ? 'This browser does not support notifications.'
          : state === 'blocked' ? 'You blocked notifications for this site. Allow them in your browser settings, then open this page again.'
          : 'Shows who wrote to you, never the message itself.'}
      </p>
      {(state === 'on' || state === 'off') && <button type="button" className="btn-soft w-full" disabled={busy} onClick={toggle}>{state === 'on' ? 'Turn off notifications' : 'Turn on notifications'}</button>}
    </section>
  )
}

export default function Profile({ me, onClose, onSaved }: { me: Account; onClose: () => void; onSaved: () => Promise<void> }) {
  const { run } = useUi()
  const [name, setName] = useState(me.display_name)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const ok = await run(async () => {
      const path = file ? await uploadImage('avatars', me.id, file) : me.avatar_path
      await call('update_profile', { new_name: name, new_avatar: path })
      if (file && me.avatar_path) void supabase.storage.from('avatars').remove([me.avatar_path])
      await onSaved()
    }, 'Profile saved')
    setBusy(false)
    if (ok) onClose()
  }
  return (
    <Modal title="Your profile" onClose={onClose}>
      <form className="space-y-4" onSubmit={save}>
        <div className="flex items-center gap-4">
          {preview ? <img src={preview} alt="" className="size-18 rounded-full object-cover" /> : <Avatar name={me.display_name} path={me.avatar_path} size={72} />}
          <label className="btn-soft">Change photo
            <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        </div>
        <label className="block"><span className="mb-1 block font-semibold">Name</span>
          <input className="field" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <p className="text-muted">Username: @{me.username}</p>
        <button className="btn-main w-full" disabled={busy || me.status !== 'active'}>Save</button>
      </form>
      <Notifications />
      <AccountSettings me={me} />
      <p className="mt-5 text-center text-sm text-muted">{APP_NAME} {__RELEASE__.version}</p>
    </Modal>
  )
}
