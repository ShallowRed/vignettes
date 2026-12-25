import type { LocalImageRead } from '@vignettes/core/deck'
import type { Base } from '@vignettes/core/digest'
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { MAX_ARCHIVE_BYTES, PULLED_MEDIA_FOLDER } from '@vignettes/core/deck'
import { BaseSchema } from '@vignettes/core/digest'
import { MAX_MEDIA_BYTES, sniffImageType } from '@vignettes/core/media'
import { z } from 'zod'
import { archiveProblemMessage, CliError } from './messages.ts'

const errorCode = (error: unknown) => (error as { code?: string }).code ?? ''

/**
 * The text of a deck file, decoded as UTF-8 with its byte order mark kept; a
 * file that does not exist, cannot be read or is not UTF-8 stops the command.
 */
export async function readDeck(file: string): Promise<string> {
  let bytes: Uint8Array
  try {
    bytes = await readFile(file)
  }
  catch (error) {
    throw new CliError(errorCode(error) === 'ENOENT' ? 'missing-file' : 'unreadable-file', file)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  }
  catch {
    throw new CliError('not-utf8', file)
  }
}

/**
 * The bytes of an archive file; a file that does not exist or cannot be read
 * stops the command, and so does a file past `MAX_ARCHIVE_BYTES`, before it is
 * read.
 */
export async function readArchive(file: string): Promise<Uint8Array> {
  try {
    if ((await stat(file)).size > MAX_ARCHIVE_BYTES)
      throw new CliError('archive-refused', file, archiveProblemMessage({ problem: 'archive-too-large' }))
    return new Uint8Array(await readFile(file))
  }
  catch (error) {
    if (error instanceof CliError)
      throw error
    throw new CliError(errorCode(error) === 'ENOENT' ? 'missing-file' : 'unreadable-file', file)
  }
}

/** The folder of a deck file, its symbolic links resolved. */
export function deckFolder(file: string): Promise<string> {
  return realpath(dirname(resolve(file)))
}

/** Whether `path` is `folder` or a file of it or of its subfolders. */
function isInside(folder: string, path: string): boolean {
  const rel = relative(folder, path)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

const MISSING = new Set(['ENOENT', 'ENOTDIR'])

const readFailure = (error: unknown): LocalImageRead => MISSING.has(errorCode(error)) ? { state: 'missing' } : { state: 'unreadable' }

/**
 * Reads the image at `path`, relative to `folder`, the folder of the deck
 * after `realpath`: absent, outside the folder, unreadable (not a file, or a
 * file it has no right to read), or read, with its weight, the accepted type
 * its bytes show, and its bytes when it weighs no more than `MAX_MEDIA_BYTES`.
 * The path is resolved by `realpath` and checked before the
 * file opens, with `O_NOFOLLOW`, and `O_NONBLOCK` so that a named pipe does
 * not hold the command, where the platform defines them; the bytes are
 * read only when a second `realpath` gives a path inside the folder whose
 * file is the one the descriptor holds, by its device and its inode, and when
 * that file is a regular file.
 */
export async function readImage(folder: string, path: string): Promise<LocalImageRead> {
  let resolved: string
  try {
    resolved = await realpath(resolve(folder, path))
  }
  catch (error) {
    return readFailure(error)
  }
  if (!isInside(folder, resolved))
    return { state: 'outside' }
  let handle
  try {
    handle = await open(resolved, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0))
  }
  catch (error) {
    return errorCode(error) === 'ELOOP' ? { state: 'outside' } : readFailure(error)
  }
  let data: Uint8Array
  try {
    const opened = await handle.stat()
    const again = await realpath(resolved).catch(() => undefined)
    const found = again && isInside(folder, again) ? await stat(again).catch(() => undefined) : undefined
    if (!found || found.dev !== opened.dev || found.ino !== opened.ino)
      return { state: 'outside' }
    if (!opened.isFile())
      return { state: 'unreadable' }
    if (opened.size > MAX_MEDIA_BYTES)
      return { state: 'read', bytes: opened.size }
    data = new Uint8Array(await handle.readFile())
  }
  catch (error) {
    return readFailure(error)
  }
  finally {
    await handle.close()
  }
  const type = sniffImageType(data)
  return { state: 'read', bytes: data.length, ...(type && { type }), data }
}

