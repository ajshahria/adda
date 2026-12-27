import { useState } from 'react'
import { call, type Conversation, type Member, type Person } from '../lib/api'
import { Avatar, Modal, useUi } from './ui'

function PickFriends({ friends, picked, onPick }: { friends: Person[]; picked: string[]; onPick: (ids: string[]) => void }) {
  if (!friends.length) return <p className="text-muted">No friends to add right now.</p>
  return (
    <ul className="max-h-60 overflow-y-auto rounded-lg border border-line">{friends.map((f) => (
      <li key={f.id}>
        <label className="flex items-center gap-3 px-3 py-2 hover:bg-ground">
          <Avatar name={f.display_name} path={f.avatar_path} size={32} /><span className="flex-1 truncate">{f.display_name}</span>
          <input type="checkbox" className="size-5 accent-brand" checked={picked.includes(f.id)}
            onChange={(e) => onPick(e.target.checked ? [...picked, f.id] : picked.filter((x) => x !== f.id))} />
        </label>
      </li>
    ))}</ul>
  )
}

export function NewGroup({ friends, onClose, onCreated }: { friends: Person[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { run } = useUi()
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  return (
    <Modal title="New group" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => onCreated(await call<string>('create_group', { group_name: name, people: picked })))
      }}>
        <label className="block"><span className="mb-1 block font-semibold">Group name</span>
          <input className="field" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div><p className="mb-1 font-semibold">Add friends</p><PickFriends friends={friends} picked={picked} onPick={setPicked} /></div>
        <button className="btn-main w-full">Create group</button>
      </form>
    </Modal>
  )
}

export function GroupInfo({ chat, members, friends, meId, onClose }: { chat: Conversation; members: Member[]; friends: Person[]; meId: string; onClose: () => void }) {
  const { run, confirm } = useUi()
  const [name, setName] = useState(chat.title)
  const [picked, setPicked] = useState<string[]>([])
  const owner = chat.is_owner && chat.can_send
  const outside = friends.filter((f) => !members.some((m) => m.id === f.id))
  return (
    <Modal title={chat.title} onClose={onClose}>
      <div className="space-y-5">
        {owner && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => call('rename_group', { conv: chat.id, new_name: name }), 'Group renamed') }}>
            <input className="field" aria-label="Group name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn-soft" disabled={name.trim() === chat.title}>Rename</button>
          </form>
        )}
        <section>
          <h3 className="mb-1 font-semibold">{members.length} {members.length === 1 ? 'member' : 'members'}</h3>
          <ul>{members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2">
              <Avatar name={m.display_name} path={m.avatar_path} size={36} />
              <span className="min-w-0 flex-1"><span className="block truncate">{m.display_name}{m.id === meId && ' (you)'}</span>
                <span className="block truncate text-sm text-muted">@{m.username}{m.is_owner && ', owner'}</span></span>
              {owner && m.id !== meId && <button className="btn-soft" onClick={async () => {
                if (await confirm(`Remove ${m.display_name}?`, 'They will lose access to this group and its messages.', 'Remove')) void run(() => call('remove_group_member', { conv: chat.id, person: m.id }))
              }}>Remove</button>}
            </li>
          ))}</ul>
        </section>
        {owner && outside.length > 0 && (
          <section className="space-y-2">
            <h3 className="font-semibold">Add friends</h3>
            <PickFriends friends={outside} picked={picked} onPick={setPicked} />
            <button className="btn-main" disabled={!picked.length} onClick={() => run(async () => {
              await call('add_group_members', { conv: chat.id, people: picked }); setPicked([])
            }, 'Added to the group')}>Add {picked.length || ''}</button>
          </section>
        )}
        <button className="btn-danger w-full" onClick={async () => {
          if (await confirm('Leave this group?', chat.is_owner ? 'The longest-standing member becomes the new owner.' : 'You will lose access to its messages.', 'Leave')) void run(() => call('remove_group_member', { conv: chat.id, person: meId }))
        }}>Leave group</button>
      </div>
    </Modal>
  )
}
