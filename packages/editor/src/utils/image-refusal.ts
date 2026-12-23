import type { ImageRefusal } from '@vignettes/core/media'
import type { Translate } from '../config/editor-reference'
import { IMAGE_FORMAT_NAMES, MAX_MEDIA_MEGABYTES } from '@vignettes/core/media'

/** The sentence a person reads for a file refused by its type, its weight or its content. */
export function imageRefusal(reason: ImageRefusal, file: File, t: Translate, locale: string): string {
  if (reason === 'type')
    return t('editor.imageUpload.type', { formats: IMAGE_FORMAT_NAMES.join(', ') })
  if (reason === 'content')
    return t('editor.imageUpload.content')
  const megabytes = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  return t('editor.imageUpload.size', { size: megabytes.format(file.size / 2 ** 20), limit: MAX_MEDIA_MEGABYTES })
}
