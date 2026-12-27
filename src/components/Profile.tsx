import { useEffect, useState } from 'react'
import { call, supabase, uploadImage, type Account } from '../lib/api'
import { Avatar, Modal, useUi } from './ui'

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
    </Modal>
  )
}
