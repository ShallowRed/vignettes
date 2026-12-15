import type { MediaRefusal } from '@vignettes/core/media'
import { archiveBoundsProblem, deckArchiveEntries, pulledImageNames } from '@vignettes/core/deck'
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

const MEDIA_SOURCE_RE = /^\/media\/([^?#]+)(?:\?[^#]*)?(#.*)?$/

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

interface SandboxMediaOptions {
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
export function useSandboxMedia({ text, writing }: SandboxMediaOptions) {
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

  /** Gives an address to each image kept, and takes it back from those another tab deleted. A browser that refuses its storage gives none. */
  const load = () => inTurn(async () => {
    const kept = await readSandboxMedia(new Set(images.keys())).catch(() => undefined)
    if (!kept)
      return
    for (const name of [...images.keys()]) {
      if (!kept.names.has(name))
        hide(name)
    }
    await Promise.all([...kept.images].map(async ([name, image]) => {
      const address = await addressOf(image).catch(() => undefined)
      if (address)
        show(name, image, address)
    }))
  })

  /** Loads the images of a text that another tab wrote, when the page has not all of them. */
  function follow(next: string): Promise<void> | undefined {
    return [...mediaNamesIn(next)].some(name => !images.has(name)) ? load() : undefined
  }

  /** Deletes the images that neither the text on the page nor the one kept holds. */
  async function prune(): Promise<void> {
    const dropped = await deleteSandboxMedia((names) => {
      // Read in the transaction: another tab may have taken the writing, and kept images of its own.
      if (!writing())
        return []
      const held = mediaNamesIn(`${text()}\n${readSandbox('deck') ?? ''}`)
      return names.filter(name => !held.has(name))
    })
    dropped.forEach(hide)
  }

  /** The bound that the archive of the deck would pass with these images. */
  function boundPassed(names: ReadonlySet<string>, added: { name: string, bytes: number }) {
    const texts = deckArchiveEntries({ slug: 'deck', raw: text(), images: [] })
    const others = [...names].filter(name => name !== added.name && images.has(name))
    const bytes = [...texts.map(entry => entry.data.length), ...others.map(name => images.get(name)!.bytes)]
      .reduce((sum, size) => sum + size, added.bytes + ARCHIVE_HEADERS_BYTES)
    return archiveBoundsProblem({ images: others.length + 1, bytes })?.problem
  }

  /** Writes an image; a browser short of room may find some in those that the text does not cite. */
  async function write(name: string, image: Blob): Promise<void> {
    await writeSandboxMedia(name, image).catch(async () => {
      await prune()
      await writeSandboxMedia(name, image)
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
      await write(name, image).catch(() => refuse('storage'))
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

  onScopeDispose(() => {
    closed = true
    for (const name of [...images.keys()])
      hide(name)
  })

  return {
    load,
    follow,
    keep,
    prune: () => inTurn(prune).catch(() => {}),
    /** The address of an image of the deck, undefined for any other source. The fragment of a source names a part of an SVG. */
    imageUrl: (src: string) => {
      const [, name, fragment = ''] = MEDIA_SOURCE_RE.exec(src) ?? []
      const image = name === undefined ? undefined : images.get(name)
      return image && `${image.address}${fragment}`
    },
  }
}
