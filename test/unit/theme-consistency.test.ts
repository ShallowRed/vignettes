import { existsSync, readdirSync } from 'node:fs'
import { checkThemeConsistency } from '@vignettes/core/theme'
import { describe, expect, it } from 'vitest'

describe('checkThemeConsistency', () => {
  it('reports ok when tokens and css match exactly', () => {
    const report = checkThemeConsistency({
      tokens: ['dsfr', 'minimal', 'brand'],
      cssFiles: ['dsfr', 'minimal', 'brand'],
    })
    expect(report.ok).toBe(true)
    expect(report.warnings).toEqual([])
    expect(report.missingCss).toEqual([])
    expect(report.missingTokens).toEqual([])
  })

  it('flags a tokens theme whose compiled css is missing (the 404 case)', () => {
    const report = checkThemeConsistency({
      tokens: ['dsfr', 'minimal'],
      cssFiles: ['dsfr'],
    })
    expect(report.ok).toBe(false)
    expect(report.missingCss).toEqual(['minimal'])
    expect(report.warnings[0]).toContain('minimal')
    expect(report.warnings[0]).toContain('missing stylesheet')
  })

  it('flags a css theme with no tokens entry (renders but "unknown" per deck)', () => {
    const report = checkThemeConsistency({
      tokens: ['dsfr'],
      cssFiles: ['dsfr', 'dsfr-alt'],
    })
    expect(report.missingTokens).toEqual(['dsfr-alt'])
    expect(report.warnings.some(w => w.includes('dsfr-alt') && w.includes('no tokens entry'))).toBe(true)
  })

  it('flags a source dir with no compiled css, naming the command the host gave', () => {
    const report = checkThemeConsistency({
      tokens: ['dsfr'],
      cssFiles: ['dsfr'],
      sourceDirs: ['dsfr', 'newtheme'],
      buildCommand: 'pnpm build:themes',
    })
    expect(report.warnings.some(w => w.includes('newtheme') && w.includes('run pnpm build:themes'))).toBe(true)
  })

  it('names the theme build generically when the host gave no command', () => {
    const report = checkThemeConsistency({ tokens: ['dsfr'], cssFiles: [], sourceDirs: ['dsfr'] })
    expect(report.warnings.some(w => w.includes('run the theme build'))).toBe(true)
  })

  // public/themes is a build output: the drift check needs a prior `pnpm build:themes`.
  it.skipIf(!existsSync('public/themes'))('the repo has no drift between tokens, source dirs and compiled css', () => {
    const cssFiles = readdirSync('public/themes').filter(f => f.endsWith('.css')).map(f => f.replace(/\.css$/, ''))
    const sourceDirs = readdirSync('themes', { withFileTypes: true })
      .filter(d => d.isDirectory() && existsSync(`themes/${d.name}/theme.json`))
      .map(d => d.name)
    // Tenant themes compiled from the content directory also land in public/themes;
    // they are registered at runtime, so only the application's themes are compared.
    const report = checkThemeConsistency({ cssFiles: cssFiles.filter(name => sourceDirs.includes(name)), sourceDirs })
    expect(report.warnings).toEqual([])
  })
})
