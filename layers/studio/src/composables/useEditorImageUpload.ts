import type { Ref } from 'vue'
import { useImageInput } from '@vignettes/editor/image-input'
import { mediaApi } from '../api'
import { imageUploadFailure } from '../utils/image-upload-failure'

/**
 * The images of the edit page: each file a person drops, pastes or picks in the
 * toolbar goes to the instance through `mediaApi`, which gives its address.
 * `writable` gates the paste and the drop: a read-only editor ignores them.
 * `isolateUndo` ends the group of the undo history of the shared draft.
 */
export function useEditorImageUpload(writable: Ref<boolean>, slug: string, isolateUndo: () => void) {
  const { track } = useStudioEvent()
  const { t, locale } = useI18n()

  return useImageInput({
    writable,
    keep: async file => (await mediaApi.upload($fetch, slug, file)).src,
    refused: (file, error) => imageUploadFailure(error, file, t, locale.value),
    // The editor closes when the person leaves the page.
    notInserted: (file, closed) => closed ? undefined : { title: t('editor.imageUpload.notInserted', { name: file.name }) },
    inserted: via => track('editor-inserted', { kind: 'image', source: 'file', via }),
    isolateUndo,
  })
}
