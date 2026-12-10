import { folderSegments, joinFolderPath, parentOf, rootFolderOf } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { grantFolderOf, isFolderPath, isInSubtree } from '../../layers/studio/shared/projects/folders'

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

