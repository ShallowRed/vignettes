import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import type { CommandName } from '../../packages/cli/src/usage.ts'
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { spacePath, splitSpacePath } from '#shared/origins/space-address'
import { writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries } from '@vignettes/core/deck'
import { textDigest } from '@vignettes/core/digest'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { currentSpace } from '../../layers/studio/server/utils/space'
import { ROUTE_REFUSED } from '../../packages/cli/src/api.ts'
import { STATE_FILE, writeBase } from '../../packages/cli/src/files.ts'
import { EXIT_CODES } from '../../packages/cli/src/output.ts'
import { spaceAddress } from '../../packages/cli/src/space.ts'
import { COMMANDS } from '../../packages/cli/src/usage.ts'
import { ADAPTERS, useAdapter } from './helpers/adapters'
import { runCommand } from './helpers/cli-run'
import { fakeKeyring } from './helpers/keyring'
import { anon, asUser, stubH3Globals } from './helpers/server-db'

// The command line against an instance of two spaces: the token route is the
// one of the studio behind its middleware of the spaces, and the decks and the
// folders of each space are in memory.
stubH3Globals()
const fixture = vi.hoisted(() => ({ inSpace: undefined as unknown as (space: number) => SpaceStores, instance: undefined as unknown as InstanceStores }))
vi.mock('../../layers/studio/server/utils/db', () => ({
  databaseReady: async () => {},
  servedSpace: () => 1,
  useStores: () => fixture.inSpace(currentSpace()),
  useInstanceStores: () => fixture.instance,
}))

let event: any
vi.stubGlobal('useEvent', () => event)
vi.stubGlobal('getRequestURL', (e: any) => new URL(`https://studio.example.test${e.path}`))
vi.stubGlobal('useRuntimeConfig', () => ({ app: {}, public: {}, session: {} }))
vi.stubEnv('NUXT_SESSION_PASSWORD', 'cli-spaces-password-with-32-characters')
vi.stubEnv('NUXT_STUDIO_URL', 'https://studio.example.test')
vi.stubEnv('NUXT_PUBLIC_DECKS_URL', 'https://decks.example.test')

const { default: space } = await import('../../layers/studio/server/middleware/00.space')
const { default: currentToken } = await import('../../layers/studio/server/api/tokens/current.get')
const { default: createToken } = await import('../../layers/studio/server/api/tokens/index.post')

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const ORIGIN = 'https://studio.example.test'
const [ATELIER, EQUIPE] = [1, 2]

let calls: string[]
let home: string

beforeEach(async () => {
  vi.stubEnv('NUXT_SPACE_ADDRESSES', '1')
  resetRateLimits()
  calls = []
  home = realpathSync(mkdtempSync(join(tmpdir(), 'vignettes-spaces-')))
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  await db.instance.spaces.rename(ATELIER, 'atelier')
  expect(await db.addSpace()).toBe(EQUIPE)
  await db.instance.spaces.rename(EQUIPE, 'ancienne')
  await db.instance.spaces.rename(EQUIPE, 'equipe')
  for (const [id, login] of [[1, 'ann'], [2, 'eve'], [3, 'nob']] as const)
    await db.instance.accounts.upsertOnLogin({ id, login })
  await db.inSpace(ATELIER).members.setRole(1, 'viewer')
  await db.inSpace(EQUIPE).members.setRole(1, 'owner')
  await db.inSpace(EQUIPE).members.setRole(2, 'editor')
})
afterEach(() => rmSync(home, { recursive: true }))
afterAll(() => {
  vi.unstubAllEnvs()
})

const textOf = (name: string | null) => `---\ntitle: Talk\n---\n\n# ${name}\n`

