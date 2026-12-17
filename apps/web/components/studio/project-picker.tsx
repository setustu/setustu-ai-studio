'use client'
// Yeni iş için proje seçimi: iş projenin talimatlarını ve bağlamını alır. Mesaj kutusunun altında,
// çalışma yeri seçicisinin yanında durur.
import Link from 'next/link'
import { Check, ChevronDown, FolderKanban, Settings2 } from 'lucide-react'
import type { Project } from '@setustu/shared'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

export const chipClass = 'inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border bg-background px-2.5 text-xs'

export function ProjectPicker({ value, onChange, projects }: { value: string | null; onChange(id: string | null): void; projects: Project[] }) {
  const selected = value ? projects.find((p) => p.id === value) : undefined
  const label = selected?.name ?? 'Projesiz'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={`${chipClass} outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring`} aria-label={`Proje: ${label}`}>
        <FolderKanban className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="text-muted-foreground">Proje:</span>
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
        <DropdownMenuItem onSelect={() => onChange(null)} className="gap-2">
          <span>Projesiz</span>
          {!value && <Check className="ml-auto size-4" aria-hidden />}
        </DropdownMenuItem>
        {projects.length > 0 && <DropdownMenuSeparator />}
        {projects.length > 0 && <DropdownMenuLabel className="text-xs text-muted-foreground">Projeler</DropdownMenuLabel>}
        {projects.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => onChange(p.id)} className="items-start gap-2">
            <FolderKanban className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="grid min-w-0 gap-0.5">
              <span className="truncate">{p.name}</span>
              {p.description && <span className="truncate text-xs text-muted-foreground">{p.description}</span>}
            </span>
            {value === p.id && <Check className="ml-auto size-4 shrink-0" aria-hidden />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="gap-2">
          <Link href="/projeler"><Settings2 className="size-4" aria-hidden />{projects.length ? 'Projeleri yönet' : 'Proje oluştur'}</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
