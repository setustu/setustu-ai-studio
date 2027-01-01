// Kullanıcı yalıtımı: her iş, proje ve hafıza olgusu bir sahibe aittir.
// Sahibi olmayan (yalıtımdan önceki) kayıtlar yöneticinindir.

/** İsteği yapan ya da bir işin sahibi. */
export interface Viewer { id: string; admin: boolean }

/** Giriş kapalı (tek kullanıcılı yerel kurulum): her şeyi gören tek kullanıcı. */
export const LOCAL: Viewer = { id: 'yerel', admin: true }

/** Araç kullanan işi (work) yalnız yönetici başlatır ve sürdürür; üyeye araçsız sohbet açıktır. */
export const WORK_ONLY = 'İşleri yalnız yönetici başlatabilir. Sohbet modunu kullanabilirsin.'

export function canSee(owner: string | null | undefined, v: Viewer): boolean {
  return owner === v.id || ((owner === null || owner === undefined) && v.admin)
}
