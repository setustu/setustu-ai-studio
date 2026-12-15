// Tema tercihi: açık, koyu ya da sistem. Tercih tarayıcıda saklanır.
export type ThemeMode = 'light' | 'dark' | 'system'
export const THEME_KEY = 'setustu-theme'

export function getTheme(): ThemeMode {
  const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(THEME_KEY)
  return v === 'light' || v === 'dark' ? v : 'system'
}

export function applyTheme(mode: ThemeMode): boolean {
  const dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  return dark
}

export function setTheme(mode: ThemeMode): boolean {
  if (mode === 'system') localStorage.removeItem(THEME_KEY)
  else localStorage.setItem(THEME_KEY, mode)
  return applyTheme(mode)
}

/** İlk boyamadan önce çalışan satır içi betik: tema yanıp sönmesin. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');var d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark')}catch(e){}`
