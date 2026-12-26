import type { DeckProblem } from '@vignettes/core/deck'
import type { OptionUsage } from '../../packages/cli/src/usage.ts'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { writeDeckArchive } from '@vignettes/archive'
import { blockChecks, checkDeck, deckArchiveEntries, deckChecks, MEDIA_SIZES, PROBLEM_CODES, problemCode, registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import { LIFECYCLE_REFUSALS } from '@vignettes/core/lifecycle-refusals'
import { mediaName } from '@vignettes/core/media'
import { afterAll, describe, expect, it, vi } from 'vitest'
import catalog from '../../layers/studio/i18n/locales/en/catalog.json' with { type: 'json' }
import manifest from '../../packages/cli/package.json' with { type: 'json' }
import { ROUTE_REFUSED } from '../../packages/cli/src/api.ts'
import { registerKnownComponents } from '../../packages/cli/src/components.ts'
import { CliError, problemMessage } from '../../packages/cli/src/messages.ts'
import { createOutput, EXIT_CODES, exitCodeOf, isInteractive } from '../../packages/cli/src/output.ts'
import { PUSH_PROBLEM_CODES } from '../../packages/cli/src/push-plan.ts'
import { readCheckAddresses } from '../../packages/cli/src/remote.ts'
import { commandHelp, COMMANDS, COMMON_OPTIONS, mainHelp } from '../../packages/cli/src/usage.ts'
import editor from '../../packages/editor/i18n/locales/en/editor.json' with { type: 'json' }
import { currentTokenAnswer, runCommand } from './helpers/cli-run.ts'
import { DEMO_CHECK_EXTENSION } from './helpers/demo-check.ts'

const CLI = resolve('packages/cli/src/cli.ts')

// Before the command line: fetch and the sockets throw, and @napi-rs/keyring
// cannot be resolved.
const OFFLINE = `data:text/javascript,${encodeURIComponent(`
import { register } from 'node:module'
import net from 'node:net'
register('data:text/javascript,' + encodeURIComponent("export async function resolve(specifier, context, next) { if (specifier.startsWith('@napi-rs/keyring')) throw Object.assign(new Error('no keyring'), { code: 'ERR_MODULE_NOT_FOUND' }); return next(specifier, context) }"))
globalThis.fetch = () => { throw new Error('fetch called') }
net.Socket.prototype.connect = () => { throw new Error('socket opened') }
`)}`

// An empty configuration folder, and none of the variables of the machine
// that name an instance or carry a token.
const CONFIG_HOME = mkdtempSync(join(tmpdir(), 'vignettes-commands-'))
afterAll(() => rmSync(CONFIG_HOME, { recursive: true }))
const ENVIRONMENT = Object.fromEntries(Object.entries(process.env).filter(([name]) => !['VIGNETTES_INSTANCE', 'VIGNETTES_TOKEN', 'CI'].includes(name)))

function vignettes(args: string[], variables: Record<string, string> = {}) {
  const env = { ...ENVIRONMENT, XDG_CONFIG_HOME: CONFIG_HOME, ...variables }
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', OFFLINE, CLI, ...args], { encoding: 'utf8', env })
  return { status, stdout, stderr }
}

describe('the options of the command line (packages/cli/src/usage.ts)', () => {
  it('gives each command the exact list of its options, the common ones apart', () => {
    expect(Object.keys(COMMON_OPTIONS)).toEqual(['json', 'help', 'version'])
    expect(Object.fromEntries(Object.entries(COMMANDS).map(([name, command]) => [name, Object.keys(command.options)]))).toEqual({
      'check': [],
      'login': ['instance', 'name', 'token-stdin'],
      'logout': ['instance', 'local'],
      'whoami': ['instance'],
      'list': ['instance', 'space'],
      'folders': ['instance', 'space'],
      'create-folder': ['title', 'instance', 'space'],
      'default-folder': ['clear', 'instance', 'space'],
      'push': ['slug', 'folder', 'dry-run', 'force', 'instance', 'space'],
      'pull': ['draft', 'out', 'force', 'instance', 'space'],
      'freeze': ['bundle', 'archive', 'instance', 'space'],
      'unfreeze': ['instance', 'space'],
      'set': ['folder', 'no-folder', 'alias', 'no-alias', 'family', 'no-family', 'variant', 'no-variant', 'replaced-by', 'no-replaced-by', 'dry-run', 'instance', 'space'],
      'comments': ['status', 'instance', 'space'],
      'comments reply': ['instance', 'space'],
      'comments resolve': ['reply', 'reopen', 'instance', 'space'],
    })
  })

  it('gives no option a token: login reads it from a masked question or from the standard input', () => {
    const options = Object.values(COMMANDS).flatMap(command => Object.entries(command.options) as [string, OptionUsage][])
    expect(options.filter(([name]) => /token|secret|password|key/i.test(name))).toEqual([['token-stdin', expect.objectContaining({ type: 'boolean' })]])
    for (const [name, option] of options)
      expect(option.type === 'boolean' || ['instance', 'space', 'name', 'slug', 'folder', 'alias', 'out', 'title', 'bundle', 'family', 'variant', 'replaced-by', 'status', 'reply'].includes(name), name).toBe(true)
  })

  it('names each command and each option in the README, which the documentation site publishes', () => {
    const readme = readFileSync(resolve('packages/cli/README.md'), 'utf8')
    const options = [...Object.keys(COMMON_OPTIONS), ...Object.values(COMMANDS).flatMap(command => Object.keys(command.options))]
    const named = (text: string) => new RegExp(`${text}(?![\\w-])`).test(readme)
    expect(Object.keys(COMMANDS).filter(name => !named(`vignettes ${name}`))).toEqual([])
    expect([...new Set(options)].filter(name => !named(`--${name}`))).toEqual([])
  })
})

describe('the entry point (packages/cli/src/cli.ts)', () => {
  it('reads the command at the first argument that is not an option', () => {
    expect(JSON.parse(vignettes(['--json', 'check', 'a.md']).stdout)).toMatchObject({ command: 'check', error: { code: 'missing-file' } })
  })

  it('answers --version and --help with code 0', () => {
    expect(vignettes(['--version'])).toMatchObject({ status: 0, stdout: `${manifest.version}\n` })
    const help = vignettes(['--help'])
    expect(help.status).toBe(0)
    for (const name of Object.keys(COMMANDS))
      expect(help.stdout).toContain(`  ${name} `)
    expect(vignettes(['check', '--help']).stdout).toMatch(/^Usage: vignettes check <file…> \[options\]/)
    expect(vignettes(['login', '--help']).stdout).toMatch(/^Usage: vignettes login \[options\][\s\S]*--instance <origin or name>[\s\S]*--token-stdin /)
    expect(vignettes(['comments', '--help']).stdout).toMatch(/^Usage: vignettes comments <slug> \[options\][\s\S]*--status <open\|resolved\|all>/)
    expect(vignettes(['comments', 'reply', '--help']).stdout).toMatch(/^Usage: vignettes comments reply <slug> <id> <message> \[options\]/)
    expect(vignettes(['comments', 'resolve', '--help']).stdout).toMatch(/^Usage: vignettes comments resolve <slug> <id> \[options\][\s\S]*--reply <message>[\s\S]*--reopen/)
  })

  it('keeps the help within the width of the terminal, one line for each command of the list', () => {
    const list = mainHelp().split('\n\n')[1]!.split('\n').slice(1)
    expect(list).toHaveLength(Object.keys(COMMANDS).length)
    for (const columns of [undefined, 60, 200]) {
      const helps = [mainHelp(columns), ...Object.keys(COMMANDS).map(name => commandHelp(name as keyof typeof COMMANDS, columns))]
      const widest = Math.max(...helps.join('\n').split('\n').filter(line => !line.startsWith('Usage:')).map(line => line.length))
      expect(widest).toBeLessThanOrEqual(Math.min(columns ?? 80, 100))
    }
  })

  it('disambiguates comments subcommands from a single deck slug named reply or resolve', () => {
    expect(JSON.parse(vignettes(['comments', 'reply', '--json']).stdout)).toMatchObject({ command: 'comments', error: { code: 'missing-instance' } })
    expect(JSON.parse(vignettes(['comments', 'reply', '--json', '--']).stdout)).toMatchObject({ command: 'comments', error: { code: 'missing-instance' } })
    expect(JSON.parse(vignettes(['comments', 'resolve', '--status', 'all', '--json']).stdout)).toMatchObject({ command: 'comments', error: { code: 'missing-instance' } })
    expect(JSON.parse(vignettes(['comments', '--json', 'resolve', '--', 'talk', '42']).stdout)).toMatchObject({ command: 'comments resolve', error: { code: 'missing-instance' } })
    expect(JSON.parse(vignettes(['comments', '--json', 'reply', '--', 'talk', '42', 'hello']).stdout)).toMatchObject({ command: 'comments reply', error: { code: 'missing-instance' } })
    expect(JSON.parse(vignettes(['comments', '--json', 'reply', '--', '--help']).stdout)).toMatchObject({ command: 'comments reply', error: { code: 'missing-operand', message: expect.stringContaining('<id>') } })
    expect(JSON.parse(vignettes(['comments', 'reply', 'talk', '42', '--json']).stdout)).toMatchObject({ command: 'comments reply', error: { code: 'missing-operand', message: expect.stringContaining('<message>') } })
    expect(JSON.parse(vignettes(['comments', 'resolve', '--reopen', '--json']).stdout)).toMatchObject({ command: 'comments resolve', error: { code: 'missing-operand', message: expect.stringContaining('<slug>') } })
    expect(JSON.parse(vignettes(['comments', 'reply', 'talk', '42', 'ok', 'extra', '--json']).stdout)).toMatchObject({ command: 'comments reply', error: { code: 'unexpected-operand' } })
    expect(JSON.parse(vignettes(['comments reply', 'talk', '42', 'ok', '--json']).stdout)).toMatchObject({ command: null, error: { code: 'unknown-command' } })
  })

  it.each([
    [['login', '--instance', 'https://studio.example.test'], {}],
    [['login', '--instance', 'https://studio.example.test'], { CI: '1' }],
    [['login', '--instance', 'https://studio.example.test', '--json'], {}],
  ])('asks no question for %j with %j and no terminal, and names --token-stdin', (args, variables) => {
    const { status, stdout, stderr } = vignettes(args, variables)
    expect(status).toBe(EXIT_CODES.usage)
    if (args.includes('--json'))
      expect(JSON.parse(stdout)).toMatchObject({ instance: null, error: { code: 'missing-token', message: expect.stringContaining('--token-stdin') } })
    else
      expect(stderr).toContain('--token-stdin')
  })

  it('refuses logout while VIGNETTES_TOKEN is set, and does not write the token', () => {
    const token = 'vgt_made-up-secret-of-the-variable'
    const { status, stdout, stderr } = vignettes(['logout', '--instance', 'https://studio.example.test'], { VIGNETTES_TOKEN: token })
    expect(status).toBe(EXIT_CODES.usage)
    expect(stderr).toContain('VIGNETTES_TOKEN is set')
    expect(stdout + stderr).not.toContain(token)
  })

  it.each([
    [['--bogus'], '“--bogus”'],
    [['check', '--token', 'abc'], '“--token”'],
    [['login', '--token', 'abc'], '“--token”'],
    [['whoami', '--token=abc'], '“--token”'],
    [['logout', '--name', 'studio'], '“--name”'],
    [['bogus'], '“bogus”'],
    [['--instance', 'staging', 'whoami'], 'No registered instance is named “staging”'],
    [['whoami', '--instance'], '“--instance”'],
    [['whoami'], '--instance'],
    [['login', '--token-stdin', '--instance', 'http://studio.example.test'], 'https://'],
    [['--json=yes'], '“--json”'],
    [['check'], '<file>'],
    [['set', '--no-family'], '<slug>'],
    [['set', 'talk'], '--folder, --alias, --family, --variant or --replaced-by'],
    [['set', 'talk', '--folder', 'vrac', '--no-folder'], '--folder and --no-folder'],
    [['set', 'talk', '--alias', 'talk', '--no-alias'], '--alias and --no-alias'],
    [['set', 'talk', '--family', 'Conf', '--no-family'], '--family and --no-family'],
    [['set', 'talk', '--variant', 'FR', '--no-variant'], '--variant and --no-variant'],
    [['set', 'talk', '--replaced-by', 'talk-2027', '--no-replaced-by'], '--replaced-by and --no-replaced-by'],
    [['set', 'talk', '../other', '--no-family'], '“../other”'],
    [['set', 'first', 'second', '--alias', 'shared'], '--alias sets the stable address of a single deck'],
    [['set', 'talk', '--alias', 'talk 2027'], '“talk 2027”'],
    [['set', 'talk', '--replaced-by', 'talk 2027'], '“talk 2027”'],
    [['set', 'talk', '--folder', '../vrac'], '“../vrac” cannot name a folder'],
    [['set', 'talk', '--no-folders'], '“--no-folders”'],
    [['set', ...Array.from({ length: 300 }, (_, index) => `deck-${index}`), '--no-family'], 'up to 301 requests'],
    [[], 'Name a command'],
    [['--', 'check'], 'Name a command'],
  ])('stops %j with code 2 and a message that names %s', (args, named) => {
    const { status, stdout, stderr } = vignettes(args)
    expect(status).toBe(EXIT_CODES.usage)
    expect(stdout).toBe('')
    expect(stderr).toContain(named)
  })

  it.each([
    ['create-folder', 'vrac', 'notes'],
    ['default-folder', 'vrac', 'notes'],
  ])('stops %s with a second operand before any request, with code 2', (command, ...operands) => {
    const run = vignettes([command, ...operands, '--instance', 'https://studio.example.test', '--json'], { VIGNETTES_TOKEN: 'vgt_made-up-secret-of-the-operand-tests' })
    expect(run.status).toBe(EXIT_CODES.usage)
    expect(JSON.parse(run.stdout)).toMatchObject({ command, error: { code: 'unexpected-operand', message: expect.stringContaining('“notes”') } })
  })

  it.each([
    ['a reply', ['comments', 'reply', 'talk', '0', '- fixed the header'], 'unknown-option', /write -- before a message that starts with a dash\.$/],
    ['a reply that follows --', ['comments', 'reply', 'talk', '0', '--', '- fixed the header'], 'invalid-comment-id', /“0”/],
    ['the value of --reply', ['comments', 'resolve', 'talk', '0', '--reply', '- fixed the header'], 'missing-option-value', /or --reply=<value> for one that starts with a dash\.$/],
    ['the value of --reply=', ['comments', 'resolve', 'talk', '0', '--reply=- fixed the header'], 'invalid-comment-id', /“0”/],
  ])('says how to write %s when it starts with a dash', (_, [command, ...args], code, message) => {
    const run = vignettes([command!, '--json', ...args])
    expect(run.status).toBe(EXIT_CODES.usage)
    expect(JSON.parse(run.stdout).error).toEqual({ code, message: expect.stringMatching(message) })
  })

  it('writes one JSON document on the standard output with --json, an error included', () => {
    const unknown = vignettes(['--json', '--bogus'])
    expect(unknown.status).toBe(EXIT_CODES.usage)
    expect(unknown.stderr).toBe('')
    expect(JSON.parse(unknown.stdout)).toEqual({
      ok: false,
      cli: manifest.version,
      command: null,
      instance: null,
      space: null,
      error: { code: 'unknown-option', message: expect.stringContaining('“--bogus”') },
    })
    expect(JSON.parse(vignettes(['check', 'deck.md', '--json']).stdout)).toMatchObject({ ok: false, command: 'check', error: { code: 'missing-file' } })
  })
})

// Without an error; its `::FullScreenImage` of the earlier format gives one info.
const VALID = 'test/e2e/fixtures/decks/composants.md'
const WITH_ERRORS = 'test/unit/fixtures/composants-inconnus.md'

describe('the check command (packages/cli/src/commands/check.ts)', () => {
  it('exits with 0 without an error, 1 with an error in a deck, 2 for a missing file', () => {
    const valid = vignettes(['check', VALID])
    expect(valid).toEqual({ status: EXIT_CODES.success, stdout: `${VALID}:171:1  info  legacy  ::FullScreenImage: Earlier component of an image behind the text: the content of the block goes in the slide, the image in \`:layout{media="behind"}\`. Readable until 2027-03-03.\n1 file checked: 0 errors, 0 warnings, 1 info.\n`, stderr: '' })
    const failed = vignettes(['check', VALID, WITH_ERRORS])
    expect(failed.status).toBe(EXIT_CODES.deckError)
    expect(failed.stdout).toContain(`${WITH_ERRORS}:7:3  error  frontmatter  Value refused: this key takes a number, such as 1280.\n`)
    expect(failed.stdout).toMatch(/^2 files checked: 2 errors, 3 warnings, 1 info\.$/m)
    expect(vignettes(['check', VALID, 'absent.md'])).toEqual({ status: EXIT_CODES.usage, stdout: '', stderr: 'vignettes: The file “absent.md” does not exist.\n' })
    expect(vignettes(['check', 'test/unit/fixtures']).stderr).toContain('cannot be read')
  })

  it('reports the local images of a deck, without a control character on the terminal, and stops with 2 on a file that is not UTF-8', () => {
    const folder = mkdtempSync(join(tmpdir(), 'vignettes-images-'))
    try {
      mkdirSync(join(folder, 'decks'))
      writeFileSync(join(folder, 'decks', 'deck.md'), '---\ntitle: A\n---\n\n# B\n\n![a](./absent.png) ![b](../outside.png)\n')
      writeFileSync(join(folder, 'outside.png'), Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
      writeFileSync(join(folder, 'latin.md'), Uint8Array.from([0x23, 0x20, 0xE9]))
      const run = vignettes(['check', join(folder, 'decks', 'deck.md')])
      expect(run.status).toBe(EXIT_CODES.deckError)
      expect(run.stdout).toContain('7:6  error  image-missing  No image file at “./absent.png”, read from the folder of the deck.\n')
      expect(run.stdout).toContain('7:25  error  image-outside-deck  ')
      writeFileSync(join(folder, 'decks', 'escape.md'), '---\ntitle: A\n---\n\n# B\n\n![a](./\u001B[2J.png) ![b](./a%00.png)\n')
      const escaped = vignettes(['check', join(folder, 'decks', 'escape.md')])
      expect(escaped.stdout).toContain('7:6  error  image-missing  No image file at “./[2J.png”, read from the folder of the deck.\n')
      expect(escaped.stdout).toContain('7:23  error  image-unreadable  ')
      expect([...escaped.stdout + escaped.stderr].filter(character => character < ' ' && character !== '\n')).toEqual([])
      expect(vignettes(['check', join(folder, 'latin.md')])).toMatchObject({ status: EXIT_CODES.usage, stderr: `vignettes: The file “${join(folder, 'latin.md')}” is not written in UTF-8: save it in UTF-8, the encoding the studio reads.\n` })
    }
    finally {
      rmSync(folder, { recursive: true })
    }
  })

  it('reports for an archive the problems of its unzipped folder, and stops with 2 on an archive it refuses', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'vignettes-archive-'))
    try {
      const png = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
      const name = await mediaName(png, 'image/png')
      const text = `---\ntitle: A\n---\n\n# B\n\n![a](media/${name}) ![b](media/absent.png) ![c](../outside.png)\n`
      const entries = deckArchiveEntries({ slug: 'deck', raw: text.replace(`media/${name}`, `/media/${name}`), images: [{ name, data: png }] })
      writeFileSync(join(folder, 'deck.zip'), writeDeckArchive(entries))
      mkdirSync(join(folder, 'unzipped', 'media'), { recursive: true })
      // A path that leaves the archive is outside it, as one that leads to an image out of the folder.
      writeFileSync(join(folder, 'outside.png'), png)
      for (const { path, data } of entries)
        writeFileSync(join(folder, 'unzipped', path), data)
      const problems = (file: string) => JSON.parse(vignettes(['check', '--json', file]).stdout).results[0].problems
      expect(problems(join(folder, 'deck.zip')).map((problem: { code: string }) => problem.code)).toEqual(['image-missing', 'image-outside-deck'])
      expect(problems(join(folder, 'deck.zip'))).toEqual(problems(join(folder, 'unzipped', 'deck.md')))
      writeFileSync(join(folder, 'bad.zip'), '# B\n')
      expect(vignettes(['check', join(folder, 'bad.zip')])).toMatchObject({ status: EXIT_CODES.usage, stderr: expect.stringContaining(`The archive “${join(folder, 'bad.zip')}” cannot be read: it is no zip file`) })
    }
    finally {
      rmSync(folder, { recursive: true })
    }
  })

  it('writes the problems of each file in one JSON document, the column from 0', () => {
    const { status, stdout, stderr } = vignettes(['check', '--json', VALID, WITH_ERRORS])
    expect(status).toBe(EXIT_CODES.deckError)
    expect(stderr).toBe('')
    const document = JSON.parse(stdout)
    expect(document).toMatchObject({ ok: false, cli: manifest.version, command: 'check', instance: null })
    expect(document.results).toHaveLength(2)
    expect(document.results[0]).toEqual({ file: VALID, problems: [expect.objectContaining({ line: 171, column: 0, severity: 'info', code: 'legacy' })] })
    expect(document.results[1].problems[0]).toEqual({ line: 7, column: 2, severity: 'error', code: 'frontmatter', message: 'Value refused: this key takes a number, such as 1280.' })
  })

  it('opens no connection, writes no file and runs without @napi-rs/keyring', () => {
    const folder = mkdtempSync(join(tmpdir(), 'vignettes-check-'))
    try {
      copyFileSync(WITH_ERRORS, join(folder, 'deck.md'))
      writeFileSync(join(folder, 'image.md'), '---\ntitle: A\n---\n\n# B\n\n![a](./a.png)\n')
      writeFileSync(join(folder, 'a.png'), Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
      const environment = { ...process.env, HOME: folder, XDG_CONFIG_HOME: join(folder, 'config') }
      const run = spawnSync(process.execPath, ['--import', OFFLINE, CLI, 'check', '--json', 'deck.md', 'image.md'], { cwd: folder, env: environment, encoding: 'utf8' })
      expect(run.stderr).toBe('')
      expect(run.status).toBe(EXIT_CODES.deckError)
      const [deck, image] = JSON.parse(run.stdout).results
      expect(deck.problems.length).toBeGreaterThan(0)
      expect(image).toEqual({ file: 'image.md', problems: [] })
      expect(readdirSync(folder, { recursive: true }).sort()).toEqual(['a.png', 'deck.md', 'image.md'])
    }
    finally {
      rmSync(folder, { recursive: true })
    }
  })
})

