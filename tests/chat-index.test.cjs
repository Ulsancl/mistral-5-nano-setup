'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { preview, scan, pageSize, maxQuery } = require('../Mistral-5-Nano-Fast/client/chat-index.js')
const chat = (name, messages) => ({ name, messages })
const user = (text, attach = []) => ({ role: 'user', text, attach })
const assistant = text => ({ role: 'assistant', text })
const search = (...args) => {
  const work = scan(...args)
  let result
  do { result = work.next() } while (!result.done)
  return result.value
}
const example = [
  chat('일정 확인', [user('다음 일정은?', [{ name: '일정표.csv', text: '첨부 전용', url: '이미지 전용' }]),
    assistant('화요일 일정, 목요일 일정')]),
  chat('주간 보고서', [assistant('다음 일정이 바뀌었습니다.')]),
]

test('one result for each matching title, message or filename', () => {
  const { rows, count, threads } = search(example, ' 일정 ')
  assert.equal(count, 5)
  assert.equal(threads, 2)
  assert.deepEqual(rows.map(r => r.role), ['title', 'user', 'file', 'assistant', 'assistant'])
  assert.deepEqual(rows.map(r => r.index), [-1, 0, 0, 1, 0])
  assert.equal(rows[2].message, example[0].messages[0])
  assert.equal(rows[2].file, example[0].messages[0].attach[0])
  for (const [key, n] of Object.entries({ user: 1, assistant: 2, file: 1, title: 1 })) {
    assert.equal(search(example, '일정', key).count, n)
  }
  assert.equal(search(example, '   ').count, 0)
})
test('filenames and messages only, no draft, payload, settings, form or attachment contents', () => {
  const c = { ...example[0], draft: '초안 전용', pending: [{ name: '미전송 전용' }],
    form: { body: '양식 전용' }, system: '시스템 전용' }
  assert.equal(search([c], '전용').count, 0)
  assert.equal(search([c], '.CSV').count, 1)
})
test('literal symbols, case, script-shaped text and emoji have no query syntax', () => {
  const text = '기호 []^$?+*(){}|.\\/ 실험 <span>대문자 ABC테스트😀</span>'
  const input = [chat('기록', [user(text)])]
  for (const value of ['[]^$?+*(){}|.\\/', '<span>', 'aBc', '😀', 'abc테스트']) {
    const row = search(input, value).rows[0]
    assert.equal(row.at, text.toLowerCase().indexOf(value.toLowerCase()))
    assert.equal(row.before, (row.at > 36 ? '…' : '') + text.slice(Math.max(0, row.at - 36), row.at))
    assert.equal(row.after, text.slice(row.at + row.match.length))
    assert.equal(row.match.toUpperCase(), value.toUpperCase())
  }
  assert.equal(search(input, '.*').count, 0)
})
test('a match straddling a large-text block remains intact and yields before finishing', () => {
  const prefix = '가'.repeat(65536 * 7 - 2)
  const s = prefix + '😀보고서' + '나'.repeat(65536)
  const work = scan([chat('문서', [assistant(s)])], '😀보고서')
  assert.equal(work.next().done, false)
  let result
  do { result = work.next() } while (!result.done)
  const hit = result.value.rows[0]
  assert.equal(hit.at, prefix.length)
  assert.equal(hit.match, '😀보고서')
  assert.equal(hit.before.length, 37)
  assert.equal(hit.after.length, 59)
  assert.equal(search([chat('문서', [assistant('😀'.repeat(65536) + '끝')])], '끝').rows[0].before.includes('�'), false)
})
test('paging counts every match while exposing at most twenty rows, without modifying the conversation', () => {
  const data = [chat('자세히', Array.from({length: 503}, (_, i) => user('답변 ' + i)))]
  const raw = JSON.stringify(data)
  const first = search(data, '답변')
  assert.equal(first.count, 503)
  assert.equal(first.rows.length, pageSize)
  const last = search(data, '답변', 'user', 25)
  assert.deepEqual(last.rows.map(r => r.index), [500, 501, 502])
  assert.equal(search(data, '답변', 'user', 26).rows.length, 0)
  assert.equal(raw, JSON.stringify(data))
})
test('shared messages identify their own thread, updates are visible on the next query', () => {
  const same = user('공유')
  const a = chat('처음', [same]), b = chat('분기', [same, assistant('아직')])
  assert.equal(search([a, b], '공유').rows[1].chat, b)
  assert.equal(search([a, b], '공유').rows[0].chat, a)
  b.messages[1].text += ' 작성 중'
  assert.equal(search([a, b], '작성').threads, 1)
  b.messages.pop()
  assert.equal(search([a, b], '작성').threads, 0)
})
test('read-only preview strips non-display fields, including data URLs and pending messages', () => {
  const raw = { format: 'nano-local-v1', name: '실험', draft: 'X', system: 'Y',
    pending: [{ name: 'P' }], messages: [user('기록', [{ name: 'a.png', url: 'data:image/...', text: 'raw' }]),
      { role: 'assistant', text: '확인', form: { body: 'private' } }] }
  const expected = { name: '실험', messages: [user('기록', [{ name: 'a.png' }]), { ...assistant('확인'), attach: [] }] }
  assert.deepEqual(preview(raw), expected)
  assert.ok(raw.messages[0].attach[0].url)
})
test('unsupported formats, roles, incorrect types and invalid controls fail closed', () => {
  const input = { format: 'nano-local-v1', name: '이름', draft: '', messages: [] }
  for (const item of [null, [], {}, { ...input, format: 'wrong' }, { ...input, name: 42 },
      ...[null, { role: 'system', text: '안내' }, user(false), user('a', [null]), user('x', [42])].map(m => ({ ...input, messages: [m] }))]) {
    assert.throws(() => preview(item), TypeError)
  }
  assert.throws(() => search([], '1', 'constructor'), RangeError)
  assert.throws(() => search([], '1', 'all', -1), RangeError)
  assert.throws(() => search([], '가'.repeat(maxQuery + 1)), RangeError)
})
