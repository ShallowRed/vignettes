import { expect, test } from '@playwright/test'
import { gotoHydrated } from '../fixtures/hydration.ts'

const DECK = 'https://atelier.vignettes.page/slides/bilan?token=a&b=é'

for (const [locale, write, notice] of [['fr', 'Écrire un signalement', 'Mentions légales'], ['en', 'Write a report', 'Legal notice']] as const) {
  test(`the report page writes the address of the deck in the message, in ${locale}`, async ({ page }) => {
    await gotoHydrated(page, `/${locale}/docs/report#${encodeURIComponent(DECK)}`)
    await expect(page.getByText(DECK, { exact: true })).toBeVisible()
    const mail = new URL((await page.getByRole('link', { name: write }).getAttribute('href'))!)
    expect(mail.protocol).toBe('mailto:')
    expect([...mail.searchParams.keys()]).toEqual(['subject', 'body'])
    expect(mail.searchParams.get('body')).toContain(DECK)
  })

  test(`the footer leads to the legal notice, which names its operator, in ${locale}`, async ({ page }) => {
    await gotoHydrated(page, `/${locale}/docs/privacy`)
    await page.getByRole('contentinfo').getByRole('link', { name: notice }).click()
    await expect(page.getByRole('heading', { level: 1, name: notice })).toBeVisible()
    // The build of `main` names the real company, and a pull request an example.
    const operator = page.locator('main h2').first().locator('xpath=following-sibling::*[1]')
    await expect(operator).toHaveText(/^(?!Directeur|Publication director).+/)
    await expect(page.getByRole('main')).not.toContainText('%')
  })
}

for (const fragment of ['', '#javascript:alert(1)', '#suite', '#%E0%A4%A', '#https://example.org/%20Your%20account', '#https://example.org/%0A%0AMore']) {
  test(`the report page ignores the fragment “${fragment}”, which is no address of a deck`, async ({ page }) => {
    await gotoHydrated(page, `/fr/docs/report${fragment}`)
    const link = page.getByRole('link', { name: 'Écrire un signalement' })
    expect(new URL((await link.getAttribute('href'))!).searchParams.get('body')).toMatch(/^Adresse de la présentation\s: *\r\n/)
    await expect(page.getByText('Présentation :')).toHaveCount(0)
  })
}
