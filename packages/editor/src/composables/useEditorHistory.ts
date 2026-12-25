import type { TransactionSpec } from '@codemirror/state'
import type { Ref } from 'vue'
import { isolateHistory, undo as undoInEditor } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { ref } from 'vue'

/** The shared undo history of a collaborative draft, which the host page passes as the `undo` prop of `DeckEditor`. */
interface SharedHistory {
  /** Ends the group of the shared history, so that the next change is undone on its own. */
  isolateUndo: () => void
  /** Undoes the last change of this tab. */
  undo: () => void
  /** The changes this tab made to the draft. */
  localChanges: Readonly<Ref<number>>
}

interface EditorHistoryOptions {
  view: Readonly<Ref<EditorView | undefined>>
  /** Whether the draft is collaborative, which gives the shared history. */
  collab: Readonly<Ref<boolean>>
  shared: SharedHistory
}

/** Writes a change as one step that one undo takes back: `isolateUndo` ends the group of the shared history, when the host has one. */
export function writeStep(view: EditorView, spec: TransactionSpec, isolateUndo?: () => void): void {
  isolateUndo?.()
  view.dispatch({ ...spec, annotations: isolateHistory.of('full') })
  isolateUndo?.()
}

/**
 * The undo history of the editor in its mode: the shared history of the
 * draft in collaboration, the history of the editor in solo mode. A gesture
 * made outside the source writes its change with `write`, as one step that
 * one undo takes back; `changes` counts the changes of this tab, and
 * `extension` counts them in solo mode, where every change comes from this tab.
 */
export function useEditorHistory(options: EditorHistoryOptions) {
  const soloChanges = ref(0)
  const extension = EditorView.updateListener.of((update) => {
    if (update.docChanged)
      soloChanges.value++
  })

  const write = (view: EditorView, spec: TransactionSpec) => writeStep(view, spec, options.shared.isolateUndo)

  // A read-only editor undoes nothing, like its undo keys: the shared history
  // writes to the shared text, which the write gate lets through.
  function undo() {
    const view = options.view.value
    if (!view || view.state.readOnly)
      return
    if (options.collab.value)
      options.shared.undo()
    else
      undoInEditor(view)
  }

  return {
    write,
    undo,
    changes: () => options.collab.value ? options.shared.localChanges.value : soloChanges.value,
    extension,
  }
}

export type EditorHistory = ReturnType<typeof useEditorHistory>
