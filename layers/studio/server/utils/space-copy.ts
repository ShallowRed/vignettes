import type { H3Event } from 'h3'
import type { Arrival, ArrivingDeck, DeckMetaRecord } from '../db/ports'
import { isPrivileged } from '#shared/access'
import { markdownToYDocUpdate } from '#shared/collab/ydoc'
import { isInSubtree } from '#shared/projects'
import { contentTypeOf } from '#shared/storage/content-types'
import { referencedImages, withUploadedAssets } from '#shared/storage/media-refs'
import { ACCESS_KEYS, splitFrontmatter, stringifyDocument } from '@vignettes/core/deck'
import { isMediaName, mediaNamesIn, readImage } from '@vignettes/core/media'
import { safePathSegments } from '@vignettes/core/paths'
import { ParentFolderNotLiveError } from '../db/ports'
import { assertOwner, assertPrivileged, assertSignedIn } from './access'
import { currentDraftText } from './collab'
import { readDeckAsset } from './deck-assets'
import { readMedia, storeMedia } from './media-store'
import { securityLog } from './security-log'
import { projectDirectory, useContentArchive, useDbContent, useDeckMeta, useMediaIndex, useProjectStore } from './sources'
import { currentSpace, inFirstSpace, withSpace } from './space'
import { assertSpaceAddresses } from './space-lifecycle'
import { useAccountStore } from './users'

/**
 * The copy of a deck or of a folder to another space of the account. It reads
 * the originals in the space of the request, where the account holds the role
 * the route asks for, and writes the copies in the other one, where it is an
 * owner or an editor. The images go first: a copy that fails leaves no row, and
 * gives back the room of its images.
 */

