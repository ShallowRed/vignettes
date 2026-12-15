import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '../..')

// The editor and its hosts hand CodeMirror states and Reveal instances to one
// another: two copies of a package would not recognise each other's objects.
describe('the packages the editor shares with its hosts', () => {
  it.each(['@codemirror/state', 'reveal.js'])('resolve %s to one copy', (name) => {
    const copies = ['.', 'packages/editor', 'site'].map(dir => realpathSync(createRequire(join(root, dir, 'package.json')).resolve(name)))
    expect(copies).toEqual(copies.map(() => copies[0]))
  })
})
