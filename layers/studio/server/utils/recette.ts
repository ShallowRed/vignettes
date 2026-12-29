import type { ImageType } from '@vignettes/core/media'
import type { H3Event } from 'h3'
import { Buffer } from 'node:buffer'
import { markdownToYDocUpdate } from '#shared/collab/ydoc'
import { RECETTE_INVITED_HANDLE, RECETTE_PASSWORD, RECETTE_PERSONAS, RECETTE_PREFIX } from '#shared/recette/personas'
import { mediaName } from '@vignettes/core/media'
import { getActor, roleInSpace } from './actor'
import { useDraftStore } from './collab'
import { serverConfig } from './config'
import { storeMedia } from './media-store'
import { hashAccessPassword } from './password'
import { opened, sealed } from './seal'
import { useDbContent, useDeckMeta, useMediaIndex, usePermissionStore, useProjectPermissionStore, useProjectStore } from './sources'
import { assertFirstSpace } from './space'
import { joinCurrentSpace, useAccountStore, useMemberStore } from './users'

/**
 * Staging acceptance kit: a named data set (`recette-*` rows) and synthetic
 * personas to open the app as each kind of account. Enabled by
 * `NUXT_RECETTE_ENABLED=1` (set only in the staging environment) and always in
 * dev, in the first space alone: a persona has a role there, and its session
 * opens as an account of the instance. Every entry point requires an owner
 * session, or the pass an owner session minted in this browser.
 */
export function isRecetteEnabled(): boolean {
  return import.meta.dev || serverConfig().recetteEnabled
}

const PASS_COOKIE = 'recette_pass'
const PASS_TTL_MS = 12 * 60 * 60 * 1000

export interface RecettePass {
  kind: 'recette'
  /**
   * The owner identity that opened the kit, restored by `as=me`, with the
   * session version of the account then: a logout or a change of role ends the pass.
   */
  user: { id: number, login: string, name?: string, sessionVersion?: number }
}

/** Issue the pass to this browser: an owner opened the kit. */
async function mintRecettePass(event: H3Event, user: RecettePass['user']): Promise<RecettePass> {
  const pass: RecettePass = { kind: 'recette', user }
  setCookie(event, PASS_COOKIE, await sealed(pass, PASS_TTL_MS), {
    httpOnly: true,
    secure: serverConfig().secureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: PASS_TTL_MS / 1000,
  })
  return pass
}

/** Remove the pass from this browser, at logout. */
export function clearRecettePass(event: H3Event): void {
  deleteCookie(event, PASS_COOKIE)
}

/**
 * 404 when the kit is off, and outside the first space; 403 unless the
 * request comes from an owner, by a session or a personal token, or carries a pass whose holder is still an
 * owner. An owner session receives the pass, and a token opens the persona
 * session alone, so that the browser of a script holds that session only. The second
 * check is what keeps the pass from outliving the role: the session of a
 * persona is not an owner, so the pass has to be accepted on its own, and the
 * role it stands for is read from the database on every call.
 */
export async function assertRecette(event: H3Event): Promise<RecettePass> {
  if (!isRecetteEnabled())
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  assertFirstSpace()
  const actor = await getActor(event)
  if (actor.role === 'owner' && actor.id && actor.login) {
    const session = await getUserSession(event).catch(() => null)
    const { name, sessionVersion } = (session?.user ?? {}) as { name?: string, sessionVersion?: number }
    return mintRecettePass(event, { id: actor.id, login: actor.login, name, sessionVersion })
  }
  // A personal token acts as an editor at most; here the role of its account
  // counts, as the kit opens on staging alone.
  const tokenAccount = actor.token && actor.id ? await useAccountStore().getAccount(actor.id) : null
  if (tokenAccount && await roleInSpace(actor.id!) === 'owner' && actor.login)
    return { kind: 'recette', user: { id: actor.id!, login: actor.login, sessionVersion: tokenAccount.sessionVersion } }
  const pass = await opened<RecettePass>(getCookie(event, PASS_COOKIE), 'recette')
  const holder = pass && await useAccountStore().getAccount(pass.user.id)
  if (!pass || !holder || await roleInSpace(pass.user.id) !== 'owner' || holder.login !== pass.user.login || holder.suspension !== null || holder.closing !== null || holder.sessionVersion !== (pass.user.sessionVersion ?? 0))
    throw createError({ statusCode: 403, statusMessage: 'Le kit de recette s\'ouvre avec un compte propriétaire' })
  return pass
}

/** Slugs of the two seeded folders. */
const RECETTE_FOLDERS = {
  shared: `${RECETTE_PREFIX}partage`,
  private: `${RECETTE_PREFIX}prive`,
} as const

interface SeedDeck {
  slug: string
  title: string
  status: 'public' | 'semi-private' | 'private'
  project?: string
  theme: string
  lifecycle?: 'live' | 'archived'
  password?: string
  trashed?: boolean
  draftOnly?: boolean
  /** Deck language, written to the frontmatter; the deck chrome follows it. */
  lang?: string
  /** Carries a seeded image, served with the visibility of the deck. */
  image?: boolean
  note: string
}