describe('the push command before its first request (packages/cli/src/commands/push.ts)', () => {
  const deck = '---\ntitle: A\n---\n\n# B\n'
  let folder: string
  const write = (name: string, text = deck) => {
    writeFileSync(join(folder, name), text)
    return join(folder, name)
  }
  // fetch throws in OFFLINE: a request would stop the command with the code 6.
  const pushed = (args: string[]) => vignettes(['push', ...args, '--instance', 'https://studio.example.test'], { VIGNETTES_TOKEN: 'vgt_made-up-secret-of-the-push-tests' })

  it.each([
    ['a slug with a dot, which check accepts', () => [write('atelier.fr.md')], '“atelier.fr” cannot be the slug'],
    ['a slug that starts with a dash', () => [write('-a.md')], 'cannot be the slug'],
    ['--slug with two files', () => [write('a.md'), write('b.md'), '--slug', 'c'], '--slug names the deck of a single file'],
    ['two files of the same slug', () => [write('a.md'), join(folder, 'sub', 'a.md')], 'Two files have the slug “a”'],
    ['two slugs that differ by case', () => [write('a.md'), join(folder, 'sub', 'A.md')], 'Two files have the slug “A”'],
    ['a folder that differs from the project key', () => [write('a.md', '---\ntitle: A\nproject: one\n---\n\n# B\n'), '--folder', 'two'], '--folder names “two” and the front matter'],
    ['a --folder that is not a folder path', () => [write('a.md'), '--folder', 'one//two'], '“one//two” cannot name a folder: write folder or folder/subfolder'],
  ])('stops %s with code 2 before any request', (_, args, named) => {
    folder = mkdtempSync(join(tmpdir(), 'vignettes-push-'))
    try {
      mkdirSync(join(folder, 'sub'))
      writeFileSync(join(folder, 'sub', 'a.md'), deck)
      const run = pushed(args())
      expect(run.status).toBe(EXIT_CODES.usage)
      expect(run.stderr).toContain(named)
      if (args().includes(join(folder, 'atelier.fr.md')))
        expect(vignettes(['check', join(folder, 'atelier.fr.md')]).status).toBe(EXIT_CODES.success)
    }
    finally {
      rmSync(folder, { recursive: true })
    }
  })

  it('stops with code 2 before any request when the decks would need more than 300 requests', () => {
    folder = mkdtempSync(join(tmpdir(), 'vignettes-push-'))
    try {
      const files = Array.from({ length: 60 }, (_, index) => write(`deck-${index}.md`))
      const run = pushed(files)
      expect(run).toMatchObject({ status: EXIT_CODES.usage, stderr: expect.stringContaining('up to 302 requests') })
    }
    finally {
      rmSync(folder, { recursive: true })
    }
  })

  it('sends no request for a deck with an error, and names its problems', () => {
    folder = mkdtempSync(join(tmpdir(), 'vignettes-push-'))
    try {
      const run = pushed(['--json', write('a.md', '---\ntitle: A\n---\n\n![a](./absent.png)\n'), write('b.md')])
      expect(run.status).toBe(EXIT_CODES.deckError)
      expect(JSON.parse(run.stdout).results.map(({ action, problems }: { action: string, problems: { code: string }[] }) => [action, problems.map(problem => problem.code)])).toEqual([['refused', ['image-missing']], ['skipped', []]])
    }
    finally {
      rmSync(folder, { recursive: true })
    }
  })
})

