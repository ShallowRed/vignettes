import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import { Buffer } from 'node:buffer'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markdownToYDocUpdate, yDocUpdateToMarkdown } from '../../layers/studio/shared/collab/ydoc'
import { ADAPTERS, useAdapter } from './helpers/adapters'
import { anon, asUser, stubH3Globals } from './helpers/server-db'

// The copy of a deck and of a folder to another space, through the routes, on
// PostgreSQL, the one database that takes a second space.
stubH3Globals()
const fixture = vi.hoisted(() => ({ inSpace: undefined as unknown as (space: number) => SpaceStores, instance: undefined as unknown as InstanceStores }))
const { currentSpace, withSpace } = await import('../../layers/studio/server/utils/space')
vi.mock('../../layers/studio/server/utils/db', () => ({
  databaseReady: async () => {},
  servedSpace: () => 1,
  useStores: () => fixture.inSpace(currentSpace()),
  useInstanceStores: () => fixture.instance,
}))

let event: any
vi.stubGlobal('useEvent', () => event)
vi.stubGlobal('getRequestURL', (e: any) => new URL(`http://${e.headers.host}${e.path}`))
vi.stubGlobal('useRuntimeConfig', () => ({ app: {}, public: {}, session: {} }))
const SETTINGS = { NUXT_SESSION_PASSWORD: 'copy-password-with-32-characters-', NUXT_STUDIO_URL: 'http://app.example', NUXT_PUBLIC_DECKS_URL: 'http://decks.example', NUXT_SPACE_ADDRESSES: '1', NUXT_SPACE_SIGNUP: '1' }

const { default: copyDeck } = await import('../../layers/studio/server/api/presentations/[slug]/copy.post') as any
const { default: copyFolder } = await import('../../layers/studio/server/api/admin/projects/[slug]/copy.post') as any
const mediaStore = await import('../../layers/studio/server/utils/media-store')
const { mediaName } = await import('@vignettes/core/media')

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const [EVE, EDI, VAL, NOB] = [5, 6, 7, 8]
const LOGINS = { [EVE]: 'eve', [EDI]: 'edi', [VAL]: 'val', [NOB]: 'nob' }
const as = (id: number) => (over: any) => asUser(id, LOGINS[id]!, over)
const png = (last: number) => Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, last])

