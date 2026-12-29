import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { call, configured, supabase, type Account } from './lib/api'
import { useLiveConnection, useSignals } from './lib/live'
import { logOut, syncPush } from './lib/push'
import { update, WHATS_NEW } from './lib/version'
import { dateTime, errorText } from './lib/format'
import { UiProvider } from './components/ui'
import { APP_NAME } from './config'
import Auth, { NewPassword } from './pages/Auth'
import Home from './pages/Home'
import Profile from './pages/Profile'
import WhatsNew from './pages/WhatsNew'

const Admin = lazy(() => import('./pages/Admin')) // only admins download it

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-full place-items-center p-6">
      <div className="max-w-md space-y-3"><h1 className="font-display text-3xl font-bold">{title}</h1>{children}</div>
    </main>
  )
}

function Session({ userId }: { userId: string }) {
  const [account, setAccount] = useState<Account | null>(null)
  const [error, setError] = useState('')
  const navigate = useNavigate()

  const load = useCallback(async () => {
    try {
      const a = await call<Account | null>('my_account')
      if (!a) { await supabase.auth.signOut({ scope: 'local' }); return } // account was deleted
      setAccount(a); setError('')
    } catch (e) { setError(errorText(e)) }
  }, [])

  useLiveConnection(userId)
  useSignals((s) => { if (s.kind === 'account' || s.kind === 'all') void load() })
  useEffect(() => {
    void load()
    const beat = () => { if (document.visibilityState === 'visible') void call('heartbeat').catch(() => {}) }
    beat()
    const t = setInterval(beat, 60_000)
    return () => clearInterval(t)
  }, [load])
  useEffect(() => {
    void syncPush().catch(() => {})
    const opened = (e: MessageEvent) => { // a notification was clicked
      if (e.data?.open === WHATS_NEW) update()
      else if (e.data?.open) navigate(e.data.open)
    }
    navigator.serviceWorker?.addEventListener('message', opened)
    return () => navigator.serviceWorker?.removeEventListener('message', opened)
  }, [navigate])

  if (!account) {
    return error
      ? <Notice title="Can't connect"><p>{error}</p><button className="btn-main" onClick={load}>Try again</button></Notice>
      : <p className="p-6 text-muted">Loading…</p>
  }
  if (account.status === 'suspended') {
    return (
      <Notice title="Your account is suspended">
        {account.reason && <p>Reason: {account.reason}</p>}
        <p className="text-muted">{account.until ? `It opens again on ${dateTime(account.until)}.` : 'An admin has to restore it.'}</p>
        <button className="btn-soft" onClick={() => logOut('global')}>Log out</button>
      </Notice>
    )
  }
  return (
    <Routes>
      <Route path="/" element={<Home me={account} />} />
      <Route path="/chat/:id" element={<Home me={account} />} />
      <Route path="/profile" element={<Profile me={account} onSaved={load} />} />
      <Route path={WHATS_NEW} element={<WhatsNew />} />
      {account.is_admin && <Route path="/admin" element={<Suspense fallback={<p className="p-6 text-muted">Loading…</p>}><Admin /></Suspense>} />}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  const [userId, setUserId] = useState<string | null>()
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      setUserId(session?.user.id ?? null)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) {
    return <Notice title={`Connect ${APP_NAME} to Supabase`}><p>Copy <code>.env.example</code> to <code>.env</code>, fill in the two values, then restart. The README has the steps.</p></Notice>
  }
  return (
    <UiProvider>
      {userId === undefined ? <p className="p-6 text-muted">Loading…</p>
        : userId === null ? <Auth />
        : recovering ? <NewPassword onDone={() => setRecovering(false)} />
        : <Session key={userId} userId={userId} />}
    </UiProvider>
  )
}
