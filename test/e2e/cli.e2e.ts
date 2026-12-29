import type { AddressInfo } from 'node:net'
import type { CliCase } from './fixtures/cli-cases.ts'
import type { Relay } from './fixtures/cli-relay.ts'
import type { Server } from './fixtures/servers.ts'
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { expect, test } from '@playwright/test'
import { mediaName } from '@vignettes/core/media'
import { applyRemoteRepublish, planRemoteRepublish } from '../../scripts/lib/remote-republish.ts'
import { CLI_FOLDER } from './fixtures/cli-cases.ts'
import { startRelay, writes } from './fixtures/cli-relay.ts'
import { PIXEL } from './fixtures/pixel.ts'
import { SERVERS, signInAsEditor, SPACES, STUDIO, token } from './fixtures/servers.ts'

// The command line against the servers of playwright.config.ts, through a
// relay that counts the requests of each token and can cut an answer. Each case
// has its own token, drawn at random by fixtures/cli-seed.ts at each run.

const CLI = resolve('packages/cli/src/cli.ts')
const CONTENT_TOKEN = 'e2e-content-token-not-a-secret-0000'
// A retry holds the decks of the earlier attempt.
const RUN = randomBytes(3).toString('hex')
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>\n'

interface Run {
  status: number | null
  stdout: string
  stderr: string
  // The JSON document of the command.
  document: { ok: boolean, space: string | null, results: Record<string, any>[], error?: { code: string, message: string } }
}

