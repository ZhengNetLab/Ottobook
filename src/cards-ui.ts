// Right-hand drawer listing saved cards, with inline edit, delete and undo.
// While a book is open it shows only that book's cards and exports them to the book's
// own Anki deck; in the library it shows every card grouped by book.

import { bookKey, cards, selectedText, type Card, type CardGroup } from './cards'
import { confirmDialog, el, formsList, highlighted } from './dom'
import { buildAnkiText, DECK, deckName, exportFilename, saveText } from './export'
import { settings } from './settings'
import { isIOS } from './platform'
import { audioEvents, ensureAll, ensureAudio, exportUrl, partState, pendingCount, playClip, type PartState } from './card-audio'
import type { AudioPart } from './cards'

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!

export interface CardsScope {
  /** bookKey() of the open book. */
  key: string
  title: string
}

export interface CardsUI {
  /** Show one book's cards (reading), or null for all cards grouped by book (library). */
  setScope(scope: CardsScope | null): void
}

const SPEAKER_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true">' +
  '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z' +
  'M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>'

const perBook = () => settings.get().deckMode === 'per-book'

export function initCardsUI(): CardsUI {
  const button = $('#cards-button')
  const count = $('#cards-count')
  const drawer = $('#cards-drawer')
  const dim = $('#cards-dim')
  const list = $('#cards-list')
  const title = $('#cards-title')
  const deckLine = $('#cards-deck')
  const warning = $('#cards-warning')
  const toast = $('#cards-toast')
  const exportBtn = $<HTMLButtonElement>('#cards-export')
  $('#cards-ios-hint').hidden = !isIOS()
  const clearBtn = $<HTMLButtonElement>('#cards-clear')

  let scope: CardsScope | null = null
  /** Card currently being edited (only one at a time). */
  let editing: string | null = null
  /** Cards repeating an older card's front in the same book (made before the duplicate rule). */
  let dupes = new Set<string>()
  let toastTimer: number | undefined

  const open = () => {
    drawer.classList.add('show')
    drawer.ariaHidden = 'false'
    dim.hidden = false
  }
  const close = () => {
    drawer.classList.remove('show')
    drawer.ariaHidden = 'true'
    dim.hidden = true
    editing = null
    render()
  }
  button.addEventListener('click', open)
  dim.addEventListener('click', close)
  $('#cards-close').addEventListener('click', close)

  const exportCards = (list: readonly Card[], bookTitle?: string) => {
    if (!list.length) return
    // iPhone/iPad: CSV, so AnkiMobile is offered in the share sheet; elsewhere TSV.
    const ios = isIOS()
    const format = ios ? 'csv' : 'tsv'
    const perBookDecks = perBook()
    // Cards whose audio isn't uploaded yet are exported without play buttons; retry them now.
    const pending = pendingCount(list)
    if (pending) {
      ensureAll(list)
      showNote(`${pending} 张卡片的语音还没上传，这次导出不带语音按钮。上传完成后重新导出即可（Anki 里会更新，不会重复）。`)
    }
    void saveText(exportFilename(bookTitle, format), buildAnkiText(list, format, perBookDecks, exportUrl), ios)
  }
  exportBtn.addEventListener('click', () => {
    if (scope) exportCards(cards.forBook(scope.key), scope.title)
    else exportCards(cards.list())
  })
  clearBtn.addEventListener('click', async () => {
    const n = scope ? cards.forBook(scope.key).length : cards.size
    if (!n) return
    const message = scope
      ? `清空《${scope.title}》的 ${n} 张卡片？还没导出的卡片会丢失。`
      : `清空全部 ${n} 张卡片（所有书）？还没导出的卡片会丢失。`
    if (!(await confirmDialog(message, '清空'))) return
    editing = null
    const snapshot = cards.clear(scope ? scope.key : null)
    showUndo(`已清空 ${n} 张卡片`, () => cards.restoreAll(snapshot))
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer.classList.contains('show') && !editing && !document.querySelector('dialog[open]')) close()
  })

  const showNote = (message: string) => {
    clearTimeout(toastTimer)
    toast.replaceChildren(message)
    toast.hidden = false
    toastTimer = window.setTimeout(() => { toast.hidden = true }, 8000)
  }

  const showUndo = (message: string, undo: () => void) => {
    clearTimeout(toastTimer)
    const btn = el('button', 'link-btn', '撤销')
    btn.addEventListener('click', () => {
      undo()
      toast.hidden = true
    })
    toast.replaceChildren(message, btn)
    toast.hidden = false
    toastTimer = window.setTimeout(() => { toast.hidden = true }, 6000)
  }

  const viewItem = (c: Card) => {
    const li = el('li', 'card-item')
    const front = el('div', 'card-front')
    front.append(el('span', 'card-word', c.word))
    const wordState = partState(c, 'word')
    const wordPlay = playBtn(wordState)
    if (wordPlay) front.append(wordPlay)
    if (c.pos) front.append(el('span', 'card-meta', c.pos))
    li.append(front, el('div', 'card-meaning', c.meaning))
    if (c.note) li.append(el('div', 'card-note', c.note))
    const forms = formsList(c.forms, 'card-forms')
    if (forms) li.append(forms)
    if (c.sentence) {
      const p = el('p', 'card-sentence')
      p.append(highlighted(c.sentence, selectedText(c), c.offset))
      const sentencePlay = playBtn(partState(c, 'sentence'))
      if (sentencePlay) p.append(' ', sentencePlay)
      li.append(p)
    }
    const audio = audioStatus(c)
    if (audio) li.append(audio)
    const foot = el('div', 'card-foot')
    if (dupes.has(c.id)) {
      const tag = el('span', 'card-dupe', '重复：本书已有同样正面，导出时跳过')
      tag.title = '同一本书里正面相同即视为重复（不论背面）。可以删掉这张，或编辑正面。'
      foot.append(tag)
    } else foot.append(el('span', 'spacer'))
    const edit = el('button', 'link-btn', '编辑')
    edit.addEventListener('click', () => {
      editing = c.id
      render()
    })
    const del = el('button', 'link-btn danger', '删除')
    del.addEventListener('click', () => {
      const removed = cards.remove(c.id)
      if (removed) showUndo(`已删除「${c.word}」`, () => cards.restore(removed))
    })
    foot.append(edit, del)
    li.append(foot)
    return li
  }

  const field = (label: string, value: string, multiline: boolean) => {
    const wrap = el('label', 'card-field')
    wrap.append(el('span', undefined, label))
    const input = multiline ? el('textarea') : el('input')
    input.value = value
    if (input instanceof HTMLTextAreaElement) input.rows = 2
    const error = el('small', 'card-field-error')
    input.addEventListener('input', () => { error.textContent = '' })
    wrap.append(input, error)
    return { wrap, input, error }
  }

  const editItem = (c: Card) => {
    const li = el('li', 'card-item editing')
    const form = el('form')
    const word = field('正面', c.word, false)
    const meaning = field('释义', c.meaning, true)
    const note = field('补充说明', c.note, true)
    const save = el('button', 'primary-btn', '保存')
    save.type = 'submit'
    const cancel = el('button', 'text-btn', '取消')
    cancel.type = 'button'
    const actions = el('div', 'card-edit-actions')
    actions.append(cancel, save)
    form.append(word.wrap, meaning.wrap, note.wrap, actions)
    li.append(form)

    const done = () => {
      editing = null
      render()
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      const w = word.input.value.trim()
      if (!w) {
        word.input.focus()
        return
      }
      // Same front in the same book = duplicate (whatever the back says).
      const clash = cards.findFront(bookKey(c), w, c.id)
      if (clash) {
        word.error.textContent = `本书已有正面为「${clash.word}」的卡片`
        word.input.focus()
        return
      }
      editing = null
      cards.update(c.id, { word: w, meaning: meaning.input.value.trim(), note: note.input.value.trim() })
      // A changed front needs new speech (the old file stays: cards in Anki may still use it).
      void ensureAudio(c.id)
    })
    cancel.addEventListener('click', done)
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        done()
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        form.requestSubmit()
      }
    })
    requestAnimationFrame(() => word.input.focus())
    return li
  }

  /** Speaker button for a part with audio on this device. */
  const playBtn = (st: PartState) => {
    if (st.kind !== 'local' && st.kind !== 'ready') return null
    const b = el('button', 'card-play')
    b.type = 'button'
    b.title = '播放'
    b.innerHTML = SPEAKER_SVG
    b.addEventListener('click', async () => {
      if (!(await playClip(st.clip))) showNote('本机找不到这段语音')
    })
    return b
  }

  /** One line about audio that isn't ready, with a button to (re)try. */
  const audioStatus = (c: Card) => {
    const parts: AudioPart[] = ['word', 'sentence']
    const states = parts.map((p) => partState(c, p))
    const has = (k: PartState['kind']) => states.some((s) => s.kind === k)
    const line = el('div', 'card-audio-status')
    const retry = (label: string) => {
      const b = el('button', 'link-btn', label)
      b.addEventListener('click', () => void ensureAudio(c.id))
      return b
    }
    const err = states.find((s) => s.kind === 'error')
    if (has('busy')) line.append('语音生成/上传中…')
    else if (err?.kind === 'error') {
      line.classList.add('error')
      line.append(`语音出错：${err.message} `, retry('重试'))
    } else if (has('missing')) line.append(retry('生成语音'))
    else if (has('local') && settings.githubConfig()) line.append('语音还没上传到 GitHub ', retry('上传'))
    else return null
    return line
  }

  const item = (c: Card) => (c.id === editing ? editItem(c) : viewItem(c))

  /** Library view: a header per book with its count, deck and its own export button. */
  const groupHeader = (g: CardGroup) => {
    const li = el('li', 'card-group')
    const text = el('div', 'card-group-text')
    text.append(el('div', 'card-group-title', `${g.title}（${g.cards.length}）`),
      el('div', 'card-group-deck', perBook() ? `牌组：${deckName(g.title)}` : '牌组：导入时自己选'))
    const exp = el('button', 'text-btn', '导出')
    exp.title = `只导出《${g.title}》的卡片`
    exp.addEventListener('click', () => exportCards(g.cards, g.title))
    li.append(text, exp)
    return li
  }

  function render() {
    dupes = cards.duplicateIds()
    warning.hidden = cards.persistent
    if (scope) {
      const mine = cards.forBook(scope.key)
      count.textContent = String(mine.length)
      count.hidden = mine.length === 0
      title.textContent = `本书卡片（${mine.length}）`
      exportBtn.textContent = '导出到 Anki'
      exportBtn.disabled = clearBtn.disabled = mine.length === 0
      clearBtn.title = '删除本书的所有卡片'
      deckLine.textContent = perBook() ? `导出到牌组：${deckName(scope.title)}` : '牌组：导入 Anki 时自己选（可在设置里改）'
      deckLine.hidden = false
      list.replaceChildren(...(mine.length
        ? mine.map(item)
        : [el('li', 'cards-empty', '这本书还没有卡片。选中词语查词后点「加入卡片」。')]))
      return
    }
    const groups = cards.groups()
    const total = cards.size
    count.textContent = String(total)
    count.hidden = total === 0
    title.textContent = `全部卡片（${total}）`
    exportBtn.textContent = '全部导出'
    exportBtn.disabled = clearBtn.disabled = total === 0
    clearBtn.title = '删除所有书的全部卡片'
    deckLine.textContent = perBook() ? `每本书导出到各自的牌组（${DECK}::书名）` : '牌组：导入 Anki 时自己选（可在设置里改）'
    deckLine.hidden = groups.length === 0
    list.replaceChildren(...(groups.length
      ? groups.flatMap((g) => [groupHeader(g), ...g.cards.map(item)])
      : [el('li', 'cards-empty', '还没有卡片。打开一本书，选中词语查词后点「加入卡片」。')]))
  }

  cards.addEventListener('change', render)
  // Audio progress: don't re-render while a card is being edited (it would drop the typing).
  audioEvents.addEventListener('change', () => { if (!editing) render() })
  settings.addEventListener('change', render)
  render()

  return {
    setScope(next) {
      scope = next
      editing = null
      render()
    },
  }
}
