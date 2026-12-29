import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterAll, describe, expect, it } from 'vitest'
import { migrateSqlite, openSqlite, sqliteStoresInSpace } from '../../layers/studio/server/db/sqlite/index'
import { canList } from '../../layers/studio/shared/access/decide'
import { markdownToYDocUpdate, yDocUpdateToMarkdown } from '../../layers/studio/shared/collab/ydoc'

const dir = mkdtempSync(join(tmpdir(), 'content-import-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('content import (scripts/content-import.ts)', () => {
  it('leaves out a stub whose frontmatter is not YAML and says so in the plan', () => {
    const content = join(dir, 'presentations')
    const db = join(dir, 'slides.db')
    migrateSqlite(openSqlite(db))
    mkdirSync(content)
    writeFileSync(join(content, 'bilan.md'), '---\ntitle: Bilan\n---\n\n# Bilan\n')
    writeFileSync(join(content, 'casse.md'), '---\ntitle: [Casse\n---\n\n# Casse\n')

    const plan = execFileSync(process.execPath, ['scripts/content-import.ts', `--content=${content}`, `--db=${db}`], { encoding: 'utf8' })

    expect(plan).toMatch(/decks à créer \(1\)\n {2}· bilan\n/)
    expect(plan).toContain('casse : frontmatter illisible, stub ignoré')
  })

  it('leaves out a registry entry whose bundle is not a slug and says so in the plan', () => {
    const content = join(dir, 'registry')
    const db = join(dir, 'registry.db')
    migrateSqlite(openSqlite(db))
    mkdirSync(content)
    writeFileSync(join(content, 'talk.md'), '---\ntitle: Talk\n---\n\n# Talk\n')
    writeFileSync(join(content, 'registry.yml'), 'talk:\n  lifecycle: frozen\n  frozenBundle: ..\n')

    const plan = execFileSync(process.execPath, ['scripts/content-import.ts', `--content=${content}`, `--db=${db}`], { encoding: 'utf8' })

    expect(plan).toMatch(/alias canoniques \(0\)\n/)
    expect(plan).toContain('entrée de registre "talk" ignorée')
  })

  it('brings along the draft of a managed deck it republishes and of a row that predates the managed flag', async () => {
    const content = join(dir, 'follow')
    const db = join(dir, 'follow.db')
    const sqlite = openSqlite(db)
    migrateSqlite(sqlite)
    const stores = sqliteStoresInSpace(sqlite, 1)
    mkdirSync(content)
    const v1 = (title: string) => `---\ntitle: ${title}\n---\n\n# v1\n`
    const v2 = (title: string) => `---\ntitle: ${title}\n---\n\n# v2\n`
    writeFileSync(join(content, 'gere.md'), v1('Géré'))
    execFileSync(process.execPath, ['scripts/content-import.ts', `--content=${content}`, `--db=${db}`, '--apply'], { encoding: 'utf8' })
    await stores.drafts.create('gere', markdownToYDocUpdate(v1('Géré')))
    // A deck the studio created, with a published version and no managed flag.
    await stores.drafts.create('ancien', markdownToYDocUpdate(v1('Ancien')))
    await stores.archive.apply([{ kind: 'version', slug: 'ancien', raw: v1('Ancien') }], { by: 'unknown', at: new Date() })
    writeFileSync(join(content, 'gere.md'), v2('Géré'))
    writeFileSync(join(content, 'ancien.md'), v2('Ancien'))

    const output = execFileSync(process.execPath, ['scripts/content-import.ts', `--content=${content}`, `--db=${db}`, '--apply', '--republish=gere'], { encoding: 'utf8' })

    expect(output).toContain('brouillons mis à jour : gere, ancien')
    expect(yDocUpdateToMarkdown((await stores.drafts.load('gere'))!)).toBe(v2('Géré'))
    expect(yDocUpdateToMarkdown((await stores.drafts.load('ancien'))!)).toBe(v2('Ancien'))
  })

  it('imports a public deck whose frontmatter carries unlisted, and the public catalog lists it', async () => {
    const content = join(dir, 'unlisted')
    const db = join(dir, 'unlisted.db')
    const sqlite = openSqlite(db)
    migrateSqlite(sqlite)
    mkdirSync(content)
    writeFileSync(join(content, 'cache.md'), '---\ntitle: Cache\nstatus: public\nunlisted: true\n---\n\n# Cache\n')

    execFileSync(process.execPath, ['scripts/content-import.ts', `--content=${content}`, `--db=${db}`, '--apply'], { encoding: 'utf8' })

    const deck = await sqliteStoresInSpace(sqlite, 1).deckMeta.get('cache')
    expect(deck).toMatchObject({ status: 'public', lifecycle: 'live', managed: true })
    expect(canList({ status: deck!.status, lifecycle: deck!.lifecycle, role: 'anonymous' })).toBe(true)
  })

  it('creates a subfolder whose parent the archive or the database holds', async () => {
    const content = join(dir, 'subfolders')
    const db = join(dir, 'subfolders.db')
    const sqlite = openSqlite(db)
    migrateSqlite(sqlite)
    const stores = sqliteStoresInSpace(sqlite, 1)
    await stores.projects.create({ title: 'Base', slug: 'base' })
    mkdirSync(content)
    writeFileSync(join(content, 'projects.yml'), 'a:\n  title: A\na/b:\n  title: B\nbase/c:\n  title: C\n')
    writeFileSync(join(content, 'bilan.md'), '---\ntitle: Bilan\nproject: a/b\n---\n\n# Bilan\n')

    execFileSync(process.execPath, ['scripts/content-import.ts', `--content=${content}`, `--db=${db}`, '--apply'], { encoding: 'utf8' })

    expect((await stores.archive.projects()).map(p => p.slug).sort()).toEqual(['a', 'a/b', 'base', 'base/c'])
    expect((await stores.archive.decks()).find(d => d.slug === 'bilan')?.project).toBe('a/b')
  })

  describe('with a folder and its subfolder in the trash', () => {
    async function trashedFolders(name: string) {
      const content = join(dir, name)
      const db = join(dir, `${name}.db`)
      const sqlite = openSqlite(db)
      migrateSqlite(sqlite)
      const { projects, archive } = sqliteStoresInSpace(sqlite, 1)
      await projects.create({ title: 'Base', slug: 'base' })
      await projects.create({ title: 'Old', slug: 'old', parent: 'base' })
      await projects.softDelete('base')
      mkdirSync(content)
      const run = (yml: string) => {
        writeFileSync(join(content, 'projects.yml'), yml)
        return execFileSync(process.execPath, ['scripts/content-import.ts', `--content=${content}`, `--db=${db}`, '--apply'], { encoding: 'utf8', stdio: 'pipe' })
      }
      return { sqlite, archive, content, run }
    }

    it.each([
      ['alone', 'base/new:\n  title: New\n'],
      ['with its parent', 'base:\n  title: Base\nbase/new:\n  title: New\n'],
    ])('refuses the whole archive with a new subfolder, %s', async (name, yml) => {
      const { archive, run } = await trashedFolders(`trashed ${name}`)

      expect(() => run(yml)).toThrow('son dossier parent "base" est à la corbeille')
      expect((await archive.projects()).map(p => p.slug).sort()).toEqual(['base', 'base/old'])
    })

    it.each([
      ['there', 'base/old', 'base/old'],
      ['in a subfolder that nothing defines', 'base/unknown', 'base'],
    ])('refuses the whole archive with a new deck filed %s', async (name, project, trashed) => {
      const { archive, content, run } = await trashedFolders(`trashed deck ${name}`)
      writeFileSync(join(content, 'talk.md'), `---\ntitle: Talk\nproject: ${project}\n---\n\n# Talk\n`)

      expect(() => run('base:\n  title: Base\n')).toThrow(`deck "talk" : son dossier "${trashed}" est à la corbeille`)
      expect(await archive.decks()).toEqual([])
    })

    it('updates a deck that is filed there already, and files another in a live folder named by a number', async () => {
      const { sqlite, archive, content, run } = await trashedFolders('trashed filed')
      await sqliteStoresInSpace(sqlite, 1).drafts.create('talk', markdownToYDocUpdate('# Talk'))
      sqlite.$client.exec(`update decks set project = 'base'`)
      writeFileSync(join(content, 'talk.md'), '---\ntitle: Talk\nproject: base\n---\n\n# Talk\n')
      writeFileSync(join(content, 'year.md'), '---\ntitle: Year\nproject: 2024\n---\n\n# Year\n')

      run('"2024":\n  title: "2024"\n')

      expect((await archive.decks()).map(d => [d.slug, d.title, d.project])).toEqual([['talk', 'Talk', 'base'], ['year', 'Year', '2024']])
    })

    it('updates both and leaves them there', async () => {
      const { archive, run } = await trashedFolders('trashed update')

      run('base:\n  title: Base\nbase/old:\n  title: Older\n')

      expect(await archive.projects()).toMatchObject([{ slug: 'base', trashed: true }, { slug: 'base/old', title: 'Older', trashed: true }])
    })
  })

  it.each([
    ['orphan', 'x/y:\n  title: Y\n', 'son dossier parent "x"'],
    ['prototype', 'toString/x:\n  title: X\n', 'son dossier parent "toString"'],
    ['deep', 'a/b/c:\n  title: C\na:\n  title: A\na/b:\n  title: B\n', 'dossier "a/b/c" : chemin refusé'],
  ])('refuses the whole archive with a folder %s', async (name, yml, message) => {
    const content = join(dir, name)
    const db = join(dir, `${name}.db`)
    const sqlite = openSqlite(db)
    migrateSqlite(sqlite)
    mkdirSync(content)
    writeFileSync(join(content, 'projects.yml'), `ok:\n  title: OK\n${yml}`)

    const run = () => execFileSync(process.execPath, ['scripts/content-import.ts', `--content=${content}`, `--db=${db}`, '--apply'], { encoding: 'utf8', stdio: 'pipe' })

    expect(run).toThrow(message)
    expect(await sqliteStoresInSpace(sqlite, 1).archive.projects()).toEqual([])
  })
})
