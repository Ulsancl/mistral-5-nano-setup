'use strict'

// In-memory search only. Never flatten a whole session or stringify its attachments.
const NanoIndex = (() => {
  const filters = { all: '전체', title: '제목', user: '질문', assistant: '답변', file: '파일명' }
  const pageSize = 20
  const block = 65536
  const maxQuery = 120

  function adjusted(s, pos) {
    // Do not start or end a snippet between the halves of a surrogate pair.
    if (pos > 0 && pos < s.length && /[\uDC00-\uDFFF]/.test(s[pos]) &&
        /[\uD800-\uDBFF]/.test(s[pos - 1])) return pos - 1
    return pos
  }
  function snip(s, start, length) {
    const a = adjusted(s, Math.max(0, start - 36))
    const b = adjusted(s, Math.min(s.length, start + length + 58))
    return {
      before: (a ? '…' : '') + s.slice(a, start),
      match: s.slice(start, start + length),
      after: s.slice(start + length, b) + (b < s.length ? '…' : ''),
    }
  }

  function* scan(chats, input, filter = 'all', page = 0) {
    if (!Object.hasOwn(filters, filter) || !Number.isSafeInteger(page) || page < 0) {
      throw new RangeError('검색 범위를 확인하세요.')
    }
    const query = input.trim()
    if (query.length > maxQuery) throw new RangeError('검색어가 너무 깁니다.')
    const rows = []
    let count = 0, threads = 0
    if (!query) return { rows, count, threads, page }
    const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu')
    const begin = page * pageSize
    let budget = 0
    function* locate(text, chat, role, message, index, file) {
      for (let offset = 0; offset < text.length; offset += block) {
        // The overlap covers a query straddling two chunks. Stop at the first
        // occurrence in each title, message or filename.
        const part = text.slice(offset, offset + block + query.length + 1)
        const match = re.exec(part)
        if (match) {
          if (count >= begin && rows.length < pageSize) {
            const at = match.index + offset
            rows.push({ chat, role, message, index, file, at, ...snip(text, at, match[0].length) })
          }
          count++
          break
        }
        if (part.length >= block) yield
      }
      if (++budget === 48) { budget = 0; yield }
    }

    for (const chat of chats) {
      const start = count
      if (filter === 'all' || filter === 'title') yield* locate(chat.name, chat, 'title', null, -1)
      if (filter !== 'title') {
        const end = chat.messages.length
        for (let index = 0; index < end; index++) {
          const m = chat.messages[index]
          if (!m) continue
          if (filter === 'all' || filter === m.role) yield* locate(m.text, chat, m.role, m, index)
          if (m.role === 'user' && (filter === 'all' || filter === 'file')) {
            for (const f of m.attach || []) yield* locate(f.name, chat, 'file', m, index, f)
          }
          if (++budget === 48) { budget = 0; yield }
        }
      }
      if (count > start) threads++
      if (++budget === 48) { budget = 0; yield }
    }
    return { rows, count, threads, page }
  }

  // The read-only viewer keeps visible messages and filenames. Do not retain
  // prompts, drafts, embedded images, file contents, forms or provider metadata.
  function preview(value) {
    const bad = () => { throw new TypeError('Nano 대화 형식을 확인하세요.') }
    if (!value || value.format !== 'nano-local-v1' || typeof value.name !== 'string' ||
        typeof value.draft !== 'string' || !Array.isArray(value.messages)) bad()
    const messages = value.messages.map(item => {
      if (!item || !['user', 'assistant'].includes(item.role) || typeof item.text !== 'string') bad()
      const files = item.attach ?? []
      if (!Array.isArray(files)) bad()
      const attach = files.map(file => {
        if (!file || typeof file.name !== 'string') bad()
        return { name: file.name.slice(0, 180) }
      })
      return { role: item.role, text: item.text, attach: item.role === 'user' ? attach : [] }
    })
    return { name: value.name.slice(0, 80).trim() || '불러온 대화', messages }
  }
  return { filters, pageSize, scan, maxQuery, preview }
})()
if (typeof module !== 'undefined') module.exports = NanoIndex
