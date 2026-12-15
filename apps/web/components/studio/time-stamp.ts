// Mesaj zaman damgası: Bugün 14:05, Dün 09:30, 12 Ara 14:05, başka yılsa 12 Ara 2025 14:05.
const TIME = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })
const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' })
const DAY_YEAR = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })
const FULL = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'full', timeStyle: 'medium' })

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

export function stamp(at: string, now = new Date()): { short: string; full: string } | null {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return null
  const days = Math.round((dayStart(now) - dayStart(d)) / 86_400_000)
  const time = TIME.format(d)
  const day = days === 0 ? 'Bugün' : days === 1 ? 'Dün' : (d.getFullYear() === now.getFullYear() ? DAY : DAY_YEAR).format(d)
  return { short: `${day} ${time}`, full: FULL.format(d) }
}
