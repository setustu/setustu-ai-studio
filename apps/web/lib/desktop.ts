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
  /** Bu bilgisayardaki çalışma klasörleri (eski sürümlerde yok). */
  workspaces?: WorkspacesBridge
  /** Uygulama içi terminal (eski sürümlerde yok). */
  terminal?: TerminalBridge
  /** Şifreli yedeği bu bilgisayardaki klasöre otomatik kaydetme (eski sürümlerde yok). */
  backup?: LocalBackupBridge
  /** Bu bilgisayardaki Ollama modelleri (eski sürümlerde yok). */
  models?: LocalModelsBridge
}

export interface LocalModel { name: string; bytes: number; params: string | null; quant: string | null; modifiedAt: string | null }
export interface PullProgress { model: string; status: string; percent: number | null; error?: string; done?: boolean }
export interface OllamaState { running: boolean; version: string | null; host: string; models: LocalModel[]; pulls: PullProgress[]; message: string }
export interface LocalModelsBridge {
  state(): Promise<OllamaState | null>
  refresh(): Promise<OllamaState | null>
  pull(name: string): Promise<OllamaState | null>
  cancel(name: string): Promise<boolean>
  remove(name: string): Promise<OllamaState | null>
  /** Ollama indirme sayfasını sistem tarayıcısında açar. */
  install(): Promise<boolean>
  onState(cb: (s: OllamaState) => void): () => void
}

export interface LocalBackupState {
  status: 'idle' | 'checking' | 'ok' | 'none' | 'not-admin' | 'error'
  dir: string
  lastSaved: { name: string; at: string } | null
  lastCheck: string | null
  message: string
  count: number
}
export interface LocalBackupBridge {
  state(): Promise<LocalBackupState | null>
  run(): Promise<LocalBackupState | null>
  /** Klasör seçme penceresi; vazgeçilirse mevcut durum döner. */
  choose(): Promise<LocalBackupState | null>
  reveal(): Promise<boolean>
  onState(cb: (s: LocalBackupState) => void): () => void
}

export interface LocalWorkspace { id: string; name: string; path: string }
export type BridgeStatus = 'connecting' | 'online' | 'signed-out' | 'offline'
export interface WorkspacesBridge {
  list(): Promise<{ workspaces: LocalWorkspace[]; status: BridgeStatus } | null>
  add(): Promise<LocalWorkspace | null>
  remove(id: string): Promise<boolean | null>
  rename(id: string, name: string): Promise<boolean | null>
  reveal(id: string): Promise<boolean | null>
  reconnect(): Promise<boolean | null>
  onStatus(cb: (s: BridgeStatus) => void): () => void
}

export interface TerminalInfo { id: string; title: string; cwd: string; workspaceId: string | null; alive: boolean }
/** Ajanın bu bilgisayarda çalıştırdığı komutun canlı çıktısı. */
export interface AgentOutput { id: string; workspace: string; command: string; chunk?: string; done?: { exitCode: number; ms: number } }
export interface TerminalBridge {
  available(): Promise<{ ok: boolean; error: string | null } | null>
  list(): Promise<(TerminalInfo & { buffer: string })[] | null>
  create(o: { workspaceId?: string; cols?: number; rows?: number }): Promise<TerminalInfo | null>
  write(id: string, data: string): Promise<boolean | null>
  resize(id: string, cols: number, rows: number): Promise<boolean | null>
  close(id: string): Promise<boolean | null>
  onData(cb: (id: string, chunk: string) => void): () => void
  onExit(cb: (id: string, code: number) => void): () => void
  onAgent(cb: (o: AgentOutput) => void): () => void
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
