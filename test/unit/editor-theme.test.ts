import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { expect, it } from 'vitest'
import { editorTheme } from '../../packages/editor/src/utils/editor-theme'

it.each(['light', 'dark'] as const)('the tints painted over the selection, that of the line of the caret and that of inline code, let it show in the %s theme', (mode) => {
  const styles = EditorState.create({ extensions: editorTheme(mode) }).facet(EditorView.styleModule).map(module => module.getRules()).join('\n')
  // A highlighted text takes a class alone, without the theme before it.
  const tints = [...styles.matchAll(/^\S+(?: \.cm-activeLine)? \{background-color: #\w{6}(\w{2})?;/gm)]
  expect(tints).toHaveLength(2)
  for (const [, alpha] of tints)
    expect(Number.parseInt(alpha ?? 'ff', 16)).toBeLessThan(0x20)
})
