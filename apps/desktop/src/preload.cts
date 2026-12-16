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