/**
 * Writes the draft that `push --force` replaces beside the deck file, as
 * `<slug>.md.replaced-<stamp>`, a name a list of `*.md` leaves out, with
 * `O_EXCL`. A file of that name that holds the same bytes is the copy of an
 * earlier run under the same stamp; one that holds other bytes stops the deck.
 */
export async function writeReplacedCopy(folder: string, slug: string, stamp: number | null, draft: string): Promise<string> {
  const path = join(folder, `${slug}.md.replaced-${stamp ?? 'none'}`)
  const bytes = new TextEncoder().encode(draft)
  try {
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
    return path
  }
  catch (error) {
    if (errorCode(error) !== 'EEXIST')
      throw new CliError('unwritable-file', path)
  }
  const kept = await readFile(path).catch(() => undefined)
  if (!kept || !Buffer.from(kept).equals(Buffer.from(bytes)))
    throw new CliError('replaced-copy-differs', path)
  return path
}

/** What `pull` did with the file of a deck. */
export interface PulledFile {
  state: 'written' | 'identical' | 'local-differs'
  path: string
  /** The copy of the local file that `--force` replaced. */
  replaced?: string
}

/**
 * How `writePulled` treats a local file with other bytes: `keep` refuses it,
 * `force` copies it first, `overwrite` replaces it, for a file `pull` reads
 * as the same text.
 */
export type PulledFileMode = 'keep' | 'force' | 'overwrite'

/** The bytes of a regular file, none when it does not exist; a symbolic link or another kind of file stops the deck. */
async function localFile(path: string): Promise<Uint8Array | undefined> {
  const found = await lstat(path).catch((error) => {
    if (MISSING.has(errorCode(error)))
      return undefined
    throw new CliError('unwritable-file', path)
  })
  if (!found)
    return undefined
  if (found.isSymbolicLink() || !found.isFile())
    throw new CliError('pulled-link', path)
  return new Uint8Array(await readFile(path).catch(() => {
    throw new CliError('unreadable-file', path)
  }))
}

/** The bytes of `<folder>/<slug>.md`, none when it does not exist; a symbolic link stops the deck. */
export function readPulled(folder: string, slug: string): Promise<Uint8Array | undefined> {
  return localFile(join(folder, `${slug}.md`))
}

/** Copies a local file beside itself, as `<path>.replaced-local-<time>`, with `O_EXCL`. */
async function copyBeside(path: string, bytes: Uint8Array): Promise<string> {
  const copy = `${path}.replaced-local-${new Date().toISOString().replaceAll(':', '-')}`
  await writeFile(copy, bytes, { flag: 'wx' }).catch(() => {
    throw new CliError('unwritable-file', copy)
  })
  return copy
}

/**
 * Writes the bytes `pull` received to `<folder>/<slug>.md` by `writeAtomic`. A
 * symbolic link at that name stops the deck; a file with the same bytes is
 * left as it is; a file with other bytes follows `how`.
 */
export async function writePulled(folder: string, slug: string, bytes: Uint8Array, how: PulledFileMode): Promise<PulledFile> {
  const path = join(folder, `${slug}.md`)
  const local = await readPulled(folder, slug)
  let replaced: string | undefined
  if (local) {
    if (Buffer.from(local).equals(Buffer.from(bytes)))
      return { state: 'identical', path }
    if (how === 'keep')
      return { state: 'local-differs', path }
    if (how === 'force')
      replaced = await copyBeside(path, local)
  }
  await writeAtomic(folder, `${slug}.md`, bytes)
  return { state: 'written', path, ...(replaced && { replaced }) }
}

