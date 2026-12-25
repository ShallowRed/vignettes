import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'

/**
 * The selectors of the page that end in `:has(…) *`. Such a rule makes the
 * browser style the whole page again at each element added to it, and Reveal
 * adds the background of each slide in turn.
 */
export async function wideHasSelectors(page: Page): Promise<string[]> {
  const selectors = await page.evaluate(() => {
    const read = (rules: CSSRuleList): string[] => [...rules].flatMap(rule => [
      ...(rule instanceof CSSStyleRule ? [rule.selectorText] : []),
      ...('cssRules' in rule ? read(rule.cssRules as CSSRuleList) : []),
    ])
    return [...document.styleSheets].flatMap(sheet => read(sheet.cssRules))
  })
  expect(selectors.length).toBeGreaterThan(500)
  return selectors.filter(selector => /:has\([^)]*\)+ \*/.test(selector))
}
