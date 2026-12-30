import { describe, expect, it } from 'vitest'
import { frameFilePath } from '../../layers/studio/src/utils/editor-frame-files'

// The edit page reads these files with the session of the person, for a frame
// that draws the text of someone else.
describe('the files that the frame of the editor may ask for', () => {
  it.each(['/media/a1b2.png', '/media/a1b2.svg?v=2', '/images/cover.webp', '/images/2026/cover.webp', '/images/a%20b.png'])('reads %s', (path) => {
    expect(frameFilePath(path)).toBe(path)
  })

  it.each([
    '/api/users',
    '/media',
    '/media/',
    '/media/../api/users',
    '/media/%2e%2e/api/users',
    '/media/a/..%2f..%2fapi/users',
    '/media/..%5capi/users',
    '/media/..\\..\\api\\users',
    '/media\t/../../api/users',
    '//evil.example/media/a.png',
    '/\\evil.example/media/a.png',
    'https://evil.example/media/a.png',
    'blob:https://app.example/1',
    '',
  ])('refuses %j', (path) => {
    expect(frameFilePath(path)).toBeNull()
  })
})
