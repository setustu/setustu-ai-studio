'use client'
// Araç kullanan işi yalnız yönetici başlatır; sunucu da aynı kuralı uygular. Yanıt gelene kadar null.
import { useEffect, useState } from 'react'
import { isAdmin, me, type Me } from '@/lib/api'

// Sayfa yenilenene kadar tek istek yeter; birçok kart ve başlık aynı yanıtı paylaşır.
let asked: Promise<Me | null> | null = null
function ask(): Promise<Me | null> {
  asked ??= me().then((m) => {
    if (m && (!m.auth || m.email)) return m
    asked = null
    return null
  })
  return asked
}

/** Girişli kişi; yanıt gelene kadar null. */
export function useMe(): Me | null {
  const [who, setWho] = useState<Me | null>(null)
  useEffect(() => {
    let live = true
    let t: ReturnType<typeof setTimeout> | undefined
    const load = () => void ask().then((r) => {
      if (!live) return
      if (r === null) t = setTimeout(load, 5000)
      else setWho(r)
    })
    load()
    return () => { live = false; clearTimeout(t) }
  }, [])
  return who
}

export function useCanWork(): boolean | null {
  const who = useMe()
  return who && isAdmin(who)
}