const cwd = process.cwd()
const workdir = mkdtempSync(join(tmpdir(), 'space-copy-'))
let personal: number
let team: number
beforeEach(async () => {
  for (const [name, value] of Object.entries(SETTINGS))
    vi.stubEnv(name, value)
  process.chdir(workdir)
  vi.spyOn(console, 'info').mockImplementation(() => {})
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  await db.instance.spaces.rename(1, 'atelier')
  for (const [id, login] of Object.entries(LOGINS)) {
    await db.instance.accounts.upsertOnLogin({ id: Number(id), login })
    await db.rows.update('users', { email: `${login}@example.org` }, { id: Number(id) })
  }
  personal = (await db.instance.spaces.open({ slug: 'eve', name: 'Eve', kind: 'personal', account: EVE })).id
  team = (await db.instance.spaces.open({ slug: 'equipe', name: 'Équipe', kind: 'team', account: EVE })).id
  await db.inSpace(1).members.setRole(EVE, 'owner')
  await db.inSpace(1).members.setRole(EDI, 'editor')
  await db.inSpace(1).members.setRole(VAL, 'viewer')
  await db.inSpace(team).members.setRole(EDI, 'editor')
  await db.inSpace(team).members.setRole(VAL, 'viewer')
})
afterAll(() => {
  process.chdir(cwd)
  rmSync(workdir, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

const text = (title: string, body = '', keys = '') => `---\ntitle: ${title}\n${keys}---\n\n# ${title}\n${body}`
async function publish(slug: string, raw = text(slug), { space = 1, ...axes }: Record<string, any> = {}) {
  const by = { id: EVE, login: 'eve' }
  await db.inSpace(space).content.writer.save({ slug, raw, actor: by, accessFromText: true })
  if (Object.keys(axes).length > 0)
    await db.inSpace(space).deckMeta.update(slug, axes)
}
async function write(slug: string, raw: string, space = 1) {
  const { drafts } = db.inSpace(space)
  await drafts.create(slug, markdownToYDocUpdate(raw))
}

/** Calls a route of the copy from the first space, or from another one. */
async function call(route: any, visitor: (over: any) => any, slug: string, body: any, from = 1): Promise<any> {
  event = visitor({ method: 'POST', path: '/', params: { slug }, headers: { host: 'app.example' }, context: { space: from }, body })
  try {
    return await route(event)
  }
  catch (error: any) {
    if (!error.statusCode)
      throw error
    return [error.statusCode, error.data?.reason, error.data?.limit].filter(part => part !== undefined)
  }
}
const deckTo = (slug: string, space = team, { by = EVE, ...rest }: { by?: number, folder?: string } = {}) => call(copyDeck, as(by), slug, { space, ...rest })
const folderTo = (slug: string, space = team, by = EVE) => call(copyFolder, as(by), slug, { space })

const publishedIn = async (space: number, slug: string) => (await db.inSpace(space).content.source.load(slug))?.raw ?? null
async function draftIn(space: number, slug: string) {
  const draft = await db.inSpace(space).drafts.load(slug)
  return draft && yDocUpdateToMarkdown(draft)
}
const decksIn = async (space: number) => (await db.inSpace(space).deckMeta.listManaged()).map(deck => [deck.slug, deck.project ?? null]).sort()
const foldersIn = async (space: number) => (await db.inSpace(space).projectDirectory.list()).map(folder => [folder.slug, folder.title])
const DONE = { copied: true }

describe('the copy of a deck', () => {
  it('arrives published and private, with its other draft, and leaves the original as it was', async () => {
    await publish('talk', text('Talk', '', 'status: public\n'), { alias: 'causerie', accessPasswordHash: 'hash', family: 'Causerie', variantLabel: 'Français' })
    await write('talk', text('Talk', 'Later'))
    await db.inSpace(1).deckGrants.set('talk', VAL, 'editor', { id: EVE, login: 'eve' })
    const before = await db.inSpace(1).deckMeta.get('talk')

    await expect(deckTo('talk')).resolves.toEqual(DONE)
    await expect(publishedIn(team, 'talk')).resolves.toBe(text('Talk'))
    await expect(draftIn(team, 'talk')).resolves.toBe(text('Talk', 'Later'))
    await expect(db.inSpace(team).deckMeta.get('talk')).resolves.toMatchObject({ title: 'Talk', status: 'private', managed: true, lifecycle: 'live', family: 'Causerie', variantLabel: 'Français' })
    const { alias, accessPasswordHash } = (await db.inSpace(team).deckMeta.get('talk'))!
    expect([alias, accessPasswordHash].map(value => value ?? null)).toEqual([null, null])
    await expect(db.inSpace(team).deckGrants.listForDeck('talk')).resolves.toEqual([])
    await expect(db.inSpace(1).deckMeta.get('talk')).resolves.toEqual(before)
  })

  it('stays private in a space that publishes, whatever access its text names', async () => {
    await publish('talk', text('Talk', '', 'access: public\naccessPassword: hash\n'), { space: team })
    await write('notes', text('Notes', '', 'access: public\n'), team)
    for (const slug of ['talk', 'notes']) {
      await expect(call(copyDeck, as(EVE), slug, { space: 1 }, team)).resolves.toEqual(DONE)
      await expect(db.inSpace(1).deckMeta.get(slug)).resolves.toMatchObject({ status: 'private', managed: true })
    }
    await expect(publishedIn(1, 'talk')).resolves.toBe(text('Talk'))
    await expect(draftIn(1, 'notes')).resolves.toBe(text('Notes'))
  })

  it('has one text when the draft says the same as the published one, and a draft alone when nothing is published', async () => {
    await publish('talk')
    await write('talk', text('talk'))
    await write('notes', text('Notes'))
    await deckTo('talk')
    await deckTo('notes')
    await expect(draftIn(team, 'talk')).resolves.toBeNull()
    await expect(publishedIn(team, 'notes')).resolves.toBeNull()
    await expect(draftIn(team, 'notes')).resolves.toBe(text('Notes'))
  })

  it('copies a frozen deck as one to edit', async () => {
    await publish('talk')
    await db.rows.update('decks', { lifecycle: 'frozen', frozenBundle: 'talk' }, { slug: 'talk' })
    await expect(deckTo('talk')).resolves.toEqual(DONE)
    await expect(db.rowsIn(team).select('decks')).resolves.toMatchObject([{ lifecycle: 'live', frozenBundle: null }])
  })

  it('takes a number beside a slug, an alias or a deck of the trash, and changes none of them', async () => {
    await publish('talk')
    await publish('talk', text('Here'), { space: team, family: 'Causerie' })
    await publish('other', text('Other'), { space: team, alias: 'talk-2' })
    await publish('talk-3', text('Gone'), { space: team })
    await db.inSpace(team).deckMeta.softDelete('talk-3')
    await db.inSpace(1).deckMeta.update('talk', { family: 'Causerie', variantLabel: 'Français' })
    await expect(deckTo('talk')).resolves.toEqual(DONE)
    await expect(publishedIn(team, 'talk')).resolves.toBe(text('Here'))
    await expect(publishedIn(team, 'talk-4')).resolves.toBe(text('talk'))
    // The family of this name may be in another folder.
    await expect(db.rowsIn(team).select('decks', { slug: 'talk-4' })).resolves.toMatchObject([{ family: null, variantLabel: null }])
  })

  it('goes in a folder of the other space, which is there', async () => {
    await publish('talk', text('Talk', '', 'project: ici\n'), { project: 'ici' })
    await db.inSpace(team).projects.create({ title: 'Là' })
    await expect(deckTo('talk', team, { folder: 'la' })).resolves.toEqual(DONE)
    await expect(decksIn(team)).resolves.toEqual([['talk', 'la']])
    await expect(publishedIn(team, 'talk')).resolves.toBe(text('Talk'))
    await db.inSpace(team).projects.softDelete('la')
    for (const folder of ['la', 'ici'])
      await expect(deckTo('talk', team, { folder })).resolves.toEqual([400])
  })

  it('needs an owner or an editor of both spaces, and tells nothing of the other one', async () => {
    await publish('talk')
    await expect(call(copyDeck, anon, 'talk', { space: team })).resolves.toEqual([401])
    await expect(deckTo('talk', team, { by: VAL })).resolves.toEqual([403])
    await expect(deckTo('talk', team, { by: NOB })).resolves.toEqual([404])
    for (const space of [1, personal, 404])
      await expect(deckTo('talk', space, { by: EDI })).resolves.toEqual([404])
    await expect(deckTo('missing')).resolves.toEqual([404])
    for (const body of [{}, { space: 'equipe' }, { space: team, slug: 'x' }])
      await expect(call(copyDeck, as(EVE), 'talk', body)).resolves.toEqual([400])
    await db.rowsIn(team).update('spaceMembers', { invitedAs: 'edi' }, { userId: EDI })
    await expect(deckTo('talk', team, { by: EDI })).resolves.toEqual([404])
    await db.rowsIn(team).update('spaceMembers', { invitedAs: null }, { userId: EDI })
    await db.inSpace(team).members.setRole(EDI, 'viewer')
    await expect(deckTo('talk', team, { by: EDI })).resolves.toEqual([404])
    await db.instance.spaces.close(personal, EVE)
    await db.instance.spaces.setSuspension(team, 'Hameçonnage')
    for (const space of [personal, team])
      await expect(deckTo('talk', space)).resolves.toEqual([404])
    await expect(db.rowsIn(team).select('decks')).resolves.toEqual([])
  })
})

describe('the images of a copy', () => {
  it('follow the deck, which governs them, and those of the content directory become uploads', async () => {
    const [sent, own, drawn] = [png(1), png(2), png(3)]
    const name = await mediaName(sent, 'image/png')
    const late = await mediaName(own, 'image/png')
    await withSpace(1, () => mediaStore.storeMedia(name, sent, 'image/png'))
    await withSpace(1, () => mediaStore.storeMedia(late, own, 'image/png'))
    mkdirSync(join(workdir, 'presentations/assets/images/plans'), { recursive: true })
    writeFileSync(join(workdir, 'presentations/assets/images/plans/rez de chaussée.png'), drawn)
    const gone = `${'0'.repeat(32)}.png`
    const body = (plan: string) => `![](/media/${name}) ![](/media/${gone}) ![](${plan}) ![](/images/absent.png) ![](/images/../secret.png)`
    await publish('talk', text('Talk', body('/images/plans/rez%20de%20chauss%C3%A9e.png?v=2')))
    await write('talk', text('Talk', `![](/media/${late})`))

    await expect(deckTo('talk')).resolves.toEqual(DONE)
    const plan = await mediaName(drawn, 'image/png')
    await expect(publishedIn(team, 'talk')).resolves.toBe(text('Talk', body(`/media/${plan}?v=2`)))
    await publish('later', text('Later', `![](/media/${name})`), { space: team })
    for (const [image, bytes] of [[name, sent], [late, own], [plan, drawn]] as const) {
      await expect(withSpace(team, () => mediaStore.readMedia(image))).resolves.toMatchObject({ body: bytes })
      await expect(db.inSpace(team).mediaIndex.decksFor(image)).resolves.toEqual(['talk'])
    }
    await expect(db.inSpace(team).archive.usage()).resolves.toMatchObject({ imageBytes: 27 })
    await expect(publishedIn(1, 'talk')).resolves.toContain('/images/plans/')
  })

  it('stay readable by the decks of the other space that cite them already', async () => {
    const name = await mediaName(png(6), 'image/png')
    for (const space of [1, team])
      await withSpace(space, () => mediaStore.storeMedia(name, png(6), 'image/png'))
    await publish('vitrine', text('Vitrine', `![](/media/${name})`), { space: team })
    await publish('talk', text('Talk', `![](/media/${name})`))
    await expect(deckTo('talk')).resolves.toEqual(DONE)
    await expect(db.inSpace(team).mediaIndex.decksFor(name).then(decks => decks.sort())).resolves.toEqual(['talk', 'vitrine'])
  })

  it('leave the files of the content directory to the first space', async () => {
    mkdirSync(join(workdir, 'presentations/assets/images'), { recursive: true })
    writeFileSync(join(workdir, 'presentations/assets/images/plan.png'), png(7))
    await publish('talk', text('Talk', '![](/images/plan.png)'), { space: team })
    await expect(call(copyDeck, as(EVE), 'talk', { space: personal }, team)).resolves.toEqual(DONE)
    await expect(publishedIn(personal, 'talk')).resolves.toBe(text('Talk', '![](/images/plan.png)'))
    await expect(db.inSpace(personal).archive.usage()).resolves.toMatchObject({ imageBytes: 0 })
  })

  it('give their room back when one of them fails, or when the account loses its role meanwhile', async () => {
    const images = [png(4), png(5)]
    const names = await Promise.all(images.map(image => mediaName(image, 'image/png')))
    for (const [index, name] of names.entries())
      await withSpace(1, () => mediaStore.storeMedia(name, images[index]!, 'image/png'))
    await publish('talk', text('Talk', names.map(name => `![](/media/${name})`).join(' ')))

    await db.instance.spaces.setLimits(team, { mediaLimitBytes: 10 })
    await expect(deckTo('talk')).resolves.toEqual([413, 'space-full', 10])
    await expect(db.inSpace(team).archive.usage()).resolves.toMatchObject({ decks: 0, imageBytes: 0, releasedBytes: 9 })

    await db.instance.spaces.setLimits(team, { mediaLimitBytes: 100 })
    const { reserve } = db.inSpace(team).mediaIndex
    fixture.inSpace = (space) => {
      const stores = db.inSpace(space)
      return space !== team
        ? stores
        : { ...stores, mediaIndex: { ...stores.mediaIndex, reserve: async (...image) => {
            await reserve(...image)
            await db.inSpace(team).members.setRole(EDI, 'viewer')
          } } }
    }
    await expect(deckTo('talk', team, { by: EDI })).resolves.toEqual([404])
    await expect(db.inSpace(team).archive.usage()).resolves.toMatchObject({ decks: 0, imageBytes: 0 })
  })
})

describe('the copy of a folder', () => {
  async function fillFolder() {
    const { projects } = db.inSpace(1)
    await projects.create({ title: 'Cours', color: 'blue', icon: 'rocket' })
    await projects.create({ title: 'Avancé', parent: 'cours' })
    await projects.create({ title: 'Ancien', parent: 'cours' })
    await projects.create({ title: 'Ailleurs' })
    await publish('un', text('Un'), { project: 'cours', supersededBy: 'deux' })
    await publish('deux', text('Deux'), { project: 'cours/avance', supersededBy: 'hors' })
    await publish('sans-dossier', text('Sans'), { project: 'cours/disparu' })
    await publish('hors', text('Hors'), { project: 'ailleurs' })
    await publish('jete', text('Jeté'), { project: 'cours' })
    await db.inSpace(1).deckMeta.softDelete('jete')
    await projects.softDelete('cours/ancien')
  }

  it('arrives with its live subfolders and decks, under free names', async () => {
    await fillFolder()
    await db.inSpace(team).projects.create({ title: 'Cours' })
    await publish('un', text('Ici'), { space: team })
    await expect(folderTo('cours')).resolves.toEqual(DONE)
    await expect(foldersIn(team)).resolves.toEqual([['cours', 'Cours'], ['cours-2', 'Cours'], ['cours-2/avance', 'Avancé']])
    await expect(decksIn(team)).resolves.toEqual([['deux', 'cours-2/avance'], ['sans-dossier', 'cours-2'], ['un', null], ['un-2', 'cours-2']])
    await expect(db.rowsIn(team).select('decks', { slug: 'un-2' })).resolves.toMatchObject([{ supersededBy: 'deux' }])
    await expect(db.rowsIn(team).select('decks', { slug: 'deux' })).resolves.toMatchObject([{ supersededBy: null }])
    await expect(db.rowsIn(team).select('projects', { slug: 'cours-2' })).resolves.toMatchObject([{ color: 'blue', icon: 'rocket' }])
  })

  it('makes a folder of a subfolder', async () => {
    await fillFolder()
    await expect(folderTo('cours/avance')).resolves.toEqual(DONE)
    await expect(foldersIn(team)).resolves.toEqual([['avance', 'Avancé']])
    await expect(decksIn(team)).resolves.toEqual([['deux', 'avance']])
  })

  it('keeps the address of a deck that another one would take with its number', async () => {
    await db.inSpace(1).projects.create({ title: 'Cours' })
    await publish('un', text('Un'), { project: 'cours' })
    await publish('un-2', text('Un bis'), { project: 'cours' })
    await publish('un', text('Ici'), { space: team })
    await folderTo('cours')
    await expect(publishedIn(team, 'un-2')).resolves.toBe(text('Un bis'))
    await expect(publishedIn(team, 'un-3')).resolves.toBe(text('Un'))
  })

  it('is refused whole past each limit of the other space', async () => {
    await fillFolder()
    const nothing = async () => {
      await expect(foldersIn(team)).resolves.toEqual([])
      await expect(db.rowsIn(team).select('decks')).resolves.toEqual([])
    }
    await db.instance.spaces.setLimits(team, { deckLimit: 2 })
    await expect(folderTo('cours')).resolves.toEqual([400, 'deck-limit', 2])
    await nothing()
    await db.instance.spaces.setLimits(team, { deckLimit: 1 })
    await expect(folderTo('cours')).resolves.toEqual([400, 'folder-limit', 1])
    await nothing()
    await db.instance.spaces.setLimits(team, { deckLimit: 10, textLimitBytes: 30 })
    await expect(folderTo('cours')).resolves.toEqual([400, 'text-limit', 30])
    await nothing()
  })

  it('needs an owner of the space it comes from', async () => {
    await fillFolder()
    await expect(folderTo('cours', team, EDI)).resolves.toEqual([403])
    await expect(folderTo('cours/ancien')).resolves.toEqual([404])
    await expect(folderTo('missing')).resolves.toEqual([404])
  })
})
