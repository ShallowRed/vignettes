import type { MediaRefusal } from '@vignettes/core/media'
import type { Translate } from '@vignettes/editor/editor-reference'
import { weightLabel } from '#shared/spaces'
import { imageRefusal } from '@vignettes/editor/image-refusal'
import { refusalData, requestErrorMessage } from './request-error'

/**
 * The toast of an image the upload refused: the file in the title, the cause in
 * the description, worded in the interface language from the reason the server
 * gives, otherwise the server's own message, or the status of an answer without one.
 */
export function imageUploadFailure(error: unknown, file: File, t: Translate, locale: string): { title: string, description?: string } {
  const title = t('editor.imageUpload.failed', { name: file.name })
  const refusal = refusalData(error)
  const reason = refusal?.reason as MediaRefusal | undefined
  if (reason === 'storage')
    return { title, description: t('editor.imageUpload.storage') }
  if (reason === 'space-full')
    return { title, description: t('editor.imageUpload.spaceFull', { limit: weightLabel(Number(refusal?.limit), locale) }) }
  if (reason === 'space-storage-full')
    return { title, description: t('editor.imageUpload.spaceStorageFull') }
  if (reason)
    return { title, description: imageRefusal(reason, file, t, locale) }
  const status = (error as { statusCode?: number } | null)?.statusCode
  return { title, description: requestErrorMessage(error, status ? t('editor.imageUpload.unreadable', { status }) : '') || undefined }
}
