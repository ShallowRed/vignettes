import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const ROOT = join(import.meta.dirname, '../../..')

/** The files of a directory of the repository whose name matches, each with its text. */
export function sources(dir: string, extension: RegExp): Array<[string, string]> {
  return (readdirSync(join(ROOT, dir), { recursive: true }) as string[])
    .filter(file => extension.test(file))
    .map(file => [`${dir}/${file}`, readFileSync(join(ROOT, dir, file), 'utf8')])
}

/** A component as a tag may write it. */
export const kebab = (name: string) => name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '-').toLowerCase()

export function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
}
