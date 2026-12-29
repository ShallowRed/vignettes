import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '../..')
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')

// Permission sets of Scaleway, which the guide names and the code does not.
const SCALEWAY_PERMISSION = /^ObjectStorage(?:Objects|Buckets)(?:Read|Write|Delete)$/

const CHECKED_PATH = /^(?:\.github|docs|examples|layers|packages|plugins|presentations|scripts|server|shared|site|src|test|themes)\/\S*$/
// Files of the content directory, of a build or of a branch, which `main` does not hold.
const ABSENT_PATH = /^(?:presentations|packages\/[\w-]+\/dist|site\/\.output|test\/recette|themes\/dsfr\/fonts)(?:\/|$)/
const IDENTIFIER = /^([A-Z][a-z0-9]\w*|[a-z][a-z0-9]*[A-Z]\w*)(?:[.(<].*)?$/
const PNPM_COMMANDS = ['add', 'exec', 'install']

const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
// The READMEs that npm shows link to the repository by its address.
const REPOSITORY_FILE = /^https:\/\/github\.com\/ShallowRed\/vignettes\/(?:blob|tree)\/main\//

const paths = new Set(tracked.flatMap(withParents))

const GUIDES = tracked.filter(file => /^(?:[A-Z]+|docs\/[\w-]+|docs\/review\/\w+|packages\/[\w-]+\/README)\.md$/.test(file))
const LINKED = tracked.filter(file => /^(?:[A-Z]+|docs\/.+|(?:packages\/[\w-]+|examples|plugins)\/README)\.md$/.test(file))

const words = new Set(tracked
  .filter(file => /\.(?:ts|vue|js|mjs|json|toml|ya?ml|scss)$/.test(file) && !/^(?:test\/(?!unit\/helpers\/)|site\/content\/)|pnpm-lock/.test(file))
  .flatMap(file => read(file).match(/[A-Z_$][\w$]*/gi) ?? []))

const tasks = new Set([...read('mise.toml').matchAll(/^\[tasks\."?([\w:-]+)"?\]/gm)].map(match => match[1]!))
const scripts = Object.keys(JSON.parse(read('package.json')).scripts)

function withParents(file: string): string[] {
  const parent = dirname(file)
  return parent === '.' ? [file] : [file, ...withParents(parent)]
}

/** The paths a pattern such as `themes/<name>/` or `packages/core/src/*.ts` names. */
function isTracked(path: string): boolean {
  const source = path
    .replace(/\/$/, '')
    .replace(/<[^>]+>|\*+/g, '\0')
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replaceAll('\0', '[^/]+')
  const pattern = new RegExp(`^${source}$`)
  return paths.has(path) || [...paths].some(file => pattern.test(file))
}

const prose = (source: string) => source.replace(/^(`{3,})[^`\n]*\n[\s\S]+?^\1$/gm, '')
const inlineCode = (source: string) => [...prose(source).matchAll(/`([^`\n]+)`/g)].map(match => match[1]!)

/** The anchors GitHub gives the headings of a file. */
function headingAnchors(source: string): string[] {
  return [...prose(source).matchAll(/^#+ (.+)$/gm)]
    .map(match => match[1]!.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replaceAll(' ', '-'))
}

describe.each(LINKED)('the links of %s', (file) => {
  it('lead to a file of the repository and to one of its headings', () => {
    const broken = [...prose(read(file)).matchAll(/\]\(([^)\s]+)\)/g)]
      .map(match => match[1]!)
      .filter(target => REPOSITORY_FILE.test(target) || !/^(?:[a-z]+:|\/)/.test(target))
      .filter((target) => {
        const [path = '', anchor] = target.split('#')
        const inRepository = path.replace(REPOSITORY_FILE, '')
        const linked = path ? normalize(inRepository === path ? join(dirname(file), path) : inRepository).replace(/\/$/, '') : file
        return !paths.has(linked) || (anchor && !headingAnchors(read(linked)).includes(anchor))
      })
    expect(broken).toEqual([])
  })
})

describe.each(GUIDES)('the names that %s cites', (file) => {
  const source = read(file)

  it('are paths of the repository', () => {
    expect(inlineCode(source).filter(code => CHECKED_PATH.test(code) && !ABSENT_PATH.test(code) && !isTracked(code) && !isTracked(join(dirname(file), code)))).toEqual([])
  })

  it('are identifiers of the code', () => {
    expect(inlineCode(source).filter((code) => {
      const identifier = code.match(IDENTIFIER)?.[1]
      return identifier && !words.has(identifier) && !SCALEWAY_PERMISSION.test(identifier)
    })).toEqual([])
  })

  it('are tasks of mise.toml and scripts of package.json', () => {
    const code = [...source.matchAll(/^(`{3,})[^`\n]*\n([\s\S]+?)^\1$/gm)].map(match => match[2]!).concat(inlineCode(source)).join('\n')
    const run = [...code.matchAll(/\bmise (?:run|tasks info) ([a-z][\w:-]*)/g)].map(match => match[1]!)
    const pnpm = [...code.matchAll(/\bpnpm ([a-z][\w:-]*)/g)].map(match => match[1]!)
    expect(run.filter(name => !tasks.has(name))).toEqual([])
    expect(pnpm.filter(name => !scripts.includes(name) && !PNPM_COMMANDS.includes(name))).toEqual([])
  })
})
