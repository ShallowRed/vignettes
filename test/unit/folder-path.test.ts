import { folderSegments, joinFolderPath, parentOf, rootFolderOf } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { folderChoices, grantFolderOf, isFolderPath, isInSubtree, renamedSubfolderPath } from '../../layers/studio/shared/projects/folders'
import { project } from './helpers/fixtures'

describe('folderSegments', () => {
  it.each([
    ['a', ['a']],
    ['a/b', ['a', 'b']],
    ['a/b/c', ['a', 'b', 'c']],
    ['equipe_1/sous-dossier', ['equipe_1', 'sous-dossier']],
  ])('reads %j as its segments', (value, segments) => {
    expect(folderSegments(value)).toEqual(segments)
  })

  it.each(['', 'a/', '/a', 'a//b', '/', 'a/-b', 'a/b c', 'a/..', 'a/é'])('refuses %j', (value) => {
    expect(folderSegments(value)).toBeNull()
  })
})

describe('the parts of a folder path', () => {
  it('gives the first segment', () => {
    expect(rootFolderOf('a')).toBe('a')
    expect(rootFolderOf('a/b')).toBe('a')
  })

  it('gives the parent, null at the top level', () => {
    expect(parentOf('a')).toBeNull()
    expect(parentOf('a/b')).toBe('a')
    expect(parentOf('a/b/c')).toBe('a/b')
  })

  it('joins a parent and a segment', () => {
    expect(joinFolderPath('a', 'b')).toBe('a/b')
    expect(joinFolderPath(null, 'b')).toBe('b')
    expect(joinFolderPath(undefined, 'b')).toBe('b')
  })
})

describe('isFolderPath', () => {
  it.each(['a', 'a/b', 'equipe_1/sous-dossier'])('accepts %j', (value) => {
    expect(isFolderPath(value)).toBe(true)
  })

  it.each(['', 'a/', '/a', 'a//b', 'a/b/c', 'a/é'])('refuses %j', (value) => {
    expect(isFolderPath(value)).toBe(false)
  })
})

describe('isInSubtree', () => {
  it.each([
    ['a', 'a', true],
    ['a/b', 'a', true],
    ['a/b', 'a/b', true],
    ['a/c', 'a/b', false],
    ['ab/c', 'a', false],
    ['a', 'a/b', false],
    ['a_b/c', 'a', false],
  ])('%j in the subtree of %j: %s', (path, folder, expected) => {
    expect(isInSubtree(path, folder)).toBe(expected)
  })
})

describe('renamedSubfolderPath', () => {
  it('keeps the last segment of the subfolder under the new path of its folder', () => {
    expect(renamedSubfolderPath('a/b', 'c')).toBe('c/b')
  })
})

describe('grantFolderOf', () => {
  const live = new Set(['a', 'a/b'])
  it.each([
    [null, null],
    ['a', 'a'],
    ['a/b', 'a'],
    ['a/trashed', null],
    ['a/b/c', null],
  ])('reads the grants of %j on %j', (project, folder) => {
    expect(grantFolderOf(project, path => live.has(path))).toBe(folder)
  })
})

describe('folderChoices', () => {
  it('places each subfolder under its parent, in the projects input order', () => {
    const choices = folderChoices([
      project('a', { title: 'A' }),
      project('b/y', { title: 'Y', parent: 'b' }),
      project('b', { title: 'B' }),
      project('a/x', { title: 'X', parent: 'a' }),
      project('b/z', { title: 'Z', parent: 'b' }),
    ])
    expect(choices).toEqual([
      { value: 'a', label: 'A' },
      { value: 'a/x', label: 'A / X' },
      { value: 'b', label: 'B' },
      { value: 'b/y', label: 'B / Y' },
      { value: 'b/z', label: 'B / Z' },
    ])
  })

  it('lists last, by its path, a subfolder whose parent is absent', () => {
    const choices = folderChoices([
      project('gone/x', { title: 'X', parent: 'gone' }),
      project('a', { title: 'A' }),
    ])
    expect(choices).toEqual([
      { value: 'a', label: 'A' },
      { value: 'gone/x', label: 'gone/x' },
    ])
  })
})