const SEED_DECKS: SeedDeck[] = [
  { slug: `${RECETTE_PREFIX}public`, title: 'Recette · Publique', status: 'public', project: RECETTE_FOLDERS.shared, theme: 'minimal', image: true, note: 'Visible et ouvrable par tout le monde, y compris hors connexion.' },
  { slug: `${RECETTE_PREFIX}mdp`, title: 'Recette · Mot de passe', status: 'semi-private', project: RECETTE_FOLDERS.shared, theme: 'minimal', password: RECETTE_PASSWORD, note: `Absente du catalogue public ; le lien direct demande le mot de passe « ${RECETTE_PASSWORD} ».` },
  { slug: `${RECETTE_PREFIX}brouillon`, title: 'Recette · Brouillon', status: 'private', project: RECETTE_FOLDERS.shared, theme: 'minimal', draftOnly: true, note: 'Jamais publiée : listée seulement à qui peut l\'éditer.' },
  { slug: `${RECETTE_PREFIX}privee`, title: 'Recette · Privée', status: 'private', project: RECETTE_FOLDERS.private, theme: 'dsfr', image: true, note: 'Réservée aux rôles privilégiés ; un anonyme reçoit 401, un lecteur connecté 404 comme pour une présentation inexistante.' },
  { slug: `${RECETTE_PREFIX}archivee`, title: 'Recette · Archivée', status: 'public', project: RECETTE_FOLDERS.private, theme: 'dsfr', lifecycle: 'archived', note: 'Archivée : hors catalogue public, lien direct fonctionnel.' },
  { slug: `${RECETTE_PREFIX}lecture`, title: 'Recette · Lecture seule', status: 'private', theme: 'minimal', note: 'Sans dossier (Divers). Le collaborateur la voit en lecture seule, sans crayon.' },
  { slug: `${RECETTE_PREFIX}english`, title: 'Recette · English deck', status: 'public', project: RECETTE_FOLDERS.shared, theme: 'minimal', lang: 'en', note: 'A deck whose frontmatter says `lang: en`: its controls, loading text and print overlay are in English whatever the language of the interface.' },
  { slug: `${RECETTE_PREFIX}corbeille`, title: 'Recette · Corbeille', status: 'private', project: RECETTE_FOLDERS.private, theme: 'minimal', trashed: true, note: 'À la corbeille : 404 partout, restaurable par un rôle privilégié.' },
]

const IMAGE_MIME: ImageType = 'image/svg+xml'

/** The image seeded into a deck: its title on a colored ground, so each deck has its own file. */
async function imageOf(deck: SeedDeck): Promise<{ name: string, data: Buffer }> {
  const data = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240"><rect width="640" height="240" fill="${deck.status === 'public' ? '#18753c' : '#000091'}"/><text x="320" y="130" text-anchor="middle" font-family="sans-serif" font-size="32" fill="#fff">${deck.title}</text></svg>`)
  return { name: await mediaName(data, IMAGE_MIME), data }
}

/** The `/media/...` address of the image seeded into a deck, by deck slug. */
export async function recetteImages(): Promise<Record<string, string>> {
  const decks = SEED_DECKS.filter(deck => deck.image)
  return Object.fromEntries(await Promise.all(decks.map(async deck => [deck.slug, `/media/${(await imageOf(deck)).name}`])))
}

async function markdownFor(deck: SeedDeck): Promise<string> {
  const lines = [
    '---',
    `title: "${deck.title}"`,
    `status: ${deck.status}`,
    `theme: ${deck.theme}`,
    // The body opens its slides with headings, which a deck has to ask for:
    // `---` is what splits a deck that says nothing.
    'syntax:',
    '  split: heading',
    ...(deck.lang ? [`lang: ${deck.lang}`] : []),
    ...(deck.project ? [`project: ${deck.project}`] : []),
    '---',
    '',
    `# ${deck.title}`,
    '',
    deck.note,
    '',
    '## Ce que cette présentation vérifie',
    '',
    `- statut : ${deck.status}`,
    `- dossier : ${deck.project ?? 'aucun (Divers)'}`,
    '',
    '## Une deuxième diapositive',
    '',
    'Modifiez ce texte pour tester l\'édition et la publication.',
    '',
    '## Un bloc de code',
    '',
    '```ts',
    '// Total TTC du panier',
    'export function total(items: Item[]): number {',
    '  return items.reduce((sum, item) => sum + item.price * 1.2, 0)',
    '}',
    '```',
    '',
    ...(deck.image ? ['## Une image téléversée', '', `![${deck.title}](/media/${(await imageOf(deck)).name})`, ''] : []),
  ]
  return lines.join('\n')
}

export interface SeedSummary {
  folders: number
  decks: number
  accounts: number
}

/** What the data set holds; the accounts are the personas and the invited guest. */
export function recetteCounts(): SeedSummary {
  return { folders: Object.keys(RECETTE_FOLDERS).length, decks: SEED_DECKS.length, accounts: RECETTE_PERSONAS.length + 1 }
}

