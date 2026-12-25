import { expect, test } from '@playwright/test'
import { CLI_ACCOUNTS } from './fixtures/cli-cases.ts'
import { gotoHydrated } from './fixtures/hydration.ts'
import { SERVERS, signInAsOwner } from './fixtures/servers.ts'

test('a new token is copied whole, and selected when the browser refuses the copy', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await signInAsOwner(page)
  await gotoHydrated(page, `http://${SERVERS.first.host}/tokens`)
  await page.getByRole('button', { name: 'Create a token' }).first().click()
  await page.getByLabel('Name').fill('Publication')
  await page.getByRole('button', { name: 'Create the token' }).click()
  const field = page.getByLabel('Token', { exact: true })
  const token = await field.inputValue()
  await page.getByRole('button', { name: 'Copy the token' }).click()
  await expect(page.getByText('Token copied', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(token)

  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('refused'))
  })
  await page.getByRole('button', { name: 'Copy the token' }).click()
  await expect(page.getByLabel(/^Notifications/).getByText('The browser refused to copy.')).toBeVisible()
  expect(await field.evaluate((input: HTMLInputElement) => input.value.slice(input.selectionStart!, input.selectionEnd!))).toBe(token)
})

test('the window of a new token and its page stay until the token is read', async ({ page }) => {
  await signInAsOwner(page)
  await gotoHydrated(page, `http://${SERVERS.first.host}/`)
  await page.getByRole('button', { name: CLI_ACCOUNTS.owner.login }).click()
  await page.getByRole('menuitem', { name: 'Access tokens' }).click()
  let answer = () => {}
  const held = new Promise<void>(resolve => answer = resolve)
  await page.route(url => url.pathname === '/api/tokens', async (route) => {
    if (route.request().method() === 'POST')
      await held
    await route.continue()
  })
  await page.getByRole('button', { name: 'Create a token' }).first().click()
  const window = page.getByRole('dialog', { name: 'Create a token' })
  await window.getByLabel('Name').fill('Held')
  await window.getByRole('button', { name: 'Create the token' }).click()
  await expect(window.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await page.keyboard.press('Escape')
  // A window that closes stays on the screen until its animation ends.
  await window.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
  await expect(window).toBeVisible()
  await page.evaluate(() => history.back())
  answer()
  const created = page.getByRole('dialog', { name: 'Token created' })
  await expect(created.getByLabel('Token', { exact: true })).not.toHaveValue('')
  await page.evaluate(() => history.back())
  await expect(page).toHaveURL(/\/tokens$/)
  await expect(created).toBeVisible()

  const asked = page.waitForEvent('dialog')
  await page.close({ runBeforeUnload: true })
  const question = await asked
  expect(question.type()).toBe('beforeunload')
  await question.dismiss()
  await created.getByRole('button', { name: 'Done' }).click()
  await page.evaluate(() => history.back())
  await expect(page).toHaveURL(`http://${SERVERS.first.host}/`)
})

test('the owner of an instance without space addresses may revoke the tokens of an account', async ({ page }) => {
  await signInAsOwner(page)
  await gotoHydrated(page, `http://${SERVERS.first.host}/users`)
  await expect(page.getByRole('button', { name: `Revoke the tokens of ${CLI_ACCOUNTS.collaborator.login}` })).toBeEnabled()
})
