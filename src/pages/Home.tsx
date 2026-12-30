import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ShieldCheck, UserRound, UsersRound } from 'lucide-react'
import { call, type Account, type Conversation, type Person } from '../lib/api'
import { useNewest, useSignals } from '../lib/live'
import { dateTime } from '../lib/format'
import { Avatar, Modal, useUi } from '../components/ui'
import { APP_NAME } from '../config'
import People from '../components/People'
import ChatView from '../components/ChatView'
import Inbox, { ChatStrip, UnreadBadge } from '../components/Inbox'
import { NewGroup } from '../components/Groups'
import InstallCard from '../components/InstallCard'
import UpdateCard from '../components/UpdateCard'

export default function Home({ me }: { me: Account }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { run } = useUi()
  const [tab, setTab] = useState<Conversation['kind']>('direct')
  const [chats, setChats] = useState<Conversation[]>()
  const [people, setPeople] = useState<Person[]>()
  const [dialog, setDialog] = useState<'people' | 'group' | null>(null)

  const newestChats = useNewest(), newestPeople = useNewest()
  const loadChats = useCallback(() => run(async () => {
    const list = await newestChats(() => call<Conversation[]>('my_conversations'))
    if (list) setChats(list)
  }), [run, newestChats])
  const loadPeople = useCallback(() => run(async () => {
    const list = await newestPeople(() => call<Person[]>('my_people'))
    if (list) setPeople(list)
  }), [run, newestPeople])
  useEffect(() => {
    const all = () => { void loadChats(); void loadPeople() }
    all()
    const t = setInterval(() => { if (document.visibilityState === 'visible') all() }, 60_000) // keeps "online" fresh
    return () => clearInterval(t)
  }, [loadChats, loadPeople])
  useSignals((s) => {
    void loadChats()
    if (s.kind === 'friends' || s.kind === 'all') void loadPeople()
  })

  const open = chats?.find((c) => c.id === id)
  const unreadIn = (kind: Conversation['kind']) => chats?.reduce((n, c) => n + (c.kind === kind ? Number(c.unread) : 0), 0) ?? 0
  const unread = unreadIn('direct') + unreadIn('group')
  const friends = people?.filter((p) => p.relation === 'friend') ?? []
  const requests = people?.filter((p) => p.relation === 'incoming').length ?? 0
  const limited = me.status === 'restricted'
  useEffect(() => { document.title = unread ? `(${unread}) ${APP_NAME}` : APP_NAME }, [unread])
  useEffect(() => { if (id && chats && !open) navigate('/', { replace: true }) }, [id, chats, open, navigate])

  const openKind = open?.kind
  useEffect(() => { if (openKind) setTab(openKind) }, [id, openKind]) // going back shows the tab this chat is in

  const openDirect = (person: string) => run(async () => {
    const conv = await call<string>('open_direct', { other: person })
    await loadChats(); navigate(`/chat/${conv}`)
  })

  const tabButton = (value: Conversation['kind'], label: string, Icon: typeof UserRound) => (
    <button role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
      className={`flex min-h-12 items-center justify-center gap-2 rounded-lg font-semibold ${tab === value ? 'bg-brand text-onbrand' : 'bg-ground text-muted hover:text-ink'}`}>
      <Icon size={18} />{label}<UnreadBadge count={unreadIn(value)} />
    </button>
  )

  return (
    <div className="grid h-dvh md:grid-cols-[22rem_1fr]">
      <aside className={`${id ? 'max-md:hidden' : ''} flex min-h-0 flex-col border-r border-line bg-panel`}>
        <header className="flex items-center gap-1 px-4 pt-3 pb-1">
          <p className="mr-auto font-display text-2xl font-bold text-accent">{APP_NAME}</p>
          <button className="btn-soft" disabled={limited} onClick={() => setDialog('group')}><UsersRound size={18} />New group</button>
          {me.is_admin && <Link to="/admin" className="icon-btn" aria-label="Admin panel" title="Admin panel"><ShieldCheck size={20} /></Link>}
          <Link to="/profile" className="ml-1 rounded-full" aria-label="Your profile" title="Your profile"><Avatar name={me.display_name} path={me.avatar_path} size={36} /></Link>
        </header>
        <div role="tablist" className="grid grid-cols-2 gap-2 px-4 py-3">
          {tabButton('direct', 'Friends', UserRound)}
          {tabButton('group', 'Groups', UsersRound)}
        </div>
        {limited && (
          <p className="border-b border-line bg-sun/20 px-4 py-3">
            <b>Your account is restricted.</b> You can read but not send{me.until ? ` until ${dateTime(me.until)}` : ''}.{me.reason && ` Reason: ${me.reason}`}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === 'direct' && requests > 0 && (
            <button className="mx-4 mb-3 flex w-[calc(100%-2rem)] items-center justify-between rounded-lg bg-ground px-4 py-3 text-left font-semibold hover:bg-raised" onClick={() => setDialog('people')}>
              {requests} friend {requests === 1 ? 'request' : 'requests'}<span className="text-accent">Answer</span>
            </button>
          )}
          <Inbox key={tab} me={me} kind={tab} chats={chats} friends={friends} onFriend={openDirect} onAdd={() => setDialog('people')} />
        </div>
        <UpdateCard className="border-t" />
        <InstallCard className="border-t pb-[max(0.75rem,env(safe-area-inset-bottom))]" />
      </aside>

      <div className={`${id ? '' : 'max-md:hidden'} flex min-h-0 min-w-0 flex-col`}>
        {open && <ChatStrip chats={chats!} openId={open.id} />}
        <div className="min-h-0 flex-1">
          {open
            ? <ChatView key={open.id} chat={open} me={me} friends={friends} onRead={loadChats} />
            : <div className="grid h-full place-items-center p-6 text-center">{!id && <div>
                <img src="/icon.svg" alt="" className="mx-auto mb-4 size-20 rounded-3xl" />
                <p className="font-display text-2xl font-bold">Pick a friend or a group</p>
                <p className="mt-1 text-muted">Tap a circle to enter the chat.</p>
              </div>}</div>}
        </div>
      </div>

      {dialog === 'people' && (
        <Modal title="Your friends" onClose={() => setDialog(null)}>
          <People people={people} limited={limited} onChat={(person) => { setDialog(null); void openDirect(person) }} onChange={() => { void loadPeople(); void loadChats() }} />
        </Modal>
      )}
      {dialog === 'group' && <NewGroup friends={friends} onClose={() => setDialog(null)}
        onCreated={async (conv) => { setDialog(null); await loadChats(); navigate(`/chat/${conv}`) }} />}
    </div>
  )
}