describe('the pull command before its first request (packages/cli/src/commands/pull.ts)', () => {
  it.each([
    [['atelier.fr'], '“atelier.fr” cannot be the slug'],
    [['talk', 'Talk'], 'Two files have the slug “Talk”'],
  ])('stops %j with code 2 before any request', (slugs, named) => {
    const run = vignettes(['pull', ...slugs, '--instance', 'https://studio.example.test'], { VIGNETTES_TOKEN: 'vgt_made-up-secret-of-the-pull-tests' })
    expect(run).toMatchObject({ status: EXIT_CODES.usage, stderr: expect.stringContaining(named) })
  })
})

describe('freeze and unfreeze (packages/cli/src/commands/freeze.ts)', () => {
  const ORIGIN = 'https://studio.example.test'
  /** An instance that answers each request after the read of the token with `answer`, and records its method, its path and its body. */
  const instance = (answer: () => Response) => {
    const calls: { route: string, body: unknown }[] = []
    const fetch: typeof globalThis.fetch = async (input, init = {}) => {
      const { pathname } = new URL(String(input))
      if (pathname === '/api/tokens/current')
        return Response.json(currentTokenAnswer())
      calls.push({ route: `${init.method} ${pathname}`, body: JSON.parse(String(init.body)) })
      return answer()
    }
    return { fetch, calls }
  }
  const run = (name: 'freeze' | 'unfreeze', fetch: typeof globalThis.fetch, options: Record<string, string | boolean> = {}, slug = 'talk') =>
    runCommand(name, { fetch, operands: [slug], options: { instance: ORIGIN, ...options }, environment: { configHome: CONFIG_HOME, token: 'vgt_made-up-secret-of-the-freeze-tests' } })
  const refusal = (reason: string) => () => Response.json({ statusCode: 409, statusMessage: 'Refused', data: { reason } }, { status: 409 })

  it('sends the bundle and the archive it is given, and writes the state the instance answers', async () => {
    const { fetch, calls } = instance(() => Response.json({ slug: 'talk', lifecycle: 'archived', frozenBundle: 'talk-v2' }))
    const archived = await run('freeze', fetch, { bundle: 'talk-v2', archive: true, json: true })
    expect(archived.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(archived.stdout)).toMatchObject({ ok: true, command: 'freeze', results: [{ slug: 'talk', lifecycle: 'archived', frozenBundle: 'talk-v2', message: 'Archived talk: its alias serves the bundle talk-v2.' }] })
    const unfrozen = await run('unfreeze', instance(() => Response.json({ slug: 'talk', lifecycle: 'live', frozenBundle: 'talk-v2' })).fetch)
    expect(unfrozen).toMatchObject({ code: EXIT_CODES.success, stdout: 'Unfroze talk: its editors may edit it again, and the next freeze finds the bundle talk-v2.\n' })
    await run('freeze', fetch)
    expect(calls).toEqual([
      { route: 'POST /api/presentations/talk/freeze', body: { bundle: 'talk-v2', archive: true } },
      { route: 'POST /api/presentations/talk/freeze', body: {} },
    ])
  })

  it.each(LIFECYCLE_REFUSALS)('gives the refusal %s its code and its sentence, in text and in JSON, with the code 5', async (reason) => {
    for (const name of ['freeze', 'unfreeze'] as const) {
      const json = await run(name, instance(refusal(reason)).fetch, { json: true })
      expect(json.code).toBe(EXIT_CODES.conflict)
      const document = JSON.parse(json.stdout)
      expect(document).toMatchObject({ ok: false, command: name, results: [{ slug: 'talk', reason, message: expect.stringContaining('talk') }] })
      const text = await run(name, instance(refusal(reason)).fetch)
      expect(text).toMatchObject({ code: EXIT_CODES.conflict, stdout: `${reason}  ${document.results[0].message}\n` })
    }
  })

  it('names a deck it may not change, an instance without the routes, and a 409 without a known code', async () => {
    for (const status of [403, 404]) {
      const forbidden = await run('freeze', instance(() => Response.json({ statusCode: status }, { status })).fetch, { json: true })
      expect(forbidden.code).toBe(EXIT_CODES.permission)
      expect(JSON.parse(forbidden.stdout).error).toMatchObject({ code: 'lifecycle-forbidden', message: expect.stringContaining('talk') })
    }
    const earlier = await run('unfreeze', instance(() => Response.json({ statusCode: 403, statusMessage: ROUTE_REFUSED }, { status: 403 })).fetch, { json: true })
    expect(JSON.parse(earlier.stdout).error).toMatchObject({ code: 'route-refused' })
    const unknown = await run('freeze', instance(refusal('later')).fetch, { json: true })
    expect(unknown.code).toBe(EXIT_CODES.instance)
    expect(JSON.parse(unknown.stdout).error).toMatchObject({ code: 'instance-error', message: expect.stringContaining('409') })
  })

  it('stops a slug or a bundle that is not a slug before any request, with the code 2', async () => {
    const { fetch, calls } = instance(() => Response.json({}))
    expect((await run('freeze', fetch, { bundle: '../other' })).code).toBe(EXIT_CODES.usage)
    expect((await run('freeze', fetch, { bundle: '' })).stderr).toContain('“” cannot be the slug of a deck')
    expect((await run('unfreeze', fetch, {}, 'atelier.fr')).stderr).toContain('“atelier.fr” cannot be the slug of a deck')
    expect(calls).toEqual([])
  })
})

