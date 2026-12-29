import type { FreezeRun } from '@vignettes/freeze'
import type { PullDeps, PullOptions } from '../../scripts/freeze'
import type { PulledDeck } from '../../scripts/lib/pulled-deck'
import type { FakeBucket } from './helpers/fake-bucket'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, openDatabaseFile, singleSpace } from '../../layers/studio/server/db/open'
import { freezeFromDatabase, freezeFromInstance, readFreezeArgs } from '../../scripts/freeze'
import { writePulledDeck } from '../../scripts/lib/pulled-deck'
import { fakeBucket } from './helpers/fake-bucket'

const raw = '---\ntitle: Bilan\n---\n\n# Bilan\n\nTexte publié, avec un espace final \n'
const deck: PulledDeck = {
  slug: 'bilan',
  title: 'Bilan',
  status: 'published',
  lifecycle: 'live',
  project: 'equipe',
  theme: 'dsfr',
  alias: 'bilan-2026',
  frozenBundle: null,
  raw,
}

const env = {
  PATH: '/usr/bin',
  HOME: '/home/operator',
  LC_ALL: 'fr_FR.UTF-8',
  XDG_CONFIG_HOME: '/home/operator/.config',
  npm_config_user_agent: 'pnpm',
  MISE_ENV: 'csplab',
  NUXT_CONTENT_DIR: 'presentations',
  NUXT_PUBLIC_DEFAULT_THEME: 'dsfr',
  VIGNETTES_REMOTE: 'https://instance.test',
  NUXT_CONTENT_TOKEN: 'content-token',
  NUXT_SESSION_PASSWORD: 'session-password',
  NUXT_OAUTH_GITHUB_CLIENT_SECRET: 'oauth-secret',
  NUXT_FROZEN_S3_BUCKET: 'instance-frozen',
  NUXT_FROZEN_S3_ACCESS_KEY_ID: 'frozen-id',
  NUXT_FROZEN_S3_SECRET_ACCESS_KEY: 'frozen-secret',
  NUXT_STATIC_S3_BUCKET: 'instance-static',
  NUXT_APP_CDN_URL: 'https://instance-static.s3.fr-par.scw.cloud/',
  STATIC_PUBLISH_S3_ACCESS_KEY_ID: 'publish-id',
  STATIC_PUBLISH_S3_SECRET_ACCESS_KEY: 'publish-secret',
}

let root: string
let runs: FreezeRun[]
let lines: string[]
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'freeze-pull-'))
  runs = []
  lines = []
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function options(extra: Partial<PullOptions> = {}): PullOptions {
  return { root, slug: 'bilan', instance: { url: 'https://instance.test', token: 'content-token' }, env, gitCommit: 'abc1234', ...extra }
}

/** A build that lays out a bundle as `freezeDeck` does, after reading the deck from its database. */
async function fakeBuild(run: FreezeRun) {
  const opened = await openDatabaseFile({ driver: 'sqlite', path: run.env!.NUXT_DB_PATH! }, { readonly: true })
  const [row] = await opened.inSpace(await singleSpace(opened)).archive.decks()
  await opened.close()
  const outDir = join(run.root, run.descriptor.hostDir)
  for (const [path, text] of [
    ['slides/bilan--standalone/index.html', '<html>'],
    ['reveal/reveal.js', 'reveal'],
    [`source/${run.descriptor.slug}.md`, row!.raw!],
  ]) {
    mkdirSync(dirname(join(outDir, path!)), { recursive: true })
    writeFileSync(join(outDir, path!), text!)
  }
  return outDir
}

function deps(extra: Partial<PullDeps> & { private?: FakeBucket, static?: FakeBucket } = {}): PullDeps {
  const priv = extra.private ?? fakeBucket('private')
  const pub = extra.static ?? fakeBucket('static')
  return {
    readDeck: async () => deck,
    build: (run) => {
      runs.push(run)
      return fakeBuild(run)
    },
    s3Client: config => ((config as { bucket?: string }).bucket === 'instance-static' ? pub : priv),
    log: line => lines.push(line),
    ...extra,
  }
}