const studio: typeof fetch = async (input, init = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  calls.push(`${method} ${url.pathname}`)
  const { space: name, path } = splitSpacePath(url.pathname)
  if (method === 'GET' && path === '/api/tokens/current') {
    event = anon({ method, path, headers: { host: 'studio.example.test', ...Object.fromEntries(new Headers(init.headers)) }, context: { spaceSlug: name ?? undefined } })
    try {
      await space(event)
      return Response.json(await currentToken(event))
    }
    catch (error) {
      const { statusCode = 500, statusMessage = '' } = error as { statusCode?: number, statusMessage?: string }
      return Response.json({ statusCode, statusMessage }, { status: statusCode })
    }
  }
  const text = textOf(name)
  switch (`${method} ${path}`) {
    case 'GET /api/projects':
      return Response.json([{ slug: `notes-${name}`, canCreateDeck: true }])
    case 'GET /api/presentations/talk/markdown':
      return new Response(text, { headers: { 'content-type': 'text/markdown; charset=utf-8' } })
    case 'GET /api/presentations/talk':
      return Response.json({ content: text, from: 'published', stamp: null, publishedRaw: text, publishedVersion: 1 })
  }
  return Response.json({ statusCode: 404 }, { status: 404 })
}

/** A secret of ann, a viewer of atelier and the owner of equipe, of eve, an editor of equipe alone, or of nob, a member of no space. */
async function secretOf(login: 'ann' | 'eve' | 'nob'): Promise<string> {
  event = asUser({ ann: 1, eve: 2, nob: 3 }[login], login, { method: 'POST', path: '/api/tokens', headers: { host: 'studio.example.test' }, context: {}, body: { name: 'CLI', scope: 'write', days: 30 } })
  await space(event)
  return (await createToken(event) as { secret: string }).secret
}

async function run(name: CommandName, token: string, options: Record<string, string | boolean> = {}, operands: string[] = [], fetch = studio) {
  const done = await runCommand(name, { operands, fetch, options: { instance: ORIGIN, json: true, ...options }, environment: { token, configHome: home } })
  return { ...done, document: done.stdout.startsWith('{') ? JSON.parse(done.stdout) : undefined }
}

/** The operands of each command that works in a space, and the options it asks for. */
const IN_A_SPACE: Partial<Record<CommandName, { operands?: string[], options?: Record<string, string> }>> = {
  'list': {},
  'folders': {},
  'create-folder': { operands: ['notes'] },
  'default-folder': {},
  'push': { operands: ['talk.md'] },
  'pull': { operands: ['talk'] },
  'freeze': { operands: ['talk'] },
  'unfreeze': { operands: ['talk'] },
  'set': { operands: ['talk'], options: { alias: 'other' } },
  'comments': { operands: ['talk'] },
  'comments reply': { operands: ['talk', '1', 'Done'] },
  'comments resolve': { operands: ['talk', '1'] },
}
const inHome = (operands: string[] = []) => operands.map(operand => operand.endsWith('.md') ? join(home, operand) : operand)

