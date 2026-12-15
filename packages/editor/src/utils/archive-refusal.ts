import type { ArchiveProblem } from '@vignettes/core/deck'
import type { Translate } from '../config/editor-reference'
import { MAX_ARCHIVE_IMAGES, MAX_ARCHIVE_MEGABYTES } from '@vignettes/core/deck'

/** Why a file cannot be read or written as the archive of a deck, whatever its host. */
export function archiveRefusal(problem: ArchiveProblem, t: Translate): string {
  return t(`editor.archive.${problem.problem}`, { name: 'name' in problem ? problem.name : '', megabytes: MAX_ARCHIVE_MEGABYTES, images: MAX_ARCHIVE_IMAGES })
}
