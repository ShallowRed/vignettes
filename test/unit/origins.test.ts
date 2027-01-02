import type { RouteSide } from '#shared/origins'
import { readdirSync } from 'node:fs'
import { deckPage, isDeckPage, pageOwner, routeOwner, routeSide } from '#shared/origins'
import { hasSpaceNameForm, RESERVED_SPACE_NAMES } from '#shared/origins/space-address'
import { describe, expect, it } from 'vitest'
import { nitroRoutes, pageRoutes, samplePath } from './helpers/nitro-routes'

function sideOf(route: string): RouteSide {
  const [method, pattern] = route.split(' ') as [string, string]
  return routeSide(method, samplePath(pattern))
}

// Every route, with the origin it answers on. A new route fails this test
// until it is written here, and in `shared/origins/routes.ts` when a deck page
// reads it.
const SIDES: Record<string, RouteSide> = {
  'PATCH /api/admin/decks/:slug': 'studio',
  'GET /api/admin/decks/:slug/permissions': 'studio',
  'POST /api/admin/decks/:slug/permissions': 'studio',
  'DELETE /api/admin/decks/:slug/permissions/:userId': 'studio',
  'PUT /api/admin/decks/:slug/permissions/:userId': 'studio',
  'POST /api/admin/hash-password': 'studio',
  'DELETE /api/admin/projects/:slug': 'studio',
  'PATCH /api/admin/projects/:slug': 'studio',
  'GET /api/admin/projects/:slug/permissions': 'studio',
  'DELETE /api/admin/projects/:slug/permissions/:userId': 'studio',
  'PUT /api/admin/projects/:slug/permissions/:userId': 'studio',
  'POST /api/admin/projects': 'studio',
  'POST /api/admin/themes/reload': 'studio',
  'DELETE /api/admin/trash/decks/:slug': 'studio',
  'POST /api/admin/trash/decks/:slug/restore': 'studio',
  'GET /api/admin/trash': 'studio',
  'DELETE /api/admin/trash/projects/:slug': 'studio',
  'POST /api/admin/trash/projects/:slug/restore': 'studio',
  'GET /api/admin/users': 'studio',
  'DELETE /api/admin/users/:id': 'studio',
  'PATCH /api/admin/users/:id': 'studio',
  'DELETE /api/admin/users/:id/tokens': 'studio',
  'POST /api/admin/users/invite': 'studio',
  'GET /api/auth/deck': 'studio',
  'GET /api/auth/providers': 'studio',
  'GET /api/auth/session': 'both',
  'GET /api/content/decks': 'studio',
  'POST /api/content/push': 'studio',
  'POST /api/content/theme-rename': 'studio',
  'POST /api/media': 'studio',
  'GET /api/p/:alias': 'both',
  'GET /api/pictograms': 'studio',
  'POST /api/p/:alias/unlock': 'both',
  'GET /api/presentations': 'studio',
  'POST /api/presentations': 'studio',
  'DELETE /api/presentations/:slug': 'studio',
  'GET /api/presentations/:slug': 'both',
  'PUT /api/presentations/:slug': 'studio',
  'GET /api/presentations/:slug/comments': 'both',
  'POST /api/presentations/:slug/comments': 'both',
  'PATCH /api/presentations/:slug/comments/:id': 'both',
  'POST /api/presentations/:slug/comments/:id/replies': 'both',
  'DELETE /api/presentations/:slug/comments/:id/replies/:messageId': 'both',
  'PATCH /api/presentations/:slug/comments/:id/replies/:messageId': 'both',
  'POST /api/admin/projects/:slug/copy': 'studio',
  'POST /api/presentations/:slug/copy': 'studio',
  'POST /api/presentations/:slug/duplicate': 'studio',
  'POST /api/presentations/:slug/edit-ticket': 'studio',
  'POST /api/presentations/:slug/freeze': 'studio',
  'GET /api/presentations/:slug/history': 'studio',
  'GET /api/presentations/:slug/markdown': 'studio',
  'POST /api/presentations/:slug/publish': 'studio',
  'POST /api/presentations/:slug/snapshots': 'studio',
  'GET /api/presentations/:slug/snapshots/:id': 'studio',
  'POST /api/presentations/:slug/snapshots/:id/restore': 'studio',
  'POST /api/presentations/:slug/unfreeze': 'studio',
  'POST /api/presentations/:slug/unlock': 'both',
  'GET /api/presentations/:slug/versions/:id': 'studio',
  'POST /api/presentations/:slug/versions/:id/restore': 'studio',
  'GET /api/presentations/:slug/viewer': 'both',
  'GET /api/projects': 'studio',
  'GET /api/recette/branch': 'studio',
  'POST /api/recette/branch': 'studio',
  'GET /api/recette/captures/**:key': 'studio',
  'POST /api/recette/seed': 'studio',
  'GET /api/recette/status': 'studio',
  'GET /api/spaces': 'studio',
  'POST /api/spaces': 'studio',
  'GET /api/spaces/:id/archive': 'studio',
  'PATCH /api/spaces/:id': 'studio',
  'POST /api/spaces/:id/close': 'studio',
  'POST /api/spaces/:id/leave': 'studio',
  'POST /api/spaces/:id/reopen': 'studio',
  'GET /api/account': 'studio',
  'POST /api/account/close': 'studio',
  'POST /api/account/reopen': 'studio',
  'GET /api/templates': 'studio',
  'GET /api/themes/version-gaps': 'studio',
  'DELETE /api/tokens/:id': 'studio',
  'DELETE /api/tokens/current': 'studio',
  'GET /api/tokens/current': 'studio',
  'GET /api/tokens': 'studio',
  'POST /api/tokens': 'studio',
  'GET /auth/dev-login': 'studio',
  'GET /auth/github': 'studio',
  'GET /auth/google': 'studio',
  'GET /auth/logout': 'studio',
  'POST /auth/logout': 'studio',
  'GET /auth/recette': 'studio',
  'POST /auth/recette': 'studio',
  'GET /backgrounds/**:path': 'both',
  'POST /backgrounds/**:path': 'studio',
  'GET /collab': 'both',
  'POST /collab': 'studio',
  'GET /deck-pass': 'deck',
  'GET /frozen/**:path': 'deck',
  'POST /frozen/**:path': 'studio',
  'GET /images/**:path': 'both',
  'POST /images/**:path': 'studio',
  'GET /media/**:path': 'both',
  'POST /media/**:path': 'studio',
  'GET /pictograms/**:path': 'both',
  'POST /pictograms/**:path': 'studio',
  'GET /themes/**:path': 'both',
  'POST /themes/**:path': 'studio',
  'GET /__nuxt_error': 'both',
  'POST /__nuxt_error': 'studio',
  'GET /_og/d/**': 'both',
  'POST /_og/d/**': 'studio',
  'GET /_og/d': 'both',
  'POST /_og/d': 'studio',
  'GET /_og/s/**': 'both',
  'POST /_og/s/**': 'studio',
  'GET /_og/s': 'both',
  'POST /_og/s': 'studio',
  'GET /_og/r/**': 'both',
  'POST /_og/r/**': 'studio',
  'GET /_og/r': 'both',
  'POST /_og/r': 'studio',
  'DELETE /api/_auth/session': 'studio',
  'GET /api/_auth/session': 'both',
  'GET /api/_nuxt_icon/:collection': 'both',
  'POST /api/_nuxt_icon/:collection': 'studio',
  'GET /_i18n/:hash/:locale/messages.json': 'both',
  'POST /_i18n/:hash/:locale/messages.json': 'studio',
  'GET /__nuxt_island/**': 'both',
  'POST /__nuxt_island/**': 'studio',
  'GET /': 'studio',
  'GET /edit/[slug]': 'studio',
  'GET /editor-frame': 'deck',
  'GET /confidentialite': 'studio',
  'GET /login': 'studio',
  'GET /p/[alias]': 'deck',
  'GET /projects/[slug]/[[sub]]': 'studio',
  'GET /recette': 'studio',
  'GET /recette/branche': 'studio',
  'GET /slides/[slug]': 'deck',
  'GET /spaces/new': 'studio',
  'GET /account': 'studio',
  'GET /tokens': 'studio',
  'GET /trash': 'studio',
  'GET /unlock/[slug]': 'deck',
  'GET /users': 'studio',
}

