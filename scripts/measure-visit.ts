#!/usr/bin/env node
/**
 * Measure the requests a first visit sends to the server of an instance. For
 * each page, it reads the HTML, then asks for the files `loadedFiles` lists,
 * all at once on one HTTP/2 connection per origin, as a browser with an empty
 * cache does. It prints, per page, the requests that reach the page's own
 * origin, those that reach another origin, and the answers that are no success
 * (4xx, 5xx, a reset stream). With `--static <url>`, it also checks that the
 * static bucket refuses to list its objects.
 *
 * A page that needs a session (an editor page) takes the `Cookie` header of
 * `MEASURE_VISIT_COOKIE`.
 *
 * Usage: node scripts/measure-visit.ts <page url>... [--static <url>]
 */
import { connect } from 'node:http2'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

/**
 * The files a page loads at once, as absolute URLs: its `<script src>`, its
 * stylesheets, preloads and prefetches, which Chromium fetches as soon as the
 * page is idle, and the modules of its import map, which the
 * browser fetches as the entry module starts. The files a stylesheet or a
 * script asks for later (fonts, build manifest, API) are left out.
 */
export function loadedFiles(html: string, pageUrl: string): string[] {
  const urls = new Set<string>()
  const add = (value: string) => urls.add(new URL(value.replaceAll('&amp;', '&'), pageUrl).href)
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
    if (tag.startsWith('<link') && !/\brel="(?:stylesheet|modulepreload|preload|prefetch)"/.test(tag))
      continue
    const value = /\b(?:src|href)="([^"]+)"/.exec(tag)?.[1]
    if (value)
      add(value)
  }
  for (const [, map] of html.matchAll(/<script [^>]*type="importmap"[^>]*>([^<]*)<\/script>/g)) {
    for (const [, value] of map!.matchAll(/"((?:https:\/\/[^"\s/]+)?\/[^"\s]+\.js)"/g))
      add(value!)
  }
  return [...urls]
}

/** Ask for every path of one origin at once, on one HTTP/2 connection; resolve with each status. */
function statusesOverOneConnection(origin: string, paths: string[], headers: Record<string, string>): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const session = connect(origin)
    session.on('error', reject)
    Promise.all(paths.map(path => new Promise<number>((done) => {
      const stream = session.request({ ':path': path, ...headers })
      let status = 0
      stream.on('response', (response) => {
        status = Number(response[':status'])
      })
      stream.on('error', () => done(0))
      stream.on('end', () => done(status))
      stream.resume()
      stream.end()
    }))).then((statuses) => {
      session.close()
      resolve(statuses)
    }, reject)
  })
}

export interface PageMeasure {
  page: string
  ownOrigin: number
  otherOrigins: number
  failures: number
}

async function measurePage(pageUrl: string, cookie: string | undefined): Promise<PageMeasure> {
  const headers: Record<string, string> = cookie ? { cookie } : {}
  const response = await fetch(pageUrl, { headers })
  const html = await response.text()
  if (response.redirected || !response.ok)
    throw new Error(`${pageUrl} answered ${response.status} at ${response.url}; an editor page needs MEASURE_VISIT_COOKIE`)
  const files = loadedFiles(html, pageUrl)
  const byOrigin = new Map<string, string[]>()
  for (const file of files) {
    const url = new URL(file)
    byOrigin.set(url.origin, [...(byOrigin.get(url.origin) ?? []), url.pathname + url.search])
  }
  const own = new URL(pageUrl).origin
  let failures = 0
  for (const [origin, paths] of byOrigin) {
    const statuses = await statusesOverOneConnection(origin, paths, origin === own ? headers : {})
    failures += statuses.filter(status => status === 0 || status >= 400).length
  }
  return {
    page: pageUrl,
    ownOrigin: 1 + (byOrigin.get(own)?.length ?? 0),
    otherOrigins: files.length - (byOrigin.get(own)?.length ?? 0),
    failures,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const staticIndex = args.indexOf('--static')
  const staticUrl = staticIndex === -1 ? undefined : args[staticIndex + 1]
  const pages = args.filter((arg, index) => !arg.startsWith('--') && (staticIndex === -1 || index !== staticIndex + 1))
  if (pages.length === 0) {
    console.error('Usage: node scripts/measure-visit.ts <page url>... [--static <url>]')
    process.exit(2)
  }
  let failed = false
  for (const page of pages) {
    const measure = await measurePage(page, process.env.MEASURE_VISIT_COOKIE)
    failed ||= measure.failures > 0
    console.log(`${measure.page}: ${measure.ownOrigin} requests to its origin, ${measure.otherOrigins} to other origins, ${measure.failures} failed`)
  }
  if (staticUrl) {
    const listing = await fetch(staticUrl)
    failed ||= listing.status !== 403
    console.log(`${staticUrl}: the listing answers ${listing.status} (403 expected)`)
  }
  if (failed)
    process.exit(1)
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main()
