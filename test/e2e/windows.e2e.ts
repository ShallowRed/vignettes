import type { Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { createFolder } from './fixtures/folders.ts'
import { gotoHydrated } from './fixtures/hydration.ts'
import { signInAsOwner } from './fixtures/servers.ts'

// The windows of the catalog: the focus they give back, and what a request
// that ends late leaves on the screen.

/** Holds the answers of the requests on `path` until the function it returns is called. */
async function hold(page: Page, path: RegExp, answer?: { status: number, json: object }): Promise<() => void> {
  let release = () => {}
  const held = new Promise<void>(resolve => release = resolve)
  await page.route(url => path.test(url.pathname), async (route) => {
    await held
    await (answer ? route.fulfill(answer) : route.continue())
  })
  return release
}

/** Opens a window from a menu with the keyboard, closes it with Escape, and expects the focus on the button of the menu. */
async function expectFocusBack(page: Page, menu: string, entry: string, window: string) {
  const actions = page.getByRole('button', { name: menu, exact: true })
  await actions.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: entry }).focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: window })
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(dialog.and(page.locator(':focus')).or(dialog.locator(':focus'))).toHaveCount(1)
  // The menu gives the focus back itself to a window that closes while it opens.
  await dialog.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(actions).toBeFocused()
}

test('a window opened from a menu, closed with Escape, gives the focus back to the button of the menu', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const folder = { slug: `e2e-focus-${mark}`, title: `Focus ${mark}` }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, folder)

  await gotoHydrated(page, `/projects/${folder.slug}`)
  const menu = `Actions for the folder “${folder.title}”`
  await expectFocusBack(page, menu, 'Edit…', 'Edit the folder')
  await expectFocusBack(page, menu, 'Move to trash…', 'Move the folder to the trash?')

  // A window that a button opens.
  const create = page.getByRole('button', { name: 'New subfolder' })
  await create.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'New subfolder' })
  await expect(dialog.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(create).toBeFocused()

  // The windows of a deck, on the page and through `useOverlay`.
  await gotoHydrated(page, '/projects/divers')
  await expectFocusBack(page, 'Actions for “Images”', 'Settings…', 'Settings')
  await expectFocusBack(page, 'Actions for “Gel”', 'Archive…', 'Archive the presentation?')
})

test('a folder the server refuses late says so apart from the window of another folder', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const parent = { slug: `e2e-late-${mark}`, title: `Late ${mark}` }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, parent)
  for (const name of ['first', 'second', 'taken'])
    await createFolder(page, { slug: name, title: `${name} ${mark}`, parent: parent.slug })

  await gotoHydrated(page, `/projects/${parent.slug}`)
  const edit = page.getByRole('dialog', { name: 'Edit the folder' })
  const openEdit = async (name: string) => {
    await page.getByRole('button', { name: `Actions for the folder “${name} ${mark}”` }).click()
    await page.getByRole('menuitem', { name: 'Edit…' }).click()
    await expect(edit.getByPlaceholder('my-folder')).toHaveValue(name)
  }
  const release = await hold(page, /^\/api\/admin\/projects\//)
  await openEdit('first')
  await edit.getByPlaceholder('my-folder').fill('taken')
  await edit.getByRole('button', { name: 'Save' }).click()
  await page.keyboard.press('Escape')
  await expect(edit).toHaveCount(0)
  await openEdit('second')
  release()

  const message = page.getByRole('region', { name: /notifications/i, includeHidden: true })
  await expect(message.getByText(`The address “${parent.slug}/taken” is already taken.`, { exact: true })).toBeVisible()
  await expect(message.getByText(`first ${mark}`, { exact: true })).toBeVisible()
  await expect(edit).toBeVisible()
  await expect(edit.getByRole('alert')).toHaveCount(0)
})

