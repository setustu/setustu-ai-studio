import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MessengerMessage } from '@setustu/shared'
import { EMPTY, preview, reduce, type MessengerState } from './state.ts'

const msg = (seq: number, from = 'spark', over: Partial<MessengerMessage> = {}): MessengerMessage => ({ id: `m${seq}`, seq, at: '', from, kind: 'text', text: `t${seq}`, ...over })
const base = (): MessengerState => reduce(EMPTY, { type: 'overview', data: { threads: [{ chief: 'spark', last: null, unread: 0, typing: false }], meetings: [], jobs: [], specialists: [] } })
const ids = (s: MessengerState) => s.chats.spark!.messages.map((m) => m.seq)

test('gönderilen mesaj sunucudan dönünce ikilenmez', () => {
  let s = reduce(base(), { type: 'page', chief: 'spark', data: { messages: [], more: false }, older: false })
  s = reduce(s, { type: 'sending', chief: 'spark', id: 'm1', text: 't1' })
  assert.equal(s.outgoing.spark!.length, 1)
  s = reduce(s, { type: 'event', event: { type: 'message', chief: 'spark', message: msg(1, 'user') } })
  assert.equal(s.outgoing.spark!.length, 0)
  assert.deepEqual(ids(s), [1])
  assert.equal(s.threads![0]!.unread, 0)
})

test('şefin mesajı akan metnin yerine geçer ve okunmamış sayılır; kart güncellemesi sayıyı artırmaz', () => {
  let s = reduce(base(), { type: 'event', event: { type: 'delta', chief: 'spark', text: 'mer' } })
  s = reduce(s, { type: 'event', event: { type: 'delta', chief: 'spark', text: 'haba' } })
  assert.equal(s.streams.spark, 'merhaba')
  s = reduce(s, { type: 'event', event: { type: 'message', chief: 'spark', message: msg(1) } })
  assert.equal(s.streams.spark, '')
  s = reduce(s, { type: 'event', event: { type: 'message', chief: 'spark', message: msg(1, 'spark', { state: 'accepted' }) } })
  assert.equal(s.threads![0]!.unread, 1)
  assert.equal(s.threads![0]!.last!.state, 'accepted')
  s = reduce(s, { type: 'event', event: { type: 'read', chief: 'spark', seq: 1 } })
  assert.equal(s.threads![0]!.unread, 0)
})

test('bağlantı uzun süre koptuysa arada boşluk bırakılmaz', () => {
  let s = reduce(base(), { type: 'page', chief: 'spark', data: { messages: [msg(1), msg(2)], more: false }, older: false })
  s = reduce(s, { type: 'page', chief: 'spark', data: { messages: [msg(3), msg(4)], more: true }, older: false })
  assert.deepEqual(ids(s), [1, 2, 3, 4])
  assert.equal(s.chats.spark!.more, false)
  s = reduce(s, { type: 'page', chief: 'spark', data: { messages: [msg(60), msg(61)], more: true }, older: false })
  assert.deepEqual(ids(s), [60, 61])
  assert.equal(s.chats.spark!.more, true)
  s = reduce(s, { type: 'page', chief: 'spark', data: { messages: [msg(58), msg(59)], more: true }, older: true })
  assert.deepEqual(ids(s), [58, 59, 60, 61])
})

test('liste özeti biçim işaretlerini göstermez', () => {
  assert.equal(preview(msg(1, 'spark', { text: '**Merhaba**\n\n# Koray' })), 'Merhaba Koray')
  assert.equal(preview(msg(1, 'user')), 'Sen: t1')
  assert.equal(preview(msg(1, 'spark', { kind: 'job', jobStatus: 'failed', title: 'Blog' })), 'İş yarıda kaldı: Blog')
})

test('departman sohbetinde yalnız şefin mesajı akan metni bitirir', () => {
  const room = 'ekip-content'
  let s = reduce(EMPTY, { type: 'overview', data: { threads: [{ chief: room, last: null, unread: 0, typing: true }], meetings: [], jobs: [], specialists: [] } })
  s = reduce(s, { type: 'event', event: { type: 'delta', chief: room, text: 'yaz' } })
  s = reduce(s, { type: 'event', event: { type: 'message', chief: room, message: msg(1, 'setustu-copywriter', { kind: 'specialist', jobStatus: 'done' }) } })
  assert.equal(s.streams[room], 'yaz')
  s = reduce(s, { type: 'event', event: { type: 'message', chief: room, message: msg(2) } })
  assert.equal(s.streams[room], '')
  assert.equal(s.threads![0]!.unread, 2)
})

test('toplantı listeye bir kez girer, konuşanın sözü akan metnin yerine geçer, silinince kalkar', () => {
  const meeting = { id: 'toplanti-1', topic: 'Konu', members: ['spark', 'simo'], at: '', endedAt: null, queue: ['simo'], ending: false }
  let s = reduce(base(), { type: 'event', event: { type: 'meeting', meeting } })
  s = reduce(s, { type: 'event', event: { type: 'typing', chief: 'toplanti-1', on: true, who: 'simo' } })
  s = reduce(s, { type: 'event', event: { type: 'delta', chief: 'toplanti-1', text: 'ya' } })
  s = reduce(s, { type: 'event', event: { type: 'message', chief: 'toplanti-1', message: msg(1, 'user') } })
  assert.equal(s.streams['toplanti-1'], 'ya')
  s = reduce(s, { type: 'event', event: { type: 'message', chief: 'toplanti-1', message: msg(2, 'simo') } })
  s = reduce(s, { type: 'event', event: { type: 'meeting', meeting: { ...meeting, queue: [] } } })
  const t = s.threads!.filter((x) => x.chief === 'toplanti-1')
  assert.deepEqual([t.length, t[0]!.who, t[0]!.unread, s.meetings.length, s.streams['toplanti-1']], [1, 'simo', 1, 1, ''])
  s = reduce(s, { type: 'event', event: { type: 'meeting_removed', id: 'toplanti-1' } })
  assert.deepEqual([s.threads!.length, s.meetings.length], [1, 0])
})
