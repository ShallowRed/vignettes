import type { DeckMetaPatch } from '#shared/presentations'
import type { DeckMetaRecord } from '../../../db/ports'
import { aliasClash, bundleNameClash, DeckMetaPatchSchema, familyFolder, isFrozen, replacementLoops, SESSION_META_FIELDS, SPACE_PRIVATE_REFUSAL, TOKEN_FIELD_REFUSED_PREFIX, tokenDeckMeta, TokenDeckMetaPatchSchema } from '#shared/presentations'
import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../../utils/access'
import { actorLabel } from '../../../utils/actor'
import { lifecycleConflict, otherDirectoryNames } from '../../../utils/deck-lifecycle'
import { hashAccessPassword } from '../../../utils/password'
import { field, securityLog } from '../../../utils/security-log'
import { useDeckMeta, useProjectStore } from '../../../utils/sources'
import { spacePublishes } from '../../../utils/space'

/**
 * PATCH /api/admin/decks/:slug: edit the catalog and access metadata of a
 * `managed` deck. A personal token changes the fields of `TOKEN_META_FIELDS`
 * alone. `?dry-run` runs every check and answers the row the deck would have,
 * without writing.
 *
 * A session receives the whole row, and a token the slug and the fields it may
 * change.
 *
 * @throws {400} the slug or a field is invalid, the folder or the replacing deck does not exist, the replacement loops, or the family belongs to another folder
 * @throws {403} a personal token sends a field of `SESSION_META_FIELDS`
 * @throws {404} no deck outside the trash has this slug and a `managed` row
 * @throws {409} `frozen`: the alias of a frozen or archived deck cannot change
 * @throws {409} `name-taken`: another deck answers to the alias, or to the name of the bundle of this one
 * @throws {409} `space-private`: the space does not publish, and the patch opens the deck or sets a password
 */
export default defineEventHandler(async (event) => {
  const actor = await assertPrivileged(event)

  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  }

  const body = await readBody(event)
  // A client that predates decision 0030 sends `unlisted`, which has no effect:
  // every public deck is in the public catalog.
  delete body?.unlisted
  if (actor.token && typeof body === 'object' && body !== null && !Array.isArray(body)) {
    const refused = SESSION_META_FIELDS.filter(key => Object.hasOwn(body, key))
    if (refused.length)
      throw createError({ statusCode: 403, statusMessage: `${TOKEN_FIELD_REFUSED_PREFIX}${refused.join(', ')}` })
  }

  // A row that is not managed takes its status and its password from the
  // published text, and its first publication reads them from the text: a
  // patch would change its access. `get` leaves out a trashed deck.
  const deck = await useDeckMeta().get(slug)
  if (!deck?.managed) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const parsed = (actor.token ? TokenDeckMetaPatchSchema : DeckMetaPatchSchema).safeParse(body)
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: `Invalid patch: ${parsed.error.issues.map(i => i.path.join('.') || i.message).join(', ')}` })
  }
  const data: DeckMetaPatch = parsed.data

  if (((data.status !== undefined && data.status !== 'private') || data.accessPassword) && !await spacePublishes())
    throw createError({ statusCode: 409, statusMessage: 'This space keeps every deck private: open the deck to named people', data: { reason: SPACE_PRIVATE_REFUSAL } })

  // The alias leads `/p/` and `/slides/<alias>` to this deck, and brings the
  // bundle name of the deck into the directory: both stay unique there.
  const { alias } = data
  if (alias !== undefined && alias !== (deck.alias ?? null)) {
    if (isFrozen(deck))
      throw lifecycleConflict('frozen')
    if (alias) {
      const others = await otherDirectoryNames(slug)
      const slugs = new Set(await useDeckMeta().existsIncludingTrashed(alias) ? [alias] : [])
      if (aliasClash(others, slugs, slug, alias) || bundleNameClash(others, slug, deck.frozenBundle ?? slug))
        throw lifecycleConflict('name-taken')
    }
  }

  // A deck filed under a slug with no folder would show as a folder nobody can
  // manage. A deck already there, published before its folder was created,
  // keeps it: the refusal is for a move.
  if (data.project && !await useProjectStore().isLive(data.project)
    && deck.project !== data.project) {
    throw createError({ statusCode: 400, statusMessage: `No folder "${data.project}"` })
  }

  // A replacement names a live deck, and never a deck this one already
  // replaces; a family stays inside one folder, whether the patch names the
  // family or moves the deck to another folder.
  const { supersededBy, family, project } = data
  if (supersededBy || family || project !== undefined) {
    const decks = await useDeckMeta().listManaged()
    const current = decks.find(d => d.slug === slug)
    if (supersededBy) {
      if (!decks.some(d => d.slug === supersededBy))
        throw createError({ statusCode: 400, statusMessage: `No deck "${supersededBy}"` })
      if (replacementLoops(slug, supersededBy, decks))
        throw createError({ statusCode: 400, statusMessage: 'A deck cannot be replaced by itself or by a deck it replaces' })
    }
    const familyAfter = family !== undefined ? family : current?.family ?? null
    if (familyAfter) {
      const projectAfter = project !== undefined ? project : current?.project ?? null
      const folder = familyFolder(familyAfter, slug, decks)
      if (folder !== undefined && folder !== projectAfter)
        throw createError({ statusCode: 400, statusMessage: `The family "${familyAfter}" belongs to another folder` })
    }
  }

  // null clears an optional column; undefined leaves it untouched.
  const { accessPassword, ...rest } = data
  const written = Object.entries(rest).filter(([, v]) => v !== undefined)
  const answer = (row: DeckMetaRecord) => actor.token ? tokenDeckMeta(row) : row

  if (getQuery(event)['dry-run'] !== undefined) {
    // The row keeps its current password hash: a dry run hashes no password.
    const preview = { ...deck, ...Object.fromEntries(written.map(([k, v]) => [k, v ?? undefined])) } as DeckMetaRecord
    return answer(preview)
  }

  const patch: Record<string, unknown> = Object.fromEntries(written)
  if (accessPassword !== undefined)
    patch.accessPasswordHash = accessPassword === null ? null : await hashAccessPassword(accessPassword)

  const updated = await useDeckMeta().update(slug, patch)
  // The status decides who opens the deck.
  if (data.status !== undefined && data.status !== deck.status)
    securityLog(event, 'deck-status-change', { deck: slug, from: deck.status, to: data.status }, actorLabel(actor))
  if (accessPassword !== undefined)
    securityLog(event, 'deck-password-change', { deck: slug, password: accessPassword === null ? 'removed' : 'set' }, actorLabel(actor))
  // The folder decides who opens the deck through the folder grants.
  if (project !== undefined && project !== (deck.project ?? null))
    securityLog(event, 'deck-folder-change', { deck: slug, from: deck.project ?? null, to: project }, actorLabel(actor))
  const settings = written.filter(([key]) => key !== 'project' && key !== 'status')
  if (settings.length)
    console.info(`[catalog] ${actorLabel(actor)} set ${slug}: ${settings.map(([key, value]) => `${key}=${field(value as string | null)}`).join(' ')}`)
  return answer(updated)
})
