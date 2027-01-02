import type { Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { readDeckArchive } from '@vignettes/archive'
import { isArchiveProblem } from '@vignettes/core/deck'
import { routeOwner } from '../../layers/studio/shared/origins/routes.ts'
import { deckOriginOf, splitSpacePath } from '../../layers/studio/shared/origins/space-address.ts'
import { CLI_ACCOUNTS, CREATORS, GUESTS, LEAVERS, SUSPENSIONS, TEAMMATE } from './fixtures/cli-cases.ts'
import { holdConnections } from './fixtures/connections.ts'
import { dragFile } from './fixtures/file-drag.ts'
import { gotoHydrated, waitForHydration } from './fixtures/hydration.ts'
import { PIXEL } from './fixtures/pixel.ts'
import { editorFrame, expectEditorLoaded, SERVERS, signInAs, signInAsOwner, SPACES } from './fixtures/servers.ts'

// The second space of the server with the space addresses, which its owner
// reaches at the addresses of that space alone.
const SPACE = `${SPACES.studio}/${SPACES.second}`
const DECK_ORIGIN = deckOriginOf(SPACES.second, SPACES.decks)
const CREATION = 'With an account, you will be able to create a space.'

// The files of the build, which keep an address without a space.
const PUBLIC = fileURLToPath(new URL('../../.output/public/', import.meta.url))
const BUILD_FILES = new Set(readdirSync(PUBLIC, { recursive: true, encoding: 'utf8' }).map(file => `/${file.split(sep).join('/')}`))

// Each request of a page to a route of a space on the studio names the second
// space, or one the test opens, and none goes to the deck origin without a space.
// The home page alone also has an address without a space, which a test that
// opens it declares.
let unnamed: string[] = []
let opened: string[] = []
let homeOpened = false

test.beforeEach(({ context }) => {
  unnamed = []
  opened = [SPACES.second]
  homeOpened = false
  context.on('request', (request) => {
    const { host, pathname } = new URL(request.url())
    const home = homeOpened && pathname === '/' && request.isNavigationRequest()
    // The page of an account, which is in no space, reads its session again after a change.
    const account = pathname === '/api/auth/session' && new URL(request.frame().url()).pathname === '/account'
    const outside = (host === SERVERS.spaces.host && !home && !account && !opened.includes(splitSpacePath(pathname).space ?? '')) || host === SERVERS.spaces.decksHost
    if (outside && routeOwner(pathname) === 'space' && !BUILD_FILES.has(pathname))
      unnamed.push(`${request.method()} ${request.url()}`)
  })
})

test.afterEach(() => {
  expect(unnamed).toEqual([])
})

/** Creates a deck in the second space as its owner, outside the page, with a background on its title slide and published when asked. */
async function createDeck(page: Page, title: string, { publish = false, background }: { publish?: boolean, background?: string } = {}): Promise<string> {
  const slug = `equipe-${randomBytes(3).toString('hex')}`
  const raw = `---\ntitle: ${title}\n---\n\n${background ? `:slide-background{image="${background}"}\n\n` : ''}# ${title}\n\n---\n\n## Image\n\nTexte.\n`
  const write = { headers: { origin: SPACES.studio } }
  expect((await page.request.post(`${SPACE}/api/presentations`, { ...write, data: { slug, raw } })).ok()).toBe(true)
  if (publish)
    expect((await page.request.post(`${SPACE}/api/presentations/${slug}/publish`, { ...write, data: {} })).ok()).toBe(true)
  return slug
}

/** Creates an account that is a member of no space, as the owner of the second space, outside the page. */
async function createOutsider(page: Page, provider: 'github' | 'google', handle: string): Promise<{ id: number, login: string }> {
  const write = { headers: { origin: SPACES.studio } }
  const { id } = await (await page.request.post(`${SPACE}/api/admin/users/invite`, { ...write, data: { provider, handle } })).json()
  expect((await page.request.delete(`${SPACE}/api/admin/users/${id}`, write)).ok()).toBe(true)
  return { id, login: handle }
}

/** The id of the space of this title, among those of the signed-in account. */
async function spaceId(page: Page, title: string): Promise<number> {
  const { spaces } = await (await page.request.get(`${SPACES.studio}/api/account`)).json()
  return spaces.find((space: { name: string }) => space.name === title).id
}

test('a person who signs in from a private deck of the second space comes back to it there', async ({ page }) => {
  await signInAsOwner(page, SPACES.studio)
  const title = `Privé ${randomBytes(3).toString('hex')}`
  const slug = await createDeck(page, title, { publish: true })
  await page.context().clearCookies()

  await page.goto(`${DECK_ORIGIN}/slides/${slug}`)
  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(url => url.origin === SPACES.studio && url.pathname === '/login' && url.searchParams.get('redirect')?.startsWith(`/${SPACES.second}/slides/${slug}`) === true)
  // The return address of the OAuth sign-in, which the callback of the provider reads.
  await expect.poll(async () => decodeURIComponent((await page.context().cookies(SPACES.studio)).find(cookie => cookie.name === 'auth_redirect')?.value ?? '')).toMatch(new RegExp(`^/${SPACES.second}/slides/${slug}`))

  // The provider is out of reach: the test seals the session its callback would open.
  await signInAsOwner(page, SPACES.studio)
  await page.reload()
  await page.getByRole('link', { name: 'Open the presentation' }).click()
  await expect(page).toHaveURL(url => url.origin === DECK_ORIGIN && url.pathname === `/slides/${slug}`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await expect(page.locator('.reveal h1')).toHaveText(title)
})

test('an account that may not read a private deck learns so on the login page, as for a deck that does not exist', async ({ page }) => {
  opened.push(SPACES.first)
  await signInAsOwner(page, SPACES.studio)
  const slug = await createDeck(page, `Fermé ${randomBytes(3).toString('hex')}`, { publish: true })
  await signInAs(page, CLI_ACCOUNTS.collaborator, SPACES.studio)

  await page.goto(`${SPACE}/slides/${slug}`)
  await expect(page).toHaveURL(`${DECK_ORIGIN}/slides/${slug}`)
  const main = page.getByRole('main')
  await main.getByRole('link', { name: 'Sign in' }).click()
  await expect(page.getByText('Presentation not found', { exact: true })).toBeVisible()
  await expect(main.getByText(`Signed in as ${CLI_ACCOUNTS.collaborator.login}`)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the presentation' })).toHaveCount(0)
  const closed = await main.textContent()
  await gotoHydrated(page, `${SPACES.studio}/login?redirect=/${SPACES.second}/slides/absent`)
  expect(await main.textContent()).toBe(closed)
  await main.getByRole('link', { name: 'Back to presentations' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/${SPACES.first}/`)
})

test('an account that may not read a private deck changes account from the login page, which keeps the deck', async ({ page }) => {
  await signInAsOwner(page, SPACES.studio)
  const title = `Fermé ${randomBytes(3).toString('hex')}`
  const slug = await createDeck(page, title, { publish: true })
  // Signing out ends every session of the account: the test makes one of its own.
  await signInAs(page, await createOutsider(page, 'github', `outsider-${randomBytes(3).toString('hex')}`), SPACES.studio)

  await gotoHydrated(page, `${SPACES.studio}/login?redirect=/${SPACES.second}/slides/${slug}`)
  await page.getByRole('button', { name: 'switch account' }).click()
  await expect(page.getByText('Sign in to manage your presentations')).toBeVisible()
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === `/${SPACES.second}/slides/${slug}`)
  await signInAsOwner(page, SPACES.studio)
  await page.reload()
  await page.getByRole('link', { name: 'Open the presentation' }).click()
  await expect(page.locator('.reveal h1')).toHaveText(title)
})

test('the owner edits a deck of the second space, with an image and a background, publishes it and reads it on the origin of the space', async ({ page }) => {
  await signInAsOwner(page, SPACES.studio)
  const title = `Équipe ${randomBytes(3).toString('hex')}`
  const slug = await createDeck(page, title)

  // The catalog of the second space shows its deck, and none of the first space.
  await gotoHydrated(page, `${SPACE}/`)
  await page.getByRole('link', { name: 'No folder', exact: true }).locator('span').click()
  await expect(page).toHaveURL(`${SPACE}/projects/divers`)
  const link = page.locator(`a[href="/${SPACES.second}/edit/${slug}"]`).first()
  await expect(link).toBeVisible()
  await expect(page.locator('a[href*="/edit/composants"]')).toHaveCount(0)

  const socket = page.waitForEvent('websocket')
  await link.click()
  await expect(page).toHaveURL(`${SPACE}/edit/${slug}`)
  const collab = new URL((await socket).url())
  expect([collab.pathname, collab.searchParams.get('deck'), collab.searchParams.get('space')]).toEqual(['/collab', slug, SPACES.second])
  await expectEditorLoaded(page)

  // A text typed in the shared draft reaches the draft of the second space.
  const mark = randomBytes(3).toString('hex')
  await editorFrame(page).locator('.cm-line', { hasText: `# ${title}` }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(` ${mark}`)
  await expect.poll(async () => (await (await page.request.get(`${SPACE}/api/presentations/${slug}?draft`)).json()).content).toContain(`# ${title} ${mark}`)

  // An image dropped on the slide goes to the media of the space, where the edit page reads it for the preview.
  const image = fileURLToPath(new URL('../../public/images/placeholder.svg', import.meta.url))
  await editorFrame(page).locator('.cm-line', { hasText: '## Image' }).click()
  const loaded = page.waitForResponse(response => response.url().startsWith(`${SPACE}/media/`))
  await (await dragFile(page, editorFrame(page).getByRole('group', { name: 'Slide' }), image)).drop()
  await expect(editorFrame(page).locator('.cm-content')).toContainText('::Image{src="/media/')
  const media = (await editorFrame(page).locator('.cm-content').textContent())!.match(/\/media\/[\w.-]+/)![0]
  expect([(await loaded).url(), (await loaded).status()]).toEqual([`${SPACE}${media}`, 200])
  const preview = editorFrame(page).locator('.reveal .slides section.present img')
  await expect(preview).toHaveAttribute('src', /^data:image\/svg\+xml/)
  await expect(preview).not.toHaveJSProperty('naturalWidth', 0)

  // The same image as the background of the slide.
  await editorFrame(page).locator('.cm-line', { hasText: '## Image' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type(`:slide-background{image="${media}"}`)
  await page.keyboard.press('Escape')
  await expect(editorFrame(page).locator('.reveal section[data-background-image^="data:image/svg+xml"]')).toHaveCount(1)

  // The archive of the draft names its space, which `vignettes push` compares.
  await page.getByRole('button', { name: 'Versions' }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  const archive = await readDeckArchive(new Uint8Array(await readFile((await (await downloading).path())!)))
  expect(isArchiveProblem(archive) ? archive : archive.description.origin).toMatchObject({ instance: SPACES.studio, space: 2, slug })
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible()

  // The deck page, asked of the studio, opens on the origin of the space, where
  // its files keep the address of the text.
  const read = page.waitForResponse(response => response.url() === `${DECK_ORIGIN}${media}`)
  await page.goto(`${SPACE}/slides/${slug}`)
  await expect(page).toHaveURL(url => url.origin === DECK_ORIGIN && url.pathname === `/slides/${slug}`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await expect(page.locator('.reveal h1')).toHaveText(`${title} ${mark}`)
  await expect(page.locator(`.reveal img[src="${media}"]`).first()).toBeAttached()
  await expect(page.locator(`.reveal section[data-background-image="${media}"]`)).toHaveCount(1)
  expect((await read).status()).toBe(200)
})

test('the card of a deck in the catalog shows the background of its title slide, read in the space', async ({ page }) => {
  await signInAsOwner(page, SPACES.studio)
  const image = { name: 'pixel.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL) }
  const { src } = await (await page.request.post(`${SPACE}/api/media`, { headers: { origin: SPACES.studio }, multipart: { file: image } })).json()
  const slug = await createDeck(page, `Fond ${randomBytes(3).toString('hex')}`, { publish: true, background: src })

  const read = page.waitForResponse(response => new URL(response.url()).pathname.endsWith(src))
  await gotoHydrated(page, `${SPACE}/projects/divers`)
  await expect(page.locator(`a[href="/${SPACES.second}/edit/${slug}"]`).first()).toBeVisible()
  expect([(await read).url(), (await read).status()]).toEqual([`${SPACE}${src}`, 200])
})

test('no page of the studio of a space opens in a frame, and a deck of the space opens in one of its own origin', async ({ page }) => {
  await signInAsOwner(page, SPACES.studio)
  const slug = await createDeck(page, 'Encadrée', { publish: true })
  const policyOf = async (address: string) => (await page.request.get(address)).headers()['content-security-policy']
  for (const path of ['/', '/trash', '/users', `/edit/${slug}`])
    expect(await policyOf(`${SPACE}${path}`), path).toContain('frame-ancestors \'none\'')
  expect(await policyOf(`${SPACES.studio}/account`)).toContain('frame-ancestors \'none\'')
  const deck = await page.goto(`${DECK_ORIGIN}/slides/${slug}`)
  expect(deck!.headers()['content-security-policy']).toContain('frame-ancestors \'self\'')
})

test('a deck address under a subdomain that no space can take leads to the first space', async ({ request }) => {
  // The resolver of the system may not know `*.localhost`, so the header names the host.
  const answer = await request.get(`${SERVERS.spaces.loopback}/slides/composants`, { headers: { host: `www.${SERVERS.spaces.decksHost}` }, maxRedirects: 0 })
  expect([answer.status(), answer.headers().location]).toEqual([302, `${deckOriginOf(SPACES.first, SPACES.decks)}/slides/composants`])
})

test('an account of two spaces changes space from the header, and the studio leads back to the last one', async ({ page }) => {
  opened.push(SPACES.first)
  await signInAsOwner(page, SPACES.studio)
  await gotoHydrated(page, `${SPACE}/`)
  const header = page.getByRole('banner')
  await header.getByRole('button', { name: 'Switch space, Équipe' }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Équipe' })).toBeChecked()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Équipe' })).toContainText('Owner')
  await page.getByRole('menuitemcheckbox', { name: 'Atelier' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/${SPACES.first}/`)
  await expect(header.getByRole('button', { name: 'Switch space, Atelier' })).toBeVisible()
  expect((await page.request.get(`${SPACES.studio}/`)).url()).toBe(`${SPACES.studio}/${SPACES.first}/`)

  // A page of the instance has an address without a space, and links to the last one.
  await gotoHydrated(page, `${SPACE}/`)
  await gotoHydrated(page, `${SPACES.studio}/tokens`)
  await header.getByRole('button', { name: CLI_ACCOUNTS.owner.login }).click()
  await expect(page.getByRole('menuitem', { name: 'Trash' })).toHaveAttribute('href', `/${SPACES.second}/trash`)
  await gotoHydrated(page, `${SPACES.studio}/${SPACES.first}/`)
  await gotoHydrated(page, `${SPACE}/tokens`)
  await expect(page).toHaveURL(`${SPACES.studio}/tokens`)
  await expect(header.getByRole('button', { name: 'Switch space, Atelier' })).toBeVisible()
  await header.getByRole('button', { name: CLI_ACCOUNTS.owner.login }).click()
  await page.getByRole('menuitem', { name: 'Members' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/${SPACES.first}/users`)
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Remove / }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^Revoke / })).toHaveCount(0)
})

test('an owner of two spaces copies a deck to a folder of the other one, and opens it there', async ({ page }) => {
  opened.push(SPACES.first)
  await signInAsOwner(page, SPACES.studio)
  const title = `Copiée ${randomBytes(3).toString('hex')}`
  const slug = await createDeck(page, title, { publish: true })
  const folder = `Reçues ${randomBytes(3).toString('hex')}`
  expect((await page.request.post(`${SPACES.studio}/${SPACES.first}/api/admin/projects`, { headers: { origin: SPACES.studio }, data: { title: folder } })).ok()).toBe(true)

  await gotoHydrated(page, `${SPACE}/projects/divers`)
  await page.getByRole('button', { name: `Actions for “${title}”` }).click()
  await page.getByRole('menuitem', { name: 'Copy to a space…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Copy to another space' })
  await dialog.getByRole('combobox', { name: 'Space' }).click()
  await page.getByRole('option', { name: 'Atelier' }).click()
  await dialog.getByRole('combobox', { name: 'Folder' }).click()
  await page.getByRole('option', { name: folder }).click()
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
  await page.getByRole('button', { name: 'Open the space' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/${SPACES.first}/`)
  const address = await page.getByRole('link', { name: folder }).getAttribute('href')
  await gotoHydrated(page, `${SPACES.studio}${address}`)
  await expect(page.locator(`a[href="/${SPACES.first}/edit/${slug}"]`).first()).toBeVisible()
})

test('the header shows a long name of a space whole when it has the room, and its menu fits a phone', async ({ page }) => {
  const name = 'Direction interministérielle de la transformation publique et de l’innovation'
  await signInAsOwner(page, SPACES.studio)
  await page.route(url => url.pathname.startsWith(`/${SPACES.second}/`) && !url.pathname.includes('/api/'), async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replaceAll('Équipe', name) })
  })
  await gotoHydrated(page, `${SPACE}/projects/divers`)
  const space = page.getByRole('banner').getByRole('button', { name: `Switch space, ${name}` })
  expect(await space.getByText(name).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)

  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, `${SPACE}/`)
  await space.click()
  const { x, width } = (await page.getByRole('menu').boundingBox())!
  expect(x + width).toBeLessThanOrEqual(390)
})

test('the error page of an address without a known space leads a member back to the last space', async ({ page }) => {
  homeOpened = true
  opened.push('nosuch')
  await signInAsOwner(page, SPACES.studio)
  for (const [address, name] of [['/nosuch/', 'Back to presentations'], ['/nosuch/projects/divers', 'Back to home'], ['/tokens/x', 'Back to presentations']] as const) {
    await gotoHydrated(page, `${SPACE}/`)
    await gotoHydrated(page, `${SPACES.studio}${address}`)
    await expect(page.getByText('404')).toBeVisible()
    const account = page.getByRole('banner').getByRole('button', { name: CLI_ACCOUNTS.owner.login })
    await account.click()
    for (const [item, path] of [['Members', 'users'], ['Trash', 'trash']] as const)
      await expect(page.getByRole('menuitem', { name: item }), address).toHaveAttribute('href', `/${SPACES.second}/${path}`)
    await page.keyboard.press('Escape')
    await page.getByRole('link', { name }).click()
    await expect(page, address).toHaveURL(`${SPACE}/`)
    await expect(page.getByRole('banner').getByRole('button', { name: 'Switch space, Équipe' })).toBeVisible()
  }
})

test('a visitor reads the name of the address of a space that does not publish in the header, without a menu', async ({ page }) => {
  await gotoHydrated(page, `${SPACE}/`)
  const header = page.getByRole('banner')
  await expect(header.getByText(SPACES.second, { exact: true })).toBeVisible()
  await expect(page.getByText('Équipe')).toHaveCount(0)
  await expect(header.getByRole('button', { name: /^Switch space/ })).toHaveCount(0)

  await gotoHydrated(page, `${SPACE}/projects/divers`)
  await expect(header.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', `/${SPACES.second}/login?redirect=/${SPACES.second}/projects/divers`)
  await gotoHydrated(page, `${SPACES.studio}/confidentialite`)
  await expect(page.getByText('A cookie of the same kind keeps the last space you opened.')).toBeVisible()
})

test('an account of one space creates one from the menu of the header, which leads back to its own from another space', async ({ page }) => {
  opened.push(SPACES.first)
  await signInAs(page, CLI_ACCOUNTS.collaborator, SPACES.studio)
  const header = page.getByRole('banner')
  await gotoHydrated(page, `${SPACES.studio}/${SPACES.first}/`)
  await header.getByRole('button', { name: 'Switch space, Atelier' }).click()
  await expect(page.getByRole('menuitemcheckbox')).toHaveCount(1)
  await expect(page.getByRole('menuitem', { name: 'Create a space' })).toBeVisible()

  await gotoHydrated(page, `${SPACE}/`)
  await header.getByRole('button', { name: `Switch space, ${SPACES.second}` }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: SPACES.second })).toHaveCount(0)
  const own = page.getByRole('menuitemcheckbox', { name: 'Atelier' })
  await expect(own).toContainText('Viewer')
  await own.click()
  await expect(page).toHaveURL(`${SPACES.studio}/${SPACES.first}/`)
})

test('the address of the studio leads a visitor to the login page, which leads back to the space it was opened from', async ({ page }) => {
  homeOpened = true
  await gotoHydrated(page, `${SPACES.studio}/`)
  await expect(page).toHaveURL(`${SPACES.studio}/login`)
  await expect(page.getByText(CREATION)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Discover Vignettes' })).toHaveAttribute('href', 'https://vignettes.io/en')
  const back = page.getByRole('link', { name: 'Back to presentations' })
  await expect(back).toHaveCount(0)

  // From a page of the instance, the router opens the home page in the browser.
  await page.getByRole('link', { name: 'Privacy' }).click()
  await page.getByRole('banner').getByRole('link', { name: 'Back to home' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/login`)

  await gotoHydrated(page, `${SPACE}/`)
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click()
  await expect(page.getByText(CREATION)).toBeVisible()
  await expect(back).toBeVisible()
  await page.reload()
  await expect(page).toHaveURL(url => url.origin === SPACES.studio && url.pathname === '/login' && url.searchParams.get('redirect') === `/${SPACES.second}/`)
  await back.click()
  await expect(page).toHaveURL(`${SPACE}/`)
})

test('the settings of a deck offer an access other than private in a space that publishes alone', async ({ page }) => {
  opened = [SPACES.first, SPACES.second]
  await signInAsOwner(page, SPACES.studio)
  const slug = await createDeck(page, 'Budget')
  const visibilityIn = async (address: string) => {
    await gotoHydrated(page, address)
    await page.getByRole('button', { name: 'Settings' }).first().click()
    return page.getByRole('dialog', { name: 'Settings' })
  }
  const closed = await visibilityIn(`${SPACE}/edit/${slug}`)
  await expect(closed.getByText('Every presentation of this space is private.')).toBeVisible()
  await expect(closed.getByRole('radio')).toHaveCount(0)
  const open = await visibilityIn(`${SPACES.studio}/${SPACES.first}/edit/composants`)
  await expect(open.getByRole('radio')).toHaveCount(3)
})

test('a login given up leaves no address to the next one, and a failed login keeps its own', async ({ page, context }) => {
  homeOpened = true
  const destination = async () => (await context.cookies(SPACES.studio)).find(({ name }) => name === 'auth_redirect')?.value
  await gotoHydrated(page, `${SPACES.studio}/login?redirect=/${SPACES.second}/`)
  await expect.poll(destination).toBe(encodeURIComponent(`/${SPACES.second}/`))
  await gotoHydrated(page, `${SPACES.studio}/login?error=oauth_failed`)
  await expect(page.getByText(/^Authentication failed/)).toBeVisible()
  expect(await destination()).toBe(encodeURIComponent(`/${SPACES.second}/`))
  await gotoHydrated(page, `${SPACES.studio}/`)
  await expect(page).toHaveURL(`${SPACES.studio}/login`)
  await expect.poll(destination).toBeUndefined()
})

test('an account without a space reads how to create one, and the handle to give to the owner of another', async ({ page, context }) => {
  homeOpened = true
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: SPACES.studio })
  // An account whose only space takes it out keeps its session.
  await signInAsOwner(page, SPACES.studio)
  const login = `outsider-${randomBytes(3).toString('hex')}`
  const google = `${login}@example.org`
  const accounts = [await createOutsider(page, 'github', login), await createOutsider(page, 'google', google)] as const
  await context.clearCookies()
  await signInAs(page, accounts[0], SPACES.studio)

  await gotoHydrated(page, `${SPACES.studio}/`)
  await expect(page).toHaveURL(`${SPACES.studio}/`)
  await expect(page.getByRole('heading', { name: 'Your account is not in any space' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Create a space' })).toBeVisible()
  await expect(page.getByLabel('Your GitHub username')).toHaveValue(login)
  await page.getByRole('button', { name: 'Copy the identifier' }).click()
  await expect(page.getByText('Identifier copied', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(login)

  await gotoHydrated(page, `${SPACES.studio}/login`)
  await expect(page.getByText(`You are signed in as ${login}.`)).toBeVisible()
  await page.getByRole('link', { name: 'See my identifier' }).click()
  await expect(page.getByLabel('Your GitHub username')).toHaveValue(login)

  await gotoHydrated(page, `${SPACE}/`)
  await expect(page.getByText(`Your account ${login} is not a member of this space.`)).toBeVisible()

  await signInAs(page, accounts[1], SPACES.studio)
  await gotoHydrated(page, `${SPACES.studio}/`)
  await expect(page.getByLabel('The address of your Google account')).toHaveValue(google)
})

test('an account without a space creates its personal space, then a team space from the menu', async ({ page }, { retry }) => {
  homeOpened = true
  const creator = CREATORS[retry]!
  const [personal, team] = ['camille', 'usagers'].map(name => `${name}-${randomBytes(3).toString('hex')}`) as [string, string]
  opened.push(personal, team)
  const main = page.getByRole('main')
  const header = page.getByRole('banner')
  await signInAs(page, creator, SPACES.studio)
  await gotoHydrated(page, `${SPACES.studio}/`)
  await main.getByRole('link', { name: 'Create a space' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/spaces/new`)

  // The address follows the name until the person writes one.
  const name = main.getByLabel('Name')
  const address = main.getByLabel('Address')
  await expect(main.getByRole('radio', { name: /^Personal space/ })).toBeChecked()
  await name.fill('Équipe')
  await expect(address).toHaveValue(SPACES.second)
  await name.press('Enter')
  await expect(main.getByText('This address is already taken.')).toBeVisible()
  await expect(main.getByRole('button', { name: 'Create the space' })).toBeDisabled()
  await address.fill('Mon espace')
  await expect(main.getByText('Use only lowercase letters', { exact: false })).toBeVisible()
  await address.fill('')
  await expect(address).toHaveValue('')
  await expect(main.getByText('Type an address.')).toBeVisible()
  await expect(main.getByRole('button', { name: 'Create the space' })).toBeDisabled()
  await address.fill(personal)
  await name.fill('Camille Roche')
  await expect(address).toHaveValue(personal)
  // A session that ended leaves what the person typed.
  await page.context().clearCookies()
  await main.getByRole('button', { name: 'Create the space' }).click()
  await expect(main.getByText('Your session has expired', { exact: false })).toBeVisible()
  await expect(address).toHaveValue(personal)
  await signInAs(page, creator, SPACES.studio)

  // So does a personal space created meanwhile in another tab.
  const late = await page.context().newPage()
  await gotoHydrated(late, `${SPACES.studio}/spaces/new`)
  await late.getByLabel('Name').fill('Mon carnet')
  await main.getByRole('button', { name: 'Create the space' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/${personal}/`)
  await late.getByRole('button', { name: 'Create the space' }).click()
  await expect(late.getByText('You already have a personal space.').first()).toBeVisible()
  await expect(late.getByLabel('Name')).toHaveValue('Mon carnet')
  await expect(late.getByRole('button', { name: 'Create the space' })).toBeDisabled()
  await late.close()
  await waitForHydration(page)
  await header.getByRole('button', { name: 'Switch space, Camille Roche' }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Camille Roche' })).toContainText('Personal space')

  await page.getByRole('menuitem', { name: 'Create a space' }).click()
  await expect(main.getByRole('radio', { name: /^Personal space/ })).toBeDisabled()
  await expect(main.getByText('You already have a personal space.')).toBeVisible()
  await expect(main.getByRole('button', { name: 'Create the space' })).toBeDisabled()
  await name.fill(team)
  await main.getByRole('button', { name: 'Create the space' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/${team}/`)
  await waitForHydration(page)
  await header.getByRole('button', { name: `Switch space, ${team}` }).click()
  await expect(page.getByRole('menuitemcheckbox')).toHaveCount(2)

  // A visitor of the personal space reads the name of its address alone.
  await page.context().clearCookies()
  await gotoHydrated(page, `${SPACES.studio}/${personal}/`)
  await expect(header.getByText(personal, { exact: true })).toBeVisible()
  expect(await page.content()).not.toContain('Camille Roche')
})

test('a team invites a person, who opens the space from their home page and finds the folder shared with them', async ({ page }, { retry }) => {
  homeOpened = true
  const [owner, guest] = [CREATORS[retry]!, GUESTS[retry]!]
  const team = `accueil-${randomBytes(3).toString('hex')}`
  opened.push(team)
  const space = `${SPACES.studio}/${team}`
  const write = { headers: { origin: SPACES.studio } }
  const main = page.getByRole('main')
  await signInAs(page, owner, SPACES.studio)
  expect((await page.request.post(`${SPACES.studio}/api/spaces`, { ...write, data: { kind: 'team', slug: team, title: 'Accueil des usagers' } })).ok()).toBe(true)
  await gotoHydrated(page, `${space}/`)
  await main.getByRole('button', { name: 'Invite' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal).toContainText('Accueil des usagers')
  await expect(modal.getByLabel('Folder to share')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect((await page.request.post(`${space}/api/admin/projects`, { ...write, data: { title: 'Guides', slug: 'guides' } })).ok()).toBe(true)

  await gotoHydrated(page, `${space}/users`)
  await main.getByRole('button', { name: 'Invite' }).click()
  await modal.getByRole('combobox', { name: 'Sign-in provider' }).click()
  await page.getByRole('option', { name: 'GitHub' }).click()
  await modal.getByRole('textbox').fill(guest.login)
  await modal.getByRole('radio', { name: 'Editor' }).check()
  await expect(modal.getByLabel('Folder to share')).toHaveCount(0)
  await modal.getByRole('radio', { name: 'Viewer' }).check()
  await modal.getByLabel('Folder to share').click()
  await page.getByRole('option', { name: 'Guides' }).click()
  await modal.getByRole('button', { name: 'Invite' }).click()
  await expect(modal.getByLabel('Link to send them')).toHaveValue(`${space}/`)
  await modal.getByRole('button', { name: 'Done' }).click()
  const entry = main.getByRole('listitem').filter({ hasText: guest.login })
  await expect(entry).toContainText('Invitation pending')
  await main.getByRole('button', { name: 'Invite' }).click()
  await modal.getByRole('combobox', { name: 'Sign-in provider' }).click()
  await page.getByRole('option', { name: 'GitHub' }).click()
  await modal.getByRole('textbox').fill(guest.login)
  await modal.getByRole('button', { name: 'Invite' }).click()
  await expect(modal.getByText('This person is already a member of the space.')).toBeVisible()

  await page.context().clearCookies()
  await signInAs(page, guest, SPACES.studio)
  await gotoHydrated(page, `${SPACES.studio}/`)
  await expect(main.getByRole('heading', { name: 'You have an invitation' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Create a space' })).toBeVisible()
  await main.getByRole('link', { name: 'Open Accueil des usagers' }).click()
  await expect(page).toHaveURL(`${space}/`)
  await expect(main.getByRole('heading', { name: 'Guides' })).toBeVisible()

  await page.context().clearCookies()
  await signInAs(page, owner, SPACES.studio)
  await gotoHydrated(page, `${space}/users`)
  await expect(entry).toBeVisible()
  await expect(entry).not.toContainText('Invitation pending')
})

test('an owner changes the address of a space while a deck is being written there, and its earlier links keep leading to it', async ({ page }, { retry }) => {
  const suffix = randomBytes(3).toString('hex')
  const [before, after, first, title] = [`accueil-${suffix}`, `guichet-${suffix}`, `Accueil ${suffix}`, `Guichet ${suffix}`]
  opened.push(before, after)
  await signInAs(page, CREATORS[retry]!, SPACES.studio)
  const write = { headers: { origin: SPACES.studio } }
  expect((await page.request.post(`${SPACES.studio}/api/spaces`, { ...write, data: { kind: 'team', slug: before, title: first } })).ok()).toBe(true)
  const raw = '---\ntitle: Bilan\n---\n\n# Bilan\n\n---\n\n## Suite\n'
  expect((await page.request.post(`${SPACES.studio}/${before}/api/presentations`, { ...write, data: { slug: 'bilan', raw } })).ok()).toBe(true)
  const connections = await holdConnections(page)
  await page.goto(`${SPACES.studio}/${before}/edit/bilan`)
  await expectEditorLoaded(page)

  const account = await page.context().newPage()
  await gotoHydrated(account, `${SPACES.studio}/account`)
  const main = account.getByRole('main')
  const dialog = account.getByRole('dialog')
  const act = async (name: string, item: string) => {
    await main.getByRole('listitem').filter({ hasText: name }).getByRole('button').click()
    await account.getByRole('menuitem', { name: item }).click()
  }
  await act(first, 'Name and address…')
  const address = dialog.getByLabel('Address')
  await address.fill(SPACES.second)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText('This address is already taken.')).toBeVisible()
  await address.fill(after)
  await expect(dialog.getByText('The links you already sent will lead to the new address.', { exact: false })).toBeVisible()
  await dialog.getByLabel('Name').fill(title)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(main.getByRole('link', { name: title })).toHaveAttribute('href', `/${after}/`)

  // The editor opened before connects again under the earlier address.
  await connections.cut()
  await editorFrame(page).locator('.cm-line', { hasText: '## Suite' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(` ${suffix}`)
  connections.restore()
  await expect.poll(async () => (await (await page.request.get(`${SPACES.studio}/${after}/api/presentations/bilan?draft`)).json()).content, { timeout: 30_000 }).toContain(`## Suite ${suffix}`)
  await page.goto(`${SPACES.studio}/${before}/projects/none`)
  await expect(page).toHaveURL(`${SPACES.studio}/${after}/projects/none`)
  await page.goto(`${deckOriginOf(before, SPACES.decks)}/slides/bilan?draft`)
  expect(new URL(page.url()).host).toBe(new URL(deckOriginOf(after, SPACES.decks)).host)

  await act(title, 'Space used…')
  await expect(dialog.getByRole('progressbar', { name: 'Presentations' })).toBeVisible()
  await expect(dialog).toContainText('1 of 300')
  await account.keyboard.press('Escape')
  const download = account.waitForEvent('download')
  await act(title, 'Download the presentations')
  const archive = await download
  expect(archive.suggestedFilename()).toBe(`${after}.zip`)
  expect((await readFile(await archive.path())).includes('bilan.md')).toBe(true)

  for (const name of ['un', 'deux'])
    expect((await page.request.patch(`${SPACES.studio}/api/spaces/${await spaceId(account, title)}`, { ...write, data: { title, slug: `${name}-${suffix}` } })).ok()).toBe(true)
  await gotoHydrated(account, `${SPACES.studio}/account`)
  await act(title, 'Name and address…')
  await expect(address).toBeDisabled()
  await expect(dialog.getByText('This address has already been changed three times.', { exact: false })).toBeVisible()
  await dialog.getByLabel('Name').fill(`${title} bis`)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(main.getByRole('link', { name: `${title} bis` })).toHaveAttribute('href', `/deux-${suffix}/`)
})

test('the page that creates a space asks a visitor to sign in, and an account to verify its address', async ({ page }) => {
  await gotoHydrated(page, `${SPACES.studio}/spaces/new`)
  await expect(page).toHaveURL(`${SPACES.studio}/login?redirect=/spaces/new`)
  await signInAs(page, CLI_ACCOUNTS.collaborator, SPACES.studio)
  await gotoHydrated(page, `${SPACES.studio}/spaces/new`)
  await expect(page.getByText('Vignettes has no verified address for your GitHub account')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create the space' })).toHaveCount(0)
  const answer = await page.request.get(`http://${SERVERS.origins.host}/spaces/new`)
  expect(answer.status()).toBe(404)
})

test('a space at its limits says so in the creation window and in the editor, which keeps saving', async ({ page }) => {
  opened.push(SPACES.limited)
  const space = `${SPACES.studio}/${SPACES.limited}`
  const slug = 'seconde'
  await signInAsOwner(page, SPACES.studio)
  for (const name of ['premiere', slug]) {
    const created = await page.request.post(`${space}/api/presentations`, { headers: { origin: SPACES.studio }, data: { slug: name, raw: `---\ntitle: ${name}\n---\n\n# ${name}\n\n---\n\n## Image\n` } })
    // A retry finds the decks of the earlier attempt.
    expect([201, 409]).toContain(created.status())
  }

  await gotoHydrated(page, `${space}/`)
  await page.setViewportSize({ width: 390, height: 700 })
  await page.getByRole('button', { name: 'New presentation' }).first().click()
  const modal = page.getByRole('dialog', { name: 'New presentation' })
  await modal.getByRole('textbox', { name: /title/i }).fill('Troisième')
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  // On a small window the fields leave no room for the refusal, which scrolls into view.
  await expect(modal.getByRole('alert')).toContainText('This space has reached its limit of 2 presentations, trash included.')
  await expect(modal.getByRole('alert')).toBeInViewport({ ratio: 1 })

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(`${space}/edit/${slug}`)
  await expectEditorLoaded(page)
  await editorFrame(page).locator('.cm-line', { hasText: '## Image' }).click()
  const image = fileURLToPath(new URL('../../public/images/placeholder.svg', import.meta.url))
  await (await dragFile(page, editorFrame(page).getByRole('group', { name: 'Slide' }), image)).drop()
  await expect(editorFrame(page).getByText('With this image, the space would exceed its limit of 0 MB of images.').first()).toBeVisible()
  const mark = randomBytes(3).toString('hex')
  await page.keyboard.press('End')
  await page.keyboard.type(` ${mark}`)
  await expect.poll(async () => (await (await page.request.get(`${space}/api/presentations/${slug}?draft`)).json()).content).toContain(mark)
})

test('a person closes a team and their account from its page, and finds both again', async ({ page, browser }, { retry }) => {
  homeOpened = true
  const leaver = LEAVERS[retry]!
  const suffix = randomBytes(3).toString('hex')
  const [personal, team] = [`lou-${suffix}`, `usagers-${suffix}`]
  const title = `Usagers ${suffix}`
  opened.push(personal, team)
  await signInAs(page, leaver, SPACES.studio)
  const write = { headers: { origin: SPACES.studio } }
  for (const [kind, slug, name] of [['personal', personal, 'Lou Garnier'], ['team', team, title]])
    expect((await page.request.post(`${SPACES.studio}/api/spaces`, { ...write, data: { kind, slug, title: name } })).ok()).toBe(true)
  const raw = '---\ntitle: Bilan\n---\n\n# Bilan\n'
  expect((await page.request.post(`${SPACES.studio}/${personal}/api/presentations`, { ...write, data: { slug: 'bilan', raw } })).ok()).toBe(true)

  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  const row = (name: string) => main.getByRole('listitem').filter({ hasText: name })
  await gotoHydrated(page, `${SPACES.studio}/${team}/`)
  await page.getByRole('button', { name: leaver.login }).click()
  await page.getByRole('menuitem', { name: 'Your account' }).click()
  await expect(page).toHaveURL(`${SPACES.studio}/account`)
  await waitForHydration(page)

  // The spaces of a member who leaves the team go without it.
  expect((await page.request.post(`${SPACES.studio}/${team}/api/admin/users/invite`, { ...write, data: { provider: 'github', handle: TEAMMATE.login, role: 'editor' } })).ok()).toBe(true)
  const other = await browser.newContext()
  const mate = await other.newPage()
  await signInAs(mate, TEAMMATE, SPACES.studio)
  await gotoHydrated(mate, `${SPACES.studio}/${team}/`)
  await gotoHydrated(mate, `${SPACES.studio}/account`)
  const joined = mate.getByRole('main').getByRole('listitem').filter({ hasText: title })
  await expect(joined).toContainText('Editor')
  await joined.getByRole('button').click()
  await mate.getByRole('menuitem', { name: 'Leave…' }).click()
  await mate.getByRole('dialog').getByRole('button', { name: 'Leave the space' }).click()
  await expect(joined).toHaveCount(0)
  await other.close()

  // The team keeps its only owner, by a departure and by the end of the account.
  await row(title).getByRole('button').click()
  await page.getByRole('menuitem', { name: 'Leave…' }).click()
  await expect(dialog.getByRole('heading', { name: 'You are the only owner' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await main.getByRole('button', { name: 'Delete the account…' }).click()
  await expect(dialog.getByRole('listitem')).toContainText(title)
  await dialog.getByText('Close', { exact: true }).last().click()
  await expect(dialog).toHaveCount(0)

  // The header leaves the closed team for the other space.
  const closeTeam = async () => {
    await row(title).getByRole('button').click()
    await page.getByRole('menuitem', { name: 'Delete…' }).click()
    await dialog.getByRole('button', { name: 'Delete the space' }).click()
    await expect(row(title)).toContainText('Deleted, can be restored before')
  }
  await closeTeam()
  await expect(page.getByRole('banner')).toContainText('Lou Garnier')
  await row(title).getByRole('button', { name: `Restore ${title}` }).click()
  await expect(row(title)).toContainText('Owner')
  await closeTeam()

  await page.goto(`${SPACES.studio}/${team}/`)
  await expect(main.getByRole('heading', { name: 'Space deleted' })).toBeVisible()
  await waitForHydration(page)
  await main.getByRole('button', { name: 'Restore the space' }).click()
  await expect(main.getByRole('heading', { name: 'Space deleted' })).toHaveCount(0)
  await gotoHydrated(page, `${SPACES.studio}/account`)
  await closeTeam()
  await main.getByRole('button', { name: 'Delete the account…' }).click()
  await dialog.getByRole('button', { name: 'Delete the account' }).click()
  await expect(main.getByText('Account deleted')).toBeVisible()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Your account' })).toHaveAttribute('href', '/account')
  await page.goto(`${SPACES.studio}/${personal}/`)
  await expect(page).toHaveURL(`${SPACES.studio}/account`)
  await waitForHydration(page)
  const download = page.waitForEvent('download')
  await main.getByRole('link', { name: 'Download the presentations' }).click()
  const archive = await download
  expect(archive.suggestedFilename()).toBe(`${personal}.zip`)
  expect((await readFile(await archive.path())).includes('bilan.md')).toBe(true)

  await main.getByRole('button', { name: 'Restore the account' }).click()
  await expect(row('Lou Garnier')).toContainText('Personal space')
  await expect(dialog).toHaveCount(0)
  await page.goto(`${SPACES.studio}/${personal}/slides/bilan?draft`)
  await expect(page.locator('.reveal h1')).toHaveText('Bilan')
})

test('a suspended space is unknown to a visitor, and gives its owner the reason and the way to an open space', async ({ page }) => {
  homeOpened = true
  opened.push(SPACES.suspended, 'personne')
  const main = page.getByRole('main')
  const answers: unknown[] = []
  for (const name of [SPACES.suspended, 'personne']) {
    const suspended = await page.request.get(`${SPACES.studio}/${name}/`, { maxRedirects: 0, headers: { accept: 'text/html' } })
    const deck = await page.goto(`${deckOriginOf(name, SPACES.decks)}/slides/talk`)
    answers.push([suspended.status(), suspended.headers().location, await suspended.text(), deck!.status(), (await deck!.text()).replaceAll(name, '')])
  }
  expect(answers[0]).toEqual(answers[1])

  // An earlier attempt of the test may have left the account in the second space.
  await signInAsOwner(page, SPACES.studio)
  await page.request.delete(`${SPACE}/api/admin/users/${SUSPENSIONS.spaceOwner.id}`, { headers: { origin: SPACES.studio } })

  // The first request, without a language, set the French cookie.
  await page.context().clearCookies()
  await signInAs(page, SUSPENSIONS.spaceOwner, SPACES.studio)
  expect((await page.goto(`${SPACES.studio}/`))!.status()).toBe(403)
  await expect(page).toHaveURL(`${SPACES.studio}/${SPACES.suspended}/`)
  await expect(main.getByRole('heading', { name: 'Space suspended' })).toBeVisible()
  await expect(main).toContainText(SUSPENSIONS.reason)
  await expect(page.getByRole('banner')).toContainText('Fermé')
  await expect(main.getByRole('link', { name: 'contact@example.org' })).toBeVisible()
  await expect(main.getByRole('link')).toHaveCount(1)

  await page.context().clearCookies()
  await signInAsOwner(page, SPACES.studio)
  const invited = await page.request.post(`${SPACE}/api/admin/users/invite`, { headers: { origin: SPACES.studio }, data: { provider: 'github', handle: SUSPENSIONS.spaceOwner.login } })
  expect(invited.ok()).toBe(true)
  await page.context().clearCookies()
  await signInAs(page, SUSPENSIONS.spaceOwner, SPACES.studio)
  await page.goto(`${SPACE}/`)
  await gotoHydrated(page, `${SPACES.studio}/${SPACES.suspended}/`)
  await main.getByRole('link', { name: 'Open another space' }).click()
  await expect(page).toHaveURL(`${SPACE}/`)
  await waitForHydration(page)
  await page.getByRole('banner').getByRole('button', { name: 'Switch space, Équipe' }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: /Fermé/ })).toContainText('Suspended')
})

test('a suspended account reads the reason on the login page', async ({ page }) => {
  await signInAs(page, SUSPENSIONS.account, SPACES.studio)
  await page.goto(`${SPACES.studio}/login`)
  const notice = page.getByText('Account suspended').locator('..')
  await expect(notice).toContainText(SUSPENSIONS.reason)
  await expect(notice.getByRole('link', { name: 'contact@example.org' })).toBeVisible()
})
