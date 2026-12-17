import type { CommentAnchorSlide, CommentFrameKind, ResolvedThreadPlacement } from './types'

export interface AnchoredThreadInput {
  versionId: number
  slideIndexH: number
  slideIndexV: number
  slideSlug: string | null
  frameIndex: number | null
  frameKind: CommentFrameKind | null
  frameSrc: string | null
  xRatio: number | null
  yRatio: number | null
}

function matchSlide(thread: AnchoredThreadInput, slides: readonly CommentAnchorSlide[]): CommentAnchorSlide | undefined {
  if (thread.slideSlug !== null)
    return slides.find(slide => slide.ownSlug === thread.slideSlug)
  const atPosition = slides.find(slide => slide.indexH === thread.slideIndexH && slide.indexV === thread.slideIndexV)
  return atPosition && atPosition.ownSlug === null ? atPosition : undefined
}

/**
 * Resolves where a stored comment thread attaches on the currently displayed
 * slides and whether its spatial pin stays visible after a republication.
 */
export function resolveThreadPlacement(
  thread: AnchoredThreadInput,
  currentSlides: readonly CommentAnchorSlide[],
  currentVersionId: number | null,
): ResolvedThreadPlacement {
  const staleVersion = currentVersionId !== null && thread.versionId !== currentVersionId
  const slide = matchSlide(thread, currentSlides)
  const hasPin = thread.xRatio !== null && thread.yRatio !== null

  if (!slide) {
    return {
      slideKey: null,
      orphaned: true,
      staleVersion,
      pinState: hasPin ? 'detached' : 'none',
      matchedFrameIndex: null,
    }
  }

  if (thread.frameIndex !== null) {
    const candidates = hasPin ? slide.frames.filter(frame => frame.kind === 'image') : slide.frames
    const exactAtIndex = candidates.find(frame => frame.index === thread.frameIndex && frame.src === thread.frameSrc)
    const matched = exactAtIndex ?? candidates.find(frame => frame.src === thread.frameSrc)

    if (!hasPin) {
      return {
        slideKey: slide.key,
        orphaned: false,
        staleVersion,
        pinState: 'none',
        matchedFrameIndex: matched ? matched.index : null,
      }
    }

    if (matched && matched.kind === 'image') {
      return {
        slideKey: slide.key,
        orphaned: false,
        staleVersion,
        pinState: 'exact',
        matchedFrameIndex: matched.index,
      }
    }

    return {
      slideKey: slide.key,
      orphaned: false,
      staleVersion,
      pinState: 'detached',
      matchedFrameIndex: null,
    }
  }

  if (!hasPin) {
    return {
      slideKey: slide.key,
      orphaned: false,
      staleVersion,
      pinState: 'none',
      matchedFrameIndex: null,
    }
  }

  return {
    slideKey: slide.key,
    orphaned: false,
    staleVersion,
    pinState: currentVersionId !== null && thread.versionId === currentVersionId ? 'exact' : 'detached',
    matchedFrameIndex: null,
  }
}
