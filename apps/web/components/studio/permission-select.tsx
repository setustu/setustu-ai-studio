'use client'
// Yetki düzeyi seçici: ajanın hangi adımlarda onay bekleyeceği.
import { Hand, ShieldCheck, Zap, type LucideIcon } from 'lucide-react'
import type { Permission } from '@setustu/shared'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export const PERMISSIONS: { value: Permission; label: string; hint: string; note: string; icon: LucideIcon }[] = [
  { value: 'ask', label: 'Bana sor', icon: Hand,
    hint: 'Dosya yazmadan, komut çalıştırmadan önce sorar',
    note: 'Dosya yazma, komut çalıştırma ve para harcayan, gönderen, yayınlayan her adım onayınızı bekler.' },
  { value: 'auto', label: 'Kendin yap', icon: ShieldCheck,
    hint: 'Kendi çalışır; harcama, gönderme ve yayında sorar',
    note: 'Ajan kendi çalışır; para harcayan, gönderen ve yayınlayan adımlar onayınızı bekler.' },
  { value: 'full', label: 'Tam yetki', icon: Zap,
    hint: 'Hiçbir adımda onay beklemez',
    note: 'Tam yetki açık: ajan hiçbir adımda onay beklemez.' },
]

export function permissionInfo(p: Permission) {
  return PERMISSIONS.find((x) => x.value === p) ?? PERMISSIONS[1]!
}

export function PermissionSelect({ value, onChange, className }: { value: Permission; onChange(p: Permission): void; className?: string }) {
  const cur = permissionInfo(value)
  const Icon = cur.icon
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Permission)}>
      <SelectTrigger
        size="sm" aria-label={`Yetki: ${cur.label}`}
        className={cn('h-8 gap-1.5 border-0 shadow-none hover:bg-accent', value === 'full' && 'text-warning', className)}
      >
        <Icon className="size-3.5" aria-hidden />
        <span>{cur.label}</span>
      </SelectTrigger>
      <SelectContent className="w-72">
        {PERMISSIONS.map((p) => (
          <SelectItem key={p.value} value={p.value} className="items-start py-2">
            <p.icon className={cn('mt-0.5 size-4', p.value === 'full' && 'text-warning')} aria-hidden />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{p.label}</span>
              <span className="text-xs text-muted-foreground">{p.hint}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
