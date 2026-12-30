import type { FrameAsk, StudioAnswer } from '#shared/editor-frame/messages'
import { mediaApi } from '../api'
import { frameFilePath } from '../utils/editor-frame-files'
import { imageUploadFailure } from '../utils/image-upload-failure'

const REFUSED: StudioAnswer = { kind: 'refused', again: false }

/** Whether the same request may pass later: the server did not answer, or not for a reason of the request. */
function mayPassLater(error: unknown): boolean {
  const status = (error as { statusCode?: number } | null)?.statusCode
  return !status || status >= 500 || status === 429
}

/** What the edit page does for the frame of the editor with the session of the person. */
export function useFrameAnswers(slug: string) {
  const { t, locale } = useI18n()
  const { deckFileAddress } = useSpaceAddress()

  async function readFile(asked: string): Promise<StudioAnswer> {
    const path = frameFilePath(asked)
    if (!path)
      return REFUSED
    const response = await fetch(deckFileAddress(path)!, { redirect: 'error' })
    const blob = response.ok ? await response.blob() : undefined
    return blob?.type.startsWith('image/') ? { kind: 'file', blob } : { kind: 'refused', again: !response.ok && mayPassLater({ statusCode: response.status }) }
  }

  return async (ask: FrameAsk): Promise<StudioAnswer> => {
    try {
      switch (ask.kind) {
        case 'ticket':
          return { kind: 'ticket', ...await $fetch<{ ticket: string }>(`/api/presentations/${encodeURIComponent(slug)}/edit-ticket`, { method: 'POST' }) }
        case 'image':
          return { kind: 'image', src: (await mediaApi.upload($fetch, slug, ask.file)).src }
        case 'file':
          return await readFile(ask.path)
        // The list of the pictograms, read when the editor first offers them.
        case 'pictograms':
          return { kind: 'pictograms', names: await $fetch<string[]>('/api/pictograms') }
      }
    }
    catch (error) {
      return { kind: 'refused', again: mayPassLater(error), ...(ask.kind === 'image' && { notice: imageUploadFailure(error, ask.file, t, locale.value) }) }
    }
  }
}
