'use client'
// Sunucuyla bağlantı: tek canlı akış, kopunca yeniden bağlanma ve kaçan mesajların alınması.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { findRoom, MessengerEvent, type MeetingInput } from '@setustu/shared'
import { api } from '@/lib/api'
import { clearNotices } from './push'
import { EMPTY, reduce } from './state'

const RETRY_MS = 3_000

export function useMessenger(asked: string | null) {
  const [state, dispatch] = useReducer(reduce, EMPTY)
  // Toplantılar sunucudan gelene kadar adresteki kimlik bilinmez; silinmiş toplantı hiç açılmaz.
  const room = asked ? findRoom(asked, state.meetings) : undefined
  const open = room?.id ?? null
  const [online, setOnline] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const openRef = useRef(open)
  openRef.current = open

  const loadChat = useCallback(async (chief: string, before?: number) => {
    const data = await api.messengerPage(chief, before)
    dispatch({ type: 'page', chief, data, older: before !== undefined })
  }, [])

  useEffect(() => {
    let source: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let closed = false
    const refresh = async () => {
      try {
        dispatch({ type: 'overview', data: await api.messenger() })
        if (openRef.current) await loadChat(openRef.current)
        if (!closed) setOnline(true)
      } catch { if (!closed) setOnline(false) }
    }
    const connect = () => {
      clearTimeout(timer)
      source?.close()
      source = new EventSource(api.messengerEventsUrl(), { withCredentials: true })
      // Akış açıldıktan sonra tazelenir: iki istek arasında gelen mesaj kaçmaz.
      source.addEventListener('ready', () => { void refresh() })
      source.addEventListener('messenger', (e) => {
        const p = MessengerEvent.safeParse(JSON.parse((e as MessageEvent<string>).data))
        if (p.success) dispatch({ type: 'event', event: p.data })
      })
      source.onerror = () => {
        setOnline(false)
        // Oturum düştüyse akış kalıcı kapanır; bu istek 401 alıp girişe yönlendirir.
        if (source?.readyState === EventSource.CLOSED && !closed) {
          void refresh()
          timer = setTimeout(connect, RETRY_MS)
        }
      }
    }
    // Telefon uykudan dönünce akış ölü olabilir; yeniden bağlanmak en kısa yol.
    const wake = () => { if (document.visibilityState === 'visible') connect() }
    connect()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', connect)
    return () => {
      closed = true
      clearTimeout(timer)
      source?.close()
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', connect)
    }
  }, [loadChat])

  useEffect(() => { if (open) loadChat(open).catch(() => setOnline(false)) }, [open, loadChat])

  // Açık sohbet, ekranda göründüğü sürece okunmuş sayılır.
  const thread = state.threads?.find((t) => t.chief === open)
  const unread = thread?.unread ?? 0
  const lastSeq = thread?.last?.seq ?? 0
  useEffect(() => {
    if (!open || !unread) return
    const mark = () => { if (document.visibilityState === 'visible') void api.messengerRead(open, lastSeq).catch(() => {}) }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [open, unread, lastSeq])

  useEffect(() => {
    if (!open) return
    const clear = () => { if (document.visibilityState === 'visible') void clearNotices(open).catch(() => {}) }
    clear()
    document.addEventListener('visibilitychange', clear)
    return () => document.removeEventListener('visibilitychange', clear)
  }, [open, lastSeq])

  const send = useCallback(async (chief: string, text: string, id: string = crypto.randomUUID()) => {
    dispatch({ type: 'sending', chief, id, text })
    try {
      dispatch({ type: 'event', event: { type: 'message', chief, message: await api.messengerSend(chief, { id, text }) } })
    } catch { dispatch({ type: 'send_failed', chief, id }) }
  }, [])

  /** Toplantı açar, kimliğini döndürür; hata çağırana gider. */
  const meet = useCallback(async (i: MeetingInput) => {
    const meeting = await api.messengerMeet(i)
    dispatch({ type: 'event', event: { type: 'meeting', meeting } })
    return meeting.id
  }, [])

  /** Düğme işlemleri: hata olursa ekranda anlatılır. */
  const act = useCallback(async (f: () => Promise<unknown>) => {
    setError(null)
    try { await f() } catch (e) { setError((e as Error).message || 'İşlem tamamlanamadı.') }
  }, [])

  return { ...state, room, meet, online, error, dismiss: () => setError(null), loadChat, send, act }
}

export type MessengerApi = ReturnType<typeof useMessenger>
