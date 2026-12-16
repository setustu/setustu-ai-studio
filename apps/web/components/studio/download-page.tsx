'use client'
// Masaüstü uygulaması indirme sayfası. Sürüm ve dosya adları sunucudaki güncelleme bilgisinden okunur
// (/guncelleme/latest.yml ve latest-mac.yml); giriş gerektirmez.
import { useEffect, useState } from 'react'
import { Apple, Download, Monitor } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { parseFeed, type Feed } from '@/lib/update-feed'

async function load(name: string): Promise<Feed | null> {
  const r = await fetch(`/guncelleme/${name}`, { cache: 'no-store' }).catch(() => null)
  return r?.ok ? parseFeed(await r.text()) : null
}

export function DownloadPage() {
  const [win, setWin] = useState<Feed | null | undefined>(undefined)
  const [mac, setMac] = useState<Feed | null | undefined>(undefined)
  useEffect(() => { void load('latest.yml').then(setWin); void load('latest-mac.yml').then(setMac) }, [])
  const macFile = (arch: 'arm64' | 'x64') => mac?.files.find((f) => f.endsWith(`-${arch}.dmg`)) ?? mac?.files.find((f) => f.includes(arch))
  const link = (f: string | undefined) => (f ? `/guncelleme/${f}` : undefined)

  return (
    <main className="mx-auto grid min-h-dvh max-w-2xl content-center gap-8 px-4 py-12">
      <header className="grid gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/icon-128.png" alt="" width={48} height={48} className="size-12 rounded-xl" />
        <h1 className="text-2xl font-semibold tracking-tight">Setüstü AI Studio'yu indir</h1>
        <p className="text-muted-foreground">Masaüstü uygulaması bu sunucuya bağlanır ve yeni sürüm çıktığında kendini günceller.</p>
      </header>

      <section className="grid gap-3 rounded-xl border p-5" aria-labelledby="win-h">
        <h2 id="win-h" className="flex items-center gap-2 font-medium"><Monitor className="size-4" aria-hidden />Windows</h2>
        {win === undefined ? <p className="text-sm text-muted-foreground">Yükleniyor…</p> : win ? (
          <>
            <Button asChild className="w-fit"><a href={link(win.files.find((f) => f.endsWith('.exe')))}><Download aria-hidden />Windows için indir ({win.version})</a></Button>
            <p className="text-sm text-muted-foreground">Windows 10 ve 11, 64 bit. Kurulumda "Windows kişisel bilgisayarınızı korudu" uyarısı çıkarsa Ek bilgi, ardından Yine de çalıştır'ı seç.</p>
          </>
        ) : <p className="text-sm text-muted-foreground">Windows sürümü henüz yayımlanmadı.</p>}
      </section>

      <section className="grid gap-3 rounded-xl border p-5" aria-labelledby="mac-h">
        <h2 id="mac-h" className="flex items-center gap-2 font-medium"><Apple className="size-4" aria-hidden />macOS</h2>
        {mac === undefined ? <p className="text-sm text-muted-foreground">Yükleniyor…</p> : mac ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Button asChild><a href={link(macFile('arm64'))}><Download aria-hidden />Apple Silicon (M1 ve sonrası)</a></Button>
              <Button asChild variant="outline"><a href={link(macFile('x64'))}><Download aria-hidden />Intel</a></Button>
            </div>
            <p className="text-sm text-muted-foreground">Sürüm {mac.version}, macOS 13 ve sonrası. Uygulama henüz Apple onaylı değil, ilk açılışta "doğrulanamadı" uyarısı çıkar. Uyarıyı Bitti ile kapat, Sistem Ayarları → Gizlilik ve Güvenlik'te en alttaki Yine de Aç düğmesine bas ve parolanla onayla. Bu bir kez yapılır. Mac sürümü şimdilik kendini güncelleyemiyor; yeni sürümü bu sayfadan indir.</p>
          </>
        ) : <p className="text-sm text-muted-foreground">macOS sürümü henüz yayımlanmadı.</p>}
      </section>
    </main>
  )
}
