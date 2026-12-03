import MarkdownIt, { type Token } from 'markdown-it'
import { titleFromFileName } from './book-meta'
import { SECTION_LENGTH, htmlSection } from './text-book'
import { makeTxtBook } from './txt'
import type { SectionBook, TocItem } from './types'

const markdown = new MarkdownIt({ html: false })
const isExternal = (href: string) => /^(https?:\/\/|mailto:)/i.test(href)

const renderImage = markdown.renderer.rules.image
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const image = tokens[index]
  // Standalone documents can render embedded images. Show the description for other sources.
  if (/^data:image\/(gif|png|jpeg|webp);/i.test(String(image.attrGet('src')))) {
    return renderImage(tokens, index, options, env, renderer)
  }
  const alt = renderer.renderInlineAsText(image.children ?? [], options, env)
  return markdown.utils.escapeHtml(alt || '图片')
}

const CSS = `
  body { overflow-wrap: anywhere; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; }
  blockquote { margin-inline: 0; padding-inline-start: 1em; border-inline-start: 0.2em solid currentColor; }
  pre { padding: 0.6em; border: 1px solid currentColor; }
  table { border-collapse: collapse; width: 100%; }
  th, td { padding: 0.3em 0.5em; border: 1px solid currentColor; }
`

function groupBlocks(text: string, tokens: Token[]) {
  const offsets = [0]
  for (const match of text.matchAll(/\n/g)) offsets.push(match.index + 1)

  // Parse once so references can resolve across sections, then split between whole blocks.
  const groups: { offset: number; tokens: Token[] }[] = [{ offset: 0, tokens: [] }]
  let group = groups[0]
  for (const token of tokens) {
    if (token.level === 0 && token.nesting >= 0 && token.map) {
      const offset = offsets[token.map[0]]
      const previous = group.tokens.at(-1)
      if (previous && previous.type !== 'heading_close' && offset - group.offset >= SECTION_LENGTH) {
        group = { offset, tokens: [] }
        groups.push(group)
      }
    }
    group.tokens.push(token)
  }
  return groups
}

export function makeMarkdownBook(name: string, text: string): SectionBook {
  const env = {}
  const tokens = markdown.parse(text, env)
  if (!tokens.length) return makeTxtBook(name, text)

  const groups = groupBlocks(text, tokens)
  const anchors = new Map<string, { index: number; id: string }>()
  const slugCounts = new Map<string, number>()
  const toc: TocItem[] = []
  const parents: { level: number; item: TocItem }[] = []
  for (const [index, group] of groups.entries()) {
    for (const [i, token] of group.tokens.entries()) {
      if (token.type !== 'heading_open' || token.level !== 0) continue
      const inline = group.tokens[i + 1].children ?? []
      const label = markdown.renderer.renderInlineAsText(inline, markdown.options, env).replace(/\s+/g, ' ').trim()
      if (!label) continue
      const base = label.toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replace(/ /g, '-') || 'section'
      let suffix = slugCounts.get(base) ?? 0
      let slug = suffix ? `${base}-${suffix}` : base
      while (anchors.has(slug)) slug = `${base}-${++suffix}`
      slugCounts.set(base, suffix + 1)
      const id = `md-heading-${slug}`
      token.attrSet('id', id)
      anchors.set(slug, { index, id })

      const item = { label, href: `#${encodeURIComponent(slug)}` }
      const level = Number(token.tag.slice(1))
      while ((parents.at(-1)?.level ?? 0) >= level) parents.pop()
      const parent = parents.at(-1)?.item
      if (parent) (parent.subitems ??= []).push(item)
      else toc.push(item)
      parents.push({ level, item })
    }
  }

  const headingFor = (href: string) => {
    if (!href.startsWith('#')) return
    try { return anchors.get(decodeURIComponent(href.slice(1))) } catch { /* malformed fragment */ }
  }

  for (const token of tokens) {
    for (const child of token.children ?? []) {
      if (child.type !== 'link_open') continue
      const href = String(child.attrGet('href') ?? '')
      if (!isExternal(href) && !headingFor(href)) {
        child.attrs = child.attrs?.filter(([name]) => name !== 'href') ?? null
      }
    }
  }

  return {
    metadata: { title: titleFromFileName(name) },
    toc,
    sections: groups.map(({ offset, tokens: blocks }, index) => {
      const size = (groups[index + 1]?.offset ?? text.length) - offset
      return htmlSection(index, size, CSS, (doc) => {
        // Markdown-it escapes raw HTML. Only rendered tokens enter the book document.
        doc.body.innerHTML = markdown.renderer.render(blocks, markdown.options, env)
      })
    }),
    splitTOCHref(href) {
      const heading = headingFor(href)
      return heading ? [String(heading.index), heading.id] : ['']
    },
    getTOCFragment: (doc, id) => id ? doc.getElementById(id) : null,
    resolveHref(href) {
      const heading = headingFor(href)
      if (heading) return { index: heading.index, anchor: (doc) => doc.getElementById(heading.id) }
    },
    isExternal,
  }
}
