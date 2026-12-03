import { titleFromFileName } from './book-meta'
import type { SectionBook } from './types'

const SECTION_LENGTH = 16_000

export const isTxt = (name: string) => /\.txt$/i.test(name)

export function decodeTxt(bytes: ArrayBuffer): string {
  const [first, second, third] = new Uint8Array(bytes)
  const utf16 = first === 0xff && second === 0xfe ? 'utf-16le'
    : first === 0xfe && second === 0xff ? 'utf-16be' : undefined
  let text: string
  try {
    text = new TextDecoder(utf16 ?? 'utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Older Chinese TXT files often use GBK, a subset of GB18030.
    // A Unicode BOM identifies the encoding explicitly, so decode errors stay errors.
    const utf8Bom = first === 0xef && second === 0xbb && third === 0xbf
    if (utf16 || utf8Bom) throw new Error('无法解码此 TXT 文件，请另存为 UTF-8 后重试')
    try {
      text = new TextDecoder('gb18030', { fatal: true }).decode(bytes)
    } catch {
      throw new Error('无法解码此 TXT 文件，请另存为 UTF-8 后重试')
    }
  }
  if (text.includes('\0')) throw new Error('无法读取此 TXT 文件，请确认它是纯文本')
  if (!text.trim()) throw new Error('TXT 文件没有正文')
  return text.replace(/\r\n?/g, '\n')
}

function splitSections(text: string): string[] {
  const sections: string[] = []
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + SECTION_LENGTH, text.length)
    if (end < text.length) {
      // Prefer a line break or a space, and keep surrogate pairs together on hard wraps.
      const midpoint = start + SECTION_LENGTH / 2
      const tail = text.slice(midpoint, end)
      const lineBreak = tail.lastIndexOf('\n')
      const boundary = lineBreak >= 0 ? lineBreak : tail.lastIndexOf(' ')
      if (boundary >= 0) end = midpoint + boundary + 1
      else if (/[\uDC00-\uDFFF]/.test(text[end])) end--
    }
    sections.push(text.slice(start, end))
    start = end
  }
  return sections
}

function makeSection(text: string, index: number): SectionBook['sections'][number] {
  let url: string | undefined
  return {
    id: String(index),
    size: text.length,
    load() {
      if (url) return url
      const doc = document.implementation.createHTMLDocument()
      const style = doc.createElement('style')
      style.textContent = 'p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }'
      doc.head.append(style)
      // Separate paragraphs for sentence lookup, keeping blank lines and indentation.
      const paragraphs = text.split(/\n(?=[^\S\n]*\n)/)
      for (const [paragraphIndex, paragraph] of paragraphs.entries()) {
        const p = doc.createElement('p')
        p.textContent = paragraphIndex < paragraphs.length - 1 ? `${paragraph}\n` : paragraph
        doc.body.append(p)
      }
      url = URL.createObjectURL(new Blob(['<!doctype html>', doc.documentElement.outerHTML], {
        type: 'text/html;charset=utf-8',
      }))
      return url
    },
    unload() {
      if (url) URL.revokeObjectURL(url)
      url = undefined
    },
  }
}

export function makeTxtBook(name: string, text: string): SectionBook {
  return {
    metadata: { title: titleFromFileName(name) },
    sections: splitSections(text).map(makeSection),
    // Foliate uses these hooks to initialize progress even for books without a TOC.
    splitTOCHref: (href) => [href],
    getTOCFragment: () => null,
  }
}
