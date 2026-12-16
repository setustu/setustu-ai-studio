// Masaüstü uygulamasının önyükleme köprüsü (apps/desktop/src/preload.cts). Web'de tanımsızdır.
import type { BrowserState } from '@setustu/shared'

export interface DesktopBridge {
  platform: string
  /** Arayüz uzak Setüstü sunucusundan geliyor. */
  remote?: boolean
  /** Otomatik güncelleme (yalnız masaüstü). */
  update?: UpdateBridge
  browser: {
    attach(sid: string): Promise<BrowserState | null>
    detach(sid: string): Promise<null>
    bounds(sid: string, r: { x: number; y: number; width: number; height: number }): Promise<null>
    device(sid: string, d: { w: number; h: number; mobile: boolean } | null): Promise<null>
    act(sid: string, a: { type: string; url?: string }): Promise<null>
    onState(cb: (sid: string, state: BrowserState) => void): () => void
  }
  /** Setüstü AI Gateway yönetimi (yalnız masaüstü). Anahtar sayfaya gelmez; yalnız maskeli hali. */
  gateway?: GatewayBridge
}

export type UpdateStatus = 'disabled' | 'idle' | 'checking' | 'downloading' | 'ready' | 'latest' | 'error'
export interface UpdateState { status: UpdateStatus; version: string; next: string | null; percent: number | null; message: string; checkedAt: string | null }
export interface UpdateBridge {
  state(): Promise<UpdateState | null>
  check(): Promise<UpdateState | null>
  install(): Promise<boolean>
  onState(cb: (s: UpdateState) => void): () => void
}

export type GatewayStatus = 'stopped' | 'starting' | 'running' | 'error'
export interface GatewayState {
  status: GatewayStatus
  message: string
  url: string | null
  port: number
  maskedKey: string | null
  autostart: boolean
  apiKeySet: boolean
  testing: boolean
}
export interface GatewayTestResult { ok: boolean; message: string; reply?: string }
export interface GatewayBridge {
  state(): Promise<GatewayState | null>
  start(): Promise<GatewayState | null>
  stop(): Promise<GatewayState | null>
  setAutostart(on: boolean): Promise<GatewayState | null>
  setApiKey(key: string | null): Promise<boolean | null>
  copy(what: 'url' | 'key'): Promise<boolean | null>
  models(): Promise<string[] | null>
  test(model: string): Promise<GatewayTestResult | null>
  cancel(): Promise<boolean | null>
  login(which: 'claude' | 'chatgpt'): Promise<boolean | null>
  onState(cb: (state: GatewayState) => void): () => void
}

declare global {
  interface Window { setustuDesktop?: DesktopBridge }
}

export function desktopBridge(): DesktopBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.setustuDesktop
}
