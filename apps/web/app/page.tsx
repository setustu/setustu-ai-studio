'use client'

import { useEffect, useRef, useState } from 'react'
import { JobEvent, createClient, type ApprovalRequest, type JobStatus, type SkillSummary, type Tier, type Usage } from '@setustu/shared'

const API = process.env.NEXT_PUBLIC_STUDIO_API ?? 'http://127.0.0.1:8787'
const api = createClient(API)

const STATUS: Record<JobStatus, string> = {
  queued: 'Sırada', running: 'Çalışıyor', needs_approval: 'Onay bekliyor', done: 'Bitti', failed: 'Başarısız', cancelled: 'İptal',
}

export default function Home() {
  const [skills, setSkills] = useState<SkillSummary[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [task, setTask] = useState('')
  const [skill, setSkill] = useState('')
  const [tier, setTier] = useState<Tier>('d')
  const [status, setStatus] = useState<JobStatus | null>(null)
  const [log, setLog] = useState<JobEvent[]>([])
  const [usage, setUsage] = useState<Usage | null>(null)
  const [pending, setPending] = useState<ApprovalRequest | null>(null)
  const source = useRef<EventSource | null>(null)

  useEffect(() => {
    api.skills().then(setSkills, (e: unknown) => setLoadError(String(e)))
    return () => source.current?.close()
  }, [])

  async function start(e: React.FormEvent) {
    e.preventDefault()
    source.current?.close()
    setLog([]); setUsage(null); setPending(null)
    const job = await api.createJob({ task, tier, ...(skill ? { skill } : {}) })
    setStatus(job.status)
    const es = new EventSource(api.eventsUrl(job.id))
    source.current = es
    const onEvent = (m: MessageEvent<string>) => {
      const parsed = JobEvent.safeParse(JSON.parse(m.data))
      if (!parsed.success) return
      const ev = parsed.data
      if (ev.type === 'status') { setStatus(ev.status); if (ev.status !== 'needs_approval') setPending(null) }
      else if (ev.type === 'usage') setUsage(ev.usage)
      else if (ev.type === 'approval') setPending(ev.request)
      setLog((l) => [...l, ev])
      if (ev.type === 'status' && ['done', 'failed', 'cancelled'].includes(ev.status)) es.close()
    }
    for (const t of ['status', 'message', 'tool_call', 'approval', 'usage', 'error']) es.addEventListener(t, onEvent as EventListener)
  }

  async function decide(approved: boolean) {
    if (!pending) return
    await api.decide(pending.id, { approved })
    setPending(null)
  }

  const busy = status === 'running' || status === 'queued' || status === 'needs_approval'

  return (
    <main>
      <h1>Setüstü Studio</h1>
      <p className="lead">{loadError ? <span className="error">Sunucuya bağlanılamadı: {loadError}</span> : `${skills.length} skill hazır`}</p>

      <form onSubmit={start}>
        <label htmlFor="task">Görev</label>
        <textarea id="task" value={task} onChange={(e) => setTask(e.target.value)} placeholder="Ör. Trendyol için seramik kupa listelemesi hazırla" required />
        <div className="row">
          <label htmlFor="skill">Skill</label>
          <select id="skill" value={skill} onChange={(e) => setSkill(e.target.value)}>
            <option value="">Otomatik seç</option>
            {skills.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select>
          <label htmlFor="tier">Katman</label>
          <select id="tier" value={tier} onChange={(e) => setTier(e.target.value as Tier)}>
            <option value="e">E · ekonomik</option>
            <option value="d">D · dengeli</option>
            <option value="g">G · güçlü</option>
          </select>
          <button type="submit" disabled={busy || !task.trim()}>Başlat</button>
        </div>
      </form>

      {status && (
        <section className="log" aria-live="polite">
          <div className="meta">
            Durum: {STATUS[status]}
            {usage && ` · ${usage.promptTokens + usage.completionTokens} token · ${usage.costUsd === null ? 'maliyet bilinmiyor' : `${usage.costUsd.toFixed(4)} $`}`}
          </div>
          {pending && (
            <div className="approval" role="alert">
              <strong>Onay gerekiyor: {pending.action}</strong>
              <p>{pending.reason}</p>
              <div className="row">
                <button onClick={() => decide(true)}>Onayla</button>
                <button className="secondary" onClick={() => decide(false)}>Reddet</button>
              </div>
            </div>
          )}
          {log.map((ev, i) => <EventLine key={i} ev={ev} />)}
        </section>
      )}
    </main>
  )
}

function EventLine({ ev }: { ev: JobEvent }) {
  switch (ev.type) {
    case 'message': return <div className={`ev ${ev.role === 'tool' ? 'tool' : ''}`}>{ev.content}</div>
    case 'tool_call': return <div className="ev tool">→ {ev.tool}</div>
    case 'error': return <div className="ev error">{ev.message}</div>
    default: return null
  }
}
