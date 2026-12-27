// Departman şefinin görünümü: baş harf ya da portre, ve tanıtım kartı.
import { cn } from '@/lib/utils'
import type { Chief } from './departments'

export function ChiefAvatar({ chief, className }: { chief: Chief; className?: string }) {
  const box = cn('flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted text-xs font-semibold text-foreground', className)
  // Ad her zaman yanında yazdığı için görsel süs sayılır.
  return chief.image
    ? <img src={chief.image} alt="" className={cn(box, 'object-cover')} />
    : <span className={box} aria-hidden>{chief.name[0]}</span>
}

export function ChiefCard({ chief, role }: { chief: Chief; role: string }) {
  const rows: [string, string][] = [['Çalışma biçimi', chief.how], ['İlk sorusu', chief.asks], ['Sınırı', chief.limit]]
  if (chief.inspiredBy) rows.push(['Esin kaynağı', chief.inspiredBy])
  return (
    <section aria-label={`${role}: ${chief.name}`} className="flex flex-col gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:gap-5">
      <ChiefAvatar chief={chief} className="size-20 text-2xl" />
      <div className="grid min-w-0 flex-1 gap-3">
        <div className="grid gap-0.5">
          <h3 className="font-semibold">{chief.name} <span className="font-normal text-muted-foreground">· {role}</span></h3>
          <p className="text-sm">{chief.about}</p>
        </div>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">Ekip liderleri kurgusal karakterlerdir. İşi ajan yapar, kararı siz verirsiniz.</p>
      </div>
    </section>
  )
}
