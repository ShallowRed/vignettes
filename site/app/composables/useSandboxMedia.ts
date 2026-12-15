import type { ArchiveOrigin, ArchiveProblem, LocalImage } from '@vignettes/core/deck'
import type { MediaRefusal } from '@vignettes/core/media'
import { archiveBoundsProblem, classifyImageSource, deckArchiveEntries, pulledImageNames } from '@vignettes/core/deck'
import { acceptedImageType, imageExtFor, MAX_MEDIA_BYTES, mediaName, mediaNamesIn } from '@vignettes/core/media'
import { readAsDataUrl } from '@vignettes/nuxt/read-as-data-url'
import { onScopeDispose, shallowReactive } from 'vue'
import { deleteSandboxMedia, readSandboxMedia, writeSandboxMedia } from '../utils/sandbox-media-store'
import { readSandbox, writeSandbox } from '../utils/sandbox-storage'

/** Why the sandbox leaves an image out of the deck. `reader`: the tab lost the writing while it kept the image. */
export type SandboxImageReason = MediaRefusal | 'too-many-images' | 'archive-too-large' | 'reader'

export class SandboxImageRefusal extends Error {
  constructor(readonly reason: SandboxImageReason) {
    super(reason)
  }
}
function refuse(reason: SandboxImageReason): never {
  throw new SandboxImageRefusal(reason)
}

/**
 * More bytes than the zip file of an archive adds to its entries: its headers,
 * less than 200 bytes for each of the 300 images at most, the text and the description.
 */
export const ARCHIVE_HEADERS_BYTES = 64 * 1024

// A browser that has not given its images within this delay may never do it: the
// deck shows without them, and each one takes its place if it comes.
const READ_MS = 4000