describe('the space of a command (packages/cli/src/space.ts)', () => {
  it('copies the address of a space from the studio', () => {
    expect(`${spaceAddress(ORIGIN, 'equipe')}/api/projects`).toBe(`${ORIGIN}${spacePath('equipe', '/api/projects')}`)
  })

  it('works in the space --space names, by its current name or an earlier one, and names the current one', async () => {
    const token = await secretOf('ann')
    for (const name of ['equipe', 'ancienne']) {
      calls = []
      const folders = await run('folders', token, { space: name })
      expect(folders.document).toMatchObject({ ok: true, instance: ORIGIN, space: 'equipe', results: [{ slug: 'notes-equipe' }] })
      expect(calls).toEqual([`GET /${name}/api/tokens/current`, 'GET /equipe/api/projects'])
    }
    expect((await run('folders', token, { space: 'atelier' })).document).toMatchObject({ space: 'atelier', results: [{ slug: 'notes-atelier' }] })
  })

  it('takes the role of the account in the space', async () => {
    const token = await secretOf('ann')
    // The studio in memory knows no route to change a deck: past the role, the deck is refused.
    expect((await run('set', token, { space: 'atelier', alias: 'other' }, ['talk'])).document).toMatchObject({ error: { code: 'token-forbidden', message: expect.stringContaining(`“${ORIGIN}/atelier” refuses`) } })
    writeFileSync(join(home, 'new.md'), textOf('mine'))
    expect((await run('push', token, { 'space': 'atelier', 'dry-run': true }, inHome(['new.md']))).document.results[0]).toMatchObject({ error: { code: 'folder-required', message: expect.stringContaining(`on “${ORIGIN}/atelier”`) } })
    expect((await run('set', token, { space: 'equipe', alias: 'other' }, ['talk'])).document).toMatchObject({ results: [{ action: 'forbidden' }] })
    expect((await run('set', await secretOf('eve'), { alias: 'other' }, ['talk'])).document).toMatchObject({ space: 'equipe', results: [{ action: 'forbidden' }] })
  })

  it.each<[CommandName, string[], string, { status?: [number, string], options?: Record<string, string | true> }?]>([
    ['default-folder', ['notes-atelier'], `“${ORIGIN}/equipe” has no folder “notes-atelier”`],
    ['push', ['new.md'], `“${ORIGIN}/equipe” has no folder “notes-atelier”`, { options: { folder: 'notes-atelier' } }],
    ['create-folder', ['notes'], `“${ORIGIN}/equipe” refuses this path`, { status: [409, 'Conflict'] }],
    ['create-folder', ['notes'], `“${ORIGIN}/equipe” refuses this request to the token`, { status: [403, 'Forbidden'] }],
    ['set', ['absent'], `${ORIGIN}/equipe refuses to change absent`, { options: { alias: 'other' } }],
    ['freeze', ['absent'], `“${ORIGIN}/equipe” refuses to change the state of absent`],
    ['comments', ['absent'], `“${ORIGIN}/equipe” has no published deck “absent”`, { status: [404, 'Not found'] }],
    ['comments resolve', ['talk', '1'], `The deck “talk” on “${ORIGIN}/equipe” has no comment thread #1`, { status: [404, 'Comment thread not found'] }],
    ['comments reply', ['talk', '1', 'Done'], `“${ORIGIN}/equipe” refuses this comment action on talk`, { status: [403, 'Forbidden'] }],
    ['comments reply', ['talk', '1', 'Done'], `Thread #1 of talk on “${ORIGIN}/equipe” has reached`, { status: [409, 'Conflict'] }],
    ['comments reply', ['talk', '1', 'Done'], `“${ORIGIN}/equipe” refused`, { status: [400, 'Bad Request'] }],
    ['pull', ['absent'], `on ${ORIGIN}/equipe: the deck does not exist`],
    ['pull', ['absent'], `may edit on ${ORIGIN}/equipe: the deck does not exist`, { options: { draft: true } }],
  ])('names the space in the refusal of %s %j', async (name, operands, message, { status, options } = {}) => {
    writeFileSync(join(home, 'new.md'), textOf('mine'))
    const answers: typeof fetch = async (input, init) => {
      const answer = await studio(input, init)
      return answer.status === 404 && status ? Response.json({ statusCode: status[0], statusMessage: status[1] }, { status: status[0] }) : answer
    }
    const { document } = await run(name, await secretOf('ann'), { space: 'equipe', ...options, ...(name === 'pull' ? { out: home } : {}) }, inHome(operands), answers)
    expect((document.error ?? document.results[0].error ?? document.results[0]).message).toContain(message)
  })

  it('covers each command that has the option --space', () => {
    expect(Object.keys(IN_A_SPACE).sort()).toEqual(Object.entries(COMMANDS).filter(([, { options }]) => 'space' in options).map(([name]) => name).sort())
  })

  it.each(Object.entries(IN_A_SPACE) as [CommandName, typeof IN_A_SPACE[CommandName] & object][])('stops %s after the read of the token when the account has several spaces, or none', async (name, { operands, options }) => {
    writeFileSync(join(home, 'talk.md'), textOf('mine'))
    const several = await run(name, await secretOf('ann'), options, inHome(operands))
    expect(several.code).toBe(EXIT_CODES.usage)
    expect(several.document).toMatchObject({ ok: false, space: null, error: { code: 'missing-space', message: expect.stringContaining('--space <name> (atelier, equipe)') } })
    const none = await run(name, await secretOf('nob'), options, inHome(operands))
    expect(none.code).toBe(EXIT_CODES.permission)
    expect(none.document).toMatchObject({ error: { code: 'no-space' } })
    expect(calls).toEqual(['GET /api/tokens/current', 'GET /api/tokens/current'])
  })

  it('works in the only space the person joined while an invitation to another is pending', async () => {
    const token = await secretOf('eve')
    await db.inSpace(ATELIER).members.invite({ userId: 2, role: 'viewer', invitedAs: 'eve', grantedBy: 'someone' })
    expect((await run('folders', token)).document).toMatchObject({ ok: true, space: 'equipe' })
    expect((await run('folders', token, { space: 'atelier' })).document).toMatchObject({ ok: true, space: 'atelier' })
  })

  it('refuses a space without the account, a name no space has had, and a path', async () => {
    const token = await secretOf('eve')
    for (const name of ['atelier', 'inconnu', '..', 'equipe/..']) {
      const refused = await run('folders', token, { space: name })
      expect(refused.code, name).toBe(EXIT_CODES.permission)
      expect(refused.document, name).toMatchObject({ error: { code: 'unknown-space', message: expect.stringContaining('vignettes whoami') } })
    }
    // ann has a role in the first space, the one the path leads to.
    expect((await run('folders', await secretOf('ann'), { space: '..' })).document).toMatchObject({ error: { code: 'unknown-space' } })
    expect(calls.filter(call => call.includes('projects'))).toEqual([])
  })

  it.each(Object.entries(IN_A_SPACE) as [CommandName, typeof IN_A_SPACE[CommandName] & object][])('stops %s without a request when the machine has no token', async (name, { operands, options }) => {
    writeFileSync(join(home, 'talk.md'), textOf('mine'))
    expect((await run(name, '', { space: 'equipe', ...options }, inHome(operands))).document).toMatchObject({ error: { code: 'not-signed-in' } })
    expect(calls).toEqual([])
  })

  it.each([...Object.entries(IN_A_SPACE), ['pull', { ...IN_A_SPACE.pull, options: { draft: true } }], ['comments resolve', { ...IN_A_SPACE['comments resolve'], options: { reply: 'Done' } }]] as [CommandName, { operands?: string[], options?: Record<string, string | boolean> }][])('sends each request of %s to the space --space names (%j)', async (name, { operands, options }) => {
    writeFileSync(join(home, 'talk.md'), textOf('mine'))
    await run(name, await secretOf('ann'), { space: 'equipe', ...options, ...(name === 'pull' ? { out: home } : {}) }, inHome(operands))
    expect(calls.filter(call => !call.includes(' /equipe/'))).toEqual([])
    // Past the read of the token, `default-folder` reads a file of this machine alone.
    if (name !== 'default-folder')
      expect(calls.length).toBeGreaterThan(1)
  })

  it.each([[403, ROUTE_REFUSED], [404, 'Not found']])('refuses --space on an instance whose addresses name no space, which answers %s', async (statusCode, statusMessage) => {
    const earlier: typeof fetch = async () => Response.json({ statusCode, statusMessage }, { status: statusCode })
    expect((await run('list', 'vgt_earlier-secret', { space: 'equipe' }, [], earlier)).document).toMatchObject({ error: { code: 'unknown-space' } })
  })

  it('keeps the addresses without a space on an instance that has none', async () => {
    vi.stubEnv('NUXT_SPACE_ADDRESSES', '')
    const token = await secretOf('ann')
    expect((await run('folders', token)).document).toMatchObject({ space: null, results: [{ slug: 'notes-null' }] })
    expect(calls).toEqual(['GET /api/tokens/current', 'GET /api/projects'])
    expect((await run('whoami', token)).document.results[0]).not.toHaveProperty('spaces')
  })

  it('lists the spaces of the account in whoami, with the role of the token in each', async () => {
    const token = await secretOf('ann')
    const [result] = (await run('whoami', token)).document.results
    // `role` would be the one of the first space.
    expect(result).not.toHaveProperty('role')
    expect(result.spaces).toEqual([
      { name: 'atelier', title: expect.any(String), role: 'viewer' },
      { name: 'equipe', title: expect.any(String), role: 'editor' },
    ])
    const text = (await run('whoami', token, { json: false })).stdout
    expect(text).toMatch(/^Space {5}equipe \(.*\), role editor$/m)
    expect(text).not.toMatch(/^Role/m)
    expect((await run('whoami', await secretOf('nob'), { json: false })).stdout).toContain('Space     none')
  })

  it('lists them in login too', async () => {
    const secret = await secretOf('ann')
    const signedIn = await runCommand('login', { fetch: studio, keyring: fakeKeyring().load, stdin: Readable.from([secret]), options: { 'instance': ORIGIN, 'json': true, 'token-stdin': true }, environment: { configHome: home } })
    const [result] = JSON.parse(signedIn.stdout).results
    expect(result).not.toHaveProperty('role')
    expect(result.spaces.map(({ name }: { name: string }) => name)).toEqual(['atelier', 'equipe'])
  })
})