describe('the exit codes (packages/cli/src/output.ts)', () => {
  it('keeps the table of the contract', () => {
    expect(Object.values(EXIT_CODES)).toEqual([0, 1, 2, 3, 4, 5, 6, 70, 130])
  })

  it('gives an unexpected error code 70 and Ctrl+C code 130', () => {
    expect(exitCodeOf(new TypeError('boom'))).toBe(70)
    expect(exitCodeOf('boom')).toBe(70)
    expect(exitCodeOf(new CliError('interrupted'))).toBe(130)
  })

  it('asks no question with --json, without a terminal on the standard input or with CI set', () => {
    expect(isInteractive({ json: false, stdinIsTTY: true, ci: false })).toBe(true)
    expect(isInteractive({ json: true, stdinIsTTY: true, ci: false })).toBe(false)
    expect(isInteractive({ json: false, stdinIsTTY: false, ci: false })).toBe(false)
    expect(isInteractive({ json: false, stdinIsTTY: true, ci: true })).toBe(false)
  })
})

describe('the outputs of a text from an instance (packages/cli/src/output.ts)', () => {
  const TEXT = 'a\u001B[2Jb\u0085c\u007Fd\te'
  const controls = (text: string) => [...text].filter(character => (character < ' ' && character !== '\n' && character !== '\t') || (character >= '\u007F' && character <= '\u009F'))
  function written(json: boolean, write: (output: ReturnType<typeof createOutput>) => void) {
    let stdout = ''
    let stderr = ''
    const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      stdout += String(chunk)
      return true
    })
    const err = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr += String(chunk)
      return true
    })
    try {
      write(createOutput({ cli: manifest.version, json, command: 'push' }))
    }
    finally {
      out.mockRestore()
      err.mockRestore()
      process.exitCode = undefined
    }
    return { stdout, stderr }
  }

  it('writes a step and an error on the standard error without their control characters', () => {
    expect(written(false, output => output.progress(TEXT)).stderr).toBe('a[2Jbcd\te\n')
    const failed = written(false, output => output.fail(new CliError('instance-redirect', 'https://studio.example.test', TEXT))).stderr
    expect(failed).toContain('a[2Jbcd\te')
    expect(controls(failed)).toEqual([])
  })

  it('escapes every control character in the JSON document', () => {
    const { stdout } = written(true, output => output.finish([{ message: TEXT }]))
    expect(controls(stdout)).toEqual([])
    expect(JSON.parse(stdout).results).toEqual([{ message: TEXT }])
    const failed = written(true, output => output.fail(new CliError('instance-redirect', 'https://studio.example.test', TEXT))).stdout
    expect(failed).toContain('\\u0085')
    expect(JSON.parse(failed).error.message).toContain(TEXT)
  })
})

