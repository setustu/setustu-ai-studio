// Testler için yerel IMAP sunucusu: uydurma mailleri sunar, istemcinin gönderdiği her komutu kaydeder.
import { createServer, type AddressInfo } from 'node:net'

export interface FakeMail { uid: number; raw: string; flags?: string }

export async function fakeImap(o: { pass?: string; port?: number } = {}) {
  const state = { validity: 1, mails: [] as FakeMail[], log: [] as string[], sent: [] as string[] }
  const server = createServer((c) => {
    let buf = Buffer.alloc(0)
    let append: { tag: string; size: number } | null = null
    const out = (s: string) => c.write(s + '\r\n')
    c.on('error', () => {})
    out('* OK [CAPABILITY IMAP4rev1] hazir')
    c.on('data', (d) => {
      buf = Buffer.concat([buf, d as Buffer])
      for (;;) {
        if (append) {
          if (buf.length < append.size + 2) return
          state.sent.push(buf.subarray(0, append.size).toString('utf8'))
          buf = buf.subarray(append.size + 2)
          out(`${append.tag} OK APPEND`)
          append = null
          continue
        }
        const n = buf.indexOf('\r\n')
        if (n < 0) return
        const line = buf.subarray(0, n).toString('utf8')
        buf = buf.subarray(n + 2)
        const [tag = '', ...rest] = line.split(' ')
        const cmd = rest.join(' ')
        const name = (/^uid /i.test(cmd) ? rest.slice(0, 2).join(' ') : rest[0] ?? '').toUpperCase()
        state.log.push(name === 'LOGIN' ? 'LOGIN' : cmd)
        const ok = () => out(`${tag} OK ${name}`)
        const pick = () => {
          const set = rest[2] ?? ''
          return state.mails.filter((m) => set.split(',').some((r) => { const [a, b] = r.split(':'); return b === undefined ? m.uid === Number(a) : m.uid >= Number(a) && (b === '*' || m.uid <= Number(b)) }))
        }
        if (name === 'CAPABILITY') { out('* CAPABILITY IMAP4rev1'); ok() }
        else if (name === 'LOGIN') { if (cmd.includes(o.pass ?? 'uydurma')) ok(); else out(`${tag} NO [AUTHENTICATIONFAILED] olmadi`) }
        else if (name === 'LIST' || name === 'LSUB') { out('* LIST (\\HasNoChildren) "/" INBOX'); out('* LIST (\\HasNoChildren \\Sent) "/" "Sent"'); ok() }
        else if (name === 'EXAMINE' || name === 'SELECT') {
          out(`* ${state.mails.length} EXISTS`); out('* FLAGS (\\Answered \\Seen \\Deleted)')
          out(`* OK [UIDVALIDITY ${state.validity}]`); out(`* OK [UIDNEXT ${(state.mails.at(-1)?.uid ?? 0) + 1}]`)
          out(`${tag} OK [READ-ONLY] ${name}`)
        } else if (name === 'UID SEARCH') {
          const from = Number(/(\d+):\*/.exec(cmd)?.[1] ?? 1)
          // Gerçek sunucular gibi: aralık boşsa son mail döner.
          const hit = state.mails.filter((m) => m.uid >= from)
          out(`* SEARCH ${(hit.length ? hit : state.mails.slice(-1)).map((m) => m.uid).join(' ')}`.trimEnd()); ok()
        } else if (name === 'UID FETCH') {
          for (const m of pick()) {
            const head = `* ${state.mails.indexOf(m) + 1} FETCH (UID ${m.uid} FLAGS (${m.flags ?? ''}) INTERNALDATE "28-Dec-2026 08:00:00 +0000"`
            if (/body/i.test(cmd)) { const raw = Buffer.from(m.raw); c.write(`${head} BODY[]${/<0/.test(cmd) ? '<0>' : ''} {${raw.length}}\r\n`); c.write(raw); out(')') } else out(`${head})`)
          }
          ok()
        } else if (name === 'APPEND') { append = { tag, size: Number(/\{(\d+)\+?\}$/.exec(line)?.[1]) }; out('+ devam') }
        else if (name === 'LOGOUT') { out('* BYE'); ok(); c.end() }
        else ok()
      }
    })
  })
  await new Promise<void>((r) => server.listen(o.port ?? 0, '127.0.0.1', r))
  return { state, port: (server.address() as AddressInfo).port, close: () => server.close() }
}