/** How `published-ahead` starts and ends for a deck of `from` pushed to `space`, around the usual ways out. */
function fromElsewhere(cause: string, file: string, from: string, space: string) {
  return {
    start: `${cause} Check that ${ORIGIN}/${space} is where you want to push it, or give --space ${from}. `,
    end: `or run vignettes push "${file}" --instance ${ORIGIN} --space ${space} --force to replace the published version, which the history of the studio keeps.`,
  }
}

describe('the files of this machine for two spaces', () => {
  it('records two decks of the same slug apart, the first space under the origin alone', async () => {
    const token = await secretOf('ann')
    const read = () => JSON.parse(readFileSync(join(home, STATE_FILE), 'utf8')).instances
    const first = await run('pull', token, { space: 'atelier', out: home }, ['talk'])
    expect(first.document.results[0]).toMatchObject({ action: 'written', url: `${ORIGIN}/atelier/edit/talk` })
    const published = { [ORIGIN]: { talk: { published: await textDigest(textOf('atelier')) } } }
    expect(read()).toEqual(published)

    // The record of the first space is none for the other one, whose published version differs.
    const refused = await run('push', token, { 'space': 'equipe', 'dry-run': true }, [join(home, 'talk.md')])
    expect(refused.document.results[0]).toMatchObject({ action: 'published-ahead', url: `${ORIGIN}/equipe/edit/talk` })
    const { message } = refused.document.results[0]
    const { start, end } = fromElsewhere(`The folder "${home}" records talk from another space of this instance, atelier, but not from ${ORIGIN}/equipe, whose published version differs from this file.`, join(home, 'talk.md'), 'atelier', 'equipe')
    expect(message.startsWith(`${start}Run vignettes pull talk --instance ${ORIGIN} --space equipe --draft --force --out "${home}"`), message).toBe(true)
    expect(message.endsWith(end), message).toBe(true)

    // The text of the other space replaces that of the first one, whose record goes with it.
    await run('pull', token, { space: 'equipe', out: home, force: true }, ['talk'])
    expect(read()).toEqual({ [ORIGIN]: {}, [`${ORIGIN}#${EQUIPE}`]: { talk: { published: await textDigest(textOf('equipe')) } } })
    writeFileSync(join(home, 'talk.md'), textOf('mine'))
    for (const [space, action] of [['equipe', 'publish'], ['atelier', 'published-ahead']] as const)
      expect((await run('push', token, { space, 'dry-run': true }, [join(home, 'talk.md')])).document.results[0]).toMatchObject({ action })
  })

  it('drops the record of another space that names another text, whether or not pull writes the file', async () => {
    const token = await secretOf('ann')
    const file = join(home, 'talk.md')
    const [atelier, equipe] = [await textDigest(textOf('atelier')), await textDigest(textOf('equipe'))]
    writeFileSync(file, textOf('equipe'))
    for (const [recorded, left] of [[{ published: atelier }, {}], [{ published: equipe }, { talk: { published: equipe } }], [{ published: atelier, draft: equipe }, { talk: { published: atelier, draft: equipe } }]]) {
      await writeBase(home, ORIGIN, 'talk', recorded as { published: string })
      expect((await run('pull', token, { space: 'equipe', out: home }, ['talk'])).document.results[0]).toMatchObject({ action: 'identical' })
      expect(JSON.parse(readFileSync(join(home, STATE_FILE), 'utf8')).instances).toEqual({ [ORIGIN]: left, [`${ORIGIN}#${EQUIPE}`]: { talk: { published: equipe } } })
    }
  })

  it.skipIf(process.getuid?.() === 0)('leaves the file when it cannot drop the record of the space it came from', async () => {
    const token = await secretOf('ann')
    const file = join(home, 'talk.md')
    await run('pull', token, { space: 'atelier', out: home }, ['talk'])
    chmodSync(join(home, '.vignettes'), 0o500)
    const refused = await run('pull', token, { space: 'equipe', out: home, force: true }, ['talk'])
    chmodSync(join(home, '.vignettes'), 0o700)
    expect(refused.document.results[0]).toMatchObject({ action: 'refused', error: { code: 'unwritable-file' } })
    expect(readFileSync(file, 'utf8')).toBe(textOf('atelier'))
  })

  it('records a pushed deck under its space, and keeps the record of the other one', async () => {
    const token = await secretOf('ann')
    await run('pull', token, { space: 'atelier', out: home }, ['talk'])
    const read = () => JSON.parse(readFileSync(join(home, STATE_FILE), 'utf8')).instances
    const first = read()
    writeFileSync(join(home, 'talk.md'), textOf('equipe'))
    expect((await run('push', token, { space: 'equipe' }, [join(home, 'talk.md')])).document.results[0]).toMatchObject({ action: 'identical' })
    const digest = await textDigest(textOf('equipe'))
    expect(read()).toEqual({ ...first, [`${ORIGIN}#${EQUIPE}`]: { talk: { published: digest, draft: digest } } })
  })

  it('takes the version an archive names as its base in the space it names alone', async () => {
    const token = await secretOf('ann')
    const archive = join(home, 'talk.zip')
    for (const [name, origin] of [['atelier', {}], ['equipe', { space: EQUIPE }]] as const) {
      const published = await textDigest(textOf(name))
      writeFileSync(archive, writeDeckArchive(deckArchiveEntries({ slug: 'talk', raw: textOf('mine'), images: [], origin: { instance: ORIGIN, ...origin, slug: 'talk', published } })))
      for (const space of ['atelier', 'equipe']) {
        const { action, message } = (await run('push', token, { space, 'dry-run': true }, [archive])).document.results[0]
        expect(action).toBe(space === name ? 'publish' : 'published-ahead')
        if (space !== name) {
          const { start, end } = fromElsewhere(`The archive "${archive}" comes from talk in another space of this instance, ${name}, and the published version of talk on ${ORIGIN}/${space} differs from it.`, archive, name, space)
          expect(message).toBe(`${start}Download the archive of talk again from the studio and make your change again in it; ${end}`)
        }
      }
    }
  })

  it('gives no space of this instance for the archive of another one', async () => {
    const archive = join(home, 'talk.zip')
    writeFileSync(archive, writeDeckArchive(deckArchiveEntries({ slug: 'talk', raw: textOf('mine'), images: [], origin: { instance: 'https://other.example', slug: 'talk', published: await textDigest(textOf('atelier')) } })))
    const { message } = (await run('push', await secretOf('ann'), { 'space': 'equipe', 'dry-run': true }, [archive])).document.results[0]
    expect(message).toContain(`another instance, https://other.example, and the published version of talk on ${ORIGIN}/equipe differs from it. Check that ${ORIGIN}/equipe is where you want to push it. `)
  })

  it('keeps a default folder per space', async () => {
    const token = await secretOf('ann')
    for (const name of ['atelier', 'equipe'])
      expect((await run('default-folder', token, { space: name }, [`notes-${name}`])).document.results).toEqual([{ folder: `notes-${name}` }])
    expect(JSON.parse(readFileSync(join(home, 'vignettes', 'folders.json'), 'utf8'))).toEqual({ [ORIGIN]: 'notes-atelier', [`${ORIGIN}#${EQUIPE}`]: 'notes-equipe' })
    expect((await run('folders', token, { space: 'equipe' })).document.results).toEqual([expect.objectContaining({ slug: 'notes-equipe', default: true })])
    writeFileSync(join(home, 'new.md'), textOf('mine'))
    const created = await run('push', token, { 'space': 'equipe', 'dry-run': true }, [join(home, 'new.md')])
    expect(created.document.results[0]).toMatchObject({ action: 'create', folder: 'notes-equipe' })
    expect((await run('default-folder', token, { space: 'equipe', clear: true })).document.results).toEqual([{ folder: null }])
    expect((await run('default-folder', token, { space: 'atelier', json: false })).stdout).toContain(`The default folder of ${ORIGIN}/atelier on this machine is notes-atelier.`)
  })
})
