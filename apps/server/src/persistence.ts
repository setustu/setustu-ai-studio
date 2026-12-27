// Kalıcılık: işler, iş olayları ve onay kaydı. Canlı abonelikler bellekte kalır (tek süreç).
import type postgres from 'postgres'
import type { ApprovalRequest, Job, JobEvent } from '@setustu/shared'
import type { ChatMessage } from '@setustu/agent'
import type { Viewer } from './owner.ts'

export interface Persistence {
  saveJob(job: Job): Promise<void>
  appendEvent(jobId: string, seq: number, e: JobEvent): Promise<void>
  loadJob(id: string): Promise<Job | undefined>
  /** En yeni işler, yeniden eskiye; viewer verilirse yalnız onun görebildikleri. */
  listJobs(limit: number, viewer?: Viewer): Promise<Job[]>
  loadEvents(id: string): Promise<JobEvent[]>
  saveApproval(r: ApprovalRequest): Promise<void>
  decideApproval(id: string, approved: boolean): Promise<void>
  /** Konuşmayı sürdürmek için modelle yapılan tam mesaj geçmişi. */
  saveHistory(id: string, messages: ChatMessage[]): Promise<void>
  loadHistory(id: string): Promise<ChatMessage[] | undefined>
  /** Sunucu yeniden başlarken yarım kalan işleri başarısız sayar. */
  failInterrupted(): Promise<number>
  /** İşi, olaylarını, onaylarını ve geçmişini kalıcı olarak siler. */
  deleteJob(id: string): Promise<void>
}

export const SCHEMA = `
create table if not exists jobs (
  id uuid primary key,
  task text not null,
  tier text not null check (tier in ('e','d','g')),
  status text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null default now(),
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  cost_usd numeric(12,6)
);
create table if not exists job_events (
  job_id uuid not null references jobs(id) on delete cascade,
  seq integer not null,
  type text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (job_id, seq)
);
create table if not exists approvals (
  id uuid primary key,
  job_id uuid not null references jobs(id) on delete cascade,
  action text not null,
  reason text not null,
  requested_at timestamptz not null default now(),
  approved boolean,
  decided_at timestamptz
);
create index if not exists approvals_open on approvals (job_id) where decided_at is null;
alter table jobs add column if not exists history jsonb;
alter table jobs add column if not exists mode text not null default 'work' check (mode in ('chat','work'));
alter table jobs add column if not exists permission text not null default 'auto' check (permission in ('ask','auto','full'));
alter table jobs add column if not exists project_id text;
alter table jobs add column if not exists workspace_id text;
alter table jobs add column if not exists owner_id text;
alter table jobs add column if not exists title text;
alter table jobs add column if not exists model text;
alter table jobs add column if not exists department text;
create index if not exists jobs_owner on jobs (owner_id, created_at desc);
`

export async function migrate(sql: postgres.Sql): Promise<void> {
  await sql.unsafe(SCHEMA)
}

interface JobRow {
  id: string
  task: string
  tier: Job['tier']
  mode: Job['mode'] | null
  permission: Job['permission'] | null
  project_id: string | null
  workspace_id?: string | null
  owner_id?: string | null
  title?: string | null
  model?: string | null
  department?: string | null
  status: Job['status']
  created_at: Date
  prompt_tokens: number
  completion_tokens: number
  cost_usd: string | null
}

export function pgPersistence(sql: postgres.Sql): Persistence {
  return {
    async saveJob(j) {
      await sql`
        insert into jobs (id, task, title, tier, model, mode, permission, project_id, workspace_id, owner_id, department, status, created_at, prompt_tokens, completion_tokens, cost_usd)
        values (${j.id}, ${j.task}, ${j.title}, ${j.tier}, ${j.model}, ${j.mode}, ${j.permission}, ${j.projectId}, ${j.workspaceId}, ${j.ownerId}, ${j.department}, ${j.status}, ${j.createdAt},
                ${j.usage.promptTokens}, ${j.usage.completionTokens}, ${j.usage.costUsd})
        on conflict (id) do update set
          title = excluded.title, tier = excluded.tier, model = excluded.model,
          status = excluded.status, permission = excluded.permission, mode = excluded.mode, updated_at = now(),
          prompt_tokens = excluded.prompt_tokens, completion_tokens = excluded.completion_tokens,
          cost_usd = excluded.cost_usd`
    },
    async appendEvent(jobId, seq, e) {
      await sql`insert into job_events (job_id, seq, type, payload)
                values (${jobId}, ${seq}, ${e.type}, ${sql.json(e as never)})`
    },
    async loadJob(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined
      const [r] = await sql<JobRow[]>`select * from jobs where id = ${id}`
      return r ? toJob(r) : undefined
    },
    async listJobs(limit, viewer) {
      const rows = viewer
        ? await sql<JobRow[]>`select * from jobs where owner_id = ${viewer.id} ${viewer.admin ? sql`or owner_id is null` : sql``}
                              order by created_at desc limit ${limit}`
        : await sql<JobRow[]>`select * from jobs order by created_at desc limit ${limit}`
      return rows.map(toJob)
    },
    async deleteJob(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return
      await sql`delete from jobs where id = ${id}` // olaylar ve onaylar cascade ile gider
    },
    async loadEvents(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return []
      const rows = await sql<{ payload: JobEvent }[]>`select payload from job_events where job_id = ${id} order by seq`
      return rows.map((r) => r.payload)
    },
    async saveApproval(r) {
      await sql`insert into approvals (id, job_id, action, reason) values (${r.id}, ${r.jobId}, ${r.action}, ${r.reason})`
    },
    async decideApproval(id, approved) {
      await sql`update approvals set approved = ${approved}, decided_at = now() where id = ${id} and decided_at is null`
    },
    async saveHistory(id, messages) {
      await sql`update jobs set history = ${sql.json(messages as never)}, updated_at = now() where id = ${id}`
    },
    async loadHistory(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined
      const [r] = await sql<{ history: ChatMessage[] | null }[]>`select history from jobs where id = ${id}`
      return r?.history ?? undefined
    },
    async failInterrupted() {
      const rows = await sql`update jobs set status = 'failed', updated_at = now()
                             where status in ('queued','running','needs_approval') returning id`
      await sql`update approvals set approved = false, decided_at = now() where decided_at is null`
      return rows.length
    },
  }
}

function toJob(r: JobRow): Job {
  return {
    id: r.id,
    task: r.task,
    title: r.title ?? null,
    tier: r.tier,
    model: r.model ?? null,
    mode: r.mode ?? 'work',
    permission: r.permission ?? 'auto',
    projectId: r.project_id ?? null,
    workspaceId: r.workspace_id ?? null,
    ownerId: r.owner_id ?? null,
    department: r.department ?? null,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    usage: { promptTokens: r.prompt_tokens, completionTokens: r.completion_tokens, costUsd: r.cost_usd === null ? null : Number(r.cost_usd) },
  }
}
