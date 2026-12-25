import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { clearSnippet, hasPrevSnippetField, nextSnippetField, prevSnippetField, snippet, snippetKeymap } from '@codemirror/autocomplete'

/**
 * The templates the editor writes, a slide, a component or a key of the
 * frontmatter: Tab goes from one of their texts, written `${…}`, to the next.
 */

/** Reads a template. One of several texts ends with an empty stop, where Tab leaves it: Tab would indent its last line. */
export function templateSnippet(template: string): ReturnType<typeof snippet> {
  return snippet(template.split('${').length > 2 ? `${template}\${}` : template)
}

/**
 * Goes to the next text of a template, then to its end. The last stop spans
 * what was typed right before it: the caret goes after it, with nothing selected.
 */
export function nextTemplateStop(view: EditorView): boolean {
  if (!nextSnippetField(view))
    return false
  if (!hasPrevSnippetField(view.state))
    view.dispatch({ selection: { anchor: view.state.selection.main.to } })
  return true
}

/** The keys of a template until its end: Escape leaves it before. */
export const templateKeymap: Extension = snippetKeymap.of([
  { key: 'Tab', run: nextTemplateStop, shift: prevSnippetField },
  { key: 'Escape', run: clearSnippet },
])