test('a presentation that goes to the trash late leaves open the window of another one, and the message names it', async ({ page }) => {
  await signInAsOwner(page)
  await gotoHydrated(page, '/projects/divers')
  const release = await hold(page, /^\/api\/presentations\/cadres$/, { status: 200, json: { ok: true } })
  const trash = page.getByRole('dialog')
  await page.getByRole('button', { name: 'Actions for “Cadres”', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Move to trash…' }).click()
  await trash.getByRole('button', { name: 'Move to trash' }).click()
  await page.keyboard.press('Escape')
  await expect(trash).toHaveCount(0)
  await page.getByRole('button', { name: 'Actions for “Images”', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Move to trash…' }).click()
  await expect(trash).toContainText('Images')
  release()

  const message = page.getByRole('region', { name: /notifications/i, includeHidden: true })
  await expect(message.getByText('Presentation moved to the trash', { exact: true })).toBeVisible()
  await expect(message.getByText('Cadres', { exact: true })).toBeVisible()
  await trash.getByRole('button', { name: 'Cancel' }).click()
  await expect(trash).toHaveCount(0)
})

test('the settings of a presentation saved late leave open the settings of another one, and the message names it', async ({ page }) => {
  await signInAsOwner(page)
  await gotoHydrated(page, '/projects/divers')
  const release = await hold(page, /^\/api\/admin\/decks\/cadres$/, { status: 200, json: { ok: true } })
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await page.getByRole('button', { name: 'Actions for “Cadres”', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Settings…' }).click()
  await settings.getByRole('radio', { name: /^Private/ }).click()
  await settings.getByRole('button', { name: 'Save' }).click()
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  await page.getByRole('button', { name: 'Actions for “Images”', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Settings…' }).click()
  await expect(settings).toContainText('Images')
  release()

  const message = page.getByRole('region', { name: /notifications/i, includeHidden: true })
  await expect(message.getByText('Settings saved', { exact: true })).toBeVisible()
  await expect(message.getByText('Cadres', { exact: true })).toBeVisible()
  await settings.getByRole('button', { name: 'Cancel' }).click()
  await expect(settings).toHaveCount(0)
})

test('a window opened again on the item it is saving closes with the answer, since it holds the earlier values', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const parent = { slug: `e2e-again-${mark}`, title: `Again ${mark}` }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, parent)
  await createFolder(page, { slug: 'before', title: `Before ${mark}`, parent: parent.slug })
  await gotoHydrated(page, `/projects/${parent.slug}`)
  const release = await hold(page, /^\/api\/admin\/projects\//)
  const edit = page.getByRole('dialog', { name: 'Edit the folder' })
  const name = edit.getByRole('textbox', { name: 'Name' })
  const openEdit = async () => {
    await page.getByRole('button', { name: `Actions for the folder “Before ${mark}”` }).click()
    await page.getByRole('menuitem', { name: 'Edit…' }).click()
    await expect(name).toHaveValue(`Before ${mark}`)
  }
  await openEdit()
  await name.fill(`After ${mark}`)
  await edit.getByRole('button', { name: 'Save' }).click()
  await page.keyboard.press('Escape')
  await expect(edit).toHaveCount(0)
  await openEdit()
  release()
  await expect(edit).toHaveCount(0)
  await expect(page.getByRole('button', { name: `Actions for the folder “After ${mark}”` })).toBeVisible()

  await gotoHydrated(page, '/projects/divers')
  const releaseSettings = await hold(page, /^\/api\/admin\/decks\/cadres$/, { status: 200, json: { ok: true } })
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const openSettings = async () => {
    await page.getByRole('button', { name: 'Actions for “Cadres”', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Settings…' }).click()
    await expect(settings).toBeVisible()
  }
  await openSettings()
  await settings.getByRole('radio', { name: /^Private/ }).click()
  await settings.getByRole('button', { name: 'Save' }).click()
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  await openSettings()
  releaseSettings()
  await expect(settings).toHaveCount(0)
})

test('a presentation whose answer comes after its page was left opens nothing, and a refusal shows in a message', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  const create = page.getByRole('dialog', { name: 'New presentation' })
  const message = page.getByRole('region', { name: /notifications/i, includeHidden: true })
  const createAndLeave = async (title: string) => {
    await page.getByRole('link', { name: 'No folder', exact: true }).press('Enter')
    await page.waitForURL('**/projects/divers')
    await page.getByRole('button', { name: 'New presentation' }).first().click()
    await create.getByRole('textbox', { name: 'Title' }).fill(title)
    await create.getByRole('button', { name: 'Create' }).click()
    await page.goBack()
    await page.waitForURL(url => url.pathname === '/')
    await expect(create).toHaveCount(0)
  }
  const refuse = await hold(page, /^\/api\/presentations$/, { status: 503, json: {} })
  await createAndLeave(`Refused ${mark}`)
  refuse()
  await expect(message.getByText(`Refused ${mark}`, { exact: true })).toBeVisible()

  await page.unrouteAll()
  const release = await hold(page, /^\/api\/presentations$/)
  await createAndLeave(`Created ${mark}`)
  release()
  await expect(message.getByText(`Created ${mark}`, { exact: true })).toBeVisible()
  await expect(message.getByText(`Created ${mark}`, { exact: true })).toHaveCount(0, { timeout: 10_000 })
  expect(new URL(page.url()).pathname).toBe('/')
})

test('a grant added late leaves the choice made for another presentation, and a refusal names its presentation', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  await signInAsOwner(page)
  await gotoHydrated(page, '/projects/divers')
  for (const name of ['first', 'second']) {
    const invited = await page.evaluate(body => fetch('/api/admin/users/invite', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).then(response => response.ok), { provider: 'google', handle: `${name}-${mark}@example.com` })
    expect(invited).toBe(true)
  }
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const account = settings.getByRole('combobox', { name: 'Add a grant' })
  const choose = async (deck: string, name: string) => {
    await page.getByRole('button', { name: `Actions for “${deck}”`, exact: true }).click()
    await page.getByRole('menuitem', { name: 'Settings…' }).click()
    await expect(account).toHaveText('Choose an account')
    await account.click()
    await page.getByRole('option', { name: new RegExp(`^${name}-${mark}@`) }).click()
  }
  const release = await hold(page, /^\/api\/admin\/decks\/cadres\/permissions\/\d+$/, { status: 200, json: { ok: true } })
  await choose('Cadres', 'first')
  await settings.getByRole('button', { name: 'Add the grant' }).click()
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  await choose('Images', 'second')
  release()
  await expect(settings.getByRole('button', { name: 'Add the grant' })).toBeEnabled()
  await expect(account).toContainText(`second-${mark}@`)

  await page.route(url => /^\/api\/admin\/decks\/images\/permissions\/\d+$/.test(url.pathname), route => route.fulfill({ status: 503, json: {} }))
  await settings.getByRole('button', { name: 'Add the grant' }).click()
  const message = page.getByRole('region', { name: /notifications/i, includeHidden: true })
  await expect(message.getByText('Images', { exact: true })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  const reread = page.waitForRequest(request => new URL(request.url()).pathname === '/api/admin/decks/cadres/permissions')
  await choose('Cadres', 'first')
  await reread
})

test('an account added late keeps the role chosen for it, and leaves open the window of the next one', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  await signInAsOwner(page)
  await gotoHydrated(page, '/users')
  const release = await hold(page, /^\/api\/admin\/users\/invite$/)
  const invite = page.getByRole('dialog', { name: 'Add an account' })
  const openInvite = async (email: string) => {
    await page.getByRole('button', { name: 'Add an account' }).click()
    await invite.locator('input[type="email"]').fill(email)
  }
  await openInvite(`first-${mark}@example.com`)
  await invite.getByRole('combobox', { name: 'Global role' }).click()
  await page.getByRole('option', { name: 'Editor' }).click()
  await invite.getByRole('button', { name: 'Add the account' }).click()
  await page.keyboard.press('Escape')
  await expect(invite).toHaveCount(0)
  await openInvite(`second-${mark}@example.com`)
  release()

  const message = page.getByRole('region', { name: /notifications/i, includeHidden: true })
  await expect(message.getByText('Account added', { exact: true })).toBeVisible()
  await expect(invite.locator('input[type="email"]')).toHaveValue(`second-${mark}@example.com`)
  await invite.getByRole('button', { name: 'Cancel' }).click()
  await expect(invite).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: `first-${mark}@example.com` })).toHaveText('Editor')
})

test('the window of a permanent deletion closes when the list of the trash does not come back', async ({ page }) => {
  const mark = randomBytes(3).toString('hex')
  const folder = { slug: `e2e-purge-${mark}`, title: `Purge ${mark}` }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  await createFolder(page, folder)
  expect(await page.evaluate(slug => fetch(`/api/admin/projects/${slug}`, { method: 'DELETE' }).then(response => response.ok), folder.slug)).toBe(true)

  await gotoHydrated(page, '/trash')
  await page.getByRole('button', { name: `Delete “${folder.title}” permanently` }).click()
  await page.route(url => url.pathname === '/api/admin/trash', route => route.request().method() === 'GET' ? route.fulfill({ status: 503, json: {} }) : route.continue())
  const purge = page.getByRole('dialog', { name: 'Delete permanently?' })
  await purge.getByRole('button', { name: /^Delete/ }).click()
  await expect(page.getByText('Deleted permanently', { exact: true })).toBeVisible()
  await expect(purge).toHaveCount(0)
})
