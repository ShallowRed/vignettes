import type { SandboxFileProblem, useSandboxArchive } from './useSandboxArchive'
import { MAX_DECK_LENGTH } from '@vignettes/core/deck'
import { archiveRefusal } from '@vignettes/editor/archive-refusal'
import { shortName } from '../utils/short-name'
import { deckFileFormat } from './useSandboxArchive'

type Archive = ReturnType<typeof useSandboxArchive>

// The images a notice names; it counts the others.
const NAMED = 2

/**
 * What the page says of a file of the deck: why one was not opened, and the
 * images that a download or an opening left out. A notice stays until the person
 * closes it, or until the next gesture on a file.
 */
export function useSandboxFileNotices() {
  const { t, locale } = useI18n()
  const toast = useToast()
  let shown: (string | number)[] = []
  function add(color: 'error' | 'warning', title: string, description: string) {
    shown.push(toast.add({ title, description, color, icon: 'i-lucide-triangle-alert', duration: 0, ui: { title: 'wrap-anywhere', description: 'wrap-anywhere' } }).id)
  }

  const length = MAX_DECK_LENGTH.toLocaleString(locale.value)
  function list(names: readonly string[]) {
    const images = names.slice(0, NAMED).map(name => shortName(name)).join(', ')
    const others = names.length - NAMED
    return others > 0 ? t('site.sandbox.file.others', { images, count: others }, others) : images
  }

  return {
    /** Takes away the notices of an earlier gesture. */
    clear() {
      shown.forEach(id => toast.remove(id))
      shown = []
    },
    downloaded({ name, left, unlinked, tooLong }: Awaited<ReturnType<Archive['download']>>) {
      if (left.length)
        add('warning', t('site.sandbox.file.imagesLeft', { name, count: left.length }, left.length), t('site.sandbox.file.imagesLeftHelp', { images: list(left) }, left.length))
      if (unlinked)
        add('warning', t('site.sandbox.file.unlinked', { name }), t('site.sandbox.file.unlinkedHelp'))
      if (tooLong)
        add('warning', t('site.sandbox.file.tooLong', { name }), t('site.sandbox.file.tooLongHelp', { length }))
    },
    notDownloaded() {
      add('error', t('site.sandbox.file.notDownloaded'), t('site.sandbox.file.notDownloadedHelp'))
    },
    opened(file: string, missing: readonly string[]) {
      const help = deckFileFormat(file) === 'zip' ? 'missingInArchive' : 'missingInMarkdown'
      if (missing.length)
        add('warning', t('site.sandbox.file.imagesMissing', { name: shortName(file), count: missing.length }, missing.length), t(`site.sandbox.file.${help}`, { images: list(missing) }, missing.length))
    },
    /** `file` is the name of the file that was not opened, none for the example. */
    refused(problem: SandboxFileProblem, file?: string) {
      const reason = isSandboxProblem(problem)
        ? t(`site.sandbox.file.problems.${problem.problem}`, { length })
        : archiveRefusal('name' in problem ? { ...problem, name: shortName(problem.name) } : problem, t)
      const title = file === undefined ? t('site.sandbox.file.notRestarted') : t('site.sandbox.file.notOpened', { name: shortName(file) })
      // The tab that lost the writing shows the deck of the other one.
      add('error', title, problem.problem === 'reader' ? reason : `${reason} ${t('site.sandbox.file.kept')}`)
    },
  }
}
