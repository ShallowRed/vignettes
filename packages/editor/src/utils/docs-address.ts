// The addresses of the documentation, which a host builds from its help address and passes to the editor.

/**
 * The help address of the instance for an interface in `lang`: `{lang}` in
 * `helpUrl` stands for the language of the interface.
 */
export function helpAddress(helpUrl: string, lang: string): string {
  return helpUrl.replaceAll('{lang}', lang)
}

/**
 * The address of a documentation section: a path of the documentation site
 * under `helpUrl`, the help address of the instance, or a full address. An
 * instance without a help address shows no link to a path.
 */
export function docsAddress(docs: string | undefined, helpUrl: string, lang: string): string | undefined {
  if (!docs)
    return undefined
  if (/^https?:\/\//.test(docs))
    return docs
  if (!helpUrl)
    return undefined
  const base = helpAddress(helpUrl, lang)
  return new URL(docs.replace(/^\//, ''), base.endsWith('/') ? base : `${base}/`).href
}