/**
 * The folder of the images `pull` writes, `media/` beside the deck files, once
 * checked: a symbolic link, another kind of file, or a path that leaves the
 * folder after `realpath` stops the deck. `create` makes it when it is missing.
 */
async function mediaFolder(folder: string, create: boolean): Promise<string | undefined> {
  const directory = join(folder, PULLED_MEDIA_FOLDER)
  const found = await lstat(directory).catch((error) => {
    if (MISSING.has(errorCode(error)))
      return undefined
    throw new CliError('unwritable-file', directory)
  })
  if (found && (found.isSymbolicLink() || !found.isDirectory()))
    throw new CliError('pulled-link', directory)
  if (!found) {
    if (!create)
      return undefined
    await mkdir(directory).catch((error) => {
      if (errorCode(error) !== 'EEXIST')
        throw new CliError('unwritable-file', directory)
    })
  }
  const [real, base] = await Promise.all([realpath(directory), realpath(folder)]).catch(() => {
    throw new CliError('unwritable-file', directory)
  })
  if (!isInside(base, real) || real === base)
    throw new CliError('pulled-link', directory)
  return directory
}

/** The bytes of the image `media/<name>` beside the deck files, none when it does not exist. */
export async function localMedia(folder: string, name: string): Promise<Uint8Array | undefined> {
  const directory = await mediaFolder(folder, false)
  return directory ? localFile(join(directory, name)) : undefined
}

/** An image `pull` holds in a temporary file of `media/`, before it is renamed to its name. */
export interface StagedMedia {
  name: string
  path: string
}

/** Writes the bytes of an image to a temporary file of `media/`, created with `O_EXCL`. */
export async function stageMedia(folder: string, name: string, bytes: Uint8Array): Promise<StagedMedia> {
  const directory = (await mediaFolder(folder, true))!
  const path = join(directory, `.${name}.${randomBytes(6).toString('hex')}.tmp`)
  await writeFile(path, bytes, { flag: 'wx' }).catch(() => {
    throw new CliError('unwritable-file', path)
  })
  return { name, path }
}

/**
 * Renames a staged image to `media/<name>`, after the checks of the folder
 * again; with `replace`, a local image of that name with other bytes is first
 * copied beside itself, and the copy returned.
 */
export async function commitMedia(folder: string, staged: StagedMedia, replace: boolean): Promise<string | undefined> {
  const directory = (await mediaFolder(folder, false))!
  const path = join(directory, staged.name)
  const local = await localFile(path)
  const copy = local && replace ? await copyBeside(path, local) : undefined
  await rename(staged.path, path).catch(() => {
    throw new CliError('unwritable-file', path)
  })
  return copy
}

/** Removes a staged image. */
export async function dropMedia(staged: StagedMedia): Promise<void> {
  await rm(staged.path, { force: true })
}

/**
 * Writes `<folder>/<name>` by a temporary file created with `O_EXCL` in the
 * same folder, then a rename, so that a reader finds the old bytes or the new
 * ones; a failure removes the temporary file.
 */
export async function writeAtomic(folder: string, name: string, bytes: Uint8Array): Promise<void> {
  const path = join(folder, name)
  const temporary = join(folder, `.${name}.${randomBytes(6).toString('hex')}.tmp`)
  try {
    await writeFile(temporary, bytes, { flag: 'wx' })
    await rename(temporary, path)
  }
  catch {
    await rm(temporary, { force: true })
    throw new CliError('unwritable-file', path)
  }
}

/** The folder of the state file, beside the deck files. */
const STATE_FOLDER = '.vignettes'
/** The state file, in the folder of the deck files. */
export const STATE_FILE = join(STATE_FOLDER, 'state.json')

/** The state file: the base of each deck, by the key of its space from `spaceKey`, then its slug. */
const StateSchema = z.strictObject({
  version: z.literal(1),
  instances: z.record(z.string(), z.record(z.string(), BaseSchema)),
})
export type DeckState = z.infer<typeof StateSchema>

