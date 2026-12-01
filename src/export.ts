// Export cards as a tab-separated text file that Anki (2.1.55+) imports directly.
// The file header tells Anki the separator, that fields are HTML, the note type, and
// which columns hold tags and the deck, so no import settings need changing.
// Each book gets its own sub-deck (Otto生词::<title>) via a per-row deck column, so
// one file can hold several books (verified with Anki 26.09's importer).

import { normFront, selectedText, type AudioPart, type Card } from './cards'
import { findNear } from './dom'
import { formRows } from './lookup-types'

export const DECK = 'Otto生词'

/**
 * Namespace for card GUIDs, frozen at the original deck name ("EPUB生词"). The GUID must not
 * change when the visible deck name does, or cards already imported into Anki would come back
 * as duplicates. After renaming the old "EPUB生词" deck to "Otto生词" in Anki, re-imports match.
 */
const GUID_NAMESPACE = 'EPUB生词'

/** The book's part of the deck name (and of the card GUID). '::' would create deeper
 *  sub-decks, so it's flattened; the deck column is plain text (not HTML), so only
 *  tabs/newlines/quotes are removed. */
function bookDeckPart(bookTitle: string): string {
  return bookTitle.replace(/::/g, ':').replace(/[\t\r\n"]+/g, ' ').trim() || '未知书籍'
}

/** Anki deck for a book. */
export function deckName(bookTitle: string): string {
  return `${DECK}::${bookDeckPart(bookTitle)}`
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Make a value safe for one TSV field: HTML-escaped, no tabs, newlines as <br>. */
const field = (html: string) =>
  html.replace(/\t/g, ' ').replace(/\r\n|\r|\n/g, '<br>')

/** Sentence with the looked-up word in bold. */
function sentenceHtml(c: Card): string {
  // Bold the form as it appears in the sentence (the front may be a lemma like aussehen).
  const w = selectedText(c)
  const i = findNear(c.sentence, w, c.offset)
  if (i < 0) return escapeHtml(c.sentence)
  return escapeHtml(c.sentence.slice(0, i)) + '<b>' + escapeHtml(c.sentence.slice(i, i + w.length)) +
    '</b>' + escapeHtml(c.sentence.slice(i + w.length))
}

/** Audio URL for a card part, if it has uploaded audio. */
export type AudioUrls = (c: Card, part: AudioPart) => string | undefined

// Play button for hosted audio. AnkiDroid cuts <audio> elements off after a moment, but
// plays `new Audio(url)` from a click fully (tested on AnkiDroid, Anki desktop). Tapping the
// playing button stops it; another button stops the current one first. The icon and its
// background follow the card's text colour, so it shows in night mode too.
// No double quotes anywhere (attributes are single-quoted, the script uses none).
const PLAY_JS = 'var b=this,a=window.__otto;if(a){a.pause();a.__b.style.opacity=1;window.__otto=null;if(a.__b===b)return}' +
  'a=new Audio(b.dataset.src);a.__b=b;window.__otto=a;b.style.opacity=.45;' +
  'a.onended=function(){b.style.opacity=1;window.__otto=null};a.play()'
const PLAY_STYLE = 'display:inline-flex;align-items:center;justify-content:center;width:2.2em;height:2.2em;' +
  'padding:0;margin:0 .2em;vertical-align:middle;border:none;border-radius:50%;' +
  'background:rgba(128,128,128,.2);color:inherit;cursor:pointer;transition:opacity .15s'
const SPEAKER = "<svg viewBox='0 0 24 24' width='1.4em' height='1.4em' fill='currentColor' aria-hidden='true'>" +
  "<path d='M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z" +
  "M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z'/></svg>"

/** Play button for an audio URL (URL is attribute-escaped). */
export const playButton = (url: string) =>
  `<button class='otto-audio' title='朗读' data-src='${escapeHtml(url).replace(/'/g, '&#39;')}' onclick='${PLAY_JS}' style='${PLAY_STYLE}'>${SPEAKER}</button>`

export function cardBack(c: Card, sentenceAudio?: string): string {
  const parts: string[] = [`<div>${escapeHtml(c.meaning)}</div>`]
  const meta = c.pos ? escapeHtml(c.pos) : ''
  const lemma = c.lemma && c.lemma.toLowerCase() !== c.word.toLowerCase() ? `原形 ${escapeHtml(c.lemma)}` : ''
  const metaLine = [meta, lemma].filter(Boolean).join(' · ')
  if (metaLine) parts.push(`<div style='color:#888;font-size:0.9em'>${metaLine}</div>`)
  if (c.note) parts.push(`<div style='margin-top:4px'>${escapeHtml(c.note)}</div>`)
  const forms = formRows(c.forms)
  if (forms.length) {
    parts.push(`<div style='margin-top:4px;font-size:0.9em'>${
      forms.map(([label, value]) => `<span style='color:#888'>${label}</span> ${escapeHtml(value)}`).join('<br>')}</div>`)
  }
  if (c.sentence) {
    parts.push('<hr>', `<div><i>${sentenceHtml(c)}</i>${sentenceAudio ? ' ' + playButton(sentenceAudio) : ''}</div>`)
    if (c.translation) parts.push(`<div style='margin-top:4px'>${escapeHtml(c.translation)}</div>`)
  }
  if (c.book) parts.push(`<div style='color:#888;font-size:0.8em;margin-top:6px'>— ${escapeHtml(c.book)}</div>`)
  return parts.join('')
}

/** Anki tags can't contain spaces; keep letters/digits (any script), '-', '_'. */
const tag = (s: string) => s.trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 60)

/** 53-bit string hash (cyrb53), as hex. */
function hash(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

/**
 * Anki note GUID: one per (deck, front). Anki matches notes by GUID before anything else,
 * so the same front in two books (two decks) stays two notes, and re-exporting a book
 * updates its existing notes instead of adding copies. (Anki's own duplicate check
 * compares fronts across all decks, and no file header can limit it to one deck.)
 */
export const cardGuid = (c: Card) =>
  `ea-${hash(`${GUID_NAMESPACE}::${bookDeckPart(c.book)}\u0000${normFront(c.word)}`)}`

/**
 * File format: TSV everywhere except iPhone/iPad, which gets CSV — AnkiMobile is offered in
 * the iOS share sheet for .csv files, not for .tsv (forum reports; .txt was dropped in 23.10).
 * Both use Anki's text import with the same header lines and columns.
 */
export type ExportFormat = 'tsv' | 'csv'

/** CSV field: always quoted, inner quotes doubled (fields never contain raw newlines). */
const csvField = (s: string) => `"${s.replace(/"/g, '""')}"`

export function buildAnkiTsv(cards: readonly Card[]): string {
  return buildAnkiText(cards, 'tsv')
}

/**
 * @param perBookDecks true: a deck column puts each book in Otto生词::<title> (Anki then
 *   ignores the deck chosen in its import dialog for new cards). false: no deck in the file,
 *   so the user picks the deck when importing. GUIDs are the same either way, so switching
 *   modes never duplicates notes; already-imported notes are updated in their current deck.
 * @param audio URLs of uploaded audio; cards that have them get play buttons. Same GUIDs, so
 *   re-importing adds the buttons to notes already in Anki.
 */
export function buildAnkiText(cards: readonly Card[], format: ExportFormat, perBookDecks = true, audio?: AudioUrls): string {
  const lines = [
    format === 'csv' ? '#separator:comma' : '#separator:tab',
    '#html:true',
    '#notetype:Basic',
    '#tags column:3',
    ...(perBookDecks ? ['#deck column:4', '#guid column:5'] : ['#guid column:4']),
  ]
  const seen = new Set<string>()
  // Oldest first, so Anki's "new card" order follows reading order. Of cards sharing a
  // front in one book (only possible from before the duplicate rule), the oldest wins.
  for (const c of [...cards].reverse()) {
    const guid = cardGuid(c)
    if (seen.has(guid)) continue
    seen.add(guid)
    // A leading '#' would look like a header/comment line to Anki.
    const wordAudio = audio?.(c, 'word')
    const front = field(escapeHtml(c.word)).replace(/^#/, '&#35;') + (wordAudio ? ' ' + playButton(wordAudio) : '')
    const back = field(cardBack(c, audio?.(c, 'sentence')))
    const tags = ['epub-anki', c.book ? tag(c.book) : ''].filter(Boolean).join(' ')
    const row = perBookDecks ? [front, back, tags, deckName(c.book), guid] : [front, back, tags, guid]
    lines.push(format === 'csv' ? row.map(csvField).join(',') : row.join('\t'))
  }
  return lines.join('\n') + '\n'
}

/**
 * Hand the export to the user. On iPhone/iPad, use the system share sheet (Save to Files,
 * or straight into AnkiMobile): Safari's handling of downloaded blob: files is unreliable,
 * especially in home-screen apps. Elsewhere, download the file.
 * Must be called from a user gesture (the share sheet requires one).
 */
export async function saveText(filename: string, text: string, ios: boolean): Promise<void> {
  if (ios && navigator.canShare) {
    const types = filename.endsWith('.csv') ? ['text/csv', 'text/plain'] : ['text/tab-separated-values', 'text/plain']
    for (const type of types) {
      const file = new File([text], filename, { type })
      if (!navigator.canShare({ files: [file] })) continue
      try {
        await navigator.share({ files: [file] })
        return
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return // user closed the sheet
        break // sharing failed: fall back to a download
      }
    }
  }
  downloadText(filename, text)
}

export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** .tsv/.csv rather than .txt: AnkiMobile/AnkiDroid only offer to open .tsv/.csv text imports.
 *  Includes the book title when exporting a single book. */
export function exportFilename(bookTitle?: string, format: ExportFormat = 'tsv', now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`
  const name = bookTitle?.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)
  return `anki-${name || 'cards'}-${stamp}.${format}`
}
