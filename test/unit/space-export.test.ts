import type { AddressInfo } from 'node:net'
import type { Database } from '../../layers/studio/server/db/open'
import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import process from 'node:process'
import { PassThrough } from 'node:stream'
import { mediaName } from '@vignettes/core/media'
import JSZip from 'jszip'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { databaseEnv } from '../../layers/studio/server/db/config'
import { openDatabaseFile } from '../../layers/studio/server/db/open'
import { markdownToYDocUpdate } from '../../layers/studio/shared/collab/ydoc'
import { makePgliteDir, PGLITE_TIMEOUT } from './helpers/adapters'
import { stubH3Globals } from './helpers/server-db'

// The command `space-export` as the host runs it, beside the download of the
// studio, over one PGlite database and one `.media/` folder.
stubH3Globals()
const fixture = vi.hoisted(() => ({ database: undefined as unknown as Database }))
const { currentSpace } = await import('../../layers/studio/server/utils/space')
vi.mock('../../layers/studio/server/utils/db', () => ({
  databaseReady: async () => {},
  servedSpace: () => 1,
  useStores: () => fixture.database.inSpace(currentSpace()),
  useInstanceStores: () => fixture.database.instance,
}))
const { sendSpaceArchive } = await import('../../layers/studio/server/utils/space-export')

const STUDIO = 'https://studio.example'
const IMAGE = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1])
const image = await mediaName(IMAGE, 'image/png')
const lost = `${'0'.repeat(32)}.png`

let root: string
let dir: string
let space: number
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'vignettes-export-'))
  dir = join(root, 'pglite')
  await makePgliteDir(dir)
  symlinkSync(resolve('layers'), join(root, 'layers'))
  vi.stubEnv('NUXT_STUDIO_URL', `${STUDIO}/`)
  for (const name of ['NUXT_FROZEN_S3_BUCKET', 'NUXT_SPACES_S3_BUCKET'])
    vi.stubEnv(name, '')
}, PGLITE_TIMEOUT)
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  rmSync(root, { recursive: true })
})

async function onDatabase<T>(work: (database: Database) => Promise<T>): Promise<T> {
  fixture.database = await openDatabaseFile({ driver: 'pglite', dir }, { readonly: false })
  try {
    return await work(fixture.database)
  }
  finally {
    await fixture.database.close()
  }
}

function exportTo(folder: string, variables: Record<string, string> = {}) {
  const env = { ...process.env, ...databaseEnv({ driver: 'pglite', dir }), ...variables }
  return new Promise<{ status: number | null, stdout: string, stderr: string }>((done) => {
    const command = execFile(process.execPath, [resolve('scripts/space-export.ts'), 'equipe', folder], { cwd: root, env }, (_error, stdout, stderr) => done({ status: command.exitCode, stdout, stderr }))
  })
}

function filesOf(folder: string): Record<string, string> {
  const paths = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(path => statSync(join(folder, path)).isFile())
  return Object.fromEntries(paths.sort().map(path => [relative(folder, join(folder, path)), readFileSync(join(folder, path)).toString('base64')]))
}

async function downloaded(): Promise<Record<string, string>> {
  const response = new PassThrough()
  const chunks: Buffer[] = []
  response.on('data', chunk => chunks.push(chunk))
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
  await sendSpaceArchive(space, 'fr', response)
  cwd.mockRestore()
  const { files } = await JSZip.loadAsync(Buffer.concat(chunks))
  const read = Object.values(files).filter(file => !file.dir).sort((a, b) => a.name < b.name ? -1 : 1)
  return Object.fromEntries(await Promise.all(read.map(async file => [file.name, await file.async('base64')] as const)))
}

it('writes the files of the download, and refuses a folder that holds any', { timeout: PGLITE_TIMEOUT }, async () => {
  const download = await onDatabase(async ({ instance, inSpace }) => {
    space = (await instance.spaces.create({ slug: 'equipe', name: 'Équipe' })).id
    const { content, deckMeta, drafts } = inSpace(space)
    const media = join(root, '.media', 'spaces', String(space), 'media')
    mkdirSync(media, { recursive: true })
    writeFileSync(join(media, image!), IMAGE)
    for (const [slug, raw] of [['bilan', `# Bilan\n\n![](/media/${image})\n`], ['guide', `# Guide\n\n![](/media/${image}?v=2)\n`], ['jete', `# Jeté\n\n![](/media/${lost})\n`]] as const)
      await content.writer.save({ slug, raw, actor: 'unknown', accessFromText: false })
    await deckMeta.softDelete('jete')
    await drafts.create('guide', markdownToYDocUpdate('# Guide revu\n'))
    const files = await downloaded()
    await instance.spaces.setSuspension(space, 'Hameçonnage')
    return files
  })
  expect(Object.keys(download)).toEqual(['bilan.zip', 'brouillons/guide.md', 'corbeille/jete.md', `guide.images/${image}`, 'guide.md', 'images-manquantes.txt'])

  const folder = join(root, 'export')
  expect(await exportTo(folder)).toMatchObject({ status: 1, stdout: expect.stringContaining('fichiers écrits : 6'), stderr: expect.stringContaining('Images manquantes : 1') })
  expect(filesOf(folder)).toEqual(download)
  expect(await exportTo(folder)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining('contient déjà des fichiers') })
  expect(await exportTo(join(root, 'autre'), { NUXT_STUDIO_URL: '' })).toMatchObject({ status: 2, stderr: expect.stringContaining('NUXT_STUDIO_URL') })
  expect(readdirSync(root)).not.toContain('autre')
})

it('reads the images in the bucket of the spaces, and says that the export is incomplete when it does not answer', { timeout: PGLITE_TIMEOUT }, async () => {
  await onDatabase(async ({ instance, inSpace }) => {
    space = (await instance.spaces.create({ slug: 'equipe', name: 'Équipe' })).id
    await inSpace(space).content.writer.save({ slug: 'bilan', raw: `# Bilan\n\n![](/media/${image})\n`, actor: 'unknown', accessFromText: false })
  })
  const asked: string[] = []
  let status = 200
  const bucket = createServer((request, response) => {
    asked.push(new URL(request.url!, 'http://bucket').pathname)
    response.writeHead(status, { 'content-type': status === 200 ? 'image/png' : 'application/xml' })
    response.end(status === 200 ? IMAGE : '<Error><Code>AccessDenied</Code></Error>')
  })
  await new Promise<void>(done => bucket.listen(0, '127.0.0.1', done))
  try {
    const { port } = bucket.address() as AddressInfo
    const variables = Object.fromEntries(['FROZEN', 'SPACES'].flatMap(name => Object.entries({ BUCKET: name.toLowerCase(), ACCESS_KEY_ID: 'key', SECRET_ACCESS_KEY: 'secret', ENDPOINT: `http://127.0.0.1:${port}` })
      .map(([setting, value]) => [`NUXT_${name}_S3_${setting}`, value])))
    expect(await exportTo(join(root, 'export'), variables)).toMatchObject({ status: 0, stderr: '' })
    expect(readdirSync(join(root, 'export'))).toEqual(['bilan.zip'])
    expect(asked).toEqual([`/spaces/spaces/${space}/media/${image}`])

    status = 403
    expect(await exportTo(join(root, 'refus'), variables)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining(`Export incomplet : supprimer le contenu de ${join(root, 'refus')}`) })
  }
  finally {
    bucket.close()
  }
})
