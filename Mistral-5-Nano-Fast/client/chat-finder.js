'use strict'

const NanoFinder = (() => {
  const { filters, scan, pageSize, maxQuery } = NanoIndex
  const num = n => n.toLocaleString('ko-KR')

  function el(tag, cls, text) {
    const part = document.createElement(tag)
    if (cls) part.className = cls
    if (text != null) part.textContent = text
    return part
  }
  function action(cls, text, fn) {
    const btn = el('button', cls, text)
    btn.type = 'button'
    btn.addEventListener('click', fn)
    return btn
  }
  function glass() {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', 'M17.5 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM15.5 15.5 22 22M7 10h6M10 7v6')
    svg.append(path)
    return svg
  }

  function mount(trigger, getChats, choose) {
    const dlg = el('dialog', 'nano-find')
    dlg.id = 'searchChats'
    dlg.setAttribute('aria-labelledby', 'findHeading')
    const head = el('div', 'nf-head')
    const title = el('h2', null, '대화 검색')
    title.id = 'findHeading'
    const close = action('nf-close', '닫기', () => dlg.close())
    head.append(title, close)
    const field = el('div', 'nf-input')
    const input = el('input')
    input.type = 'text'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.maxLength = maxQuery
    input.enterKeyHint = 'search'
    input.placeholder = '제목, 질문, 답변 또는 파일명'
    input.setAttribute('aria-label', '대화에서 찾을 문구')
    input.setAttribute('aria-controls', 'findResults')
    const clear = action('nf-clear', '지우기', () => {
      input.value = ''
      input.focus()
      refresh()
    })
    field.append(glass(), input, clear)
    const controls = el('div', 'nf-controls')
    controls.setAttribute('role', 'group')
    controls.setAttribute('aria-label', '검색 범위')
    const status = el('p', 'nf-status')
    status.setAttribute('role', 'status')
    const results = el('ol', 'nf-results')
    results.id = 'findResults'
    results.setAttribute('aria-label', '일치하는 항목')
    const empty = el('div', 'nf-empty')
    const footer = el('div', 'nf-pages')
    const position = el('span')
    const prev = action('', '이전', () => changePage(-1))
    const next = action('', '다음', () => changePage(1))
    footer.append(prev, position, next)
    dlg.append(head, field, controls, status, empty, results, footer)
    document.body.append(dlg)
    let active = 'all', page = 0, timer = null, composing = false
    let searching = false, chooseWhenReady = false

    function changePage(direction) {
      page += direction
      refresh(true)
      input.focus()
    }
    function setFilter(key) {
      active = key
      for (const button of controls.children) {
        button.setAttribute('aria-pressed', String(button.dataset.filter === key))
      }
    }
    for (const [key, label] of Object.entries(filters)) {
      const button = action('', label, () => { setFilter(key); refresh() })
      button.dataset.filter = key
      controls.append(button)
    }
    setFilter(active)

    function clearResults() {
      clearTimeout(timer)
      chooseWhenReady = false
      searching = false
      results.replaceChildren()
      results.hidden = footer.hidden = true
      empty.hidden = false
      empty.replaceChildren()
    }
    function noResults(label, note) {
      empty.hidden = false
      empty.replaceChildren(glass(), el('strong', '', label), el('p', '', note))
    }
    function pick(hit) {
      if (!getChats().includes(hit.chat) ||
          (hit.message && hit.chat.messages[hit.index] !== hit.message)) {
        refresh()
        return
      }
      dlg.close()
      choose(hit)
    }
    function render({ rows, count, threads }) {
      searching = false
      if (count === 0) {
        status.textContent = '일치하는 항목 0건'
        noResults('검색 결과가 없습니다', '검색어를 줄이거나 검색 범위를 바꿔 보세요.')
        return
      }
      if (rows.length === 0 && page > 0) { refresh(); return }
      status.textContent = '대화 ' + num(threads) + '개 · 일치하는 항목 ' + num(count) + '건'
      empty.hidden = true
      results.hidden = false
      results.start = page * pageSize + 1
      for (const row of rows) {
        const li = el('li')
        const item = action('nf-hit', '', () => pick(row))
        const info = el('span', 'nf-info')
        const where = row.role === 'title' ? '대화 제목' : filters[row.role] + ' · ' + num(row.index + 1)
        info.append(el('span', 'nf-chat', row.chat.name), el('span', 'nf-role', where))
        const excerpt = el('span', 'nf-text')
        excerpt.append(row.before, el('mark', '', row.match), row.after)
        item.append(info, excerpt)
        li.append(item)
        results.append(li)
      }
      results.scrollTop = 0
      footer.hidden = count <= pageSize
      prev.disabled = page === 0
      next.disabled = page * pageSize + rows.length >= count
      position.textContent = num(page + 1) + ' / ' + num(Math.ceil(count / pageSize))
      if (chooseWhenReady && document.activeElement === input) pick(rows[0])
      chooseWhenReady = false
    }

    function refresh(keepPage = false, delay = 0) {
      clearResults()
      if (!keepPage) page = 0
      clear.hidden = !input.value
      if (!input.value.trim()) {
        status.textContent = '열린 대화 ' + num(getChats().length) + '개'
        noResults('현재 열린 대화에서 찾기', '검색은 이 탭 안에서만 처리합니다. 초안과 첨부 본문은 검색에서 제외합니다.')
        return
      }
      const work = scan(getChats().slice(), input.value, active, page)
      status.textContent = '찾는 중…'
      searching = true
      const step = () => {
        if (!dlg.open) return
        const end = performance.now() + 6
        do {
          const part = work.next()
          if (part.done) { render(part.value); return }
        } while (performance.now() < end)
        timer = setTimeout(step, 0)
      }
      timer = setTimeout(step, delay)
    }
    input.addEventListener('compositionstart', () => {
      composing = true
      clearResults()
      status.textContent = '입력 중…'
    })
    input.addEventListener('compositionend', () => {
      composing = false
      if (dlg.open) refresh(false, 70)
    })
    input.addEventListener('input', e => {
      if (!composing && !e.isComposing) refresh(false, 70)
    })
    dlg.addEventListener('keydown', event => {
      if (composing || event.isComposing || event.keyCode === 229) return
      if (event.target === input && event.key === 'Enter') {
        event.preventDefault()
        if (event.repeat) return
        if (searching) chooseWhenReady = true
        else results.querySelector('button')?.click()
        return
      }
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
      if (event.target !== input && !results.contains(event.target)) return
      const items = [...results.querySelectorAll('button')]
      if (!items.length) return
      event.preventDefault()
      const at = items.indexOf(event.target)
      if (event.key === 'ArrowUp' && at === 0) input.focus()
      else if (event.key === 'ArrowUp') items[at < 0 ? items.length - 1 : at - 1].focus()
      else items[Math.min(at + 1, items.length - 1)].focus()
    })
    dlg.addEventListener('cancel', e => { if (composing) e.preventDefault() })
    dlg.addEventListener('close', () => {
      if (!dlg.open) {
        composing = false
        clearResults()
        status.textContent = ''
      }
    })

    function open() {
      if (trigger.disabled || document.querySelector('dialog[open]')) return
      dlg.showModal()
      refresh(true)
      input.focus()
      input.select()
    }
    function reset() {
      if (dlg.open) dlg.close()
      clearResults()
      input.value = ''
      page = 0
      setFilter('all')
    }
    trigger.addEventListener('click', open)
    trigger.setAttribute('aria-haspopup', 'dialog')
    trigger.setAttribute('aria-controls', dlg.id)
    trigger.setAttribute('aria-keyshortcuts', 'Control+Shift+F Meta+Shift+F')
    document.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229 || e.repeat || e.altKey || trigger.disabled) return
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f' &&
          !document.querySelector('dialog[open]')) {
        e.preventDefault()
        open()
      }
    })
    return { open, reset }
  }

  // Keep the original message DOM intact. In browsers without CSS Highlights the
  // focused message boundary remains visible and the text still scrolls into view.
  function clearMark() {
    globalThis.CSS?.highlights?.delete('nano-match')
    document.querySelectorAll('.nf-target').forEach(target => {
      target.classList.remove('nf-target')
      target.removeAttribute('tabindex')
      if (target.classList.contains('msg')) target.removeAttribute('aria-label')
    })
  }
  function focusHit(target, hit, scroll, matchRoot) {
    clearMark()
    if (!target) return
    target.classList.add('nf-target')
    target.tabIndex = -1
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center', inline: 'nearest' })
    const body = matchRoot || target.querySelector('.bubble, .xr-body')
    if (!body) return
    const needle = hit.match
    const cursor = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
    const textRE = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu')
    let text
    while ((text = cursor.nextNode())) {
      const parent = text.parentElement
      if (parent.closest('button') || (hit.role === 'file' ? !parent.closest('summary, .xr-file') :
          parent.closest('details, .xr-file'))) continue
      const found = textRE.exec(text.data)
      if (!found) continue
      const range = new Range()
      range.setStart(text, found.index)
      range.setEnd(text, found.index + found[0].length)
      if (globalThis.CSS?.highlights && typeof Highlight === 'function') {
        CSS.highlights.set('nano-match', new Highlight(range))
      }
      const bounds = range.getBoundingClientRect()
      const frame = scroll.getBoundingClientRect()
      if (bounds.height && (bounds.top < frame.top || bounds.bottom > frame.bottom)) {
        scroll.scrollTop += bounds.top - frame.top - frame.height * 0.35
      }
      break
    }
  }
  return { mount, focusHit, clearMark }
})()