type Messages = string | { [key: string]: Messages }
const STUDIO: Messages = { ...editor, ...catalog }

/** The sentence of the studio under the dotted `key`, with the values of `params`. */
function studioSentence(key: string, params: Record<string, string>): string {
  const text = key.split('.').reduce<Messages>((entry, name) => (entry as Record<string, Messages>)[name]!, STUDIO) as string
  return text.replace(/\{'([^']*)'\}/g, '$1').replace(/\{(\w+)\}/g, (_, param: string) => params[param]!)
}

const editorSentence = (key: string, params: Record<string, string>) => studioSentence(`editor.diagnostics.${key}`, params)

const place = { line: 1, column: 0, length: 1 }
const frontmatter = (fields: Partial<Extract<DeckProblem, { check: 'frontmatter' }>>) => ({ ...place, check: 'frontmatter', severity: 'error', key: 'reveal.width', reason: 'value', message: 'Invalid input', ...fields }) as DeckProblem

const FRONTMATTER_SENTENCES: [DeckProblem, string, Record<string, string>][] = [
  [frontmatter({ key: '', reason: 'unclosed' }), 'editor.frontmatter.unclosed', {}],
  [frontmatter({ key: '', reason: 'unreadable' }), 'editor.frontmatter.invalidYaml', {}],
  [frontmatter({ key: 'title', reason: 'no-title' }), 'catalog.deckCreate.import.titleMissing', {}],
  [frontmatter({ key: 'storybook', reason: 'address' }), 'editor.diagnostics.refusedUrl', {}],
  ...(['number', 'boolean', 'string'] as const).map(expected => [frontmatter({ expected }), `editor.frontmatter.expected.${expected}`, {}] as [DeckProblem, string, Record<string, string>]),
  [frontmatter({ key: 'status', values: ['public', 'private'] }), 'editor.frontmatter.expectedValue', { values: 'public, private' }],
]

