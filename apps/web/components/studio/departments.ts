// Departman = skill grubu (setustu-ai-marketing → Pazarlama). Şef bilgisi ortak pakettedir (packages/shared/src/chiefs.ts).
import { CHIEFS, DEPARTMENTS, type Chief } from '@setustu/shared'

export type { Chief }

/** Bütün Studio'nun genel şefi. */
export const HEAD_CHIEF: Chief = CHIEFS.find((c) => c.id === 'set')!

const key = (group: string) => group.replace(/^setustu-ai-/, '')

/** Departmanın görünen adı; tanınmayan grupta grubun kendi adı. */
export const deptName = (group: string) => DEPARTMENTS[key(group)] ?? key(group)

/** Departmanın şefi; yeni eklenen ve henüz şefi olmayan grupta undefined. */
export const chiefOf = (group: string): Chief | undefined => CHIEFS.find((c) => c.group === key(group))
