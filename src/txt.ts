import { titleFromFileName } from './book-meta'
import { SECTION_LENGTH, htmlSection } from './text-book'
import type { SectionBook } from './types'

const CSS = 'p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }'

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
  return htmlSection(index, text.length, CSS, (doc) => {
    // Separate paragraphs for sentence lookup, keeping blank lines and indentation.
    const paragraphs = text.split(/\n(?=[^\S\n]*\n)/)
    for (const [paragraphIndex, paragraph] of paragraphs.entries()) {
      const p = doc.createElement('p')
      p.textContent = paragraphIndex < paragraphs.length - 1 ? `${paragraph}\n` : paragraph
      doc.body.append(p)
    }
  })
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
