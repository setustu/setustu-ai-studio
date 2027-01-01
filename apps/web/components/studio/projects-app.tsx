'use client'
// Projeler: işleri gruplar; proje talimatı projedeki her işin sistem metnine eklenir.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Briefcase, ChevronRight, FolderKanban, MessageCircle, Plus, Trash2 } from 'lucide-react'
import { jobTitle, type Job, type Project } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { PageError, PageShell } from './page-shell'
import { StatusDot, STATUS_LABEL } from './status'
import { useCanWork } from './use-can-work'

const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const when = (iso: string) => dateFmt.format(new Date(iso))

export function ProjectsApp() {
  const id = useSearchParams().get('id')
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [p, j] = await Promise.all([api.projects(), api.jobs(100)])
      setProjects(p); setJobs(j); setError(null)
    } catch (e) { setProjects((p) => p ?? []); setError(String(e)) }
  }, [])
  useEffect(() => { void load() }, [load])

  const project = id ? projects?.find((p) => p.id === id) : undefined
  return id
    ? <ProjectDetail id={id} project={project} loading={projects === null} error={error} onChange={load} />
    : <ProjectList projects={projects} jobs={jobs} error={error} onCreated={load} />
}

function ProjectList({ projects, jobs, error, onCreated }: { projects: Project[] | null; jobs: Job[]; error: string | null; onCreated(): Promise<void> }) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const stats = useMemo(() => {
    const m = new Map<string, { n: number; last: string }>()
    for (const j of jobs) {
      if (!j.projectId) continue
      const cur = m.get(j.projectId)
      m.set(j.projectId, { n: (cur?.n ?? 0) + 1, last: cur && cur.last > j.createdAt ? cur.last : j.createdAt })
    }
    return m
  }, [jobs])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true); setFormError(null)
    try {
      const p = await api.createProject({ name: name.trim(), description: description.trim() })
      await onCreated()
      router.push(`/projeler?id=${p.id}`)
    } catch (err) {
      setFormError(`Proje oluşturulamadı: ${String(err)}`)
      setBusy(false)
    }
  }

  return (
    <PageShell current="projects" title="Projeler"
      actions={!creating && <Button size="sm" onClick={() => setCreating(true)}><Plus />Yeni proje</Button>}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 md:px-8">
        <div className="grid gap-1">
          <h2 className="text-2xl font-semibold">Projeler</h2>
          <p className="max-w-2xl text-muted-foreground">
            Bir müşteri ya da konu için işleri bir arada tutun. Projeye yazdığınız talimat, o projede başlayan her sohbete ve işe eklenir.
          </p>
        </div>

        {creating && (
          <form onSubmit={create} className="flex flex-col gap-3 rounded-xl border bg-card p-4" aria-label="Yeni proje">
            <div className="grid gap-1.5">
              <label htmlFor="p-name" className="text-sm font-medium">Proje adı</label>
              <Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus required placeholder="Örnek: Setüstü web sitesi" />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="p-desc" className="text-sm font-medium">Açıklama <span className="font-normal text-muted-foreground">(isteğe bağlı)</span></label>
              <Input id="p-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="Projenin kısa özeti" />
            </div>
            {formError && <PageError>{formError}</PageError>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => { setCreating(false); setName(''); setDescription(''); setFormError(null) }}>Vazgeç</Button>
              <Button type="submit" disabled={!name.trim() || busy}>{busy ? 'Oluşturuluyor…' : 'Oluştur'}</Button>
            </div>
          </form>
        )}

        {error && <PageError>Projeler alınamadı: {error}</PageError>}

        {projects === null ? (
          <div className="grid gap-3 sm:grid-cols-2" aria-hidden>{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
        ) : projects.length === 0 && !creating && !error ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-12 text-center">
            <FolderKanban className="size-8 text-muted-foreground" aria-hidden />
            <p className="mt-3 font-medium">Henüz proje yok</p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">İlk projenizi oluşturun; işlerinizi ve talimatlarınızı orada toplayın.</p>
            <Button className="mt-4" onClick={() => setCreating(true)}><Plus />Yeni proje</Button>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {projects.map((p) => {
              const st = stats.get(p.id)
              return (
                <li key={p.id}>
                  <Link href={`/projeler?id=${p.id}`}
                    className="group flex h-full flex-col gap-2 rounded-xl border bg-card p-4 outline-none transition-colors hover:border-foreground/30 hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50">
                    <span className="flex items-center gap-2 font-medium">
                      <FolderKanban className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="truncate">{p.name}</span>
                      <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                    </span>
                    {p.description && <span className="line-clamp-2 text-sm text-muted-foreground">{p.description}</span>}
                    <span className="mt-auto pt-1 text-xs text-muted-foreground">
                      {st ? `${st.n} iş · son ${when(st.last)}` : 'Henüz iş yok'}
                      {p.instructions.trim() && ' · talimat var'}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </PageShell>
  )
}

function ProjectDetail({ id, project, loading, error, onChange }: { id: string; project: Project | undefined; loading: boolean; error: string | null; onChange(): Promise<void> }) {
  const canWork = useCanWork()
  const router = useRouter()
  const [form, setForm] = useState<{ name: string; description: string; instructions: string } | null>(null)
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (project) setForm({ name: project.name, description: project.description, instructions: project.instructions })
  }, [project])
  useEffect(() => { api.jobs(100, id).then(setJobs).catch(() => setJobs([])) }, [id])

  const dirty = !!project && !!form && (form.name !== project.name || form.description !== project.description || form.instructions !== project.instructions)
  const valid = !!form?.name.trim()

  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  async function save() {
    if (!form || !dirty || !valid) return
    setSaving(true); setMsg(null)
    try {
      await api.updateProject(id, { name: form.name.trim(), description: form.description, instructions: form.instructions })
      await onChange()
      setMsg({ ok: true, text: 'Kaydedildi. Projede başlayan yeni işler bu talimatla çalışır.' })
    } catch (e) { setMsg({ ok: false, text: `Kaydedilemedi: ${String(e)}` }) }
    setSaving(false)
  }

  async function remove() {
    try {
      await api.deleteProject(id)
      await onChange()
      router.push('/projeler')
    } catch (e) { setMsg({ ok: false, text: `Silinemedi: ${String(e)}` }); setConfirmDelete(false) }
  }

  const title = (
    <span className="flex items-center gap-1.5">
      <Link href="/projeler" className="text-muted-foreground hover:text-foreground">Projeler</Link>
      <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
      <span className="truncate">{project?.name ?? '…'}</span>
    </span>
  )

  if (!loading && !project) {
    return (
      <PageShell current="projects" title={title}>
        <div className="mx-auto flex max-w-xl flex-col items-start gap-3 px-4 py-12 md:px-8">
          {error ? <PageError>Projeler alınamadı: {error}</PageError> : <p className="font-medium">Proje bulunamadı. Silinmiş olabilir.</p>}
          <Button asChild variant="outline"><Link href="/projeler">Projelere dön</Link></Button>
        </div>
      </PageShell>
    )
  }

  return (
    <PageShell current="projects" title={title}
      actions={project && <>
        <Button asChild size="sm" variant="outline"><Link href={`/?project=${id}&mode=chat`}><MessageCircle />Sohbet</Link></Button>
        {canWork && <Button asChild size="sm"><Link href={`/?project=${id}&mode=work`}><Briefcase />Yeni iş</Link></Button>}
      </>}>
      <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-8 md:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <section aria-labelledby="p-settings" className="flex flex-col gap-5">
          <h2 id="p-settings" className="sr-only">Proje bilgileri</h2>
          {!form ? (
            <div className="flex flex-col gap-3" aria-hidden><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-48" /></div>
          ) : (
            <>
              <div className="grid gap-1.5">
                <label htmlFor="d-name" className="text-sm font-medium">Proje adı</label>
                <Input id="d-name" value={form.name} maxLength={80} onChange={(e) => { setForm({ ...form, name: e.target.value }); setMsg(null) }}
                  aria-invalid={!valid} aria-describedby={!valid ? 'd-name-err' : undefined} />
                {!valid && <p id="d-name-err" className="text-xs text-destructive">Proje adı boş olamaz.</p>}
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="d-desc" className="text-sm font-medium">Açıklama</label>
                <Input id="d-desc" value={form.description} maxLength={500} onChange={(e) => { setForm({ ...form, description: e.target.value }); setMsg(null) }} />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="d-inst" className="text-sm font-medium">Proje talimatı</label>
                <p id="d-inst-help" className="text-xs text-muted-foreground">
                  Bu projedeki her sohbete ve işe eklenir: müşteri, ton, kaçınılacak şeyler, sabit bilgiler. Studio'nun güvenlik kuralları her zaman önce gelir.
                </p>
                <Textarea id="d-inst" aria-describedby="d-inst-help" value={form.instructions} maxLength={8000} rows={10}
                  onChange={(e) => { setForm({ ...form, instructions: e.target.value }); setMsg(null) }}
                  placeholder={'Örnek:\n- Müşteri: Örnek Mobilya, ofis mobilyası\n- Resmî ama sade bir dil kullan\n- Fiyat bilgisi verme'}
                  className="min-h-48 font-mono text-[13px]" />
                <span className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">{form.instructions.length}/8000</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => void save()} disabled={!dirty || !valid || saving}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</Button>
                {dirty && project && (
                  <Button variant="ghost" onClick={() => { setForm({ name: project.name, description: project.description, instructions: project.instructions }); setMsg(null) }}>Vazgeç</Button>
                )}
                {msg && <p role="status" className={msg.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>{msg.text}</p>}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-5">
                {!confirmDelete ? (
                  <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                    <Trash2 />Projeyi sil
                  </Button>
                ) : (
                  <>
                    <p className="text-sm">Proje silinsin mi? İşler silinmez, projesiz görünür.</p>
                    <Button variant="destructive" size="sm" onClick={() => void remove()}>Sil</Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)} autoFocus>Vazgeç</Button>
                  </>
                )}
              </div>
            </>
          )}
        </section>

        <section aria-labelledby="p-jobs" className="flex flex-col gap-3">
          <h2 id="p-jobs" className="flex items-baseline gap-2 text-sm font-medium">
            Projedeki işler{jobs && <span className="font-mono text-xs text-muted-foreground tabular-nums">{jobs.length}</span>}
          </h2>
          {jobs === null ? (
            <div className="flex flex-col gap-2" aria-hidden>{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : jobs.length === 0 ? (
            <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
              Bu projede henüz iş yok. Üstteki {canWork && <><b className="font-medium text-foreground">Yeni iş</b> ya da </>}<b className="font-medium text-foreground">Sohbet</b> ile başlayın.
            </div>
          ) : (
            <ul className="flex flex-col divide-y rounded-xl border">
              {jobs.map((j) => (
                <li key={j.id}>
                  <Link href={`/?job=${j.id}`} className="flex items-start gap-2.5 px-3 py-2.5 outline-none hover:bg-accent/50 focus-visible:bg-accent">
                    <span className="mt-1.5 flex size-4 shrink-0 justify-center"><StatusDot status={j.status} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm">{jobTitle(j)}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        {j.mode === 'chat' ? <MessageCircle className="size-3" aria-hidden /> : <Briefcase className="size-3" aria-hidden />}
                        {j.mode === 'chat' ? 'Sohbet' : 'İş'} · {STATUS_LABEL[j.status]} · {when(j.createdAt)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PageShell>
  )
}
