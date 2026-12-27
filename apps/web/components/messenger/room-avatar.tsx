// Sohbetin görseli: şefin portresi. Departman sohbeti köşeli çerçeve ve ekip işaretiyle ayrılır, toplantıda ilk katılımcılar üst üste durur.
import { UsersRound } from 'lucide-react'
import type { Room } from '@setustu/shared'
import { ChiefAvatar } from '@/components/studio/chief'
import { cn } from '@/lib/utils'

export function RoomAvatar({ room, className }: { room: Room; className?: string }) {
  if (room.members) {
    const [a, b] = room.members
    return (
      <span className={cn('relative block shrink-0', className)}>
        {a && <ChiefAvatar chief={a} className="absolute top-0 left-0 size-[68%]" />}
        {b && <ChiefAvatar chief={b} className="absolute right-0 bottom-0 size-[68%] border-2 border-background" />}
      </span>
    )
  }
  if (!room.department) return <ChiefAvatar chief={room.chief} className={className} />
  return (
    <span className={cn('relative block shrink-0', className)}>
      <ChiefAvatar chief={room.chief} className="size-full rounded-[28%]" />
      <span className="absolute -right-1 -bottom-1 grid size-[42%] min-h-4 min-w-4 max-w-8 max-h-8 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground" aria-hidden><UsersRound className="size-[62%]" /></span>
    </span>
  )
}
