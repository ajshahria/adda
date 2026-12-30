import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
import { avatarUrl } from '../lib/api'
import { errorText } from '../lib/format'

const HUES = ['#0c6b52', '#8a4b08', '#7a2e5d', '#2b5797', '#5b4a9c', '#9a3324']
const hue = (s: string) => HUES[[...s].reduce((n, c) => n + c.codePointAt(0)!, 0) % HUES.length]

export function Avatar({ name, path, online, size = 44 }: { name: string; path?: string | null; online?: boolean; size?: number }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {path
        ? <img src={avatarUrl(path)} alt="" className="size-full rounded-full object-cover" />
        : <span aria-hidden className="grid size-full place-items-center rounded-full font-display font-bold text-white"
            style={{ background: hue(name), fontSize: size * 0.42 }}>{[...name][0]?.toUpperCase()}</span>}
      {online && <span role="img" aria-label="Online" className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-panel bg-online" />}
    </span>
  )
}

/** A page of its own, one step away from the chats. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="h-dvh overflow-y-auto">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <Link to="/" className="icon-btn" aria-label="Back to chats"><ArrowLeft size={22} /></Link>
        <h1 className="font-display text-xl font-bold">{title}</h1>
      </header>
      <div className="mx-auto max-w-lg space-y-4 p-4 pb-[max(2rem,env(safe-area-inset-bottom))]">{children}</div>
    </main>
  )
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-auto max-h-[90dvh] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-panel text-ink backdrop:bg-black/50">
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold">{title}</h2>
          <button className="icon-btn -mr-2" aria-label="Close" onClick={() => ref.current?.close()}><X size={20} /></button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

interface Ui {
  /** Runs an action. Shows its error, or `done` on success. Resolves true on success. */
  run: (action: () => Promise<unknown>, done?: string) => Promise<boolean>
  confirm: (title: string, text: string, button: string) => Promise<boolean>
}
const UiContext = createContext<Ui>(null!)
export const useUi = () => useContext(UiContext)

export function UiProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string; bad: boolean; key: number } | null>(null)
  const [ask, setAsk] = useState<{ title: string; text: string; button: string; answer: (v: boolean) => void } | null>(null)

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), toast.bad ? 5000 : 2500)
    return () => clearTimeout(t)
  }, [toast])

  const run = useCallback<Ui['run']>(async (action, done) => {
    try {
      await action()
      if (done) setToast({ text: done, bad: false, key: Date.now() })
      return true
    } catch (e) {
      const text = errorText(e)
      // the suspended page already says this
      if (text !== 'Your account is suspended') setToast({ text, bad: true, key: Date.now() })
      return false
    }
  }, [])
  const confirm = useCallback<Ui['confirm']>((title, text, button) =>
    new Promise((answer) => setAsk({ title, text, button, answer })), [])
  const reply = (v: boolean) => { ask?.answer(v); setAsk(null) }

  return (
    <UiContext.Provider value={{ run, confirm }}>
      {children}
      {ask && (
        <Modal title={ask.title} onClose={() => reply(false)}>
          <p className="mb-5 text-muted">{ask.text}</p>
          <div className="flex justify-end gap-2">
            <button className="btn-soft" onClick={() => reply(false)}>Cancel</button>
            <button className="btn-danger" onClick={() => reply(true)}>{ask.button}</button>
          </div>
        </Modal>
      )}
      <div role="status" className="pointer-events-none fixed inset-x-4 top-4 z-50 flex justify-center">
        {toast && <p key={toast.key} className={`rounded-lg px-4 py-2.5 font-semibold shadow-lg ${toast.bad ? 'bg-[#8f1d17] text-white' : 'bg-ink text-panel'}`}>{toast.text}</p>}
      </div>
    </UiContext.Provider>
  )
}
