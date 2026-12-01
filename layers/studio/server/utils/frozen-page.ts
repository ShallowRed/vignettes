import { isLoadedBundleFile } from '#shared/storage/static-s3'

/**
 * Rewrite a page of a published frozen bundle so that it loads its files from
 * the static bucket, under the address of the publication mark (`base`, which
 * ends with a slash). Each value is resolved against the page (`pagePath`,
 * inside the bundle), and rewritten when it names a file of the bundle that
 * `isLoadedBundleFile` accepts: the values of `src`, `data-src`, `srcset`,
 * `data-srcset`, `poster`, `data-background-*`, the `href` of a `<link>`, and
 * each `url()`. The `href` of a link `<a>` stays with the container, so the
 * secret address never shows in the address bar.
 */
export function withStaticBase(html: string, bundle: string, pagePath: string, base: string): string {
  const root = `/frozen/${bundle}/`
  const page = new URL(`${root}${pagePath}`, 'https://bundle.invalid')
  const rewrite = (value: string): string => {
    if (!/^(?:\.\.?\/|\/frozen\/)/.test(value))
      return value
    const url = new URL(value.replaceAll('&amp;', '&'), page)
    if (url.origin !== page.origin || !url.pathname.startsWith(root))
      return value
    const path = url.pathname.slice(root.length)
    if (!isLoadedBundleFile(decodeURIComponent(path)))
      return value
    const suffix = value.slice(value.search(/[?#]|$/))
    return `${base}${path}${suffix}`
  }
  // Only the addresses of the candidates change: a `data:` candidate holds commas.
  const rewriteSrcset = (value: string): string =>
    value.replace(/(^|[\s,])((?:\.\.?\/|\/frozen\/)[^\s,]+)/g, (_, before: string, url: string) => `${before}${rewrite(url)}`)
  const attribute = (names: string) => new RegExp(`(\\s(?:${names})=)(["'])(.*?)\\2`, 'g')

  return html
    .replace(/<link\b[^>]*>/g, tag => tag.replace(attribute('href'), (_, before: string, quote: string, value: string) => `${before}${quote}${rewrite(value)}${quote}`))
    .replace(attribute('src|data-src|poster|data-background-[\\w-]+'), (_, before: string, quote: string, value: string) => `${before}${quote}${rewrite(value)}${quote}`)
    .replace(attribute('srcset|data-srcset'), (_, before: string, quote: string, value: string) => `${before}${quote}${rewriteSrcset(value)}${quote}`)
    .replace(/url\((&quot;|["']?)([^)"'&]*)\1\)/g, (_, quote: string, value: string) => `url(${quote}${rewrite(value)}${quote})`)
}
