export const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const date = (iso: string) =>
  new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
export const dateTime = (iso: string) => `${date(iso)}, ${time(iso)}`

export function dayLabel(iso: string) {
  const d = new Date(iso), now = new Date()
  if (d.toDateString() === now.toDateString()) return 'Today'
  now.setDate(now.getDate() - 1)
  return d.toDateString() === now.toDateString() ? 'Yesterday' : date(iso)
}
export const shortWhen = (iso: string) => (dayLabel(iso) === 'Today' ? time(iso) : dayLabel(iso).replace(/,? \d{4}$/, ''))
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
