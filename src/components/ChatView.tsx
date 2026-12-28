import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Flag, ImagePlus, Info, Pencil, Search, SendHorizontal, Trash2, X } from 'lucide-react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { call, chatImageUrl, supabase, uploadImage, type Account, type Conversation, type Member, type Message, type Person } from '../lib/api'
import { useSignals } from '../lib/live'
import { dateTime, dayLabel, time } from '../lib/format'
import { Avatar, Modal, useUi } from './ui'
import { GroupInfo } from './Groups'

const PAGE = 50
const drafts = new Map<string, string>() // unsent text, so switching chats does not lose it

export function ChatImage({ path }: { path: string }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    chatImageUrl(path).then((u) => live && setUrl(u), () => live && setFailed(true))
    return () => { live = false }
  }, [path])
  if (failed) return <span className="italic">Photo unavailable</span>
  return url
    ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Photo in chat" className="h-56 max-w-full rounded-lg object-cover" /></a>
    : <span className="block h-56 w-48 rounded-lg bg-black/10" />
}

interface Props { chat: Conversation; me: Account; friends: Person[]; onRead: () => void }

export default function ChatView({ chat, me, friends, onRead }: Props) {
  const { run, confirm } = useUi()
  const [messages, setMessages] = useState<Message[]>()
  const [members, setMembers] = useState<Member[]>([])
  const [more, setMore] = useState(false)
  const draftKey = `${me.id}/${chat.id}`
  const [text, setText] = useState(drafts.get(draftKey) ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [reporting, setReporting] = useState<Message | null>(null)
  const [info, setInfo] = useState(false)
  const [typing, setTyping] = useState<Record<string, string>>({})
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Message[] | null>(null)
  const [busy, setBusy] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const atBottom = useRef(true)
  const keepFrom = useRef<number | null>(null)
  const channel = useRef<RealtimeChannel | null>(null)
  const lastTyped = useRef(0)

  const refresh = useCallback(() => run(async () => {
    const page = await call<Message[]>('get_messages', { conv: chat.id })
    setMessages((old) => {
      const latest = page.toReversed()
      if (!old?.length || !latest.length) return latest
      if (latest[0].id > old[old.length - 1].id) return latest // missed over a page: "Load older" gets the rest
      return [...old.filter((m) => m.id < latest[0].id), ...latest]
    })
    setMore((m) => m || page.length === PAGE)
    if (document.visibilityState === 'visible') { await call('mark_read', { conv: chat.id }); onRead() }
  }), [chat.id, onRead, run])
  const loadMembers = useCallback(() => run(async () => setMembers(await call<Member[]>('conversation_members', { conv: chat.id }))), [chat.id, run])

  useEffect(() => { void refresh(); void loadMembers() }, [refresh, loadMembers])
  useSignals((s) => {
    if (s.kind === 'all') { void refresh(); void loadMembers() }
    if (s.conversation_id !== chat.id) return
    if (s.kind === 'message') { setTyping({}); void refresh() }
    if (s.kind === 'read' || s.kind === 'conversation') void loadMembers()
  })

  // Typing indicator, visible to members only
  useEffect(() => {
    const timers: Record<string, ReturnType<typeof setTimeout>> = {}
    const c = supabase.channel(`chat:${chat.id}`, { config: { private: true } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const { id, name } = payload as { id: string; name: string }
        setTyping((t) => ({ ...t, [id]: name }))
        clearTimeout(timers[id])
        timers[id] = setTimeout(() => setTyping(({ [id]: _gone, ...rest }) => rest), 3500)
      }).subscribe()
    channel.current = c
    return () => { Object.values(timers).forEach(clearTimeout); channel.current = null; void supabase.removeChannel(c) }
  }, [chat.id])

  // Stay at the newest message, or hold position when older ones load above
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (keepFrom.current !== null) { el.scrollTop = el.scrollHeight - keepFrom.current; keepFrom.current = null }
    else if (atBottom.current) el.scrollTop = el.scrollHeight
  }, [messages, typing, results])

  // Grow the message box with its text
  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [text])

  useEffect(() => {
    const q = query.trim()
    if (!finding || q.length < 2) { setResults(null); return }
    let live = true
    const t = setTimeout(() => run(async () => {
      const r = await call<Message[]>('get_messages', { conv: chat.id, search: q })
      if (live) setResults(r)
    }), 250)
    return () => { live = false; clearTimeout(t) }
  }, [query, finding, chat.id, run])

  const older = () => run(async () => {
    const page = await call<Message[]>('get_messages', { conv: chat.id, before_id: messages![0].id })
    const el = scroller.current!
    keepFrom.current = el.scrollHeight - el.scrollTop
    setMessages((old) => [...page.toReversed(), ...old!])
    setMore(page.length === PAGE)
  })

  async function send(e?: React.FormEvent) {
    e?.preventDefault()
    const body = text.trim()
    if (busy || (!body && !file)) return
    setBusy(true)
    const ok = await run(async () => {
      if (editing) await call('edit_message', { msg: editing.id, new_body: body })
      else {
        const image = file ? await uploadImage('chat-images', `${chat.id}/${me.id}`, file) : null
        await call('send_message', { conv: chat.id, body, image })
        atBottom.current = true
      }
    })
    setBusy(false)
    if (!ok) return
    if (!editing) drafts.delete(draftKey)
    setText(drafts.get(draftKey) ?? ''); setFile(null); setEditing(null)
    input.current?.focus()
    void refresh()
  }

  function type(value: string) {
    setText(value)
    if (!editing) drafts.set(draftKey, value)
    if (editing || Date.now() - lastTyped.current < 2000) return
    lastTyped.current = Date.now()
    void channel.current?.send({ type: 'broadcast', event: 'typing', payload: { id: me.id, name: me.display_name } })
  }

  async function remove(m: Message) {
    if (!(await confirm('Delete this message?', 'It will be removed for everyone in the chat.', 'Delete'))) return
    await run(async () => {
      await call('delete_message', { msg: m.id })
      if (m.image_path) void supabase.storage.from('chat-images').remove([m.image_path])
    })
    void refresh()
  }

  const others = members.filter((m) => m.id !== me.id)
  const lastMine = messages?.findLast((m) => m.sender_id === me.id && !m.deleted)
  const seenBy = lastMine ? others.filter((m) => m.last_read_at >= lastMine.created_at).length : 0
  const typingNames = Object.entries(typing).filter(([id]) => id !== me.id).map(([, n]) => n)
  const shown = results ? results.toReversed() : messages

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={`Chat: ${chat.title}`}>
      <header className="flex items-center gap-3 border-b border-line bg-panel px-3 py-2">
        <Link to="/" className="icon-btn md:hidden" aria-label="Back to chats"><ArrowLeft size={22} /></Link>
        <Avatar name={chat.title} path={chat.avatar_path} online={chat.online} size={40} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg leading-tight font-semibold">{chat.title}</h1>
          <p className="truncate text-sm text-muted" aria-live="polite">
            {typingNames.length ? `${typingNames.join(', ')} typing…` : chat.kind === 'group' ? `${members.length} members` : chat.online ? 'Online' : ''}
          </p>
        </div>
        <button className="icon-btn" aria-label="Search this chat" aria-pressed={finding} onClick={() => { setFinding(!finding); setQuery('') }}><Search size={20} /></button>
        {chat.kind === 'group' && <button className="icon-btn" aria-label="Group info" onClick={() => setInfo(true)}><Info size={20} /></button>}
      </header>
      {finding && <div className="border-b border-line bg-panel p-3"><input autoFocus className="field" type="search" aria-label="Search messages" placeholder="Search messages" value={query} onChange={(e) => setQuery(e.target.value)} /></div>}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
        {results?.length === 0 && <p className="text-center text-muted">No messages match “{query.trim()}”.</p>}
        {!results && more && <div className="mb-4 text-center"><button className="btn-soft" onClick={older}>Load older messages</button></div>}
        {shown?.length === 0 && !results && <p className="pt-10 text-center text-muted">No messages yet. Say hello.</p>}
        <ol>{shown?.map((m, i) => {
          const prev = shown[i - 1]
          const mine = m.sender_id === me.id
          const newDay = !prev || dayLabel(prev.created_at) !== dayLabel(m.created_at)
          const startsRun = newDay || prev.sender_id !== m.sender_id
          return (
            <li key={m.id}>
              {newDay && <p className="my-4 text-center text-sm font-semibold text-muted">{dayLabel(m.created_at)}</p>}
              <div className={`group flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''} ${startsRun ? 'mt-3' : 'mt-0.5'}`}>
                {chat.kind === 'group' && !mine && <span className="w-8 self-start">{startsRun && <Avatar name={m.sender_name} path={m.sender_avatar} size={32} />}</span>}
                <div className={`max-w-[min(34rem,78%)] rounded-2xl px-3.5 py-2 ${m.deleted ? 'border border-line text-muted italic' : mine ? 'rounded-br-sm bg-mine text-white' : 'rounded-bl-sm bg-panel'}`}>
                  {chat.kind === 'group' && !mine && startsRun && <p className="text-sm font-semibold text-brand not-italic">{m.sender_name}</p>}
                  {m.image_path && <div className="my-1"><ChatImage path={m.image_path} /></div>}
                  <p className="break-words whitespace-pre-wrap">{m.deleted ? (m.removed_by_admin ? 'Removed by an admin' : 'Message deleted') : m.body}</p>
                  <p className={`text-right text-xs ${mine && !m.deleted ? 'text-white/80' : 'text-muted'}`} title={dateTime(m.created_at)}>{m.edited_at && !m.deleted && 'Edited, '}{time(m.created_at)}</p>
                </div>
                {!m.deleted && (
                  <span className="flex shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-70">
                    {mine ? <>
                      {chat.can_send && m.body && <button className="icon-btn size-8" aria-label="Edit message" onClick={() => { setEditing(m); setFile(null); setText(m.body); input.current?.focus() }}><Pencil size={16} /></button>}
                      <button className="icon-btn size-8" aria-label="Delete message" onClick={() => remove(m)}><Trash2 size={16} /></button>
                    </> : m.sender_id && <button className="icon-btn size-8" aria-label="Report message" onClick={() => setReporting(m)}><Flag size={16} /></button>}
                  </span>
                )}
              </div>
              {!results && m === lastMine && seenBy > 0 && <p className="mt-0.5 text-right text-xs text-muted">{chat.kind === 'group' ? `Seen by ${seenBy}` : 'Seen'}</p>}
            </li>
          )
        })}</ol>
      </div>

      {chat.can_send ? (
        <form onSubmit={send} className="border-t border-line bg-panel p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {(editing || file) && (
            <p className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-ground px-3 py-1">
              <span className="truncate">{editing ? 'Editing message' : `Photo: ${file!.name}`}</span>
              <button type="button" className="icon-btn" aria-label="Cancel" onClick={() => { if (editing) setText(drafts.get(draftKey) ?? ''); setEditing(null); setFile(null) }}><X size={18} /></button>
            </p>
          )}
          <div className="flex items-end gap-2">
            {!editing && <label className="icon-btn mb-0.5 focus-within:outline-2 focus-within:outline-brand"><ImagePlus size={22} /><span className="sr-only">Add a photo</span>
              <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} /></label>}
            <textarea ref={input} rows={1} maxLength={4000} aria-label="Message" placeholder="Write a message" className="field max-h-36 resize-none" value={text}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send() } }} />
            <button className="btn-main size-11 shrink-0 p-0" aria-label={editing ? 'Save edit' : 'Send'} disabled={busy || (!text.trim() && !file)}><SendHorizontal size={20} /></button>
          </div>
        </form>
      ) : (
        <p className="border-t border-line bg-panel p-4 text-center text-muted">
          {me.status === 'restricted' ? 'Your account is restricted, so you cannot send messages.' : chat.other_id ? `You and ${chat.title} are not friends, so you cannot send messages.` : 'This account was deleted.'}
        </p>
      )}

      {info && <GroupInfo chat={chat} members={members} friends={friends} meId={me.id} onClose={() => setInfo(false)} />}
      {reporting && (
        <Modal title="Report message" onClose={() => setReporting(null)}>
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault()
            const why = new FormData(e.currentTarget).get('why')
            if (await run(() => call('report_message', { msg: reporting.id, why }), 'Reported. An admin will review it')) setReporting(null)
          }}>
            <p className="text-muted">An admin will see this message and up to 10 messages before and after it.</p>
            <label className="block"><span className="mb-1 block font-semibold">What is wrong with it?</span><textarea name="why" className="field" rows={3} required maxLength={500} /></label>
            <button className="btn-main w-full">Send report</button>
          </form>
        </Modal>
      )}
    </section>
  )
}
