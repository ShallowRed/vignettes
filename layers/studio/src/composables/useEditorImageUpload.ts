import type { Ref } from 'vue'
import type { StudioPort } from './useStudioPort'
import { useImageInput } from '@vignettes/editor/image-input'
import { AskRefusal } from './useStudioPort'

/**
 * The images of the editor: each file a person drops, pastes or picks in the
 * toolbar goes to the edit page, which uploads it with the session of the person
 * and gives its address, or the notice of its refusal.
 * `writable` gates the paste and the drop: a read-only editor ignores them.
 * `isolateUndo` ends the group of the undo history of the shared draft.
 */
export function useEditorImageUpload(writable: Ref<boolean>, { ask, send }: StudioPort, isolateUndo: () => void) {
  const { t } = useI18n()

  return useImageInput({
    writable,
    keep: async file => (await ask({ kind: 'image', file })).src,
    refused: (file, error) => (error instanceof AskRefusal ? error.refusal.notice : undefined) ?? { title: t('editor.imageUpload.failed', { name: file.name }) },
    // The editor closes when the person leaves the page.
    notInserted: (file, closed) => closed ? undefined : { title: t('editor.imageUpload.notInserted', { name: file.name }) },
    inserted: via => send({ type: 'event', event: { name: 'editor-inserted', data: { kind: 'image', source: 'file', via } } }),
    isolateUndo,
  })
}
