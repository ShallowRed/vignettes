import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { kebab, ROOT, sources, withoutComments } from './helpers/sources'

// The studio extends the layer of the editor, so Nuxt auto-imports the
// composables and the utils of the studio in the files of the editor too: a
// call without an import passes the lint rules and the type check of the studio.
const STUDIO_AUTO_IMPORTS = autoImports('layers/studio/src')
// The studio and the site read the editor through its `exports`, and receive
// the same names of the editor without an import.
const EDITOR_AUTO_IMPORTS = autoImports('packages/editor/src')

function autoImports(src: string): string[] {
  return [...sources(`${src}/composables`, /\.ts$/), ...sources(`${src}/utils`, /\.ts$/)].flatMap(([, source]) => [
    ...[...source.matchAll(/^export (?:async )?(?:function|const|let|class)\s+(\w+)/gm)].map(match => match[1]!),
    ...[...source.matchAll(/^export \{([^}]+)\}/gm)].flatMap(match => match[1]!.split(',').map(name => name.trim().split(/\s+as\s+/).pop()!)),
  ])
}

// The components of the studio, under the names Nuxt registers them with, read
// from the declarations that `nuxt prepare` writes.
const STUDIO_COMPONENTS = [...readFileSync(join(ROOT, '.nuxt/components.d.ts'), 'utf8')
  .matchAll(/^export const (\w+): .*import\("\.\.\/layers\/studio\/src\/components\//gm)]
  .map(match => match[1]!)

/** Each of `names` that a file of `src` uses, apart from the ones `declared` finds in it. */
function namesIn(src: string, names: string[], declared: (source: string) => string[] = () => []): string[] {
  return sources(src, /\.(?:ts|vue)$/).flatMap(([file, source]) => {
    const code = withoutComments(source)
    const own = new Set(declared(code))
    return names
      .filter(name => !own.has(name) && new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(code))
      .map(name => `${file}: ${name}`)
  })
}

describe('the editor', () => {
  it('finds the names the studio auto-imports', () => {
    expect(STUDIO_AUTO_IMPORTS).toContain('useBrowserPreference')
    expect(STUDIO_COMPONENTS).toEqual(expect.arrayContaining(['ActionNotice', 'LazyActionNotice']))
  })

  it('names no composable or util of the studio', () => {
    expect(namesIn('packages/editor/src', STUDIO_AUTO_IMPORTS)).toEqual([])
  })

  it('gives its hosts the names they import from its entries, and no other', () => {
    expect(EDITOR_AUTO_IMPORTS).toContain('useFileDrop')
    const declared = (source: string) => [...source.matchAll(/^import (?:type )?\{([^}]+)\}|^\s*(?:const|function) (?:\{([^}]+)\}|(\w+))/gm)].flatMap(match => (match[1] ?? match[2] ?? match[3]!).split(/[,:]/).map(name => name.trim()))
    const named = ['layers/studio/src', 'site/app'].flatMap(src => namesIn(src, EDITOR_AUTO_IMPORTS, declared))
    expect(named).toEqual([])
  })

  it('names no component of the studio', () => {
    const named = sources('packages/editor/src', /\.(?:ts|vue)$/).flatMap(([file, source]) => {
      const code = withoutComments(source)
      return STUDIO_COMPONENTS
        .filter(name => new RegExp(`(?<![\\w$.-])(?:${name}(?![\\w$])|<${kebab(name)}(?![\\w-]))`).test(code))
        .map(name => `${file}: ${name}`)
    })
    expect(named).toEqual([])
  })
})
