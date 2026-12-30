import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowLeft, Bell, BellOff, Ellipsis, EllipsisVertical, Flag, ImagePlus, Info, Pencil, Pin, PinOff, Reply, Search, SendHorizontal, Trash2, X } from 'lucide-react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { call, chatImageUrl, supabase, uploadImage, type Account, type Conversation, type Member, type Message, type Person } from '../lib/api'
import { useNewest, useSignals } from '../lib/live'
import { dateTime, dayLabel, time } from '../lib/format'
import { Avatar, Modal, useUi } from './ui'
import { drafts } from '../lib/drafts'
import { GroupInfo } from './Groups'

const PAGE = 50
const EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏'] // the database accepts only these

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

/** Message text with web addresses as links. */
function Linked({ text }: { text: string }) {
  return text.split(/(https?:\/\/\S+)/).map((part, i) => {
    if (i % 2 === 0) return part
    let url = part.replace(/[.,!?;:'"”’।\]}]+$/, '') // punctuation after a link is not part of it
    if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1)
    return <span key={i}><a href={url} target="_blank" rel="noreferrer" className="break-all text-accent underline">{url}</a>{part.slice(url.length)}</span>
  })
}

const count = (members: number) => `${members} ${members === 1 ? 'member' : 'members'}`

/** The top of a chat: who it is with and, before the first message, greetings that send with one tap. */
function ChatStart({ chat, members, onGreet }: { chat: Conversation; members: Member[]; onGreet?: (text: string) => void }) {
  const group = chat.kind === 'group'
  const friend = members.find((m) => m.id === chat.other_id)
  const name = chat.title.split(' ')[0]
  return (
    <div className="px-4 pt-6 pb-4">
      <Avatar name={chat.title} path={chat.avatar_path} online={chat.online} size={80} />
      <p className="mt-3 font-display text-3xl leading-tight font-bold break-words text-white">{chat.title}</p>
      <p className="text-muted">{group ? count(members.length) : friend ? `@${friend.username}` : '\u00a0'}</p>
      {friend?.about && <p className="mt-2 break-words">{friend.about}</p>}
      <p className="mt-2 text-muted">{group ? `Welcome! This is the start of ${chat.title}.` : `This is the start of your chat with ${name}.`}</p>
      {onGreet && (
        <div className="mt-4 flex flex-wrap gap-2">
          {[group ? 'Hi everyone! 👋' : `Hi ${name}! 👋`, 'How are you?', 'Cha khabi? ☕'].map((text) => (
            <button key={text} className="btn-soft min-h-11" onClick={() => onGreet(text)}>{text}</button>
          ))}
        </div>
      )}
    </div>
  )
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
  const [replying, setReplying] = useState<Message | null>(null)
  const [menu, setMenu] = useState<number | null>(null) // message whose actions are open
  const [newFrom, setNewFrom] = useState<number | null>(null) // first message under the "New messages" line
  const [away, setAway] = useState(false) // scrolled up from the newest message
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
  const unread = useRef(Number(chat.unread)) // when the chat was opened
  const newLine = useRef<HTMLParagraphElement>(null)
  const showNewLine = useRef(false)
  const menuBox = useRef<HTMLDivElement>(null)
  const newestPage = useNewest()
  const newest = useRef(0) // id of the newest message loaded

  const refresh = useCallback(() => run(async () => {
    const page = await newestPage(() => call<Message[]>('get_messages', { conv: chat.id }))
    if (!page) return
    if (unread.current) {
      const theirs = page.filter((m) => m.sender_id !== me.id && !m.deleted) // newest first
      setNewFrom((theirs[unread.current - 1] ?? theirs.at(-1))?.id ?? null)
      unread.current = 0
      showNewLine.current = true
    }
    setMessages((old) => {
      const latest = page.toReversed()
      if (!old?.length || !latest.length) return latest
      if (latest[0].id > old[old.length - 1].id) return latest // missed over a page: "Load older" gets the rest
      return [...old.filter((m) => m.id < latest[0].id), ...latest]
    })
    if (page.length && page.at(-1)!.id > newest.current) setMore(page.length === PAGE) // first load, or missed over a page
    newest.current = Math.max(newest.current, page[0]?.id ?? 0)
    if (document.visibilityState === 'visible') { await call('mark_read', { conv: chat.id }); onRead() }
  }), [chat.id, me.id, onRead, run, newestPage])
  const newestMembers = useNewest()
  const loadMembers = useCallback(() => run(async () => {
    const list = await newestMembers(() => call<Member[]>('conversation_members', { conv: chat.id }))
    if (list) setMembers(list)
  }), [chat.id, run, newestMembers])

  useEffect(() => { void refresh(); void loadMembers() }, [refresh, loadMembers])
  useSignals((s) => {
    if (s.kind === 'all') { void refresh(); void loadMembers() }
    if (s.kind === 'friends') void loadMembers() // someone changed their name, photo or About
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
    if (showNewLine.current && newLine.current) {
      showNewLine.current = false
      el.scrollTop += newLine.current.getBoundingClientRect().top - el.getBoundingClientRect().top - 16
      atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    } else if (keepFrom.current !== null) { el.scrollTop = el.scrollHeight - keepFrom.current; keepFrom.current = null }
    else if (atBottom.current) el.scrollTop = el.scrollHeight
  }, [messages, typing, results])

  useLayoutEffect(() => { menuBox.current?.scrollIntoView({ block: 'nearest' }) }, [menu])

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
    setMessages((old) => [...page.toReversed().filter((m) => m.id < old![0].id), ...old!]) // a double tap asks twice
    setMore(page.length === PAGE)
  })

  /** Reloads one message, which may be older than the page `refresh` loads. */
  const reload = (id: number) => run(async () => {
    const [fresh] = await call<Message[]>('get_messages', { conv: chat.id, before_id: id + 1 })
    const swap = (list: Message[]) => list.map((m) => (m.id === fresh?.id ? fresh : m))
    setMessages((old) => old && swap(old))
    setResults((old) => old && swap(old))
  })

  function reply(m: Message) {
    if (editing) setText(drafts.get(draftKey) ?? '')
    setEditing(null); setReplying(m); setMenu(null)
    input.current?.focus()
  }

  async function react(m: Message, icon: string) {
    setMenu(null)
    if (await run(() => call('toggle_reaction', { msg: m.id, icon }))) void reload(m.id)
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault()
    const body = text.trim()
    if (busy || (!body && !file)) return
    setBusy(true)
    const ok = await run(async () => {
      if (editing) await call('edit_message', { msg: editing.id, new_body: body })
      else {
        const image = file ? await uploadImage('chat-images', `${chat.id}/${me.id}`, file) : null
        await call('send_message', { conv: chat.id, body, image, reply: replying?.id ?? null })
        atBottom.current = true
        setNewFrom(null)
      }
    })
    setBusy(false)
    if (!ok) return
    if (!editing) drafts.delete(draftKey)
    setText(drafts.get(draftKey) ?? ''); setFile(null); setEditing(null); setReplying(null)
    input.current?.focus()
    void (editing ? reload(editing.id) : refresh())
  }

  async function greet(body: string) {
    if (busy) return
    setBusy(true)
    if (await run(() => call('send_message', { conv: chat.id, body, image: null, reply: null }))) await refresh()
    setBusy(false)
  }

  function type(value: string) {
    setText(value)
    if (!editing) drafts.set(draftKey, value)
    if (editing || Date.now() - lastTyped.current < 2000) return
    lastTyped.current = Date.now()
    void channel.current?.send({ type: 'broadcast', event: 'typing', payload: { id: me.id, name: me.display_name } })
  }

  async function remove(m: Message) {
    setMenu(null)
    if (!(await confirm('Delete this message?', 'It will be removed for everyone in the chat.', 'Delete'))) return
    await run(async () => {
      await call('delete_message', { msg: m.id })
      if (m.image_path) void supabase.storage.from('chat-images').remove([m.image_path])
    })
    void reload(m.id)
  }

  const friend = members.find((m) => m.id === chat.other_id)
  const others = members.filter((m) => m.id !== me.id)
  const lastMine = messages?.findLast((m) => m.sender_id === me.id && !m.deleted)
  const seenBy = lastMine ? others.filter((m) => m.last_read_at >= lastMine.created_at).length : 0
  const typingNames = Object.entries(typing).filter(([id]) => id !== me.id).map(([, n]) => n)
  const shown = results ? results.toReversed() : messages

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={`Chat: ${chat.title}`}>
      <header className="flex items-center gap-3 border-b border-rail bg-ground px-3 py-2 shadow-sm">
        <Link to="/" className="icon-btn -ml-1.5 size-11 text-ink hover:bg-raised" aria-label="Back to chats" title="Back to chats"><ArrowLeft size={24} /></Link>
        <div className="relative flex min-w-0 flex-1 items-center gap-3">
          <Avatar name={chat.title} path={chat.avatar_path} online={chat.online} size={36} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg leading-tight font-semibold text-white">
              {chat.kind === 'group' || friend ? <button title="See details" className="after:absolute after:inset-0" onClick={() => setInfo(true)}>{chat.title}</button> : chat.title}
            </h1>
            <p className="truncate text-sm text-muted" aria-live="polite">
              {typingNames.length ? `${typingNames.join(', ')} typing…` : chat.kind === 'group' ? count(members.length) : chat.online ? 'Online' : ''}
            </p>
          </div>
        </div>
        <button className="icon-btn" aria-label="Search this chat" aria-pressed={finding} onClick={() => { setFinding(!finding); setQuery('') }}><Search size={20} /></button>
        {chat.kind === 'group' && <button className="icon-btn" aria-label="Group info" onClick={() => setInfo(true)}><Info size={20} /></button>}
        <button className="icon-btn" aria-label="Chat options" popoverTarget="chat-options"><EllipsisVertical size={20} /></button>
        <div id="chat-options" popover="auto" className="fixed inset-auto top-14 right-2 rounded-xl bg-rail p-1 max-md:top-30 text-ink shadow-lg">
          <button className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 hover:bg-ground" popoverTarget="chat-options"
            onClick={() => run(async () => { await call('set_pinned', { conv: chat.id, pin: !chat.pinned }); onRead() }, chat.pinned ? 'Chat unpinned' : 'Chat pinned')}>
            {chat.pinned ? <><PinOff size={18} />Unpin chat</> : <><Pin size={18} />Pin chat</>}</button>
          <button className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 hover:bg-ground" popoverTarget="chat-options"
            onClick={() => run(async () => { await call('set_muted', { conv: chat.id, mute: !chat.muted }); onRead() }, chat.muted ? 'Notifications on for this chat' : 'Chat muted')}>
            {chat.muted ? <><Bell size={18} />Unmute notifications</> : <><BellOff size={18} />Mute notifications</>}</button>
        </div>
      </header>
      {finding && <div className="border-b border-rail p-3"><input autoFocus className="field" type="search" aria-label="Search messages" placeholder="Search messages" value={query} onChange={(e) => setQuery(e.target.value)} /></div>}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto pb-5"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; setAway(!atBottom.current) }}>
        <div className="flex min-h-full flex-col justify-end">
        {results?.length === 0 && <p className="text-center text-muted">No messages match “{query.trim()}”.</p>}
        {!results && more && <div className="my-4 text-center"><button className="btn-soft" onClick={older}>Load older messages</button></div>}
        {messages && !more && !results && <ChatStart chat={chat} members={members} onGreet={messages.length === 0 && chat.can_send ? greet : undefined} />}
        <ol>{shown?.map((m, i) => {
          const prev = shown[i - 1]
          const mine = m.sender_id === me.id
          const newDay = !prev || dayLabel(prev.created_at) !== dayLabel(m.created_at)
          const pause = prev && Date.parse(m.created_at) - Date.parse(prev.created_at) > 7 * 60_000
          const startsRun = newDay || pause || m.reply_to !== null || m.id === newFrom || prev.sender_id !== m.sender_id
          return (
            <li key={m.id}>
              {newDay && <p className="mx-4 mt-6 mb-2 flex items-center gap-2 text-xs font-semibold text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{dayLabel(m.created_at)}</p>}
              {!results && m.id === newFrom && <p ref={newLine} className="mx-4 my-2 flex items-center gap-2 text-xs font-semibold text-danger before:h-px before:flex-1 before:bg-alert after:h-px after:flex-1 after:bg-alert">New messages</p>}
              <div className={`group relative flex gap-4 py-0.5 hover:bg-black/10 ${mine ? 'flex-row-reverse pr-4 pl-2' : 'pr-2 pl-4'} ${startsRun ? 'mt-4' : ''} ${menu === m.id ? 'bg-black/10' : ''}`}>
                <span className="w-10 shrink-0">{startsRun
                  ? <span className="mt-0.5 block"><Avatar name={m.sender_name} path={m.sender_avatar} size={40} /></span>
                  : <time className="block text-center text-[0.65rem] leading-6 whitespace-nowrap text-muted opacity-0 group-hover:opacity-100" title={dateTime(m.created_at)}>{time(m.created_at)}</time>}</span>
                <div className={`flex min-w-0 flex-1 flex-col *:max-w-[min(36rem,100%)] ${mine ? 'items-end' : 'items-start'}`}>
                  {startsRun && <p className={`flex items-baseline gap-2 leading-snug ${mine ? 'flex-row-reverse' : ''}`}><b className="truncate text-white">{m.sender_name}</b><time className="shrink-0 text-xs text-muted" title={dateTime(m.created_at)}>{time(m.created_at)}</time></p>}
                  {m.reply_to && !m.deleted && (
                    <p className="my-1 border-l-2 border-muted pl-2 text-sm text-muted">
                      {m.reply_name === null ? 'Reply to a message from before you joined' : <><b className="block truncate">{m.reply_name}</b><span className="line-clamp-2 break-words">{m.reply_body}</span></>}
                    </p>
                  )}
                  {m.image_path && <div className="my-1"><ChatImage path={m.image_path} /></div>}
                  <p className={`break-words whitespace-pre-wrap ${m.deleted ? 'text-muted italic' : ''}`}>{m.deleted ? (m.removed_by_admin ? 'Removed by an admin' : 'Message deleted') : <Linked text={m.body} />}</p>
                  {m.edited_at && !m.deleted && <p className="text-xs text-muted">Edited</p>}
                  {m.reactions.length > 0 && (
                    <p className={`my-1 flex flex-wrap gap-1 ${mine ? 'justify-end' : ''}`}>{m.reactions.map((r) => (
                      <button key={r.emoji} disabled={!chat.can_send} aria-pressed={r.mine} aria-label={`${r.emoji} ${r.count}`} onClick={() => react(m, r.emoji)}
                        className={`rounded-lg border px-2 py-0.5 text-sm ${r.mine ? 'border-brand bg-brand/20 text-white' : 'border-transparent bg-panel'}`}>{r.emoji} {r.count}</button>
                    ))}</p>
                  )}
                  {menu === m.id && !m.deleted && (
                    <div ref={menuBox} className="my-1 flex w-fit max-w-full flex-wrap items-center rounded-lg bg-panel p-1 shadow-lg">
                      {chat.can_send && EMOJI.map((icon) => <button key={icon} className="icon-btn size-9 text-xl" aria-label={`React with ${icon}`} onClick={() => react(m, icon)}>{icon}</button>)}
                      {chat.can_send && <button className="icon-btn size-9 pointer-fine:hidden" aria-label="Reply" title="Reply" onClick={() => reply(m)}><Reply size={16} /></button>}
                      {mine ? <>
                        {chat.can_send && m.body && <button className="icon-btn size-9" aria-label="Edit message" title="Edit" onClick={() => { setMenu(null); setReplying(null); setEditing(m); setFile(null); setText(m.body); input.current?.focus() }}><Pencil size={16} /></button>}
                        <button className="icon-btn size-9" aria-label="Delete message" title="Delete" onClick={() => remove(m)}><Trash2 size={16} /></button>
                      </> : m.sender_id && <button className="icon-btn size-9" aria-label="Report message" title="Report" onClick={() => { setMenu(null); setReporting(m) }}><Flag size={16} /></button>}
                    </div>
                  )}
                  {!results && m === lastMine && seenBy > 0 && <p className="text-xs text-muted">{chat.kind === 'group' ? `Seen by ${seenBy}` : 'Seen'}</p>}
                </div>
                {!m.deleted && (
                  <span className={`flex shrink-0 self-start rounded-lg pointer-fine:absolute pointer-fine:-top-4 pointer-fine:bg-panel pointer-fine:shadow-md group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-70 ${mine ? 'pointer-fine:left-4' : 'pointer-fine:right-4'} ${menu === m.id ? '' : 'opacity-0'}`}>
                    {chat.can_send && <button className="icon-btn size-8 pointer-coarse:hidden" aria-label="Reply" title="Reply" onClick={() => reply(m)}><Reply size={16} /></button>}
                    <button className="icon-btn size-8" aria-label="React and more" title="React and more" aria-expanded={menu === m.id} onClick={() => setMenu(menu === m.id ? null : m.id)}><Ellipsis size={16} /></button>
                  </span>
                )}
              </div>
            </li>
          )
        })}</ol>
        {away && !results && (
          <div className="sticky bottom-0 h-0">
            <button className="absolute right-4 bottom-0 grid size-11 place-items-center rounded-full bg-brand text-onbrand shadow-lg" aria-label="Jump to latest" title="Jump to latest"
              onClick={() => { const el = scroller.current!; el.scrollTop = el.scrollHeight }}><ArrowDown size={20} /></button>
          </div>
        )}
        </div>
      </div>

      {chat.can_send ? (
        <form onSubmit={send} className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {replying && (
            <p className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-panel px-3 py-1">
              <span className="truncate">Replying to <b>{replying.sender_id === me.id ? 'yourself' : replying.sender_name}</b>: {replying.body || 'Photo'}</span>
              <button type="button" className="icon-btn" aria-label="Cancel reply" onClick={() => setReplying(null)}><X size={18} /></button>
            </p>
          )}
          {(editing || file) && (
            <p className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-panel px-3 py-1">
              <span className="truncate">{editing ? 'Editing message' : `Photo: ${file!.name}`}</span>
              <button type="button" className="icon-btn" aria-label="Cancel" onClick={() => { if (editing) setText(drafts.get(draftKey) ?? ''); setEditing(null); setFile(null) }}><X size={18} /></button>
            </p>
          )}
          <div className="flex items-end gap-1 rounded-lg bg-raised p-1 focus-within:outline-2 focus-within:outline-accent">
            {!editing && <label className="icon-btn mb-0.5 focus-within:outline-2 focus-within:outline-accent"><ImagePlus size={22} /><span className="sr-only">Add a photo</span>
              <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} /></label>}
            <textarea ref={input} rows={1} maxLength={4000} aria-label="Message" placeholder={`Message ${chat.kind === 'direct' ? '@' : ''}${chat.title}`} className="max-h-36 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none placeholder:truncate placeholder:text-muted" value={text}
              onChange={(e) => type(e.target.value)}
              onPaste={(e) => {
                const image = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'))
                if (!image || editing || e.clipboardData.types.includes('text/plain')) return // Word and Excel also add a picture of copied text
                e.preventDefault(); setFile(image)
              }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send() } }} />
            <button className="btn-main size-10 shrink-0 p-0" aria-label={editing ? 'Save edit' : 'Send'} disabled={busy || (!text.trim() && !file)}><SendHorizontal size={20} /></button>
          </div>
        </form>
      ) : (
        <p className="m-3 rounded-lg bg-panel p-4 text-center text-muted">
          {me.status === 'restricted' ? 'Your account is restricted, so you cannot send messages.' : chat.other_id ? `You and ${chat.title} are not friends, so you cannot send messages.` : 'This account was deleted.'}
        </p>
      )}

      {info && friend && (
        <Modal title="Profile" onClose={() => setInfo(false)}>
          <div className="flex flex-col items-center pb-2 text-center">
            <Avatar name={friend.display_name} path={friend.avatar_path} size={128} />
            <p className="mt-4 max-w-full font-display text-2xl leading-tight font-bold break-words">{friend.display_name}</p>
            <p className="text-muted">@{friend.username}{chat.online && ', online'}</p>
            {friend.about && <p className="mt-3 max-w-full break-words">{friend.about}</p>}
          </div>
        </Modal>
      )}
      {info && chat.kind === 'group' && <GroupInfo chat={chat} members={members} friends={friends} meId={me.id} onClose={() => setInfo(false)} />}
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
