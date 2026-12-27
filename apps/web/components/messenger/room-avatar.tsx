// Sohbetin görseli: şefin portresi. Departman sohbeti köşeli çerçeve ve ekip işaretiyle ayrılır.
import { UsersRound } from 'lucide-react'
import type { Room } from '@setustu/shared'
import { ChiefAvatar } from '@/components/studio/chief'
import { cn } from '@/lib/utils'

export function RoomAvatar({ room, className }: { room: Room; className?: string }) {
  if (!room.department) return <ChiefAvatar chief={room.chief} className={className} />
  return (
    <span className={cn('relative block shrink-0', className)}>
      <ChiefAvatar chief={room.chief} className="size-full rounded-[28%]" />
      <span className="absolute -right-1 -bottom-1 grid size-[42%] min-h-4 min-w-4 max-w-8 max-h-8 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground" aria-hidden><UsersRound className="size-[62%]" /></span>
    </span>
  )
}
