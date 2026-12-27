'use client'
// Toplantı açma formu: konu ve iki ile beş katılımcı.
import { useRef, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { CHIEFS, MEETING_MAX, MEETING_MIN, MEETING_TOPIC_MAX, type MeetingInput } from '@setustu/shared'
import { ChiefAvatar } from '@/components/studio/chief'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

const PEOPLE = CHIEFS.filter((c) => c.id !== 'cin')

export function NewMeeting({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange(o: boolean): void; onCreate(i: MeetingInput): Promise<void> }) {
  const [topic, setTopic] = useState('')
  const [members, setMembers] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Bağlantı koparsa yeniden deneme aynı kimlikle gider, ikinci toplantı açılmaz.
  const id = useRef('')
  const full = members.length >= MEETING_MAX
  const toggle = (c: string) => setMembers((m) => (m.includes(c) ? m.filter((x) => x !== c) : [...m, c]))
  async function create() {
    setBusy(true); setError('')
    id.current ||= crypto.randomUUID()
    try {
      await onCreate({ id: id.current, topic: topic.trim(), members })
      id.current = ''; setTopic(''); setMembers([])
    } catch (e) { setError((e as Error).message || 'Toplantı açılamadı.') } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        <SheetHeader className="px-6 pt-[max(1.5rem,env(safe-area-inset-top))]">
          <SheetTitle className="text-2xl">Toplantı aç</SheetTitle>
          <SheetDescription className="text-base">Önce herkes sırayla fikrini söyler, sonra sen yönetirsin.</SheetDescription>
        </SheetHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); void create() }}>
          <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-6 pb-4">
            <label className="grid gap-2 font-medium">Konu
              <textarea rows={3} value={topic} maxLength={MEETING_TOPIC_MAX} onChange={(e) => { id.current = ''; setTopic(e.target.value) }} placeholder="Örneğin: Yeni hizmetimizi nasıl duyuralım?"
                className="min-h-24 w-full resize-none rounded-xl border bg-transparent px-3.5 py-2.5 text-base font-normal outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />
            </label>
            <fieldset className="grid gap-1">
              <legend className="mb-1 font-medium">Katılımcılar <span className="font-normal text-muted-foreground" aria-live="polite">({members.length}/{MEETING_MAX})</span></legend>
              {PEOPLE.map((c) => {
                const on = members.includes(c.id)
                return (
                  <label key={c.id} className={cn('-mx-2 flex min-h-14 cursor-pointer items-center gap-3 rounded-xl px-2 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50', on ? 'bg-accent' : full ? 'cursor-not-allowed opacity-50' : 'hover:bg-accent')}>
                    <input type="checkbox" className="sr-only" checked={on} disabled={!on && full} onChange={() => { id.current = ''; toggle(c.id) }} />
                    <ChiefAvatar chief={c} className="size-10" />
                    <span className="min-w-0 flex-1"><span className="block font-medium">{c.name}</span><span className="block text-sm text-muted-foreground">{c.role}</span></span>
                    <span className={cn('grid size-6 place-items-center rounded-full border', on && 'border-primary bg-primary text-primary-foreground')} aria-hidden>{on && <Check className="size-4" />}</span>
                  </label>
                )
              })}
            </fieldset>
          </div>
          <div className="grid gap-2 border-t px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="h-12 text-base" disabled={busy || !topic.trim() || members.length < MEETING_MIN}>{busy && <Loader2 className="motion-safe:animate-spin" />}Toplantıyı başlat</Button>
            {members.length < MEETING_MIN && <p className="text-center text-sm text-muted-foreground">En az {MEETING_MIN} kişi seç</p>}
          </div>
        </form>
      </SheetContent>
    </Sheet>
  )
}
