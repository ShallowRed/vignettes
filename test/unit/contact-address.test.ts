import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '../..')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'site'], { cwd: root, encoding: 'utf8' }).trim().split('\n')

it('the site writes its contact address in contact.ts alone', () => {
  const writing = files.filter(file => /\.(?:ts|vue|md|json|yml)$/.test(file)).filter(file => readFileSync(join(root, file), 'utf8').includes('contact@vignettes.io'))
  expect(writing).toEqual(['site/contact.ts'])
})

it.each(['fr', 'en'])('the privacy page gives the contact address of the site in %s', (locale) => {
  expect(readFileSync(join(root, `site/content/${locale}/docs/privacy.md`), 'utf8')).toContain('%contact%')
})
