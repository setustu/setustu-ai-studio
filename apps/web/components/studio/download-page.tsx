'use client'
// Masaüstü uygulaması indirme sayfası. Sürüm ve dosya adları sunucudaki güncelleme bilgisinden okunur
// (/guncelleme/latest.yml ve latest-mac.yml); giriş gerektirmez.
import { useEffect, useState } from 'react'
import { Apple, Download, Monitor, Terminal } from 'lucide-react'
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
  // Kurulum komutundaki adres: sayfanın açıldığı sunucu.
  const [origin, setOrigin] = useState('https://studio.esensogutma.com')
  useEffect(() => { setOrigin(window.location.origin) }, [])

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

      <section className="grid gap-3 rounded-xl border p-5" aria-labelledby="cli-h">
        <h2 id="cli-h" className="flex items-center gap-2 font-medium"><Terminal className="size-4" aria-hidden />Komut satırı (setustu)</h2>
        <p className="text-sm text-muted-foreground">
          Terminalden iş açar, yanıtı akıtır ve onayları sorar. Masaüstü uygulaması olmayan bilgisayarlarda (Linux sunucu, SSH oturumu)
          klasörleri ve Ollama modellerini de Studio'ya bağlar. Node.js 22 ya da üstü gerekir.
        </p>
        <p className="text-sm font-medium">macOS ve Linux:</p>
        <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 text-xs"><code>{`mkdir -p ~/.local/bin && curl -fsSL ${origin}/cli/setustu.mjs -o ~/.local/bin/setustu && chmod +x ~/.local/bin/setustu`}</code></pre>
        <p className="text-sm font-medium">Windows (PowerShell):</p>
        <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 text-xs"><code>{`curl.exe -fsSL ${origin}/cli/setustu.mjs -o $HOME\\setustu.mjs; node $HOME\\setustu.mjs giris`}</code></pre>
        <p className="text-sm text-muted-foreground">Sonra <code className="rounded bg-muted px-1">setustu giris</code> ile tarayıcıda onayla; ardından <code className="rounded bg-muted px-1">setustu "görev"</code> ya da geçerli klasörde çalışmak için <code className="rounded bg-muted px-1">setustu "görev" --burada</code>. Tüm komutlar: <code className="rounded bg-muted px-1">setustu yardim</code>. Windows'ta <code className="rounded bg-muted px-1">setustu</code> yerine <code className="rounded bg-muted px-1">node $HOME\setustu.mjs</code> yaz.</p>
        <Button asChild variant="outline" className="w-fit"><a href="/cli/setustu.mjs" download><Download aria-hidden />setustu.mjs</a></Button>
      </section>
    </main>
  )
}