describe('freezeFromInstance', () => {
  it('refuses a static bucket without its address, before any request', async () => {
    const readDeck = async () => {
      throw new Error('read')
    }
    await expect(freezeFromInstance(options({ env: { ...env, NUXT_APP_CDN_URL: '' } }), deps({ readDeck }))).rejects.toThrow(/go together/)
  })

  it('refuses an upload to an instance with a static bucket without the publication key, before any request', async () => {
    const readDeck = async () => {
      throw new Error('read')
    }
    const withoutKey = { ...env, STATIC_PUBLISH_S3_ACCESS_KEY_ID: '', STATIC_PUBLISH_S3_SECRET_ACCESS_KEY: '' }
    await expect(freezeFromInstance(options({ env: withoutKey }), deps({ readDeck }))).rejects.toThrow(/publication key/)
    await expect(freezeFromInstance(options({ env: withoutKey, dryRun: true }), deps())).resolves.toBeDefined()
  })

  it.each([
    ['a deck the instance does not serve', null, /no published version/],
    ['a deck without a published version', { ...deck, raw: null }, /no published version/],
    ['a deck without an alias', { ...deck, alias: null }, /no alias/],
    ['an alias that is not a path segment', { ...deck, alias: '../bilan' }, /letters, digits/],
    ['a frozen bundle that is not a path segment', { ...deck, frozenBundle: 'bilan/v2' }, /letters, digits/],
    ['a theme this checkout does not know', { ...deck, theme: 'marque-absente' }, /unknown to this checkout/],
    ['a deck asset the content directory lacks', { ...deck, raw: `${raw}\n![](/images/absente.png)\n` }, /would miss \/images\/absente.png/],
  ])('refuses %s without building nor writing to a bucket', async (_, pulled, message) => {
    const priv = fakeBucket('private')
    const pub = fakeBucket('static')
    await expect(freezeFromInstance(options(), deps({ readDeck: async () => pulled, private: priv, static: pub }))).rejects.toThrow(message)
    expect(runs).toEqual([])
    expect(priv.log).toEqual([])
    expect(pub.log).toEqual([])
  })

  it('takes the default theme of the instance for a deck that names none', async () => {
    const pulled = { ...deck, theme: null }
    await expect(freezeFromInstance(options({ env: { ...env, NUXT_PUBLIC_DEFAULT_THEME: 'marque-absente' } }), deps({ readDeck: async () => pulled }))).rejects.toThrow(/"marque-absente"/)
  })

  it('refuses a bundle of another text in place, without building nor writing', async () => {
    const priv = fakeBucket('private', [], { 'frozen/bilan-2026/source/bilan.md': 'un autre texte' })
    await expect(freezeFromInstance(options(), deps({ private: priv }))).rejects.toThrow(/--replace/)
    expect(runs).toEqual([])
    expect(priv.writes()).toEqual([])
  })

  it('refuses a bundle of another deck in place', async () => {
    const priv = fakeBucket('private', [], { 'frozen/bilan-2026/source/autre.md': raw })
    await expect(freezeFromInstance(options(), deps({ private: priv }))).rejects.toThrow(/another bundle/)
  })

  it('names the bundle after the frozen bundle of the deck, then its alias', async () => {
    await expect(freezeFromInstance(options({ dryRun: true }), deps())).resolves.toMatchObject({ bundle: 'bilan-2026' })
    const pulled = { ...deck, frozenBundle: 'bilan-v1' }
    await expect(freezeFromInstance(options({ dryRun: true }), deps({ readDeck: async () => pulled }))).resolves.toMatchObject({ bundle: 'bilan-v1' })
  })

  it('builds from a database of its own holding the published text, and gives the build the allowed environment only', async () => {
    const priv = fakeBucket('private')
    await freezeFromInstance(options(), deps({ private: priv }))
    const [run] = runs
    expect(run!.env).toEqual({ NUXT_DATABASE_DRIVER: 'sqlite', NUXT_DB_PATH: expect.stringContaining('freeze-db-') })
    expect(run!.baseEnv).toEqual({
      PATH: '/usr/bin',
      HOME: '/home/operator',
      LC_ALL: 'fr_FR.UTF-8',
      XDG_CONFIG_HOME: '/home/operator/.config',
      npm_config_user_agent: 'pnpm',
      MISE_ENV: 'csplab',
      NUXT_CONTENT_DIR: 'presentations',
      NUXT_PUBLIC_DEFAULT_THEME: 'dsfr',
    })
    expect(run!.provenance).toMatchObject({ instance: 'https://instance.test', gitCommit: 'abc1234' })
    expect(priv.objects['frozen/bilan-2026/source/bilan.md']).toBe('file')
    expect(existsSync(dirname(run!.env!.NUXT_DB_PATH!))).toBe(false)
  })

  it('writes the text the instance served, byte for byte, into the bundle', async () => {
    await freezeFromInstance(options({ noUpload: true }), deps())
    expect(readFileSync(join(root, '.frozen/bilan-2026/source/bilan.md'), 'utf8')).toBe(raw)
  })

  it('removes the database of the build when the build fails', async () => {
    let dbPath = ''
    const build = (run: FreezeRun): string => {
      dbPath = run.env!.NUXT_DB_PATH!
      throw new Error('pnpm generate failed')
    }
    await expect(freezeFromInstance(options(), deps({ build }))).rejects.toThrow(/pnpm generate failed/)
    expect(dbPath).not.toBe('')
    expect(existsSync(dirname(dbPath))).toBe(false)
  })

  it('publishes the bundle, then gives the command of the second gesture', async () => {
    const priv = fakeBucket('private')
    const pub = fakeBucket('static')
    await freezeFromInstance(options(), deps({ private: priv, static: pub }))
    expect(JSON.parse(priv.objects['frozen/bilan-2026/static-base']!).base).toMatch(/^https:\/\/instance-static\.s3\.fr-par\.scw\.cloud\/frozen\//)
    expect(Object.keys(pub.objects).some(key => key.endsWith('/reveal/reveal.js'))).toBe(true)
    expect(lines).toContain('\n▶ flip-lifecycle: once the bundle is published, an owner or an editor of the deck runs npx vignettes freeze bilan --bundle bilan-2026 --instance https://instance.test')
  })

  it('with --replace, empties the bundle in place except its mark, then uploads', async () => {
    const mark = `${JSON.stringify({ base: null, previous: [], pending: [] })}\n`
    const priv = fakeBucket('private', [], {
      'frozen/bilan-2026/source/autre.md': 'un autre deck',
      'frozen/bilan-2026/slides/autre--standalone/index.html': '<html>',
      'frozen/bilan-2026/static-base': mark,
    })
    await freezeFromInstance(options({ replace: true }), deps({ private: priv }))
    expect(priv.objects['frozen/bilan-2026/source/autre.md']).toBeUndefined()
    expect(priv.objects['frozen/bilan-2026/slides/autre--standalone/index.html']).toBeUndefined()
    expect(priv.objects['frozen/bilan-2026/source/bilan.md']).toBe('file')
    const deleted = priv.log.findIndex(c => c.name === 'DeleteObjectsCommand')
    const markRead = priv.log.findLastIndex(c => c.name === 'GetObjectCommand' && c.key === 'frozen/bilan-2026/static-base')
    expect(deleted).toBeLessThan(markRead)
  })

  it('gives the command that uploads the built bundle again when the upload fails', async () => {
    const failing = {
      ...fakeBucket('private'),
      send: async (command: { constructor: { name: string } }) => {
        if (command.constructor.name === 'ListObjectsV2Command')
          return { Contents: [] }
        throw new Error('refused')
      },
    }
    await expect(freezeFromInstance(options(), deps({ private: failing })))
      .rejects
      .toThrow(/refused[\s\S]*MISE_ENV=csplab mise run freeze:push -- bilan-2026/)
  })

  it('refuses an upload without the private bucket of the instance, before any request', async () => {
    const readDeck = async () => {
      throw new Error('read')
    }
    await expect(freezeFromInstance(options({ env: { ...env, NUXT_FROZEN_S3_BUCKET: '' } }), deps({ readDeck }))).rejects.toThrow(/private bucket/)
  })

  it.each([
    ['a dry run', { dryRun: true }],
    ['a build without upload', { noUpload: true }],
  ])('sends no command to a bucket for %s', async (_, extra) => {
    const priv = fakeBucket('private')
    const pub = fakeBucket('static')
    await freezeFromInstance(options(extra), deps({ private: priv, static: pub }))
    expect(priv.log).toEqual([])
    expect(pub.log).toEqual([])
  })

  it('reads the bundle in place again before the upload, and refuses one written during the build', async () => {
    const priv = fakeBucket('private')
    const build = async (run: FreezeRun) => {
      priv.objects['frozen/bilan-2026/source/bilan.md'] = 'un texte écrit pendant la construction'
      return fakeBuild(run)
    }
    await expect(freezeFromInstance(options(), deps({ private: priv, build }))).rejects.toThrow(/another bundle[^\n]*overwrite it with --replace/)
    expect(priv.writes()).toEqual([])
  })
})

describe('readFreezeArgs', () => {
  it('reads the alias of a deck of the local database, or the slug of --pull', () => {
    expect(readFreezeArgs(['bilan-2026'])).toMatchObject({ alias: 'bilan-2026', replace: false })
    expect(readFreezeArgs(['--pull', 'bilan', '--theme', 'dsfr', '--replace'])).toMatchObject({ pull: 'bilan', themeOverride: 'dsfr', alias: undefined, replace: true })
  })

  it('refuses an alias given with --pull, and a command with neither', () => {
    expect(() => readFreezeArgs(['bilan-2026', '--pull', 'bilan'])).toThrow(/Usage/)
    expect(() => readFreezeArgs(['--theme', 'dsfr'])).toThrow(/Usage/)
  })

  it('refuses an unknown flag', () => {
    expect(() => readFreezeArgs(['bilan-2026', '--staging'])).toThrow(/Usage/)
  })

  it('refuses --replace without --pull, which reads the state of the deck on its instance', () => {
    expect(() => readFreezeArgs(['bilan-2026', '--replace'])).toThrow(/Usage/)
  })
})

describe('freezeFromDatabase', () => {
  async function localDatabase() {
    const path = join(root, 'local.db')
    const opened = await openDatabase({ driver: 'sqlite', path })
    await opened.migrateSchema()
    await opened.migrateData()
    await writePulledDeck(opened.inSpace(await singleSpace(opened)).archive, deck, { project: null, by: 'unknown', at: new Date() })
    await opened.close()
    return path
  }

  const flags = { dryRun: false, noUpload: false, replace: false }

  it('refuses a static bucket without its address, before opening the database', async () => {
    await expect(freezeFromDatabase(root, { ...flags, alias: 'bilan-2026', dbFile: join(root, 'absent.db') }, { NUXT_STATIC_S3_BUCKET: 'instance-static' }, {
      build: run => fakeBuild(run),
      s3Client: () => fakeBucket('private'),
      log: line => lines.push(line),
    })).rejects.toThrow(/NUXT_APP_CDN_URL/)
    expect(existsSync(join(root, 'absent.db'))).toBe(false)
  })

  it('uploads the built bundle to the private bucket, as the path of --pull does', async () => {
    const priv = fakeBucket('private')
    const pub = fakeBucket('static')
    await freezeFromDatabase(root, { ...flags, alias: 'bilan-2026', dbFile: await localDatabase() }, env, {
      build: (run) => {
        runs.push(run)
        return fakeBuild(run)
      },
      s3Client: config => ((config as { bucket?: string }).bucket === 'instance-static' ? pub : priv),
      log: line => lines.push(line),
    })
    expect(Object.keys(runs[0]!.baseEnv!).filter(name => /S3|SECRET|TOKEN|PASSWORD/.test(name))).toEqual([])
    expect(Object.keys(priv.objects)).toContain('frozen/bilan-2026/source/bilan.md')
    expect(Object.keys(pub.objects).some(key => key.endsWith('/reveal/reveal.js'))).toBe(true)
    expect(lines).toContain('    [x] upload-bundle')
  })

  it('shows the upload unchecked in the plan of a build without upload', async () => {
    await freezeFromDatabase(root, { ...flags, alias: 'bilan-2026', dbFile: await localDatabase(), noUpload: true }, env, {
      build: run => fakeBuild(run),
      s3Client: () => fakeBucket('private'),
      log: line => lines.push(line),
    })
    expect(lines).toContain('    [ ] upload-bundle')
  })

  it('refuses a theme the checkout lacks, and a bundle of another text in place, before the build', async () => {
    const build = vi.fn(fakeBuild)
    const dbFile = await localDatabase()
    await expect(freezeFromDatabase(root, { ...flags, alias: 'bilan-2026', dbFile, themeOverride: 'absent-theme' }, env, { build, s3Client: () => fakeBucket('private'), log: () => {} }))
      .rejects
      .toThrow(/unknown to this checkout/)
    const priv = fakeBucket('private', [], { 'frozen/bilan-2026/source/bilan.md': 'un autre texte' })
    await expect(freezeFromDatabase(root, { ...flags, alias: 'bilan-2026', dbFile }, env, { build, s3Client: () => priv, log: () => {} }))
      .rejects
      .toThrow(/another bundle/)
    expect(build).not.toHaveBeenCalled()
  })
})