// Every route and every page, with its owner on an instance with the space
// addresses: the space the address names, or the instance. A new route fails
// this test until it is written here, and in `shared/origins/routes.ts` when it
// belongs to the instance or is a page.
const OWNERS: Record<string, string> = {
  'PATCH /api/admin/decks/:slug': 'space',
  'GET /api/admin/decks/:slug/permissions': 'space',
  'POST /api/admin/decks/:slug/permissions': 'space',
  'DELETE /api/admin/decks/:slug/permissions/:userId': 'space',
  'PUT /api/admin/decks/:slug/permissions/:userId': 'space',
  'POST /api/admin/hash-password': 'space',
  'DELETE /api/admin/projects/:slug': 'space',
  'PATCH /api/admin/projects/:slug': 'space',
  'GET /api/admin/projects/:slug/permissions': 'space',
  'DELETE /api/admin/projects/:slug/permissions/:userId': 'space',
  'PUT /api/admin/projects/:slug/permissions/:userId': 'space',
  'POST /api/admin/projects': 'space',
  'POST /api/admin/themes/reload': 'space',
  'DELETE /api/admin/trash/decks/:slug': 'space',
  'POST /api/admin/trash/decks/:slug/restore': 'space',
  'GET /api/admin/trash': 'space',
  'DELETE /api/admin/trash/projects/:slug': 'space',
  'POST /api/admin/trash/projects/:slug/restore': 'space',
  'GET /api/admin/users': 'space',
  'DELETE /api/admin/users/:id': 'space',
  'PATCH /api/admin/users/:id': 'space',
  'DELETE /api/admin/users/:id/tokens': 'space',
  'POST /api/admin/users/invite': 'space',
  'GET /api/auth/deck': 'space',
  'GET /api/auth/providers': 'instance',
  'GET /api/auth/session': 'space',
  'GET /api/content/decks': 'space',
  'POST /api/content/push': 'space',
  'POST /api/content/theme-rename': 'space',
  'POST /api/media': 'space',
  'GET /api/p/:alias': 'space',
  'POST /api/p/:alias/unlock': 'space',
  'GET /api/pictograms': 'instance',
  'GET /api/presentations': 'space',
  'POST /api/presentations': 'space',
  'DELETE /api/presentations/:slug': 'space',
  'GET /api/presentations/:slug': 'space',
  'PUT /api/presentations/:slug': 'space',
  'PATCH /api/presentations/:slug/comments/:id': 'space',
  'POST /api/presentations/:slug/comments/:id/replies': 'space',
  'DELETE /api/presentations/:slug/comments/:id/replies/:messageId': 'space',
  'PATCH /api/presentations/:slug/comments/:id/replies/:messageId': 'space',
  'GET /api/presentations/:slug/comments': 'space',
  'POST /api/presentations/:slug/comments': 'space',
  'POST /api/admin/projects/:slug/copy': 'space',
  'POST /api/presentations/:slug/copy': 'space',
  'POST /api/presentations/:slug/duplicate': 'space',
  'POST /api/presentations/:slug/edit-ticket': 'space',
  'POST /api/presentations/:slug/freeze': 'space',
  'GET /api/presentations/:slug/history': 'space',
  'GET /api/presentations/:slug/markdown': 'space',
  'POST /api/presentations/:slug/publish': 'space',
  'POST /api/presentations/:slug/snapshots': 'space',
  'GET /api/presentations/:slug/snapshots/:id': 'space',
  'POST /api/presentations/:slug/snapshots/:id/restore': 'space',
  'POST /api/presentations/:slug/unfreeze': 'space',
  'POST /api/presentations/:slug/unlock': 'space',
  'GET /api/presentations/:slug/versions/:id': 'space',
  'POST /api/presentations/:slug/versions/:id/restore': 'space',
  'GET /api/presentations/:slug/viewer': 'space',
  'GET /api/projects': 'space',
  'GET /api/recette/branch': 'instance',
  'POST /api/recette/branch': 'instance',
  'GET /api/recette/captures/**:key': 'instance',
  'POST /api/recette/seed': 'instance',
  'GET /api/recette/status': 'instance',
  'GET /api/spaces': 'instance',
  'POST /api/spaces': 'instance',
  'GET /api/spaces/:id/archive': 'instance',
  'PATCH /api/spaces/:id': 'instance',
  'POST /api/spaces/:id/close': 'instance',
  'POST /api/spaces/:id/leave': 'instance',
  'POST /api/spaces/:id/reopen': 'instance',
  'GET /api/account': 'instance',
  'POST /api/account/close': 'instance',
  'POST /api/account/reopen': 'instance',
  'GET /api/templates': 'instance',
  'GET /api/themes/version-gaps': 'instance',
  'DELETE /api/tokens/:id': 'instance',
  'DELETE /api/tokens/current': 'instance',
  'GET /api/tokens/current': 'instance',
  'GET /api/tokens': 'instance',
  'POST /api/tokens': 'instance',
  'GET /auth/dev-login': 'instance',
  'GET /auth/github': 'instance',
  'GET /auth/google': 'instance',
  'GET /auth/logout': 'instance',
  'POST /auth/logout': 'instance',
  'GET /auth/recette': 'instance',
  'POST /auth/recette': 'instance',
  'GET /backgrounds/**:path': 'instance',
  'POST /backgrounds/**:path': 'instance',
  'GET /collab': 'space',
  'POST /collab': 'space',
  'GET /deck-pass': 'space',
  'GET /frozen/**:path': 'space',
  'POST /frozen/**:path': 'space',
  'GET /images/**:path': 'space',
  'POST /images/**:path': 'space',
  'GET /media/**:path': 'space',
  'POST /media/**:path': 'space',
  'GET /pictograms/**:path': 'instance',
  'POST /pictograms/**:path': 'instance',
  'GET /themes/**:path': 'instance',
  'POST /themes/**:path': 'instance',
  'GET /__nuxt_error': 'space',
  'POST /__nuxt_error': 'space',
  'GET /_og/d/**': 'space',
  'POST /_og/d/**': 'space',
  'GET /_og/d': 'space',
  'POST /_og/d': 'space',
  'GET /_og/s/**': 'space',
  'POST /_og/s/**': 'space',
  'GET /_og/s': 'space',
  'POST /_og/s': 'space',
  'GET /_og/r/**': 'space',
  'POST /_og/r/**': 'space',
  'GET /_og/r': 'space',
  'POST /_og/r': 'space',
  'DELETE /api/_auth/session': 'space',
  'GET /api/_auth/session': 'space',
  'GET /api/_nuxt_icon/:collection': 'instance',
  'POST /api/_nuxt_icon/:collection': 'instance',
  'GET /_i18n/:hash/:locale/messages.json': 'instance',
  'POST /_i18n/:hash/:locale/messages.json': 'instance',
  'GET /__nuxt_island/**': 'space',
  'POST /__nuxt_island/**': 'space',
  'GET /confidentialite': 'instance page',
  'GET /edit/[slug]': 'space page',
  'GET /editor-frame': 'space page',
  'GET /': 'space page',
  'GET /login': 'instance page',
  'GET /p/[alias]': 'space page',
  'GET /projects/[slug]/[[sub]]': 'space page',
  'GET /recette/branche': 'instance page',
  'GET /recette': 'instance page',
  'GET /slides/[slug]': 'space page',
  'GET /spaces/new': 'instance page',
  'GET /account': 'instance page',
  'GET /tokens': 'instance page',
  'GET /trash': 'space page',
  'GET /unlock/[slug]': 'space page',
  'GET /users': 'space page',
}

