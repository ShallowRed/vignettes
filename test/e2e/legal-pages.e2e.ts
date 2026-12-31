import { expect, test } from '@playwright/test'
import { deckOriginOf } from '../../layers/studio/shared/origins/space-address.ts'
import { CREATORS } from './fixtures/cli-cases.ts'
import { gotoHydrated } from './fixtures/hydration.ts'
import { SERVERS, signInAs, signInAsOwner, SPACES } from './fixtures/servers.ts'

// The third server has the address of its legal pages, and the first none.
const LEGAL = 'https://legal.test/en/docs'
const LEGAL_LINKS = 'a[href*="legal"], a[href*="/terms"], a[href*="/report"]'
const DECK = `${deckOriginOf(SPACES.first, SPACES.decks)}/slides/composants`

test('a visitor reports a deck with its address alone, in a tab that learns nothing of the deck', async ({ page }) => {
  await gotoHydrated(page, `${DECK}?source=secret#/1`)
  const report = page.getByRole('link', { name: 'Report', exact: true })
  await expect(report).toHaveAttribute('href', `${LEGAL}/report#${encodeURIComponent(DECK)}`)
  await expect(report).toHaveAttribute('target', '_blank')
  await expect(report).toHaveAttribute('rel', 'noopener noreferrer')
})

test('the print view and the frames of the speaker view offer no report', async ({ page }) => {
  for (const query of ['print-pdf', 'receiver']) {
    await gotoHydrated(page, `${DECK}?${query}`)
    await expect(page.locator('.reveal.ready')).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Report', exact: true })).toHaveCount(0)
  }
})

test('the login page, the menu of the header and the creation of a space link the legal pages of the instance', async ({ page }) => {
  await gotoHydrated(page, `${SPACES.studio}/login`)
  await expect(page.getByRole('link', { name: 'Terms of use' })).toHaveAttribute('href', `${LEGAL}/terms`)
  await expect(page.getByRole('link', { name: 'Legal notice' })).toHaveAttribute('href', `${LEGAL}/legal-notice`)

  await gotoHydrated(page, `${SPACES.studio}/confidentialite`)
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Legal notice' })).toHaveAttribute('href', `${LEGAL}/legal-notice`)

  await signInAs(page, CREATORS[0]!, SPACES.studio)
  await gotoHydrated(page, `${SPACES.studio}/spaces/new`)
  await expect(page.getByText('By creating a space, you accept the terms of use.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'terms of use' })).toHaveAttribute('href', `${LEGAL}/terms`)
})

test('an instance without legal pages links to none', async ({ page }) => {
  const origin = `http://${SERVERS.first.host}`
  for (const path of ['/login', '/confidentialite', '/slides/composants']) {
    await gotoHydrated(page, `${origin}${path}`)
    await expect(page.locator(LEGAL_LINKS)).toHaveCount(0)
  }
  await gotoHydrated(page, `${origin}/confidentialite`)
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Privacy' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Legal notice' })).toHaveCount(0)
})

test('a person who may edit a deck gets no command to report it', async ({ page }) => {
  await signInAsOwner(page, SPACES.studio)
  await gotoHydrated(page, `${SPACES.studio}/${SPACES.first}/slides/composants`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Report', exact: true })).toHaveCount(0)
})

test('the privacy page describes what its instance does, and nothing else', async ({ page }) => {
  const heading = (name: string) => page.getByRole('heading', { name, exact: true })
  await gotoHydrated(page, `${SPACES.studio}/confidentialite`)
  await expect(page.getByRole('main').getByRole('link', { name: 'legal notice' })).toHaveAttribute('href', `${LEGAL}/legal-notice`)
  await expect(page.getByText('for 38 days at most')).toBeVisible()
  await expect(page.getByText('since creating a space requires one')).toBeVisible()
  await expect(heading('Your rights')).toBeVisible()

  await gotoHydrated(page, `http://${SERVERS.first.host}/confidentialite`)
  await expect(heading('Your account')).toBeVisible()
  await expect(page.getByText('does not measure its traffic')).toBeVisible()
  for (const name of ['Controller', 'Deletion', 'Your rights'])
    await expect(heading(name)).toHaveCount(0)
  await expect(page.getByText(/creating a space|Audience measurement|erased/)).toHaveCount(0)
})
