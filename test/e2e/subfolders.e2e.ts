import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { createFolder } from './fixtures/folders.ts'
import { gotoHydrated } from './fixtures/hydration.ts'
import { signInAsOwner } from './fixtures/servers.ts'

// A subfolder created on the page of its folder holds a deck, opens at its own
// address, and goes to the trash and comes back with its folder.

test('a subfolder holds a deck, opens at its address and comes back from the trash with its folder', async ({ page }) => {
  // A retry holds the folders of the earlier attempt.
  const mark = randomBytes(3).toString('hex')
  const folder = { slug: `e2e-folder-${mark}`, title: `Folder ${mark}` }
  const subfolderTitle = `Subfolder ${mark}`
  const deckTitle = `Deck ${mark}`

  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, folder)

  // The subfolder, created on the page of its folder.
  await gotoHydrated(page, `/projects/${folder.slug}`)
  await page.getByRole('button', { name: 'New subfolder' }).click()
  const createSubfolder = page.getByRole('dialog', { name: 'New subfolder' })
  await createSubfolder.getByPlaceholder('Name of the subfolder').fill(subfolderTitle)
  await createSubfolder.getByRole('button', { name: 'Create the subfolder' }).click()
  await expect(createSubfolder).toBeHidden()
  // The link of the card spans the card through an empty child.
  await page.getByRole('link', { name: subfolderTitle, exact: true }).locator('span').click()
  await expect(page).toHaveURL(new RegExp(`/projects/${folder.slug}/[\\w-]+$`))
  const subfolderPath = new URL(page.url()).pathname

  // A deck created on the page of the subfolder is filed in it.
  await page.getByRole('button', { name: 'New presentation' }).first().click()
  const createDeck = page.getByRole('dialog', { name: 'New presentation' })
  await createDeck.getByPlaceholder('Title of the presentation').fill(deckTitle)
  await createDeck.getByRole('button', { name: 'Create and edit' }).click()
  await expect(page).toHaveURL(/\/edit\/[\w-]+(?:#.*)?$/)

  // The sharing panel of the deck reads the grants of the deck and of its top-level folder.
  const grants: number[] = []
  page.on('response', (response) => {
    if (new URL(response.url()).pathname.endsWith('/permissions'))
      grants.push(response.status())
  })
  await gotoHydrated(page, subfolderPath)
  await expect(page.getByRole('heading', { name: subfolderTitle, level: 1 })).toBeVisible()
  await page.getByRole('button', { name: `Actions for “${deckTitle}”` }).click()
  await page.getByRole('menuitem', { name: 'Share…' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('tab', { name: 'Sharing' })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => grants.length).toBeGreaterThan(0)
  await expect(settings.getByText('could not be loaded')).toBeHidden()
  expect(grants.every(status => status === 200)).toBe(true)
  await page.keyboard.press('Escape')

  // The folder goes to the trash with its subfolder and its deck.
  await gotoHydrated(page, `/projects/${folder.slug}`)
  await page.getByRole('button', { name: `Actions for the folder “${folder.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Move to trash…' }).click()
  const trash = page.getByRole('dialog', { name: 'Move the folder to the trash?' })
  // The server refuses the folder while the room the editor opened on the deck
  // stays open, until its last save once the editor is gone.
  await expect(async () => {
    await trash.getByRole('button', { name: 'Move to trash' }).click()
    await expect(page.getByText('Folder moved to the trash', { exact: true })).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  // Once the folder is in the trash, the studio opens the home page.
  await expect(page).toHaveURL(/\/$/)

  await gotoHydrated(page, '/trash')
  const trashed = page.getByRole('listitem').filter({ hasText: folder.title })
  await expect(trashed).toContainText(`Subfolder: ${subfolderTitle}`)
  await trashed.getByRole('button', { name: 'Restore' }).click()
  await expect(trashed).toBeHidden()

  // The subfolder and its deck are back.
  await gotoHydrated(page, `/projects/${folder.slug}`)
  await expect(page.getByRole('heading', { name: subfolderTitle, level: 2 })).toBeVisible()
  await gotoHydrated(page, subfolderPath)
  await expect(page.getByRole('heading', { name: deckTitle })).toBeVisible()
})

test('the page of a folder follows the folder to its new address', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const folder = { slug: `e2e-address-${mark}`, title: `Address ${mark}` }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, folder)

  await gotoHydrated(page, `/projects/${folder.slug}`)
  await page.getByRole('button', { name: `Actions for the folder “${folder.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Edit…' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit the folder' })
  await edit.getByPlaceholder('my-folder').fill(`${folder.slug}-moved`)
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${folder.slug}-moved$`))
  await expect(page.getByRole('heading', { name: folder.title, level: 1 })).toBeVisible()
  // The address the folder left is out of the history.
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
})

test('the trash modal names the folder until the server answers, and Back skips its address', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const folder = { slug: `e2e-trash-${mark}`, title: `Trash ${mark}` }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, folder)
  await createFolder(page, { slug: 'inside', title: `Inside ${mark}`, parent: folder.slug })

  await gotoHydrated(page, '/trash')
  await gotoHydrated(page, `/projects/${folder.slug}`)
  let answer = () => {}
  const held = new Promise<void>(resolve => answer = resolve)
  await page.route(url => url.pathname.startsWith('/api/admin/projects/'), async (route) => {
    await held
    await route.continue()
  })
  await page.getByRole('button', { name: `Actions for the folder “${folder.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Move to trash…' }).click()
  const trash = page.getByRole('dialog', { name: 'Move the folder to the trash?' })
  await trash.getByRole('button', { name: 'Move to trash' }).click()
  // The page behind already shows the folder without its row.
  await expect(page.locator('h1')).toHaveText(folder.slug)
  await expect(trash).toContainText(folder.title)
  await expect(trash).toContainText('This folder and its subfolder will be moved to the trash.')
  answer()

  await expect(page.getByText('Folder moved to the trash', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/trash$/)
})

test('the page follows a renamed folder when the list of folders does not come back', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const folder = { slug: `e2e-unlisted-${mark}`, title: `Unlisted ${mark}` }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, folder)

  await gotoHydrated(page, `/projects/${folder.slug}`)
  await page.getByRole('button', { name: `Actions for the folder “${folder.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Edit…' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit the folder' })
  await edit.getByPlaceholder('my-folder').fill(`${folder.slug}-moved`)
  await page.route(url => url.pathname === '/api/projects', route => route.fulfill({ status: 503, json: {} }))
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Folder updated', { exact: true })).toBeVisible()
  await expect(edit).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/projects/${folder.slug}-moved$`))
})

test('the list of a folder stays on the page when a later read of it fails, and the notice reads it again', async ({ page }) => {
  await page.clock.install()
  await gotoHydrated(page, '/projects/divers')
  const decks = page.getByRole('main').locator('a[href^="/slides/"], a[href^="/p/"]')
  await expect(decks).not.toHaveCount(0)
  const shown = await decks.count()
  const list = (url: URL) => url.pathname === '/api/presentations'
  await page.route(list, route => route.fulfill({ status: 503, json: {} }))
  await page.clock.runFor(30_000)
  const notice = page.getByRole('alert').filter({ hasText: 'The list could not be refreshed' })
  await expect(notice).toBeVisible()
  await expect(decks).toHaveCount(shown)
  await page.unroute(list)
  await notice.getByRole('button', { name: 'Retry' }).click()
  await expect(notice).toHaveCount(0)
  await expect(decks).toHaveCount(shown)
  await expect(page.getByRole('main').locator(':focus')).toHaveCount(1)
})

test('a subfolder that goes to the trash leaves open the window of its folder', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const folder = { slug: `e2e-kept-${mark}`, title: `Kept ${mark}` }
  const subfolder = { slug: `gone-${mark}`, title: `Gone ${mark}`, parent: folder.slug }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, folder)
  await createFolder(page, subfolder)

  await gotoHydrated(page, `/projects/${folder.slug}`)
  let answer = () => {}
  const held = new Promise<void>(resolve => answer = resolve)
  await page.route(url => url.pathname.startsWith('/api/admin/projects/'), async (route) => {
    await held
    await route.continue()
  })
  await page.getByRole('button', { name: `Actions for the folder “${subfolder.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Move to trash…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: `Actions for the folder “${folder.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Move to trash…' }).click()
  answer()
  await expect(page.getByText('Folder moved to the trash', { exact: true })).toBeVisible()
  // The click times out on a window that is closing.
  const trash = page.getByRole('dialog', { name: 'Move the folder to the trash?' })
  await expect(trash).toContainText(folder.title)
  await trash.getByRole('button', { name: 'Cancel' }).click()
  await expect(trash).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/projects/${folder.slug}$`))
})

test('a subfolder moved to the trash from its page opens the page of its folder', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const folder = { slug: `e2e-parent-${mark}`, title: `Parent ${mark}` }
  const subfolder = { slug: `e2e-child-${mark}`, title: `Child ${mark}`, parent: folder.slug }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, folder)
  await createFolder(page, subfolder)

  await gotoHydrated(page, `/projects/${folder.slug}/${subfolder.slug}`)
  await expect(page.getByRole('heading', { name: subfolder.title, level: 1 })).toBeVisible()
  await page.getByRole('button', { name: `Actions for the folder “${subfolder.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Move to trash…' }).click()
  await page.getByRole('dialog', { name: 'Move the folder to the trash?' }).getByRole('button', { name: 'Move to trash' }).click()

  await expect(page.getByText('Folder moved to the trash', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/projects/${folder.slug}$`))
  await expect(page.getByRole('heading', { name: folder.title, level: 1 })).toBeVisible()
})

test('on a phone, the notice of a trashed folder fits the screen and names the folder of the request', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const trashed = { slug: `e2e-notice-${mark}`, title: `Notice ${mark}` }
  const other = { slug: `e2e-other-${mark}`, title: `Other ${mark}` }
  await page.setViewportSize({ width: 390, height: 844 })
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, trashed)
  await createFolder(page, other)
  await gotoHydrated(page, '/')
  let answer = () => {}
  const held = new Promise<void>(resolve => answer = resolve)
  await page.route(url => url.pathname.startsWith('/api/admin/projects/'), async (route) => {
    await held
    await route.continue()
  })
  await page.getByRole('button', { name: `Actions for the folder “${trashed.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Move to trash…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: `Actions for the folder “${other.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Edit…' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit the folder' })).toBeVisible()
  answer()
  // The open modal hides the rest of the page from assistive technologies.
  await page.waitForResponse(response => response.request().method() === 'DELETE')
  await page.getByRole('dialog', { name: 'Edit the folder' }).getByRole('button', { name: 'Cancel' }).click()

  const notice = page.getByLabel(/^Notifications/).getByRole('listitem')
  await expect(notice).toContainText(trashed.title)
  const box = (await notice.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
})
