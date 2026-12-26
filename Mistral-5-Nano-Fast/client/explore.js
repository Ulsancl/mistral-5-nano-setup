'use strict'

;(() => {
  const $ = id => document.getElementById(id)
  const fmt = value => value.toLocaleString('ko-KR')
  const create = (tag, cls, text) => {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (text != null) e.textContent = text
    return e
  }
  const action = (label, run) => {
    const button = create('button', '', label)
    button.type = 'button'
    button.addEventListener('click', run)
    return button
  }
  const samples = [
    { name: '예시 · 전시 준비', messages: [
      { role: 'user', text: '전시 첫날에 준비할 자료를 정리해 줘.', attach: [{ name: '전시_일정표.csv' }] },
      { role: 'assistant', text: '오전에는 작품 배치도와 안내문을 확인합니다. 오후에는 입구에 관람 시간표를 붙이고, 안내 데스크에 행사 일정을 비치합니다.' },
      { role: 'user', text: '관람객 안내문은 어떤 순서가 좋을까?' },
      { role: 'assistant', text: '전시 제목, 관람 시간, 입구와 출구, 도슨트 일정 순서로 배치하면 입장 전에 필요한 내용을 찾기 쉽습니다.' },
    ] },
    { name: '예시 · 작업 노트', messages: [
      { role: 'user', text: '도록 표지의 첫 번째 시안을 요약해 줘.', attach: [{ name: '표지_시안.txt' }] },
      { role: 'assistant', text: '크림색 바탕에 제목을 왼쪽 상단에 두고, 오른쪽 아래에는 작품 사진을 여백 없이 배치합니다.' },
      { role: 'user', text: '전시 일정은 어디에 넣을까?' },
      { role: 'assistant', text: '뒷표지 하단에 전시 일정과 장소를 한 줄씩 적어 보세요.' },
    ] },
  ]
  const chats = []
  const pageSize = 24, chunkSize = 12000, batchSize = 20
  const capacity = 100 * 1024 * 1024
  let used = 0, active = null, page = 0, loading = false
  const reader = $('messages')
  const finder = NanoFinder.mount($('search'), () => chats, hit => {
    show(hit.chat, Math.floor(Math.max(hit.index, 0) / pageSize), hit)
  })
  $('plan').hidden = new URLSearchParams(location.search).get('from') !== 'plan'

  function controls(total, start, render, label) {
    const line = create('div', 'pages')
    let at = start
    const first = action('이전', () => go(at - 1))
    const last = action('다음', () => go(at + 1))
    const pos = create('span')
    first.setAttribute('aria-label', label + ' 이전 구간')
    last.setAttribute('aria-label', label + ' 다음 구간')
    function go(next) {
      if (next < 0 || next >= total) return
      at = next
      first.disabled = !at
      last.disabled = at === total - 1
      pos.textContent = label + ' ' + fmt(at + 1) + ' / ' + fmt(total)
      render(at)
    }
    if (total > 1) line.append(first, pos, last)
    else line.hidden = true
    go(at)
    return line
  }

  function message(m, index, hit) {
    const article = create('article', 'xr-message ' + m.role)
    const who = m.role === 'user' ? '질문' : '답변'
    const label = who + ' · ' + fmt(index + 1)
    article.setAttribute('aria-label', label)
    const body = create('div', 'xr-body')
    const text = create('div', 'xr-text')
    article.append(create('div', 'who', label), body)
    // When a match spans two pages, move the shared boundary to its start.
    // Adjacent pages still reproduce every character exactly once.
    const atText = hit && hit.role !== 'file'
    const nominal = atText ? Math.floor(hit.at / chunkSize) : 0
    const split = atText && hit.at + hit.match.length > (nominal + 1) * chunkSize
    const start = split ? nominal + 1 : nominal
    const boundary = i => {
      if (split && i === start) return hit.at
      const p = i * chunkSize
      return p > 0 && /[\uDC00-\uDFFF]/.test(m.text[p] || '') &&
        /[\uD800-\uDBFF]/.test(m.text[p - 1]) ? p - 1 : p
    }
    body.append(text, controls(Math.max(1, Math.ceil(m.text.length / chunkSize)), start, at => {
      text.textContent = m.text.slice(boundary(at), boundary(at + 1))
      if (text.isConnected) article.scrollIntoView({ block: 'start' })
    }, '본문'))
    if (m.attach?.length) {
      const files = create('div', 'files')
      const begin = hit?.file ? Math.floor(m.attach.indexOf(hit.file) / batchSize) : 0
      body.append(files, controls(Math.ceil(m.attach.length / batchSize), begin, at => {
        files.replaceChildren(...m.attach.slice(at * batchSize, (at + 1) * batchSize)
          .map(f => create('span', 'xr-file', f.name)))
      }, '첨부'))
    }
    return article
  }

  function show(chat, currentPage = 0, hit = null, move = true) {
    NanoFinder.clearMark()
    active = chat
    page = currentPage
    const total = chat.messages.length
    const start = pageSize * page
    $('title').textContent = chat.name
    $('amount').textContent = fmt(total) + '건'
    for (const [i, button] of [...$('rail').children].entries()) {
      button.setAttribute('aria-pressed', String(chats[i] === chat))
    }
    reader.replaceChildren()
    for (let i = start; i < Math.min(start + pageSize, total); i++) {
      reader.append(message(chat.messages[i], i, i === hit?.index ? hit : null))
    }
    if (!total) reader.append(create('p', 'empty', '저장된 메시지가 없습니다.'))
    reader.scrollTop = 0
    $('pages').hidden = total <= pageSize
    $('previous').disabled = !page
    $('next').disabled = start + pageSize >= total
    $('position').textContent = fmt(page + 1) + ' / ' + fmt(Math.ceil(total / pageSize))
    if (hit?.message) {
      const article = reader.children[hit.index - start]
      const label = hit.file && article.querySelectorAll('.xr-file')[hit.message.attach.indexOf(hit.file) % batchSize]
      NanoFinder.focusHit(article, hit, reader, label)
    } else if (move) {
      $('title').focus({ preventScroll: true })
      $('reader').scrollIntoView({ block: 'nearest' })
    }
  }

  function state() {
    const none = !chats.length
    $('load').disabled = loading
    $('demo').disabled = loading || chats.includes(samples[0])
    $('search').disabled = $('reset').disabled = none || loading
    $('start').hidden = !none
    $('collection').hidden = none
    $('num').textContent = fmt(chats.length)
  }
  function add(items) {
    for (const chat of items) {
      chats.push(chat)
      const button = action('', () => show(chat))
      button.append(create('span', '', chat.name), create('small', '', fmt(chat.messages.length) + '건'))
      $('rail').append(button)
    }
    state()
    if (items.length) {
      show(items[0], 0, null, false)
      $('rail').children[chats.length - items.length].scrollIntoView({ block: 'nearest' })
      document.querySelector('.toolbar').scrollIntoView({ block: 'start' })
    }
  }
  async function load(files) {
    if (loading || !files.length) return
    loading = true
    state()
    const items = []
    let over = 0, invalid = 0
    $('notice').textContent = '대화 파일을 읽고 있습니다.'
    try {
      for (const file of files) {
        if (file.size > capacity - used) { over++; continue }
        try {
          const value = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
          items.push(NanoIndex.preview(value))
          used += file.size
        } catch { invalid++ }
      }
      let status = fmt(items.length) + '개를 열었습니다.'
      if (invalid) status += ' 형식을 읽을 수 없는 파일 ' + fmt(invalid) + '개를 건너뛰었습니다.'
      if (over) status += ' 합계 100 MiB를 넘는 파일 ' + fmt(over) + '개를 건너뛰었습니다.'
      $('notice').textContent = status
    } finally {
      loading = false
      add(items)
    }
  }
  $('previous').onclick = () => show(active, page - 1)
  $('next').onclick = () => show(active, page + 1)
  $('load').onclick = () => $('json').click()
  $('json').onchange = e => {
    const files = Array.from(e.target.files)
    e.target.value = ''
    load(files)
  }
  $('demo').onclick = () => {
    $('notice').textContent = '가상의 예시 대화 2개를 열었습니다. “일정”을 검색해 보세요.'
    add(samples)
    $('search').focus({ preventScroll: true })
  }
  $('reset').onclick = () => {
    finder.reset()
    NanoFinder.clearMark()
    chats.length = used = page = 0
    active = null
    $('rail').replaceChildren()
    reader.replaceChildren()
    for (const key of ['title', 'amount', 'position']) $(key).textContent = ''
    $('notice').textContent = '대화 목록을 비웠습니다.'
    state()
    $('load').focus()
  }
  document.addEventListener('dragover', e => {
    if (e.dataTransfer.types.includes('Files')) e.preventDefault()
  })
  document.addEventListener('drop', e => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault()
      if (!document.querySelector('dialog[open]')) load(Array.from(e.dataTransfer.files))
    }
  })
  state()
})()
