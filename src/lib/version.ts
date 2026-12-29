import { useEffect, useState } from 'react'
import releases from '../releases.json'

export const release = releases[0] // this build
const TOLD = 'adda-version'
export const versionTold = () => localStorage.getItem(TOLD) === release.version
/** This version needs no introduction on this device: it was shown, or the person is new here. */
export const markVersionTold = () => localStorage.setItem(TOLD, release.version)

export const WHATS_NEW = '/whats-new'
/** Loads the page from the server, which is what brings in the newest version. */
export const update = () => location.assign(WHATS_NEW)

/** The version on the server when it is not the one running here. */
export function useNewerVersion() {
  const [live, setLive] = useState<string>(release.version)
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return
      fetch('/version.json', { cache: 'no-store' }).then((r) => r.json()).then((v) => setLive(v.version), () => {}) // offline: try again later
    }
    check()
    const t = setInterval(check, 10 * 60_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check) }
  }, [])
  return live === release.version ? null : live
}