const EDITOR_SENTENCES: [DeckProblem, string, Record<string, string>][] = [
  ...(['brace', 'quote', 'inner-quote', 'space', 'typographic', 'yaml'] as const).map(reason => [{ ...place, check: 'malformed', severity: 'error', name: 'Columns', reason }, `malformedAttributes.${reason}`, { name: 'Columns' }] as [DeckProblem, string, Record<string, string>]),
  ...([['unknown', 'attributeUnknown'], ['false-text', 'attributeFalseText'], ['no-value', 'attributeNoValue'], ['unknown-scheme', 'attributeUnknownScheme'], ['missing', 'attributeMissing'], ['duplicate', 'attributeDuplicate']] as const).map(([kind, key]) => [{ ...place, check: 'component-attribute', severity: 'warning', kind, component: 'Columns', name: 'gap' }, key, { component: 'Columns', name: 'gap' }] as [DeckProblem, string, Record<string, string>]),
  [{ ...place, check: 'unclosed', severity: 'error', name: 'Columns', colons: '::' }, 'unclosedBlock', { name: 'Columns', colons: '::' }],
  [{ ...place, check: 'block-in-item', severity: 'warning', name: 'Notes', colons: '::' }, 'blockInItem', { name: 'Notes', colons: '::' }],
  [{ ...place, check: 'icon-outside-theme', severity: 'warning', icon: 'fluent:home-24-regular', collection: 'fluent', theme: 'dsfr' }, 'iconOutsideTheme', { collection: 'fluent', theme: 'dsfr' }],
  [{ ...place, check: 'icon-outside-theme', severity: 'warning', icon: 'home', theme: 'dsfr' }, 'iconWithoutCollection', { icon: 'home', theme: 'dsfr' }],
  [{ ...place, check: 'too-many-brackets', severity: 'error' }, 'tooManyBrackets', { limit: '2,000' }],
  [{ ...place, check: 'too-many-table-cells', severity: 'error' }, 'tooManyTableCells', { limit: '1,000' }],
  ...([['url', 'refusedUrl'], ['binding', 'refusedBinding'], ['http', 'refusedEmbed']] as const).map(([reason, key]) => [{ ...place, check: 'refused', severity: 'error', name: 'src', reason }, key, {}] as [DeckProblem, string, Record<string, string>]),
  [{ ...place, check: 'layout', severity: 'warning', kind: 'invalid-value', attribute: 'size' }, 'layoutInvalidValue', { name: 'size', values: MEDIA_SIZES.join(', ') }],
  [{ ...place, check: 'layout', severity: 'warning', kind: 'invalid-value', attribute: 'screen' }, 'layoutInvalidValue', { name: 'screen', values: 'true, false' }],
  [{ ...place, check: 'layout', severity: 'warning', kind: 'invalid-value', attribute: 'veil' }, 'layoutInvalidText', { name: 'veil', example: '40%' }],
  ...([['unknown-attribute', 'layoutUnknownAttribute'], ['missing-source', 'layoutMissingSource'], ['unused', 'layoutUnused'], ['behind-needs-image', 'layoutBehindNeedsImage'], ['unknown-scheme', 'layoutUnknownScheme']] as const).map(([kind, key]) => [{ ...place, check: 'layout', severity: 'warning', kind, attribute: 'size' }, key, { name: 'size' }] as [DeckProblem, string, Record<string, string>]),
]

