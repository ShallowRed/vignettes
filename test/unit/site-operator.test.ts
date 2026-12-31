import { describe, expect, it } from 'vitest'
import { readOperator } from '../../site/operator.ts'

describe('readOperator', () => {
  it('gives the company of each language, and an example to a build that publishes nothing', () => {
    expect(readOperator('{"fr": "Atelier SARL", "en": "Atelier SARL, France"}')).toEqual({ fr: 'Atelier SARL', en: 'Atelier SARL, France' })
    expect(readOperator(undefined).fr).toContain('Exemple')
    expect(readOperator('example')).toEqual(readOperator(undefined))
  })

  it.each(['', 'Atelier SARL', '{"fr": "Atelier SARL"}', '{"fr": "Atelier SARL", "en": " "}'])('stops the build on `%s`', (value) => {
    expect(() => readOperator(value)).toThrow(/SITE_OPERATOR/)
  })
})