const MEDIA_SOURCE_RE = /^\/media\/([^?#]+)(?:\?[^#]*)?(#.*)?$/

// The images of the decks that the site serves: the placeholders of the editor, and the pictograms, by their name.
const PLACEHOLDER_RE = /^\/images\/placeholder(?:-dark)?\.svg/
const PICTOGRAM_RE = /^\/pictograms\/([^?#]+)\.svg(?:[?#]|$)/

/**
 * Whether the browser would ask this site for an image, a sound or a video it
 * has not, by a path that the person wrote or that came with the file: the name
 * of the file would reach the server. A fragment alone names a part of the page.
 */
function absent(src: string, pictograms: readonly string[]): boolean {
  const { kind } = classifyImageSource(src)
  const pictogram = PICTOGRAM_RE.exec(src)?.[1]
  // `https:plan.png` has no host, and a browser may read it as a path.
  const full = /^(?:https?:)?\/\//i.test(src.trim())
  return src !== '' && !src.startsWith('#') && !full && kind !== 'data' && !PLACEHOLDER_RE.test(src) && !(pictogram && pictograms.includes(pictogram))
}

// A browser opens no `data:` address as a page: an SVG that another person
// wrote runs no script on the origin of the site. A `blob:` address has that origin.
const isSvg = (image: Blob) => image.type === 'image/svg+xml'
const addressOf = async (image: Blob) => isSvg(image) ? readAsDataUrl(image) : URL.createObjectURL(image)

/** Refuses an image the browser cannot draw: the list of problems of the editor does not see one behind its address. */
async function draw(image: Blob, address: string): Promise<void> {
  if (!isSvg(image))
    return (await createImageBitmap(image)).close()
  // `createImageBitmap` reads no SVG.
  await new Promise((resolve, reject) => {
    const element = new Image()
    element.onload = resolve
    element.onerror = reject
    element.src = address
  })
}

/** A deck to put in the place of the one on the page: its text, and the images and the origin of its archive. */
export interface NextDeck {
  text: string
  images: readonly LocalImage[]
  origin?: ArchiveOrigin
}

/** Why another deck did not take the place of the one on the page. `reader`: the tab lost the writing; `storage`: the browser refused to keep the new deck. */
export type ReplaceProblem = Extract<ArchiveProblem, { problem: 'too-many-images' | 'archive-too-large' }> | { problem: 'reader' | 'storage' }

interface SandboxMediaOptions {
  /** The names of the pictograms the site serves. */
  pictograms: readonly string[]
  /** The text of the deck on the page. */
  text: () => string
  /** This tab writes the deck, at the moment of the call. */
  writing: () => boolean
}

/**
 * The images of the deck of the sandbox, which the browser keeps in IndexedDB
 * under their media name, and which the text cites by `/media/<name>` as on an
 * instance. Each page of the sandbox gives them addresses of its own, through
 * `imageUrl`, the resolver of `DECK_IMAGE_URL`.
 *
 * The images kept stay in the bounds of the archive of the deck. One taken out
 * of the text stays, so that an undo finds it, until a new image needs its room
 * or another deck replaces this one; only the tab that writes deletes.
 */
export function useSandboxMedia({ pictograms, text, writing }: SandboxMediaOptions) {
  // Reactive: a slide drawn before its image takes the address once the page has it.
  const images = shallowReactive(new Map<string, { address: string, bytes: number }>())
  let closed = false

  // One at a time: an image kept and not yet cited would look unused to the next one.
  let last: Promise<unknown> = Promise.resolve()
  function inTurn<Result>(act: () => Promise<Result>): Promise<Result> {
    const result = last.then(act)
    last = result.catch(() => {})
    return result
  }

  function show(name: string, image: Blob, address: string) {
    if (images.has(name) || closed)
      URL.revokeObjectURL(address)
    else
      images.set(name, { address, bytes: image.size })
  }

  function hide(name: string) {
    const image = images.get(name)
    if (!image)
      return
    images.delete(name)
    URL.revokeObjectURL(image.address)
  }

  /** Gives an address to each image kept, and takes it back from those another tab deleted. A browser that refuses its storage gives none, and `missing` names those of the deck. */
  const load = () => inTurn(() => {
    let late = false
    return Promise.race([readKept(() => late), new Promise<void>(resolve => setTimeout(() => {
      late = true
      resolve()
    }, READ_MS))])
  })

  async function readKept(late: () => boolean) {
    const kept = await readSandboxMedia(name => !images.has(name)).catch(() => undefined)
    if (!kept)
      return
    for (const name of [...images.keys()]) {
      // An answer that comes late does not know the images kept since.
      if (!late() && !kept.names.has(name))
        hide(name)
    }
    await Promise.all([...kept.images].map(async ([name, image]) => {
      const address = await addressOf(image).catch(() => undefined)
      if (address)
        show(name, image, address)
    }))
  }

  /** Loads the images of a text that another tab wrote, when the page has not all of them. */
  function follow(next: string): Promise<void> | undefined {
    return [...mediaNamesIn(next)].some(name => !images.has(name)) ? load() : undefined
  }

  /** Deletes the images that `among` picks and that neither the text on the page nor the one kept holds. */
  async function drop(among: (names: readonly string[]) => readonly string[]): Promise<void> {
    const dropped = await deleteSandboxMedia((names) => {
      // Read in the transaction: another tab may have taken the writing, and kept images of its own.
      if (!writing())
        return []
      const held = mediaNamesIn(`${text()}\n${readSandbox('deck') ?? ''}`)
      return among(names).filter(name => !held.has(name))
    })
    dropped.forEach(hide)
  }
  const prune = () => drop(names => names)

  /** The bound that the archive of a deck would pass with images of these sizes. */
  function deckBound({ text: raw, origin }: Pick<NextDeck, 'text' | 'origin'>, sizes: readonly number[]) {
    const texts = deckArchiveEntries({ slug: origin?.slug ?? 'deck', raw, images: [], origin })
    const bytes = [...texts.map(entry => entry.data.length), ...sizes].reduce((sum, size) => sum + size, 0)
    return archiveBoundsProblem({ images: sizes.length, bytes })
  }

  /** The bound that the archive of the deck would pass with these images. */
  function boundPassed(names: ReadonlySet<string>, added: { name: string, bytes: number }) {
    const others = [...names].filter(name => name !== added.name && images.has(name))
    return deckBound({ text: text() }, [...others.map(name => images.get(name)!.bytes), added.bytes + ARCHIVE_HEADERS_BYTES])?.problem
  }

  /** Writes images; a browser short of room may find some in those that the text does not cite. */
  async function write(added: ReadonlyMap<string, Blob>): Promise<void> {
    await writeSandboxMedia(added).catch(async () => {
      await prune()
      await writeSandboxMedia(added)
    })
  }

  /** Asks the browser once to keep the data of the site when the disk runs short. Firefox asks the person. */
  async function askToPersist() {
    if (!navigator.storage?.persist || readSandbox('persist-asked') || !writeSandbox('persist-asked', 'true'))
      return
    if (!await navigator.storage.persisted())
      await navigator.storage.persist()
  }

  /** Keeps an image file and gives the address the deck cites it by; throws a `SandboxImageRefusal`. */
  const keep = (file: File) => inTurn(async () => {
    if (!imageExtFor(file.type))
      refuse('type')
    if (file.size > MAX_MEDIA_BYTES)
      refuse('size')
    const bytes = new Uint8Array(await file.arrayBuffer().catch(() => refuse('content')))
    const type = acceptedImageType(file.type, bytes) ?? refuse('content')
    const name = await mediaName(bytes, type)
    const image = new Blob([bytes], { type })
    const address = await addressOf(image)
    try {
      await draw(image, address).catch(() => refuse('content'))
      const passed = boundPassed(new Set(pulledImageNames(text())), { name, bytes: image.size })
      if (passed)
        refuse(passed)
      if (boundPassed(new Set(images.keys()), { name, bytes: image.size }))
        await prune().catch(() => refuse('storage'))
      await write(new Map([[name, image]])).catch(() => refuse('storage'))
    }
    catch (error) {
      URL.revokeObjectURL(address)
      throw error
    }
    show(name, image, address)
    if (!writing())
      refuse('reader')
    askToPersist().catch(() => {})
    return `/media/${name}`
  })

  /**
   * Puts another deck in the place of the one on the page through `replace`,
   * which keeps its text: the new images first, then the text, then the images
   * of the earlier deck leave. Whatever refuses a step, the earlier deck keeps
   * its text and its images. An image the browser cannot draw stays out.
   */
  const replaceWith = (next: NextDeck, replace: () => boolean) => inTurn(async (): Promise<ReplaceProblem | undefined> => {
    const added = new Map<string, { image: Blob, address: string }>()
    const earlier = new Set(images.keys())
    for (const { name, data, type } of next.images) {
      if (added.has(name))
        continue
      const image = new Blob([data as Uint8Array<ArrayBuffer>], { type })
      const address = await addressOf(image)
      if (await draw(image, address).then(() => true, () => false))
        added.set(name, { image, address })
      else
        URL.revokeObjectURL(address)
    }
    const giveUp = (problem: ReplaceProblem) => {
      for (const { address } of added.values())
        URL.revokeObjectURL(address)
      return problem
    }

    const sizes = pulledImageNames(next.text).flatMap(name => added.get(name)?.image.size ?? images.get(name)?.bytes ?? [])
    const bound = deckBound(next, sizes)
    if (bound)
      return giveUp(bound)
    if (!writing())
      return giveUp({ problem: 'reader' })
    if (added.size) {
      try {
        await write(new Map([...added].map(([name, { image }]) => [name, image])))
      }
      catch {
        return giveUp({ problem: 'storage' })
      }
    }
    for (const [name, { image, address }] of added)
      show(name, image, address)

    if (!replace()) {
      const held = writing()
      await drop(names => names.filter(name => added.has(name) && !earlier.has(name))).catch(() => {})
      return { problem: held ? 'storage' : 'reader' }
    }
    await prune().catch(() => {})
    if (added.size)
      askToPersist().catch(() => {})
    return undefined
  })

  onScopeDispose(() => {
    closed = true
    for (const name of [...images.keys()])
      hide(name)
  })

  return {
    load,
    follow,
    keep,
    replaceWith,
    /** The browser keeps no image of the person. */
    empty: () => images.size === 0,
    /** The page holds this image. */
    holds: (name: string) => images.has(name),
    /** The images that a text cites and that the page has not, by their address. */
    missing: (raw: string) => pulledImageNames(raw).filter(name => !images.has(name)).map(name => `/media/${name}`),
    /** The images kept under these names. */
    read: async (names: ReadonlySet<string>) => (await readSandboxMedia(name => names.has(name))).images,
    /**
     * The address of an image of the deck, undefined for a source that keeps its
     * own. The fragment of a source names a part of an SVG. An absent image takes
     * an address that the browser fails to load without a request, with the name
     * by which the editor finds it in the text.
     */
    imageUrl: (src: string) => {
      const [, name, fragment = ''] = MEDIA_SOURCE_RE.exec(src) ?? []
      const image = name === undefined ? undefined : images.get(name)
      return image ? `${image.address}${fragment}` : absent(src, pictograms) ? `blob:absent/${src}` : undefined
    },
  }
}
