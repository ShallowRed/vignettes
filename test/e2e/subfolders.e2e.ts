import type { Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { gotoHydrated } from './fixtures/hydration.ts'
import { signInAsOwner } from './fixtures/servers.ts'

async function createFolder(page: Page, folder: { slug: string, title: string }) {
  const created = await page.evaluate(body => fetch('/api/admin/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(response => response.status), folder)
  expect(created).toBe(201)
}

// A subfolder created on the page of its folder holds a deck, opens at its own
// address, and goes to the trash and comes back with its folder.

test('a subfolder holds a deck, opens at its address and comes back from the trash with its folder', async ({ page }) => {
  // A server kept between two runs, or a retry, holds the folders of the earlier run.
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
  await expect(page).toHaveURL(/\/edit\/[\w-]+$/)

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
})
