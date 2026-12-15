// Sunucu adresi ve istemci: tüm sayfalar aynı istemciyi kullanır.
import { createClient } from '@setustu/shared'

export const API = process.env.NEXT_PUBLIC_STUDIO_API ?? 'http://127.0.0.1:8787'
export const api = createClient(API)
