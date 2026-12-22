// Windows'ta CLI'lar (claude, codex) PATH'te .exe olarak aranır. Node güvenlik nedeniyle .cmd/.bat
// dosyalarını kabuk olmadan başlatmaz; istem metni kabuktan geçirilmez, bu yüzden yalnız .exe kullanılır.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export function resolveCommand(cmd: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): string {
  if (platform !== 'win32' || /[\\/]/.test(cmd) || /\.exe$/i.test(cmd)) return cmd
  const path = env.PATH ?? env.Path ?? ''
  for (const dir of path.split(';').filter(Boolean)) {
    const file = join(dir, `${cmd}.exe`)
    if (exists(file)) return file
  }
  return cmd
}

/** PowerShell tek tırnaklı dize: içindeki tek tırnak ikilenir. */
export const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`

/** Windows'ta PNG'yi JPEG'e çeviren PowerShell komutu (System.Drawing, ek bağımlılık yok). */
export function jpegCommand(input: string, output: string): string[] {
  const script = 'Add-Type -AssemblyName System.Drawing; '
    + `$i = [System.Drawing.Image]::FromFile(${psQuote(input)}); `
    + '$c = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq \'image/jpeg\' }; '
    + '$p = New-Object System.Drawing.Imaging.EncoderParameters(1); '
    + '$p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]90); '
    + `$i.Save(${psQuote(output)}, $c, $p); $i.Dispose()`
  return ['-NoProfile', '-NonInteractive', '-Command', script]
}

/** PNG'yi JPEG'e çeviren komut: macOS'ta sips, Windows'ta PowerShell, Linux'ta ImageMagick (sunucu imajında kurulu). */
export function toJpegCommand(platform: NodeJS.Platform, input: string, output: string): { cmd: string; args: string[] } {
  if (platform === 'win32') return { cmd: 'powershell.exe', args: jpegCommand(input, output) }
  if (platform === 'darwin') return { cmd: 'sips', args: ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', input, '--out', output] }
  return { cmd: 'convert', args: [input, '-quality', '90', output] }
}
