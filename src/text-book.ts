import type { SectionBook } from './types'

export const SECTION_LENGTH = 16_000

export type TextFormat = 'txt' | 'md'

export function textFormat(name: string): TextFormat | undefined {
  if (/\.txt$/i.test(name)) return 'txt'
  if (/\.(md|markdown)$/i.test(name)) return 'md'
}

export function decodeText(bytes: ArrayBuffer, format: TextFormat): string {
  const [first, second, third] = new Uint8Array(bytes)
  const utf16 = first === 0xff && second === 0xfe ? 'utf-16le'
    : first === 0xfe && second === 0xff ? 'utf-16be' : undefined
  const utf8Bom = first === 0xef && second === 0xbb && third === 0xbf
  // A BOM identifies the encoding. Without one, try UTF-8 before GBK / GB18030.
  const encodings = utf16 ? [utf16] : utf8Bom ? ['utf-8'] : ['utf-8', 'gb18030']
  let text: string | undefined
  for (const encoding of encodings) {
    try {
      text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
      break
    } catch { /* try the next encoding */ }
  }
  const label = format === 'md' ? 'Markdown' : 'TXT'
  if (text === undefined) throw new Error(`无法解码此 ${label} 文件，请另存为 UTF-8 后重试`)
  if (text.includes('\0')) throw new Error(`无法读取此 ${label} 文件，请确认它是纯文本`)
  if (!text.trim()) throw new Error(`${label} 文件没有正文`)
  return text.replace(/\r\n?/g, '\n')
}

export function htmlSection(
  index: number,
  size: number,
  css: string,
  render: (doc: Document) => void,
): SectionBook['sections'][number] {
  let url: string | undefined
  return {
    id: String(index),
    size,
    load() {
      if (url) return url
      const doc = document.implementation.createHTMLDocument()
      const style = doc.createElement('style')
      style.textContent = css
      doc.head.append(style)
      render(doc)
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