/** Remove every `recette-*` row (decks, folders, accounts), then recreate the set. */
export async function seedRecette(): Promise<SeedSummary> {
  await resetRecette()

  const projects = useProjectStore()
  // A folder the reset left in place, because it holds a deck or a subfolder the kit did not create, is reused.
  for (const folder of [
    { slug: RECETTE_FOLDERS.shared, title: 'Recette · Dossier partagé', color: '#2563eb', icon: 'briefcase' },
    { slug: RECETTE_FOLDERS.private, title: 'Recette · Dossier privé', color: '#9333ea', icon: 'flask-conical' },
  ]) {
    if (!await projects.slugExists(folder.slug))
      await projects.create(folder)
    else if (!await projects.isLive(folder.slug))
      await projects.restore(folder.slug)
  }

  const meta = useDeckMeta()
  for (const deck of SEED_DECKS) {
    const raw = await markdownFor(deck)
    const image = deck.image ? await imageOf(deck) : null
    if (image)
      await storeMedia(image.name, image.data, IMAGE_MIME)
    if (deck.draftOnly) {
      if (!await useDraftStore().create(deck.slug, markdownToYDocUpdate(raw)))
        throw new Error(`[recette] "${deck.slug}" already has a draft`)
      await meta.update(deck.slug, { title: deck.title, status: deck.status, project: deck.project ?? null, theme: deck.theme })
      continue
    }
    await useDbContent().writer.save({ slug: deck.slug, raw, actor: 'recette', accessFromText: true })
    // After the deck row exists: the index points at it by foreign key, and the
    // upload is what ties the image to this deck's access rules.
    if (image)
      await useMediaIndex().record(deck.slug, [image.name])
    await meta.update(deck.slug, {
      lifecycle: deck.lifecycle ?? 'live',
      ...(deck.password ? { accessPasswordHash: await hashAccessPassword(deck.password) } : {}),
    })
    if (deck.trashed)
      await meta.softDelete(deck.slug)
  }

  const accounts = useAccountStore()
  for (const persona of RECETTE_PERSONAS) {
    await accounts.upsertOnLogin({ id: persona.id, login: persona.login, name: persona.name, avatarUrl: null })
    await joinCurrentSpace(persona, persona.role)
  }
  const invited = await accounts.invite({ provider: 'google', handle: RECETTE_INVITED_HANDLE })
  await joinCurrentSpace(invited, 'viewer')

  const byKey = Object.fromEntries(RECETTE_PERSONAS.map(p => [p.key, p]))
  const folderGrants = useProjectPermissionStore()
  await folderGrants.set(RECETTE_FOLDERS.shared, byKey.collab!.id, 'editor', 'recette')
  await folderGrants.set(RECETTE_FOLDERS.shared, byKey.expired!.id, 'editor', 'recette', new Date(Date.now() - 24 * 60 * 60 * 1000))
  await folderGrants.set(RECETTE_FOLDERS.shared, invited.id, 'viewer', 'recette')
  await usePermissionStore().set(`${RECETTE_PREFIX}lecture`, byKey.collab!.id, 'viewer', 'recette')

  return recetteCounts()
}

/** Whether every deck of the data set exists. */
export async function isRecetteSeeded(): Promise<boolean> {
  const meta = useDeckMeta()
  const present = await Promise.all(SEED_DECKS.map(deck => meta.existsIncludingTrashed(deck.slug)))
  return present.every(Boolean)
}

/** The decks of the data set, which a trial deck of a branch may not replace. */
export const SEED_SLUGS = SEED_DECKS.map(deck => deck.slug)

/** The decks the kit may have left: those of the data set, and one of an earlier data set. */
const KIT_SLUGS = [...SEED_SLUGS, `${RECETTE_PREFIX}non-listee`]

/** Whether the kit left anything behind: one of its decks, or one of its accounts. */
export async function hasRecetteData(): Promise<boolean> {
  const meta = useDeckMeta()
  const kept = await Promise.all(KIT_SLUGS.map(slug => meta.existsIncludingTrashed(slug)))
  if (kept.some(Boolean))
    return true
  const accounts = useAccountStore()
  const found = await Promise.all(RECETTE_PERSONAS.map(persona => accounts.getAccount(persona.id)))
  return found.some(account => account !== null)
}

/**
 * Removes what the kit created, named exactly: its decks by slug, its accounts
 * by id, its two folders. A deck that merely starts with the same prefix is
 * someone's work, and a kit folder that still holds such a deck or a subfolder stays with it.
 */
export async function resetRecette(): Promise<void> {
  const meta = useDeckMeta()
  for (const slug of KIT_SLUGS)
    await meta.purge(slug)

  const projects = useProjectStore()
  for (const folder of Object.values(RECETTE_FOLDERS)) {
    const held = [...await projects.deckSlugs(folder), ...await projects.children(folder)]
    if (held.length === 0) {
      // `purge` removes a folder of the trash alone.
      await projects.softDelete(folder)
      await projects.purge(folder)
    }
  }

  const accounts = useAccountStore()
  for (const persona of RECETTE_PERSONAS)
    await accounts.remove(persona.id)
  const stub = (await useMemberStore().list()).find(account => account.login === RECETTE_INVITED_HANDLE)
  if (stub)
    await accounts.remove(stub.id)
}
