'use client'
// Araç kullanan işi yalnız yönetici başlatır; sunucu da aynı kuralı uygular. Yanıt gelene kadar null.
import { useEffect, useState } from 'react'
import { isAdmin, me } from '@/lib/api'

// Sayfa yenilenene kadar tek istek yeter; birçok kart aynı yanıtı paylaşır.
let asked: Promise<boolean | null> | null = null
function ask(): Promise<boolean | null> {
  asked ??= me().then((m) => {
    if (m && (!m.auth || m.email)) return isAdmin(m)
    asked = null
    return null
  })
  return asked
}

export function useCanWork(): boolean | null {
  const [can, setCan] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    let t: ReturnType<typeof setTimeout> | undefined
    const load = () => void ask().then((r) => {
      if (!live) return
      if (r === null) t = setTimeout(load, 5000)
      else setCan(r)
    })
    load()
    return () => { live = false; clearTimeout(t) }
  }, [])
  return can
}