/** Runs the command line from its sources in `cwd`, with `--json`. */
function vignettes(args: string[], options: { cwd: string, origin: string, token: string }): Promise<Run> {
  return new Promise((done, failed) => {
    const child = spawn(process.execPath, [CLI, ...args, '--json'], {
      cwd: options.cwd,
      env: { PATH: process.env.PATH, HOME: options.cwd, XDG_CONFIG_HOME: join(options.cwd, '.config'), VIGNETTES_INSTANCE: options.origin, VIGNETTES_TOKEN: options.token },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => stdout += chunk)
    child.stderr.on('data', chunk => stderr += chunk)
    child.on('error', failed)
    child.on('close', (status) => {
      // The secret reaches no output of the command line.
      expect(stdout + stderr).not.toContain(options.token)
      done({ status, stdout, stderr, document: JSON.parse(stdout) })
    })
  })
}

/** A case: its token, a relay to its server and a folder of decks; the relay checks the requests of the token at the end. */
async function setup(server: Server, name: CliCase) {
  const relay = await startRelay(SERVERS[server])
  const folder = mkdtempSync(join(tmpdir(), `vignettes-e2e-${name}-`))
  const secret = token(server, name)
  const owner = token(server, 'owner')
  let budget = 0
  const push = async (args: string[], expected?: number) => {
    const before = relay.requests.length
    const run = await vignettes(['push', ...args], { cwd: folder, origin: relay.origin, token: secret })
    // No more requests than the command counted before the first one.
    if (expected !== undefined)
      expect(relay.requests.length - before).toBeLessThanOrEqual(expected)
    budget += relay.requests.length - before
    return run
  }
  const command = async (args: string[]) => {
    const before = relay.requests.length
    const run = await vignettes(args, { cwd: folder, origin: relay.origin, token: secret })
    budget += relay.requests.length - before
    return run
  }
  const pull = (args: string[]) => command(['pull', ...args])
  const list = () => command(['list'])
  return {
    relay,
    folder,
    secret,
    push,
    pull,
    list,
    command,
    write: (file: string, text: string | Uint8Array) => writeFileSync(join(folder, file), text),
    /** A request of the owner straight to the server, as someone else in the studio. */
    owner: (method: string, path: string, body?: unknown) => fetch(`${SERVERS[server].loopback}${path}`, {
      method,
      headers: { authorization: `Bearer ${owner}`, host: SERVERS[server].host, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    async close() {
      expect(relay.count(secret)).toBe(budget)
      await relay.close()
      rmSync(folder, { recursive: true })
    },
  }
}

type Case = Awaited<ReturnType<typeof setup>>

const deck = (title: string, body: string, front = '') => `---\ntitle: ${title}\nproject: cli\n${front}---\n\n# ${title}\n\n${body}\n`

/** The writes the relay passed on, as `METHOD path`. */
const writesOf = (relay: Relay, from = 0) => relay.requests.slice(from).filter(request => request.method !== 'GET').map(request => `${request.method} ${request.path}`)

async function textOf(c: Case, slug: string, draft = false) {
  const response = await c.owner('GET', `/api/presentations/${slug}/markdown${draft ? '?draft' : ''}`)
  return response.ok ? response.text() : null
}

test.describe('vignettes push', () => {
  test('creates a deck in a folder with its local images, as a collaborator, and leaves it private', async () => {
    const c = await setup('first', 'create')
    try {
      c.write('logo.svg', SVG)
      c.write('photo.png', PIXEL)
      c.write(`cli-create-${RUN}.md`, deck('Created', '![photo](./photo.png)', 'brand:\n  operator: ./logo.svg\n'))
      const run = await c.push([`cli-create-${RUN}.md`], 2 + 5 + 2)
      expect(run.status).toBe(0)
      expect(run.document.results).toEqual([expect.objectContaining({ slug: `cli-create-${RUN}`, action: 'created', url: `${c.relay.origin}/edit/cli-create-${RUN}`, problems: [], warnings: [] })])
      expect(writesOf(c.relay)).toEqual(['POST /api/presentations', `POST /api/media?deck=cli-create-${RUN}`, `POST /api/media?deck=cli-create-${RUN}`, `PUT /api/presentations/cli-create-${RUN}`, `POST /api/presentations/cli-create-${RUN}/publish`])
      const published = await textOf(c, `cli-create-${RUN}`)
      expect(published).toMatch(/operator: \/media\/[0-9a-f]{32}\.svg\n/)
      expect(published).toMatch(/!\[photo\]\(\/media\/[0-9a-f]{32}\.png\)/)
      expect(readFileSync(join(c.folder, `cli-create-${RUN}.md`), 'utf8')).toContain('./photo.png')
      const answer = await (await c.owner('GET', `/api/presentations/cli-create-${RUN}`)).json()
      expect(answer.status).toBe('private')
    }
    finally {
      await c.close()
    }
  })

  test('sends no request for a deck with an error', async () => {
    const c = await setup('first', 'check-error')
    try {
      c.write(`cli-error-${RUN}.md`, deck('Error', '![absent](./absent.png)'))
      const run = await c.push([`cli-error-${RUN}.md`])
      expect(run.status).toBe(1)
      expect(run.document.results[0]).toMatchObject({ action: 'refused', problems: [expect.objectContaining({ code: 'image-missing' })] })
      expect(c.relay.requests).toEqual([])
    }
    finally {
      await c.close()
    }
  })

  test('reads alone under --dry-run, and the next run sends the writes it listed', async () => {
    const c = await setup('first', 'dry-run')
    try {
      c.write('photo.png', PIXEL)
      c.write(`cli-dry-run-${RUN}.md`, deck('Dry run', '![photo](./photo.png)'))
      const dry = await c.push([`cli-dry-run-${RUN}.md`, '--dry-run'])
      expect(dry.status).toBe(0)
      const [planned] = dry.document.results
      expect(planned).toMatchObject({ action: 'create', files: [{ path: './photo.png', name: expect.stringMatching(/^[0-9a-f]{32}\.png$/) }] })
      expect(writesOf(c.relay)).toEqual([])
      const from = c.relay.requests.length
      expect((await c.push([`cli-dry-run-${RUN}.md`])).document.results[0]!.action).toBe('created')
      expect(writesOf(c.relay, from)).toEqual(planned!.writes)
    }
    finally {
      await c.close()
    }
  })

  test('publishes when it runs again after an answer lost at each write, and the deck stays private', async () => {
    const c = await setup('first', 'resume')
    try {
      c.write('photo.png', PIXEL)
      const source = readFileSync('test/e2e/fixtures/decks/composants.md', 'utf8').replace('title: "Composants"', 'title: "Composants"\nproject: cli')
      for (const [index, path] of [/^\/api\/presentations$/, /^\/api\/media/, /^\/api\/presentations\/[^/]+$/, /\/publish$/].entries()) {
        const slug = `cli-resume-${index}-${RUN}`
        c.write(`${slug}.md`, `${source}\n![photo](./photo.png)\n`)
        c.relay.rule({ matches: writes(path), cut: true })
        const cut = await c.push([`${slug}.md`], 2 + 5 + 1)
        expect(cut.status).toBe(6)
        expect(cut.document.results[0]).toMatchObject({ action: 'stopped', error: { code: 'instance-unreachable' } })
        const again = await c.push([`${slug}.md`], 2 + 5 + 1)
        expect(again.status, again.stdout).toBe(0)
        // After the publication, the published version is the text: the run uploads the image again.
        expect(again.document.results[0]!.action).toBe(index === 3 ? 'identical' : 'published')
        expect((await (await c.owner('GET', `/api/presentations/${slug}`)).json()).status).toBe('private')
      }
    }
    finally {
      await c.close()
    }
  })

  test('stops on a save whose answer lacks the digest, without publishing, and skips the next decks', async () => {
    const c = await setup('first', 'digest-unchecked')
    try {
      c.write(`cli-unchecked-${RUN}.md`, deck('Unchecked', 'Text.'))
      c.write(`cli-unchecked-next-${RUN}.md`, deck('Next', 'Text.'))
      c.relay.rule({ matches: request => request.method === 'PUT', strip: 'draftDigest' })
      const run = await c.push([`cli-unchecked-${RUN}.md`, `cli-unchecked-next-${RUN}.md`])
      expect(run.status).toBe(6)
      expect(run.document.results.map(result => result.action)).toEqual(['digest-unchecked', 'skipped'])
      expect(run.document.results[0]!.error.code).toBe('digest-unchecked')
      expect(writesOf(c.relay)).toEqual(['POST /api/presentations', `PUT /api/presentations/cli-unchecked-${RUN}`])
      expect(await textOf(c, `cli-unchecked-${RUN}`)).toBeNull()
    }
    finally {
      await c.close()
    }
  })

  test('uploads each image again after an upload refused, and the instance serves each image of the published text', async ({ page }) => {
    const c = await setup('origins', 'upload-resume')
    try {
      c.write('photo.png', PIXEL)
      // The form of `stringifyDocument`, which a pulled file has.
      c.write(`cli-upload-${RUN}.md`, `---\ntitle: Upload\nproject: cli\n---\n\n# Upload\n\n![photo](./photo.png)\n`)
      c.relay.rule({ matches: writes(/^\/api\/media/), refuse: true })
      const refused = await c.push([`cli-upload-${RUN}.md`])
      expect(refused.document.results[0]).toMatchObject({ action: 'stopped', error: { code: 'instance-error' } })
      const again = await c.push([`cli-upload-${RUN}.md`])
      expect(again.document.results[0]!.action).toBe('published')
      const published = (await textOf(c, `cli-upload-${RUN}`))!
      const names = [...published.matchAll(/\/media\/[0-9a-f]{32}\.png/g)].map(match => match[0])
      expect(names).toHaveLength(1)
      await signInAsEditor(page)
      for (const name of names) {
        const response = await page.goto(`${STUDIO}${name}`)
        expect(response!.status()).toBe(200)
        expect(new Uint8Array(await response!.body())).toEqual(PIXEL)
      }
    }
    finally {
      await c.close()
    }
  })

  test('uploads an image the published version cites already under the same name, and finds the deck identical', async () => {
    const c = await setup('first', 'same-image')
    try {
      c.write('photo.png', PIXEL)
      c.write(`cli-same-${RUN}.md`, deck('Same', '![photo](./photo.png)'))
      expect((await c.push([`cli-same-${RUN}.md`])).document.results[0]!.action).toBe('created')
      const from = c.relay.requests.length
      const again = await c.push([`cli-same-${RUN}.md`], 2 + 5 + 1)
      expect(again.document.results[0]).toMatchObject({ action: 'identical', warnings: [] })
      expect(writesOf(c.relay, from)).toEqual([`POST /api/media?deck=cli-same-${RUN}`])
    }
    finally {
      await c.close()
    }
  })

  test('refuses a draft of someone else, then publishes over it with --force after a copy', async () => {
    const c = await setup('first', 'force')
    try {
      c.write(`cli-force-${RUN}.md`, deck('Force', 'Mine.'))
      expect((await c.push([`cli-force-${RUN}.md`])).document.results[0]!.action).toBe('created')
      const read = await (await c.owner('GET', `/api/presentations/cli-force-${RUN}?draft`)).json()
      const theirs = deck('Force', 'Theirs.')
      expect((await c.owner('PUT', `/api/presentations/cli-force-${RUN}`, { raw: theirs, stamp: read.stamp })).status).toBe(200)
      c.write(`cli-force-${RUN}.md`, deck('Force', 'Mine again.'))
      const refused = await c.push([`cli-force-${RUN}.md`])
      expect(refused.status).toBe(5)
      expect(refused.document.results[0]!.action).toBe('unpublished-draft')
      const forced = await c.push([`cli-force-${RUN}.md`, '--force'])
      expect(forced.status).toBe(0)
      const [result] = forced.document.results
      expect(result).toMatchObject({ action: 'published', replaced: expect.stringMatching(new RegExp(`cli-force-${RUN}\\.md\\.replaced-\\d+$`)) })
      expect(readFileSync(result!.replaced, 'utf8')).toBe(theirs)
      expect(readdirSync(c.folder).filter(file => file.endsWith('.md'))).toEqual([`cli-force-${RUN}.md`])
    }
    finally {
      await c.close()
    }
  })

  test('stops on a version published in the studio since the pull, then publishes a pulled draft without --force', async () => {
    const c = await setup('first', 'state')
    const slug = `cli-state-${RUN}`
    const file = `${slug}.md`
    // CRLF line ends and letters outside ASCII: the digest of the pulled bytes is the digest of the published text.
    const crlf = (text: string) => text.replaceAll('\n', '\r\n')
    try {
      c.write(file, crlf(deck('État', 'Première version, déjà publiée.')))
      expect((await c.push([file])).document.results[0]!.action).toBe('created')
      expect((await c.pull([slug])).document.results[0]!.action).toBe('identical')
      expect((await c.push([file])).document.results[0]!.action).toBe('identical')
      expect(readFileSync(join(c.folder, '.vignettes', '.gitignore'), 'utf8')).toBe('*\n')
      c.write(file, crlf(deck('État', 'Deuxième version, après le pull.')))
      expect((await c.push([file])).document.results[0]!.action).toBe('published')

      // Someone publishes another text in the studio: the file has not seen it.
      const read = await (await c.owner('GET', `/api/presentations/${slug}?draft`)).json()
      expect((await c.owner('PUT', `/api/presentations/${slug}`, { raw: crlf(deck('État', 'Leur version.')), stamp: read.stamp })).status).toBe(200)
      expect((await c.owner('POST', `/api/presentations/${slug}/publish`)).status).toBe(200)
      c.write(file, crlf(deck('État', 'Ma modification.')))
      const before = c.relay.requests.length
      const ahead = await c.push([file])
      expect(ahead.status).toBe(5)
      expect(ahead.document.results[0]!.action).toBe('published-ahead')
      expect(writesOf(c.relay, before)).toEqual([])

      // The pulled draft goes without --force, and a draft written since stops it.
      const draft = await (await c.owner('GET', `/api/presentations/${slug}?draft`)).json()
      expect((await c.owner('PUT', `/api/presentations/${slug}`, { raw: crlf(deck('État', 'Leur brouillon.')), stamp: draft.stamp })).status).toBe(200)
      expect((await c.pull([slug, '--draft', '--force'])).document.results[0]!.action).toBe('written')
      expect(readFileSync(join(c.folder, file), 'utf8')).toBe(crlf(deck('État', 'Leur brouillon.')))
      c.write(file, crlf(deck('État', 'Leur brouillon, puis ma modification.')))
      const typed = await (await c.owner('GET', `/api/presentations/${slug}?draft`)).json()
      expect((await c.owner('PUT', `/api/presentations/${slug}`, { raw: crlf(deck('État', 'Leur brouillon, retouché depuis.')), stamp: typed.stamp })).status).toBe(200)
      const stopped = await c.push([file])
      expect(stopped.status).toBe(5)
      expect(stopped.document.results[0]!.action).toBe('unpublished-draft')
      expect((await c.pull([slug, '--draft', '--force'])).document.results[0]!.action).toBe('written')
      c.write(file, crlf(deck('État', 'Leur brouillon, puis ma modification.')))
      const published = await c.push([file])
      expect(published.status).toBe(0)
      expect(published.document.results[0]).toMatchObject({ action: 'published' })
      expect(await (await c.owner('GET', `/api/presentations/${slug}/markdown`)).text()).toBe(crlf(deck('État', 'Leur brouillon, puis ma modification.')))
    }
    finally {
      await c.close()
    }
  })

  test('pulls a deck with its uploaded image into another folder, and pushes the pulled file back as identical', async () => {
    const c = await setup('first', 'images')
    const slug = `cli-images-${RUN}`
    try {
      c.write('logo.png', PIXEL)
      c.write(`${slug}.md`, deck('Images', '![Logo](./logo.png)'))
      expect((await c.push([`${slug}.md`])).document.results[0]!.action).toBe('created')
      mkdirSync(join(c.folder, 'pulled'))
      const pulled = await c.pull([slug, '--out', 'pulled'])
      expect(pulled.document.results[0]).toMatchObject({ action: 'written', warnings: [] })
      const [name] = readdirSync(join(c.folder, 'pulled', 'media'))
      expect(Buffer.from(readFileSync(join(c.folder, 'pulled', 'media', name!))).equals(Buffer.from(PIXEL))).toBe(true)
      expect(readFileSync(join(c.folder, 'pulled', `${slug}.md`), 'utf8')).toBe(deck('Images', `![Logo](media/${name})`))
      expect((await c.pull([slug, '--out', 'pulled'])).document.results[0]!.action).toBe('identical')
      expect((await c.push([`pulled/${slug}.md`])).document.results[0]!.action).toBe('identical')

      // A change of the text alone: the text published differs from the earlier one by that change.
      c.write(`pulled/${slug}.md`, deck('Images', `![Logo](media/${name})\n\nAdded after the pull.`))
      expect((await c.push([`pulled/${slug}.md`])).document.results[0]!.action).toBe('published')
      expect(await (await c.owner('GET', `/api/presentations/${slug}/markdown`)).text()).toBe(deck('Images', `![Logo](/media/${name})\n\nAdded after the pull.`))

      // An image uploaded for a private deck of the owner, which the collaborator does not read, keeps its address.
      const hidden = Uint8Array.from([...PIXEL, 0])
      const hiddenName = await mediaName(hidden, 'image/png')
      mkdirSync(join(c.folder, 'owner'))
      writeFileSync(join(c.folder, 'owner', 'hidden.png'), hidden)
      writeFileSync(join(c.folder, 'owner', `${slug}-hidden.md`), `---\ntitle: Hidden\n---\n\n# Hidden\n\n![H](./hidden.png)\n`)
      const owned = await vignettes(['push', `${slug}-hidden.md`], { cwd: join(c.folder, 'owner'), origin: c.relay.origin, token: token('first', 'owner') })
      expect(owned.document.results[0]!.action).toBe('created')
      c.write(`${slug}-other.md`, deck('Other', `![O](/media/${hiddenName})`))
      expect((await c.push([`${slug}-other.md`])).document.results[0]!.action).toBe('created')
      const other = await c.pull([`${slug}-other`, '--out', 'pulled'])
      expect(other.document.results[0]).toMatchObject({ action: 'written', warnings: [{ code: 'image-unpulled' }] })
      expect(readFileSync(join(c.folder, 'pulled', `${slug}-other.md`), 'utf8')).toContain(`/media/${hiddenName}`)
    }
    finally {
      await c.close()
    }
  })

  test('lists the deck the account created, with the fields of a token, its theme and its date included', async () => {
    const c = await setup('first', 'list')
    const slug = `cli-list-${RUN}`
    try {
      c.write(`${slug}.md`, deck('Listed', 'In the catalog.'))
      expect((await c.push([`${slug}.md`])).document.results[0]!.action).toBe('created')
      const before = c.relay.requests.length
      const listed = await c.list()
      expect(listed.status).toBe(0)
      expect(listed.document.results).toContainEqual({ slug, title: 'Listed', folder: 'cli', alias: null, status: 'private', lifecycle: 'live', published: true, editable: true, unpublishedChanges: false, theme: expect.any(String), family: null, variant: null, replacedBy: null, updatedAt: expect.any(String) })
      expect(c.relay.requests.slice(before).map(request => `${request.method} ${request.path}`)).toEqual(['GET /api/tokens/current', 'GET /api/presentations'])
    }
    finally {
      await c.close()
    }
  })

  test('stops on a draft saved by someone else between the read and the save', async () => {
    const c = await setup('first', 'conflict')
    try {
      c.write(`cli-conflict-${RUN}.md`, deck('Conflict', 'One.'))
      expect((await c.push([`cli-conflict-${RUN}.md`])).document.results[0]!.action).toBe('created')
      c.write(`cli-conflict-${RUN}.md`, deck('Conflict', 'Two.'))
      c.relay.rule({
        matches: request => request.method === 'PUT',
        before: async () => {
          const read = await (await c.owner('GET', `/api/presentations/cli-conflict-${RUN}?draft`)).json()
          expect((await c.owner('PUT', `/api/presentations/cli-conflict-${RUN}`, { raw: deck('Conflict', 'Theirs.'), stamp: read.stamp })).status).toBe(200)
        },
      })
      const run = await c.push([`cli-conflict-${RUN}.md`])
      expect(run.status).toBe(5)
      expect(run.document.results[0]!.action).toBe('conflict')
      expect(await textOf(c, `cli-conflict-${RUN}`, true)).toBe(deck('Conflict', 'Theirs.'))
    }
    finally {
      await c.close()
    }
  })

  test('stops on a deck open in the editor', async ({ page }) => {
    const c = await setup('origins', 'live-session')
    try {
      c.write(`cli-live-${RUN}.md`, deck('Live', 'One.'))
      expect((await c.push([`cli-live-${RUN}.md`])).document.results[0]!.action).toBe('created')
      await signInAsEditor(page)
      const socket = page.waitForEvent('websocket')
      await page.goto(`${STUDIO}/edit/cli-live-${RUN}`)
      await (await socket).waitForEvent('framereceived')
      c.write(`cli-live-${RUN}.md`, deck('Live', 'Two.'))
      const run = await c.push([`cli-live-${RUN}.md`])
      expect(run.status).toBe(5)
      expect(run.document.results[0]!.action).toBe('live-session')
    }
    finally {
      await c.close()
    }
  })

  test('finds a deck whose published version is the text sent identical, and runs content:republish:prod with its own requests', async () => {
    const c = await setup('first', 'identical')
    try {
      c.write(`cli-identical-${RUN}.md`, deck('Identical', 'Text.'))
      expect((await c.push([`cli-identical-${RUN}.md`])).document.results[0]!.action).toBe('created')
      const again = await c.push([`cli-identical-${RUN}.md`])
      expect(again.document.results[0]!.action).toBe('identical')
      // The script of the content repository, with the content token, through the same relay.
      const from = c.relay.requests.length
      const deps = { remote: c.relay.origin, token: CONTENT_TOKEN, fetch }
      const items = await planRemoteRepublish(deps, [{ slug: `cli-identical-${RUN}`, raw: deck('Identical', 'Republished.') }])
      expect(items.map(item => item.action)).toEqual(['republish'])
      await applyRemoteRepublish(deps, items)
      expect(c.relay.requests.slice(from).map(request => `${request.method} ${request.path}`)).toEqual([`GET /api/presentations/cli-identical-${RUN}?draft`, `PUT /api/presentations/cli-identical-${RUN}`, `POST /api/presentations/cli-identical-${RUN}/publish`])
      expect(await textOf(c, `cli-identical-${RUN}`)).toBe(deck('Identical', 'Republished.'))
    }
    finally {
      await c.close()
    }
  })
})

test.describe('vignettes folders', () => {
  test('lists the folder of the collaborator, who creates no folder', async () => {
    const c = await setup('first', 'folders')
    try {
      const listed = await c.command(['folders'])
      expect(listed.status).toBe(0)
      expect(listed.document.results).toContainEqual({ slug: CLI_FOLDER, parent: null, title: 'Command line', grant: 'editor', canCreateDeck: true, default: false })
      const refused = await c.command(['create-folder', `cli-folder-${RUN}`])
      expect(refused.status).toBe(4)
      expect(refused.document.error).toMatchObject({ code: 'token-forbidden' })
    }
    finally {
      await c.close()
    }
  })

  test('creates a folder and its subfolder, sets the subfolder as the default folder and pushes a deck into each', async () => {
    const c = await setup('first', 'create-folder')
    const slug = `cli-folder-${RUN}`
    try {
      expect((await c.command(['create-folder', slug])).document.results).toEqual([{ slug, title: slug }])
      const taken = await c.command(['create-folder', slug])
      expect(taken.status).toBe(5)
      expect(taken.document.error).toMatchObject({ code: 'folder-taken' })
      const sub = `${slug}/drafts`
      expect((await c.command(['create-folder', sub, '--title', 'Drafts'])).document.results).toEqual([{ slug: sub, title: 'Drafts' }])
      expect((await c.command(['default-folder', sub])).document.results).toEqual([{ folder: sub }])
      const listed = (await c.command(['folders'])).document.results
      expect(listed).toContainEqual({ slug, parent: null, title: slug, grant: null, canCreateDeck: true, default: false })
      expect(listed).toContainEqual({ slug: sub, parent: slug, title: 'Drafts', grant: null, canCreateDeck: true, default: true })
      c.write(`${slug}-deck.md`, '---\ntitle: In the subfolder\n---\n\n# In the subfolder\n')
      expect((await c.push([`${slug}-deck.md`])).document.results[0]).toMatchObject({ action: 'created', folder: sub })
      c.write(`${slug}-top.md`, '---\ntitle: In the folder\n---\n\n# In the folder\n')
      expect((await c.push([`${slug}-top.md`, '--folder', slug])).document.results[0]).toMatchObject({ action: 'created', folder: slug })
    }
    finally {
      await c.close()
    }
  })
})

test.describe('vignettes freeze', () => {
  test('freezes the deck of an alias on a bundle of .frozen/, which /p/ then serves, and unfreezes it', async () => {
    const c = await setup('first', 'freeze')
    const bundle = `cli-gel-${RUN}`
    const dir = resolve('.frozen', bundle)
    const anonymous = (path: string) => fetch(`${SERVERS.first.loopback}${path}`, { headers: { host: SERVERS.first.host } })
    try {
      // A retry finds the deck frozen by the run before it.
      await c.owner('POST', '/api/presentations/gel/unfreeze')
      const refused = await c.command(['freeze', 'gel', '--bundle', bundle])
      expect(refused.status).toBe(5)
      expect(refused.document.results).toEqual([{ slug: 'gel', reason: 'no-bundle', message: expect.stringContaining('gel') }])

      mkdirSync(join(dir, 'slides', 'gel--standalone'), { recursive: true })
      mkdirSync(join(dir, 'source'))
      writeFileSync(join(dir, 'slides', 'gel--standalone', 'index.html'), '<h1>Gel figé</h1>')
      writeFileSync(join(dir, 'source', 'gel.md'), (await textOf(c, 'gel'))!)
      const frozen = await c.command(['freeze', 'gel', '--bundle', bundle])
      expect(frozen.status).toBe(0)
      expect(frozen.document.results).toEqual([{ slug: 'gel', lifecycle: 'frozen', frozenBundle: bundle, message: expect.stringContaining(bundle) }])
      const served = await (await anonymous('/api/p/gel')).json()
      expect(served).toMatchObject({ lifecycle: 'frozen', frozenUrl: `/frozen/${bundle}/slides/gel--standalone/` })
      expect(await (await anonymous(served.frozenUrl)).text()).toContain('Gel figé')

      const unfrozen = await c.command(['unfreeze', 'gel'])
      expect(unfrozen.status).toBe(0)
      expect(unfrozen.document.results).toEqual([{ slug: 'gel', lifecycle: 'live', frozenBundle: bundle, message: expect.any(String) }])
      expect(await (await anonymous('/api/p/gel')).json()).toMatchObject({ lifecycle: 'live', slug: 'gel' })
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
      await c.close()
    }
  })
})

test.describe('vignettes set', () => {
  test('files a deck of the owner in a folder and a family under --dry-run then for real, which list reads, and files it back', async () => {
    const c = await setup('first', 'set')
    const slug = `cli-set-${RUN}`
    const folder = `cli-set-${RUN}`
    // A family name of the run: the families of other files of the run stay in their folder.
    const family = `Conf ${RUN}`
    try {
      c.write(`${slug}.md`, deck('Filed', 'In a folder.'))
      expect((await c.push([`${slug}.md`])).document.results[0]!.action).toBe('created')
      expect((await c.command(['create-folder', folder])).status).toBe(0)
      const settings = { folder, alias: slug, family, variant: null, replacedBy: null }
      const dryRun = await c.command(['set', slug, '--folder', folder, '--alias', slug, '--family', family, '--dry-run'])
      expect(dryRun.document.results).toEqual([{ slug, action: 'would-set', ...settings, message: expect.any(String) }])
      expect((await c.list()).document.results).toContainEqual(expect.objectContaining({ slug, folder: CLI_FOLDER, alias: null, family: null }))
      const before = c.relay.requests.length
      const filed = await c.command(['set', slug, '--folder', folder, '--alias', slug, '--family', family])
      expect(filed.status).toBe(0)
      expect(filed.document.results).toEqual([{ slug, action: 'set', ...settings, message: expect.any(String) }])
      expect(writesOf(c.relay, before)).toEqual([`PATCH /api/admin/decks/${slug}`])
      expect((await c.list()).document.results).toContainEqual(expect.objectContaining({ slug, folder, alias: slug, family }))
      const back = await c.command(['set', slug, '--folder', CLI_FOLDER, '--no-alias', '--no-family'])
      expect(back.document.results).toEqual([{ slug, action: 'set', folder: CLI_FOLDER, alias: null, family: null, variant: null, replacedBy: null, message: expect.any(String) }])
    }
    finally {
      await c.close()
    }
  })

  test('stops with token-forbidden for a collaborator after the read of the token alone', async () => {
    const c = await setup('first', 'set-forbidden')
    const slug = `cli-set-forbidden-${RUN}`
    try {
      c.write(`${slug}.md`, deck('Not filed', 'In the folder of the collaborator.'))
      expect((await c.push([`${slug}.md`])).document.results[0]!.action).toBe('created')
      const before = c.relay.requests.length
      const refused = await c.command(['set', slug, '--family', 'Conf'])
      expect(refused.status).toBe(4)
      expect(refused.document.error).toMatchObject({ code: 'token-forbidden' })
      expect(c.relay.requests.slice(before).map(request => `${request.method} ${request.path}`)).toEqual(['GET /api/tokens/current'])
    }
    finally {
      await c.close()
    }
  })
})

test.describe('vignettes pull', () => {
  test('writes the published version or the draft of a deck, and names a deck it cannot read', async () => {
    const c = await setup('first', 'pull')
    try {
      const slug = `cli-pull-${RUN}`
      c.write(`${slug}.md`, deck('Pulled', 'Published.'))
      expect((await c.push([`${slug}.md`])).document.results[0]!.action).toBe('created')
      const read = await (await c.owner('GET', `/api/presentations/${slug}?draft`)).json()
      const draft = deck('Pulled', 'Draft.').replaceAll('\n', '\r\n')
      expect((await c.owner('PUT', `/api/presentations/${slug}`, { raw: draft, stamp: read.stamp })).status).toBe(200)

      // The file pushed is the published version.
      expect((await c.pull([slug])).document.results[0]!.action).toBe('identical')
      c.write(`${slug}.md`, deck('Pulled', 'Changed here.'))
      const differs = await c.pull([slug])
      expect(differs.status).toBe(5)
      expect(differs.document.results[0]!.action).toBe('local-differs')
      const forced = await c.pull([slug, '--force'])
      expect(forced.document.results[0]).toMatchObject({ action: 'written', file: join(realpathSync(c.folder), `${slug}.md`), replaced: expect.stringContaining('.md.replaced-local-') })
      expect(readFileSync(join(c.folder, `${slug}.md`), 'utf8')).toBe(await textOf(c, slug))
      expect(readFileSync(forced.document.results[0]!.replaced, 'utf8')).toBe(deck('Pulled', 'Changed here.'))

      mkdirSync(join(c.folder, 'drafts'))
      const fromDraft = await c.pull([slug, '--draft', '--out', 'drafts'])
      expect(fromDraft.status).toBe(0)
      expect(readFileSync(join(c.folder, 'drafts', `${slug}.md`), 'utf8')).toBe(draft)

      const absent = await c.pull([`cli-absent-${RUN}`])
      expect(absent.status).toBe(4)
      expect(absent.document.results[0]).toMatchObject({ action: 'forbidden', message: `No published version of cli-absent-${RUN} that this account may read on ${c.relay.origin}: the deck does not exist, has no published version, is in the trash, or is not shared with this account.` })

      const unpublished = `cli-unpublished-${RUN}`
      expect((await c.owner('POST', '/api/presentations', { slug: unpublished, raw: deck('Unpublished', 'Draft.'), project: 'cli' })).status).toBe(201)
      expect((await c.pull([unpublished])).document.results[0]).toMatchObject({ action: 'forbidden', message: expect.stringContaining('has no published version') })
      expect((await c.pull([unpublished, '--draft'])).document.results[0]!.action).toBe('written')
      expect((await c.pull([`cli-absent-${RUN}`, '--draft'])).document.results[0]).toMatchObject({ action: 'forbidden', message: expect.stringContaining('is not shared with this account as an editor') })
    }
    finally {
      await c.close()
    }
  })
})

test.describe('the stories of a pushed deck', () => {
  test('reads the index of the Storybook once, and publishes a deck whose story it does not list, with the warning', async () => {
    const paths: string[] = []
    const index = createServer((request, response) => {
      paths.push(request.url ?? '')
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ v: 5, entries: { 'button--primary': { id: 'button--primary', type: 'story' } } }))
    })
    await new Promise<void>(done => index.listen(0, '127.0.0.1', done))
    const c = await setup('first', 'stories')
    try {
      const storybook = `storybook: http://127.0.0.1:${(index.address() as AddressInfo).port}\n`
      c.write(`cli-stories-${RUN}.md`, deck('Stories', ':layout{src="story:button--gone"}\n\n::StoryFrame{story="button--primary"}\n::', storybook))
      const run = await c.push([`cli-stories-${RUN}.md`])
      expect(run.status, run.stdout).toBe(0)
      expect(run.document.results[0]).toMatchObject({ action: 'created', problems: [expect.objectContaining({ code: 'story-unknown', severity: 'warning' })] })
      expect(paths).toEqual(['/index.json'])
      expect(await textOf(c, `cli-stories-${RUN}`)).toContain(':layout{src="story:button--gone"}')
    }
    finally {
      await c.close()
      index.close()
    }
  })
})

test.describe('vignettes --space', () => {
  test('stops an account of several spaces that names none, and pushes, lists and pulls a deck in the space it names', async () => {
    const c = await setup('spaces', 'spaces')
    try {
      const slug = `cli-space-${RUN}`
      c.write('photo.png', PIXEL)
      c.write(`${slug}.md`, `---\ntitle: Space\n---\n\n# Space\n\n![photo](./photo.png)\n`)
      const unnamed = await c.push([`${slug}.md`])
      expect(unnamed.status).toBe(2)
      expect(unnamed.document.error).toMatchObject({ code: 'missing-space', message: expect.stringContaining(`(${SPACES.first}, ${SPACES.second}, ${SPACES.limited})`) })
      expect(writesOf(c.relay)).toEqual([])

      const inSecond = ['--space', SPACES.second]
      const pushed = await c.push([`${slug}.md`, ...inSecond])
      expect(pushed.document).toMatchObject({ ok: true, space: SPACES.second, results: [{ action: 'created', url: `${c.relay.origin}/${SPACES.second}/edit/${slug}` }] })
      expect(writesOf(c.relay).filter(write => !write.includes(` /${SPACES.second}/`))).toEqual([])
      const slugs = async (space: string) => (await c.command(['list', '--space', space])).document.results.map(deck => deck.slug)
      expect(await slugs(SPACES.second)).toContain(slug)
      expect(await slugs(SPACES.first)).not.toContain(slug)

      mkdirSync(join(c.folder, 'pulled'))
      const pulled = await c.pull([slug, ...inSecond, '--out', 'pulled'])
      expect(pulled.document.results[0]).toMatchObject({ action: 'written', warnings: [] })
      expect(readdirSync(join(c.folder, 'pulled', 'media'))).toEqual([await mediaName(PIXEL, 'image/png')])
      expect((await c.push([join('pulled', `${slug}.md`), ...inSecond])).document.results[0]!.action).toBe('identical')
      // The bundles of an instance belong to its first space.
      expect((await c.command(['freeze', slug, ...inSecond])).document.error!.message).toContain('409 (A deck is frozen in the first space of the instance alone)')
    }
    finally {
      await c.close()
    }
  })
})

test.describe('the publication route', () => {
  // The server registers the components of the extension packages: an image
  // attribute of `::JsonTour` reads as an image there, as in the editor, and
  // the block check of `::Chart` reads its data.
  test('refuses a draft whose extension components hold a refused image address and unreadable data', async () => {
    const slug = `refused-${RUN}`
    const call = (method: string, path: string, body?: unknown) => fetch(`${SERVERS.first.loopback}${path}`, {
      method,
      headers: { 'authorization': `Bearer ${CONTENT_TOKEN}`, 'host': SERVERS.first.host, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const created = await call('POST', '/api/content/push', { stubs: [{ slug, raw: deck('Refused', 'Text'), registry: null }], apply: true })
    expect(created.status).toBe(200)
    const draft = deck('Refused', '::JsonTour{image="javascript:alert(1)"}\n```json\n{}\n```\n::\n\n::Chart\n---\nalt: A\nmarks: [{ mark: barX, x: b, y: a }]\n---\n```csv\na,b\nx\n```\n::')
    expect((await call('PUT', `/api/presentations/${slug}`, { raw: draft })).status).toBe(200)
    const refused = await call('POST', `/api/presentations/${slug}/publish`)
    expect(refused.status).toBe(400)
    expect((await refused.json()).data.problems).toEqual([expect.objectContaining({ code: 'refused' }), expect.objectContaining({ code: 'chart-data' })])
  })

  // The server registers the extension of `@vignettes/storybook`: a story
  // behind the text is a frame it refuses there, where an unknown scheme would
  // only warn.
  test('reads a story reference with the media scheme of the extension', async () => {
    const slug = `story-behind-${RUN}`
    const call = (method: string, path: string, body?: unknown) => fetch(`${SERVERS.first.loopback}${path}`, {
      method,
      headers: { 'authorization': `Bearer ${CONTENT_TOKEN}`, 'host': SERVERS.first.host, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    expect((await call('POST', '/api/content/push', { stubs: [{ slug, raw: deck('Story', 'Text'), registry: null }], apply: true })).status).toBe(200)
    expect((await call('PUT', `/api/presentations/${slug}`, { raw: deck('Story', ':layout{media="behind" src="story:a--b"}\n\nText') })).status).toBe(200)
    const refused = await call('POST', `/api/presentations/${slug}/publish`)
    expect(refused.status).toBe(400)
    expect((await refused.json()).data.problems).toEqual([expect.objectContaining({ code: 'layout-behind-needs-image' })])
  })
})
