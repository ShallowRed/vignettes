import { expect, test } from '@playwright/test'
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
