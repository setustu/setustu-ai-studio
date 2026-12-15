// Setüstü AI Gateway önünde aracı (relay). Gateway'in kendisine dokunmaz.
// LiteLLM (Docker) -> bu relay (host) -> Setüstü AI Gateway (127.0.0.1:8317).
// - Kendi anahtarını ister (GW_RELAY_KEY); gateway anahtarını gateway'in kendi dosyasından okur.
// - tools/tool_choice gelirse 400 döner: gateway araç çağrısını desteklemiyor.
// - Diğer alanları atar; metin parçalı içeriği düz metne çevirir.
// - usage tahmini ekler (karakter/4, "estimated": true). Gerçek token sayısı değildir.
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'

const LISTEN_HOST = process.env.RELAY_HOST || '127.0.0.1'
const LISTEN_PORT = Number(process.env.RELAY_PORT || 8318)
const UPSTREAM = 'http://127.0.0.1:8317'
const RELAY_KEY = process.env.GW_RELAY_KEY
if (!RELAY_KEY) { console.error('GW_RELAY_KEY gerekli'); process.exit(2) }
const gwKey = () => readFileSync(tmpdir() + '/setustu-gateway-' + process.getuid() + '/local.key', 'utf8')

const ALIAS = {'abonelik-haiku': 'claude-haiku', 'abonelik-sonnet': 'claude-sonnet', 'abonelik-opus': 'claude-opus'}
const est = s => Math.ceil((s || '').length / 4)

function send(res, status, data) {
  res.writeHead(status, {'content-type': 'application/json'})
  res.end(JSON.stringify(data))
}
const fail = (res, status, message) => send(res, status, {error: {message, type: 'relay_error'}})

function flatten(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content) && content.every(p => p?.type === 'text' && typeof p.text === 'string'))
    return content.map(p => p.text).join('\n')
  return null
}

createServer(async (req, res) => {
  if (req.headers.authorization !== 'Bearer ' + RELAY_KEY) return fail(res, 401, 'Geçersiz relay anahtarı')
  const path = req.url.replace(/^\/v1/, '')
  try {
    if (path === '/models' && req.method === 'GET') {
      return send(res, 200, {object: 'list', data: Object.keys(ALIAS).map(id => ({id, object: 'model', owned_by: 'setustu-gateway'}))})
    }
    if (path !== '/chat/completions' || req.method !== 'POST') return fail(res, 404, 'Bilinmeyen uç nokta')
    let raw = ''
    req.setEncoding('utf8')
    for await (const part of req) { raw += part; if (raw.length > 200000) return fail(res, 413, 'Girdi çok büyük') }
    const body = JSON.parse(raw)
    if (body.tools?.length || body.tool_choice) return fail(res, 400, 'Gateway araç çağrısını desteklemiyor; bu model yalnız metin işleri için')
    const model = ALIAS[body.model] || body.model
    const messages = (body.messages || []).map(m => ({role: m.role === 'tool' ? 'user' : m.role, content: flatten(m.content)}))
    if (messages.some(m => m.content === null)) return fail(res, 400, 'Yalnız metin içerik destekleniyor')
    const stream = !!body.stream
    const up = await fetch(UPSTREAM + '/v1/chat/completions', {
      method: 'POST',
      headers: {authorization: 'Bearer ' + gwKey(), 'content-type': 'application/json'},
      body: JSON.stringify({model, messages, stream}),
    })
    const promptTok = est(messages.map(m => m.content).join('\n'))
    if (stream) {
      res.writeHead(up.status, {'content-type': up.headers.get('content-type') || 'text/event-stream'})
      for await (const chunk of up.body) res.write(chunk)
      return res.end()
    }
    const data = await up.json()
    if (up.ok && data.choices) {
      const out = data.choices.map(c => c.message?.content || '').join('')
      data.model = body.model
      data.usage = {prompt_tokens: promptTok, completion_tokens: est(out), total_tokens: promptTok + est(out), estimated: true}
    }
    return send(res, up.status, data)
  } catch (e) {
    return fail(res, 502, 'Gateway erişilemedi: ' + (e.code || e.message))
  }
}).listen(LISTEN_PORT, LISTEN_HOST, () => console.log(`relay http://${LISTEN_HOST}:${LISTEN_PORT}/v1 -> ${UPSTREAM}`))