// Keys whose second sentence is a help of the screen of the studio: the command
// line keeps the first one.
const STUDIO_HELP_KEYS = ['attributeUnknown', 'layoutUnknownAttribute']

// The editor writes no sentence of its own for these: the earlier forms carry
// their description in the core, the editor finds the unknown components and
// themes itself, and the problems of the files of a deck are found by the
// command line alone.
const CLI_SENTENCES = ['deck-empty', 'deck-too-long', 'image-missing', 'image-not-replaced', 'image-outside-deck', 'image-source-other', 'image-too-large', 'image-type', 'image-unplaced', 'image-unread', 'image-unreadable', 'legacy', 'unknown-component', 'unknown-theme']

describe('the published package (packages/cli/package.json)', () => {
  it('publishes the built file, the README and the licence, without a dependency on a package of the workspace', () => {
    expect(manifest.files).toEqual(['LICENSE', 'README.md', 'dist'])
    const { dependencies = {}, optionalDependencies = {}, peerDependencies = {} } = manifest as Record<string, Record<string, string> | undefined>
    const published = Object.entries({ ...dependencies, ...optionalDependencies, ...peerDependencies })
    expect(published.filter(([name, version]) => name.startsWith('@vignettes/') || version.startsWith('workspace:'))).toEqual([])
  })
})

