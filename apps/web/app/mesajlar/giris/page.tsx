import { MESSENGER_NAME } from '@setustu/shared'
import { MessengerLogin } from '@/components/messenger/login'

export const metadata = { title: `Giriş · ${MESSENGER_NAME}` }

export default function MessengerLoginPage() {
  return <MessengerLogin />
}