const EMPTY_STATE: DeckState = { version: 1, instances: {} }

/** Whether `path` is a symbolic link; a missing path is none. */
async function isLink(path: string): Promise<boolean> {
  const found = await lstat(path).catch((error) => {
    if (errorCode(error) === 'ENOENT')
      return undefined
    throw error
  })
  return Boolean(found?.isSymbolicLink())
}

/**
 * The state file of a folder, empty when it does not exist. A file that cannot
 * be read, is not JSON of the version 1, or is a symbolic link, or sits in a
 * folder that is one, stops the command. A key `__proto__` that JSON holds is
 * dropped, as zod reads a record.
 */
export async function readState(folder: string): Promise<DeckState> {
  const path = join(folder, STATE_FILE)
  let text: string
  try {
    if (await isLink(join(folder, STATE_FOLDER)) || await isLink(path))
      throw new CliError('state-unreadable', path)
    text = await readFile(path, 'utf8')
  }
  catch (error) {
    if (error instanceof CliError)
      throw error
    if (MISSING.has(errorCode(error)))
      return structuredClone(EMPTY_STATE)
    throw new CliError('state-unreadable', path)
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  }
  catch {
    throw new CliError('state-unreadable', path)
  }
  const parsed = StateSchema.safeParse(data)
  if (!parsed.success)
    throw new CliError('state-unreadable', path)
  return parsed.data
}

/** The keys of the other spaces and instances whose deck of this slug a state file records. */
export function otherKeysOf(state: DeckState, key: string, slug: string): string[] {
  return Object.keys(state.instances).filter(other => other !== key && baseOf(state, other, slug))
}

/** The base of a deck in a state file. */
export function baseOf(state: DeckState, key: string, slug: string): Base | undefined {
  return Object.hasOwn(state.instances, key) && Object.hasOwn(state.instances[key]!, slug) ? state.instances[key]![slug] : undefined
}

/**
 * Removes from the state file of `folder` the bases of this slug in the other
 * spaces and instances that do not name the text the deck file is about to
 * hold, by its digest: the file comes from none of them. It runs before the
 * file is written, so that a state file it cannot write leaves the file as it is.
 */
export async function dropOtherBases(folder: string, key: string, slug: string, digest: string): Promise<void> {
  const state = await readState(folder)
  const dropped = otherKeysOf(state, key, slug).filter((other) => {
    const { published, draft } = baseOf(state, other, slug)!
    return published !== digest && draft !== digest
  })
  if (!dropped.length)
    return
  for (const other of dropped)
    delete state.instances[other]![slug]
  await writeState(folder, state)
}

function writeState(folder: string, state: DeckState): Promise<void> {
  return writeAtomic(join(folder, STATE_FOLDER), 'state.json', new TextEncoder().encode(`${JSON.stringify(state, null, 2)}\n`))
}

/**
 * Writes the base of a deck in the state file of `folder`, and keeps its other
 * entries. It creates `.vignettes` with a `.gitignore` that leaves the folder
 * out of git, and refuses a symbolic link at either path.
 */
export async function writeBase(folder: string, key: string, slug: string, base: Base): Promise<string> {
  const directory = join(folder, STATE_FOLDER)
  const path = join(folder, STATE_FILE)
  try {
    if (await isLink(directory) || await isLink(path))
      throw new CliError('unwritable-file', path)
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, '.gitignore'), '*\n', { flag: 'wx' }).catch((error) => {
      if (errorCode(error) !== 'EEXIST')
        throw error
    })
  }
  catch (error) {
    throw error instanceof CliError ? error : new CliError('unwritable-file', path)
  }
  const state = await readState(folder)
  state.instances[key] = { ...state.instances[key], [slug]: BaseSchema.parse(base) }
  await writeState(folder, state)
  return path
}