describe('the sentences of the problems (packages/cli/src/messages.ts)', () => {
  it.each(EDITOR_SENTENCES.map(([problem, key, params]) => [problemCode(problem), problem, key, params] as const))('copies the sentence of the editor for %s', (_, problem, key, params) => {
    const sentence = editorSentence(key, params)
    expect(problemMessage(problem)).toBe(STUDIO_HELP_KEYS.includes(key) ? sentence.slice(0, sentence.indexOf('. ') + 1) : sentence)
  })

  it.each(FRONTMATTER_SENTENCES.map(([problem, key, params]) => [key, problem, params] as const))('copies the sentence of the studio %s for a refused front matter', (key, problem, params) => {
    expect(problemMessage(problem)).toBe(studioSentence(key, params))
  })

  it('names the key of a refused value the schema gives no type or values for', () => {
    expect(problemMessage(frontmatter({ key: 'code' }))).toBe('Value of “code” refused.')
  })

  it('writes no text of the YAML parser or of the schema, and “front matter” in two words', () => {
    registerKnownComponents()
    const raws = ['---\ntitle: A\n\n# B\n\n---\n', '---\ntitle: [A\n---\n', '---\nlang: fr\n---\n', '---\ntitle: A\nstorybook: "javascript:x"\nreveal:\n  width: large\nstatus: x\ncode: [1]\n---\n']
    const problems = raws.flatMap(raw => checkDeck(raw)).filter(problem => problem.check === 'frontmatter')
    expect(new Set(problems.map(problem => problem.check === 'frontmatter' && problem.reason))).toEqual(new Set(['unclosed', 'unreadable', 'no-title', 'address', 'value']))
    for (const problem of problems) {
      const message = problemMessage(problem)
      expect(message).not.toContain(problem.check === 'frontmatter' && problem.message)
      expect(message).not.toMatch(/frontmatter|invalid input|expected one of/i)
    }
  })

  it('compares every code of PROBLEM_CODES, apart from the sentences of the command line', () => {
    const codes = Object.values(PROBLEM_CODES).flatMap(code => typeof code === 'string' ? [code] : Object.values(code))
    const compared = [...EDITOR_SENTENCES, ...FRONTMATTER_SENTENCES].map(([problem]) => problemCode(problem))
    expect(codes.filter(code => !compared.includes(code)).sort()).toEqual(CLI_SENTENCES)
  })

  it('lists every code of PROBLEM_CODES, of PUSH_PROBLEM_CODES and of the checks of the known extensions in the README', () => {
    registerKnownComponents()
    const codes = [...Object.values(PROBLEM_CODES).flatMap(code => typeof code === 'string' ? [code] : Object.values(code)), ...Object.keys(PUSH_PROBLEM_CODES), ...[...deckChecks(), ...blockChecks()].flatMap(check => Object.keys(check.codes))]
    const section = readFileSync(resolve('packages/cli/README.md'), 'utf8').split('## Codes of the problems')[1]!.split('\n## ')[0]!
    const listed = section.split('\n').filter(line => line.startsWith('- ')).flatMap(line => [...line.slice(0, line.indexOf(':')).matchAll(/`([^`]+)`/g)].map(match => match[1]))
    expect(listed.sort()).toEqual(codes.sort())
  })
})

describe('the reading of the addresses of the checks (packages/cli/src/remote.ts)', () => {
  const INDEX = 'https://index.example/index.json'

  function server(answer: (url: string) => Response | Promise<Response>) {
    const calls: { url: string, init: RequestInit }[] = []
    const fetch: typeof globalThis.fetch = async (input, init = {}) => {
      calls.push({ url: String(input), init })
      return answer(String(input))
    }
    return { fetch, calls }
  }

  it('reads each address once, with a GET without a token or a cookie, and follows no redirection', async () => {
    const { fetch, calls } = server(() => Response.json(['a']))
    const reads = await readCheckAddresses([INDEX, INDEX, 'http://localhost:6006/index.json'], fetch)
    expect(Object.fromEntries(reads)).toEqual({ [INDEX]: { state: 'read', body: ['a'] }, 'http://localhost:6006/index.json': { state: 'read', body: ['a'] } })
    expect(calls.map(call => call.url).sort()).toEqual(['http://localhost:6006/index.json', INDEX])
    for (const { init } of calls) {
      expect(init).toMatchObject({ method: 'GET', redirect: 'manual', credentials: 'omit' })
      expect(Object.keys(init.headers as Record<string, string>).filter(name => /^(?:authorization|cookie)$/i.test(name))).toEqual([])
    }
  })

  it('refuses without a request an address outside https: and http: to the local hosts', async () => {
    const { fetch, calls } = server(() => Response.json([]))
    const addresses = ['http://example.com/index.json', 'ftp://index.example/index.json', '/index.json', 'javascript:alert(1)']
    const reads = await readCheckAddresses(addresses, fetch)
    expect(addresses.map(address => reads.get(address))).toEqual(addresses.map(() => ({ state: 'failed', reason: 'refused' })))
    expect(calls).toEqual([])
  })

  it.each([
    ['a redirection', () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/' } }), 'status'],
    ['an error status', () => new Response('no', { status: 500 }), 'status'],
    ['a body that is not JSON', () => new Response('<html>'), 'not-json'],
    ['a Content-Length above 5 MB', () => new Response('[]', { headers: { 'content-length': String(5_000_001) } }), 'too-large'],
    ['a body above 5 MB', () => new Response(`"${'a'.repeat(5_000_000)}"`), 'too-large'],
    ['a network error', () => Promise.reject(new TypeError('fetch failed')), 'network'],
  ] as [string, () => Response | Promise<Response>, string][])('gives the reason of %s', async (_, answer, reason) => {
    const { fetch } = server(answer)
    expect((await readCheckAddresses([INDEX], fetch)).get(INDEX)).toEqual({ state: 'failed', reason })
  })

  it('reads four addresses at a time', async () => {
    let open = 0
    let most = 0
    const { fetch } = server(async () => {
      most = Math.max(most, ++open)
      await new Promise(resolve => setTimeout(resolve, 5))
      open--
      return Response.json([])
    })
    await readCheckAddresses(Array.from({ length: 9 }, (_, index) => `https://index.example/${index}.json`), fetch)
    expect(most).toBe(4)
  })

  it('reads the address of the decks of a check command once, and reports what the check finds', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'vignettes-reads-'))
    registerDeckExtension(DEMO_CHECK_EXTENSION)
    try {
      const deck = (id: string) => `---\ntitle: A\ndemo: https://index.example\n---\n\n# B\n\n:layout{src="demo:${id}"}\n`
      writeFileSync(join(folder, 'first.md'), deck('a'))
      writeFileSync(join(folder, 'second.md'), deck('b'))
      const { fetch, calls } = server(() => Response.json(['a']))
      const run = await runCommand('check', { operands: [join(folder, 'first.md'), join(folder, 'second.md')], fetch, options: { json: true } })
      expect(calls.map(call => call.url)).toEqual([INDEX])
      expect(run.code).toBe(EXIT_CODES.success)
      expect(JSON.parse(run.stdout).results.map((result: { problems: unknown[] }) => result.problems)).toEqual([[], [{ line: 8, column: 18, severity: 'warning', code: 'demo-unknown', message: 'b unknown' }]])
    }
    finally {
      resetDeckExtensions()
      rmSync(folder, { recursive: true })
    }
  })

  it('reads the index of the Storybook of the decks once, and reports a story it does not list', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'vignettes-stories-'))
    try {
      const deck = (id: string) => `---\ntitle: A\nstorybook: https://sb.example/\n---\n\n# B\n\n:layout{src="story:${id}"}\n`
      writeFileSync(join(folder, 'first.md'), deck('button--primary'))
      writeFileSync(join(folder, 'second.md'), deck('button--gone'))
      const { fetch, calls } = server(() => Response.json({ v: 5, entries: { 'button--primary': { id: 'button--primary', type: 'story' } } }))
      const run = await runCommand('check', { operands: [join(folder, 'first.md'), join(folder, 'second.md')], fetch, options: { json: true } })
      expect(calls.map(call => call.url)).toEqual(['https://sb.example/index.json'])
      expect(run.code).toBe(EXIT_CODES.success)
      expect(JSON.parse(run.stdout).results.map((result: { problems: { code: string }[] }) => result.problems.map(problem => problem.code))).toEqual([[], ['story-unknown']])
    }
    finally {
      resetDeckExtensions()
      rmSync(folder, { recursive: true })
    }
  })
})
