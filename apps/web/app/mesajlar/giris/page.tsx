import { MESSENGER_NAME } from '@setustu/shared'
import { MessengerLogin } from '@/components/messenger/login'

export const metadata = { title: `Giriş · ${MESSENGER_NAME}` }

/** Telefonun üst çubuğu görselle aynı renkte dursun. */
export const viewport = { themeColor: '#10141a' }

export default function MessengerLoginPage() {
  return <MessengerLogin />
}
