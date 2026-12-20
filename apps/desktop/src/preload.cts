// Arayüz sayfasına açılan dar köprü: panel tarayıcısı ve Gateway yönetimi. Node erişimi yok.
import type { IpcRendererEvent } from 'electron'

// Kum havuzlu önyükleme CommonJS olmalı.
const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron')

type Listener = (sid: string, state: unknown) => void

contextBridge.exposeInMainWorld('setustuDesktop', {
  platform: process.platform,
  remote: process.argv.includes('--setustu-remote=1'),
  browser: {
    attach: (sid: string) => ipcRenderer.invoke('browser:attach', sid),
    detach: (sid: string) => ipcRenderer.invoke('browser:detach', sid),
    bounds: (sid: string, r: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke('browser:bounds', sid, r),
    device: (sid: string, d: { w: number; h: number; mobile: boolean } | null) => ipcRenderer.invoke('browser:device', sid, d),
    act: (sid: string, a: { type: string; url?: string }) => ipcRenderer.invoke('browser:act', sid, a),
    onState: (cb: Listener) => {
      const fn = (_e: IpcRendererEvent, sid: string, state: unknown) => cb(sid, state)
      ipcRenderer.on('browser:state', fn)
      return () => { ipcRenderer.off('browser:state', fn) }
    },
  },
  // Yerel çalışma alanları (klasörler) ve uygulama içi terminal.
  workspaces: {
    list: () => ipcRenderer.invoke('ws:list'),
    add: () => ipcRenderer.invoke('ws:add'),
    remove: (id: string) => ipcRenderer.invoke('ws:remove', id),
    rename: (id: string, name: string) => ipcRenderer.invoke('ws:rename', id, name),
    reveal: (id: string) => ipcRenderer.invoke('ws:reveal', id),
    reconnect: () => ipcRenderer.invoke('ws:reconnect'),
    onStatus: (cb: (s: string) => void) => {
      const fn = (_e: IpcRendererEvent, s: string) => cb(s)
      ipcRenderer.on('ws:status', fn)
      return () => { ipcRenderer.off('ws:status', fn) }
    },
  },
  terminal: {
    available: () => ipcRenderer.invoke('term:available'),
    list: () => ipcRenderer.invoke('term:list'),
    create: (o: { workspaceId?: string; cols?: number; rows?: number }) => ipcRenderer.invoke('term:create', o),
    write: (id: string, data: string) => ipcRenderer.invoke('term:write', id, data),
    resize: (id: string, cols: number, rows: number) => ipcRenderer.invoke('term:resize', id, cols, rows),
    close: (id: string) => ipcRenderer.invoke('term:close', id),
    onData: (cb: (id: string, chunk: string) => void) => {
      const fn = (_e: IpcRendererEvent, id: string, chunk: string) => cb(id, chunk)
      ipcRenderer.on('term:data', fn)
      return () => { ipcRenderer.off('term:data', fn) }
    },
    onExit: (cb: (id: string, code: number) => void) => {
      const fn = (_e: IpcRendererEvent, id: string, code: number) => cb(id, code)
      ipcRenderer.on('term:exit', fn)
      return () => { ipcRenderer.off('term:exit', fn) }
    },
    onAgent: (cb: (o: unknown) => void) => {
      const fn = (_e: IpcRendererEvent, o: unknown) => cb(o)
      ipcRenderer.on('term:agent', fn)
      return () => { ipcRenderer.off('term:agent', fn) }
    },
  },
  // Yerel modeller (Ollama): durum, indirme, silme; istekler köprüyle buraya gelir.
  models: {
    state: () => ipcRenderer.invoke('models:state'),
    refresh: () => ipcRenderer.invoke('models:refresh'),
    pull: (name: string) => ipcRenderer.invoke('models:pull', name),
    cancel: (name: string) => ipcRenderer.invoke('models:cancel', name),
    remove: (name: string) => ipcRenderer.invoke('models:remove', name),
    install: () => ipcRenderer.invoke('models:install'),
    onState: (cb: (state: unknown) => void) => {
      const fn = (_e: IpcRendererEvent, state: unknown) => cb(state)
      ipcRenderer.on('models:state', fn)
      return () => { ipcRenderer.off('models:state', fn) }
    },
  },
  // Yerel yedek: sunucunun şifreli gece yedeğini seçilen klasöre kaydeder.
  backup: {
    state: () => ipcRenderer.invoke('backup:state'),
    run: () => ipcRenderer.invoke('backup:run'),
    choose: () => ipcRenderer.invoke('backup:choose'),
    reveal: () => ipcRenderer.invoke('backup:reveal'),
    onState: (cb: (state: unknown) => void) => {
      const fn = (_e: IpcRendererEvent, state: unknown) => cb(state)
      ipcRenderer.on('backup:state', fn)
      return () => { ipcRenderer.off('backup:state', fn) }
    },
  },
  // Otomatik güncelleme durumu ve eylemleri.
  update: {
    state: () => ipcRenderer.invoke('update:state'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onState: (cb: (state: unknown) => void) => {
      const fn = (_e: IpcRendererEvent, state: unknown) => cb(state)
      ipcRenderer.on('update:state', fn)
      return () => { ipcRenderer.off('update:state', fn) }
    },
  },
  // Setüstü AI Gateway yönetimi (yalnız yerel sunucu kipinde). Anahtar sayfaya hiç gelmez; kopyalama ana süreçte.
  gateway: process.argv.includes('--setustu-remote=1') ? undefined : {
    state: () => ipcRenderer.invoke('gateway:state'),
    start: () => ipcRenderer.invoke('gateway:start'),
    stop: () => ipcRenderer.invoke('gateway:stop'),
    setAutostart: (on: boolean) => ipcRenderer.invoke('gateway:autostart', on),
    setApiKey: (key: string | null) => ipcRenderer.invoke('gateway:apikey', key),
    copy: (what: 'url' | 'key') => ipcRenderer.invoke('gateway:copy', what),
    models: () => ipcRenderer.invoke('gateway:models'),
    test: (model: string) => ipcRenderer.invoke('gateway:test', model),
    cancel: () => ipcRenderer.invoke('gateway:cancel'),
    login: (which: 'claude' | 'chatgpt') => ipcRenderer.invoke('gateway:login', which),
    onState: (cb: (state: unknown) => void) => {
      const fn = (_e: IpcRendererEvent, state: unknown) => cb(state)
      ipcRenderer.on('gateway:state', fn)
      return () => { ipcRenderer.off('gateway:state', fn) }
    },
  },
})
