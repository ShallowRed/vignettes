import type { MDCNode } from '@nuxtjs/mdc'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import headingId from '../../../site/heading-id'
import { references } from '../../../site/references'

const ROOT = join(import.meta.dirname, '../../..')
const CONTENT = join(ROOT, 'site/content')

/** The pages of the documentation site, and the references it publishes from beside the code. */
export function documentationFiles(): string[] {
  return [
    ...readdirSync(CONTENT, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.md')).map(file => join(CONTENT, file)),
    ...references.map(reference => join(ROOT, reference.file)),
  ]
}

/**
 * The source of a page of the documentation site in `locale`, by its path
 * under `/<locale>/docs`: a reference kept beside the code, or a file of
 * site/content/<locale>/docs whose folders and name carry an order prefix.
 */
export function pageSource(path: string, locale: string): string {
  const reference = references.find(entry => entry.path === `/docs${path}`)
  if (reference)
    return readFileSync(join(ROOT, reference.file), 'utf8')
  let dir = join(CONTENT, locale, 'docs')
  const segments = path.split('/').filter(Boolean)
  if (!segments.length)
    return readFileSync(join(dir, 'index.md'), 'utf8')
  for (const [index, segment] of segments.entries()) {
    const last = index === segments.length - 1
    const name = readdirSync(dir).find(entry => entry.replace(/^\d+\./, '') === (last ? `${segment}.md` : segment))
    if (!name)
      throw new Error(`no page /${locale}/docs${path}`)
    dir = join(dir, name)
  }
  return readFileSync(dir, 'utf8')
}

const parsed = new Map<string, Promise<string[]>>()

/** The ids MDC gives the headings of a page, with the plugins of the documentation site. */
export function anchors(source: string): Promise<string[]> {
  let ids = parsed.get(source)
  if (!ids) {
    ids = headingIds(source)
    parsed.set(source, ids)
  }
  return ids
}

async function headingIds(source: string): Promise<string[]> {
  const ids: string[] = []
  const visit = (node: MDCNode) => {
    if (node.type === 'element') {
      if (/^h[1-6]$/.test(node.tag) && typeof node.props?.id === 'string')
        ids.push(node.props.id)
      node.children.forEach(visit)
    }
  }
  ;(await parseMarkdown(source, { remark: { plugins: { 'heading-id': { instance: headingId } } } })).body.children.forEach(visit)
  return ids
}