function ownerOf(route: string): string {
  const path = samplePath(route.split(' ')[1]!)
  return `${routeOwner(path)}${pageOwner(path) ? ' page' : ''}`
}

describe('routeOwner and pageOwner', () => {
  it('classify every route of the server and every page', () => {
    const routes = [...nitroRoutes(), ...pageRoutes()]
    expect(Object.fromEntries(routes.map(route => [route, ownerOf(route)]))).toEqual(OWNERS)
  })

  it('read a page asked with a slash at its end, as the router does', () => {
    const pages = pageRoutes().map(route => samplePath(route.split(' ')[1]!)).filter(path => path !== '/')
    expect(pages.map(path => [path, pageOwner(`${path}/`), pageOwner(`${path}/?q=a`)])).toEqual(pages.map(path => [path, pageOwner(path), pageOwner(path)]))
  })

  it('read the path without its query, and no page under another path', () => {
    expect(pageOwner('/edit/talk?slide=2/0#x')).toBe('space')
    expect(pageOwner('/projects/a/b')).toBe('space')
    for (const path of ['/projects/a/b/c', '/edit/', '//', '/trash//', '/api/projects', '/loginx', '/recette/x', '/_og/d/x'])
      expect(pageOwner(path), path).toBeUndefined()
  })
})

