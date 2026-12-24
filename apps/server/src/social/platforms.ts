// Platform bağlantılarının ortak yüzü. Yeni platform eklemek: SocialClient'ı uygulayan bir sınıf yazıp PLATFORMS'a eklemek.
import type { SocialPlatform } from '@setustu/shared'
import { Instagram } from './instagram.ts'

export interface Account { id: string; username: string }
export interface SocialPost { imageUrl: string; caption: string; alt: string; ai: boolean }
export interface SocialClient {
  me(): Promise<Account>
  /** Yeni anahtar ve geçerlilik süresi (saniye). */
  refresh(): Promise<{ token: string; seconds: number }>
  /** Hesaptaki son gönderilerin metinleri. */
  recent(id: string): Promise<string[]>
  /** Yayımlar ve adresini döner (okunamadıysa null). Çift gönderi olmasın diye isteği yinelememelidir. */
  publish(id: string, p: SocialPost, signal?: AbortSignal): Promise<string | null>
}

export const PLATFORMS: Partial<Record<SocialPlatform, (token: string, f?: typeof fetch) => SocialClient>> = {
  instagram: (token, f) => new Instagram(token, f),
}