/** Refuses a space where the account cannot write decks by 404, as an id that no space has. */
async function assertReceives(account: number, id: number): Promise<void> {
  const space = (await useAccountStore().spaces(account)).find(joined => joined.id === id)
  if (!space || space.id === currentSpace() || space.invited || space.suspended || space.closingUntil !== null || !isPrivileged(space.role))
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/** The keys of a text that the row of its deck holds. */
const ROW_KEYS = [...Object.values(ACCESS_KEYS), 'project']

/** The text without the folder and the access it may name, which are those of the original. */
function withoutRowKeys(raw: string): string {
  const { data, body } = splitFrontmatter(raw)
  const kept = Object.entries(data).filter(([key]) => !ROW_KEYS.includes(key))
  return kept.length === Object.keys(data).length ? raw : stringifyDocument(Object.fromEntries(kept), body.trimStart())
}

interface Original {
  deck: DeckMetaRecord
  published: string | null
  draft: string | null
}

async function readOriginal(deck: DeckMetaRecord): Promise<Original> {
  const published = (await useDbContent().source.load(deck.slug))?.raw ?? null
  const draft = await currentDraftText(deck.slug)
  return { deck, published, draft: draft === published ? null : draft }
}

/** Copies the images that texts cite to a space, each once. `stored` lists those it wrote. */
function imageCopier(space: number) {
  const stored: string[] = []
  const copied = new Map<string, Promise<string | null>>()

  async function store(name: string, body: Parameters<typeof storeMedia>[1], type: string): Promise<string> {
    stored.push(name)
    await withSpace(space, () => storeMedia(name, body, type))
    return name
  }

  /** The name of the copy; null for an image that is missing, or for a file that the studio takes no upload of. */
  async function copyImage(key: string): Promise<string | null> {
    if (isMediaName(key)) {
      const image = await readMedia(key)
      return image ? await store(key, image.body, image.contentType ?? contentTypeOf(key)) : null
    }
    // The first space alone serves the files of the content directory.
    const [prefix, ...path] = safePathSegments(key) ?? []
    const file = inFirstSpace() && prefix && path.length ? await readDeckAsset(prefix, path) : undefined
    const image = file && await readImage({ type: contentTypeOf(key), size: file.body.length, bytes: () => file.body })
    return image && 'name' in image ? await store(image.name, image.bytes, image.type) : null
  }

  return {
    stored,
    /** The copies of the images that the texts of a deck cite, by the name or the path the texts write. */
    async copyAll(texts: string[]): Promise<Map<string, string>> {
      const copies = new Map<string, string>()
      for (const key of new Set(texts.flatMap(text => [...mediaNamesIn(text), ...referencedImages(text)]))) {
        if (!copied.has(key))
          copied.set(key, copyImage(key))
        const name = await copied.get(key)!
        if (name)
          copies.set(key, name)
      }
      return copies
    },
  }
}

/** Writes the copies in the other space: all of them, or none. */
async function send(actor: Awaited<ReturnType<typeof assertSignedIn>>, space: number, folders: Arrival['folders'], originals: Original[], folderOf: (deck: DeckMetaRecord) => string | null): Promise<void> {
  const images = imageCopier(space)
  try {
    const decks: ArrivingDeck[] = []
    for (const { deck, published, draft } of originals) {
      const copies = await images.copyAll([published, draft].filter(text => text !== null))
      const copyText = (raw: string) => withUploadedAssets(withoutRowKeys(raw), copies)
      decks.push({
        slug: deck.slug,
        title: deck.title,
        theme: deck.theme ?? null,
        family: deck.family ?? null,
        variantLabel: deck.variantLabel ?? null,
        supersededBy: deck.supersededBy ?? null,
        project: folderOf(deck),
        published: published && copyText(published),
        draft: draft === null ? null : markdownToYDocUpdate(copyText(draft)),
        images: [...new Set(copies.values())],
      })
    }
    // The images may have taken a while: the account may have lost its role since.
    await assertReceives(actor.id, space)
    await withSpace(space, () => useContentArchive().add({ folders, decks }, { by: actor, at: new Date() }))
  }
  catch (error) {
    await withSpace(space, () => useMediaIndex().release(images.stored))
    throw error instanceof ParentFolderNotLiveError
      ? createError({ statusCode: 400, statusMessage: 'This folder is gone' })
      : error
  }
}

/** Copies a deck to another space, in a folder of that space when one is given. */
export async function copyDeck(event: H3Event, slug: string, { space, folder }: { space: number, folder?: string }): Promise<void> {
  await assertPrivileged(event)
  assertSpaceAddresses()
  const actor = await assertSignedIn(event)
  await assertReceives(actor.id, space)
  const deck = await useDeckMeta().get(slug)
  if (!deck)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await send(actor, space, [], [await readOriginal(deck)], () => folder ?? null)
  securityLog(event, 'space-copy', { deck: slug, target: space }, actor.login)
}

/** Copies a folder to another space, with its subfolders and their decks. */
export async function copyFolder(event: H3Event, slug: string, { space }: { space: number }): Promise<void> {
  await assertOwner(event)
  assertSpaceAddresses()
  const actor = await assertSignedIn(event)
  await assertReceives(actor.id, space)
  const live = await projectDirectory.list()
  const folder = live.find(project => project.slug === slug)
  if (!folder)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const folders = [folder, ...live.filter(project => project.slug !== slug && isInSubtree(project.slug, slug))]
  const originals: Original[] = []
  for (const name of await useProjectStore().liveDeckSlugs(slug)) {
    const deck = await useDeckMeta().get(name)
    if (deck)
      originals.push(await readOriginal(deck))
  }
  await send(
    actor,
    space,
    folders.map(({ slug, title, color, icon }) => ({ slug, title: title ?? slug, color: color ?? null, icon: icon ?? null })),
    originals,
    // A deck may name a subfolder that is gone: its copy goes in the folder.
    deck => folders.some(({ slug }) => slug === deck.project) ? deck.project! : slug,
  )
  securityLog(event, 'space-copy', { folder: slug, decks: originals.length, target: space }, actor.login)
}
