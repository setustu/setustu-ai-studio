'use client'

import { useEffect, useRef, useState } from 'react'
import { JobEvent, createClient, type ApprovalRequest, type FileEntry, type JobStatus, type PlanItem, type SkillSummary, type Tier, type Usage } from '@setustu/shared'

const API = process.env.NEXT_PUBLIC_STUDIO_API ?? 'http://127.0.0.1:8787'
const api = createClient(API)

const EVENT_TYPES = ['status', 'user_message', 'message', 'tool_call', 'plan', 'file', 'approval', 'usage', 'error']
const TERMINAL: JobStatus[] = ['done', 'failed', 'cancelled']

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
  const [jobId, setJobId] = useState<string | null>(null)
  const [plan, setPlan] = useState<PlanItem[]>([])
  const [files, setFiles] = useState<FileEntry[]>([])
  const [followUp, setFollowUp] = useState('')
  const source = useRef<EventSource | null>(null)

  useEffect(() => {
    api.skills().then(setSkills, (e: unknown) => setLoadError(String(e)))
    return () => source.current?.close()
  }, [])

  /** Olay akışını açar; sunucu geçmiş olayları baştan gönderdiği için kayıt sıfırlanır. */
  function listen(id: string) {
    source.current?.close()
    setLog([]); setUsage(null); setPending(null); setPlan([])
    const es = new EventSource(api.eventsUrl(id))
    source.current = es
    const onEvent = (m: MessageEvent<string>) => {
      const parsed = JobEvent.safeParse(JSON.parse(m.data))
      if (!parsed.success) return
      const ev = parsed.data
      if (ev.type === 'status') { setStatus(ev.status); if (ev.status !== 'needs_approval') setPending(null) }
      else if (ev.type === 'usage') setUsage(ev.usage)
      else if (ev.type === 'approval') setPending(ev.request)
      else if (ev.type === 'plan') setPlan(ev.items)
      if (ev.type !== 'plan' && ev.type !== 'usage') setLog((l) => [...l, ev])
      if (ev.type === 'file' || (ev.type === 'status' && TERMINAL.includes(ev.status))) api.files(id).then(setFiles, () => {})
      // Akış bitince EventSource kendiliğinden yeniden bağlanmasın.
      if (ev.type === 'status' && TERMINAL.includes(ev.status)) es.close()
    }
    for (const t of EVENT_TYPES) es.addEventListener(t, onEvent as EventListener)
  }

  async function start(e: React.FormEvent) {
    e.preventDefault()
    setFiles([])
    const job = await api.createJob({ task, tier, ...(skill ? { skill } : {}) })
    setJobId(job.id)
    setStatus(job.status)
    setTask('')
    listen(job.id)
  }

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!jobId || !followUp.trim()) return
    const r = await api.send(jobId, { content: followUp })
    setFollowUp('')
    if (r.mode === 'continued') listen(jobId)
  }

  async function stop() {
    if (jobId) await api.stop(jobId).catch(() => {})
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
          {plan.length > 0 && (
            <ol className="plan" aria-label="Plan">
              {plan.map((p, i) => <li key={i} className={p.status}>{p.content}</li>)}
            </ol>
          )}
          {log.map((ev, i) => <EventLine key={i} ev={ev} />)}
          {files.length > 0 && (
            <ul className="files" aria-label="Çıktı dosyaları">
              {files.map((f) => (
                <li key={f.path}><a href={api.fileUrl(jobId!, f.path)} target="_blank" rel="noreferrer">{f.path}</a> · sürüm {f.version}</li>
              ))}
            </ul>
          )}
          <form onSubmit={send} className="row">
            <label htmlFor="follow" className="sr-only">Mesaj</label>
            <input id="follow" value={followUp} onChange={(e) => setFollowUp(e.target.value)}
              placeholder={busy ? 'Yön ver (iş sürerken)…' : 'Devam et veya düzeltme iste…'} />
            <button type="submit" disabled={!followUp.trim()}>Gönder</button>
            {busy && <button type="button" className="secondary" onClick={stop}>Durdur</button>}
          </form>
        </section>
      )}
    </main>
  )
}

function EventLine({ ev }: { ev: JobEvent }) {
  switch (ev.type) {
    case 'user_message': return <div className="ev user">{ev.content}</div>
    case 'file': return <div className="ev tool">✎ {ev.path} · sürüm {ev.version}</div>
    case 'message': return <div className={`ev ${ev.role === 'tool' ? 'tool' : ''}`}>{ev.content}</div>
    case 'tool_call': return <div className="ev tool">→ {ev.tool}</div>
    case 'error': return <div className="ev error">{ev.message}</div>
    default: return null
  }
}