describe('routeSide', () => {
  it('classifies every route of the server and every page', () => {
    const routes = [...nitroRoutes(), ...pageRoutes()]
    expect(Object.fromEntries(routes.map(route => [route, sideOf(route)]))).toEqual(SIDES)
  })

  it('reads the path without its query or its fragment', () => {
    expect(routeSide('GET', '/slides/talk?draft#/2/0')).toBe('deck')
    expect(routeSide('GET', '/api/presentations/talk?draft')).toBe('both')
  })

  it('keeps a write to a deck on the studio', () => {
    expect(routeSide('PUT', '/api/presentations/talk')).toBe('studio')
    expect(routeSide('POST', '/frozen/talk/')).toBe('studio')
  })

  it('names the pages of a deck', () => {
    expect(['/slides/talk', '/p/talk-2026', '/unlock/talk', '/frozen/talk/index.html'].every(isDeckPage)).toBe(true)
    expect(['/slides/', '/edit/talk', '/', '/login', '/deck-pass', '/editor-frame'].some(isDeckPage)).toBe(false)
    expect(deckPage('/frozen/talk-2026/slides/talk--standalone/?x#/2')).toEqual({ page: 'frozen', rest: 'talk-2026/slides/talk--standalone/' })
  })
})

describe('the reserved names of the spaces', () => {
  it('hold the first segment of every route, every page and every public file', () => {
    const segments = [
      ...[...nitroRoutes(), ...pageRoutes()].map(route => samplePath(route.split(' ')[1]!).split('/')[1]!),
      ...readdirSync(new URL('../../public/', import.meta.url)),
    ]
    expect([...new Set(segments)].filter(name => hasSpaceNameForm(name) && !RESERVED_SPACE_NAMES.has(name))).toEqual([])
  })
})
