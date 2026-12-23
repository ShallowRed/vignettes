import type { AnchoredThreadInput, CommentAnchorSlide } from '#shared/comments'
import { resolveThreadPlacement } from '#shared/comments'
import { describe, expect, it } from 'vitest'

const IMG_V1 = '/media/0123456789abcdef0123456789abcdef.png'
const IMG_V2 = '/media/fedcba9876543210fedcba9876543210.png'

const VERTICAL_STACK: CommentAnchorSlide[] = [
  {
    key: '1/0',
    indexH: 1,
    indexV: 0,
    ownSlug: 'formulaire-offre',
    frames: [{ index: 0, kind: 'iframe', src: 'story:offres--creation' }],
  },
  {
    key: '1/1',
    indexH: 1,
    indexV: 1,
    ownSlug: 'etape-informations',
    frames: [{ index: 0, kind: 'image', src: IMG_V1 }],
  },
  {
    key: '1/2',
    indexH: 1,
    indexV: 2,
    ownSlug: 'etape-validation',
    frames: [{ index: 0, kind: 'image', src: IMG_V2 }],
  },
]

function baseThread(overrides: Partial<AnchoredThreadInput> = {}): AnchoredThreadInput {
  return {
    versionId: 10,
    slideIndexH: 1,
    slideIndexV: 1,
    slideSlug: 'etape-informations',
    frameIndex: 0,
    frameKind: 'image',
    frameSrc: IMG_V1,
    xRatio: 0.3,
    yRatio: 0.6,
    ...overrides,
  }
}

describe('resolveThreadPlacement', () => {
  it('anchors vertical stack slides by their own deduplicated slug across v=0, v=1 and v=2', () => {
    const onHead = resolveThreadPlacement(baseThread({
      slideIndexV: 0,
      slideSlug: 'formulaire-offre',
      frameKind: 'iframe',
      frameSrc: 'story:offres--creation',
      xRatio: null,
      yRatio: null,
    }), VERTICAL_STACK, 10)
    expect(onHead).toEqual({
      slideKey: '1/0',
      orphaned: false,
      staleVersion: false,
      pinState: 'none',
      matchedFrameIndex: 0,
    })

    const onCapture = resolveThreadPlacement(baseThread(), VERTICAL_STACK, 10)
    expect(onCapture).toEqual({
      slideKey: '1/1',
      orphaned: false,
      staleVersion: false,
      pinState: 'exact',
      matchedFrameIndex: 0,
    })

    const onLast = resolveThreadPlacement(baseThread({
      slideIndexV: 2,
      slideSlug: 'etape-validation',
      frameSrc: IMG_V2,
    }), VERTICAL_STACK, 10)
    expect(onLast).toEqual({
      slideKey: '1/2',
      orphaned: false,
      staleVersion: false,
      pinState: 'exact',
      matchedFrameIndex: 0,
    })
  })

  it('keeps an image frame pin exact across republication when slides move and the capture source stays identical', () => {
    const reordered: CommentAnchorSlide[] = [
      { key: '0/0', indexH: 0, indexV: 0, ownSlug: 'intro', frames: [] },
      {
        key: '2/2',
        indexH: 2,
        indexV: 2,
        ownSlug: 'etape-informations',
        frames: [
          { index: 0, kind: 'image', src: IMG_V2 },
          { index: 1, kind: 'image', src: IMG_V1 },
        ],
      },
    ]

    const placement = resolveThreadPlacement(baseThread(), reordered, 11)
    expect(placement).toEqual({
      slideKey: '2/2',
      orphaned: false,
      staleVersion: true,
      pinState: 'exact',
      matchedFrameIndex: 1,
    })
  })

  it('detaches a frame pin when a republication replaces the capture image source', () => {
    const updated: CommentAnchorSlide[] = [
      {
        key: '1/1',
        indexH: 1,
        indexV: 1,
        ownSlug: 'etape-informations',
        frames: [{ index: 0, kind: 'image', src: IMG_V2 }],
      },
    ]

    const placement = resolveThreadPlacement(baseThread(), updated, 11)
    expect(placement).toEqual({
      slideKey: '1/1',
      orphaned: false,
      staleVersion: true,
      pinState: 'detached',
      matchedFrameIndex: null,
    })
  })

  it('detaches a slide-level pin after republication or when currentVersionId is null', () => {
    const slidePin = baseThread({
      frameIndex: null,
      frameKind: null,
      frameSrc: null,
      xRatio: 0.25,
      yRatio: 0.4,
    })

    expect(resolveThreadPlacement(slidePin, VERTICAL_STACK, 10).pinState).toBe('exact')
    expect(resolveThreadPlacement(slidePin, VERTICAL_STACK, null)).toEqual({
      slideKey: '1/1',
      orphaned: false,
      staleVersion: false,
      pinState: 'detached',
      matchedFrameIndex: null,
    })
    expect(resolveThreadPlacement(slidePin, VERTICAL_STACK, 11)).toEqual({
      slideKey: '1/1',
      orphaned: false,
      staleVersion: true,
      pinState: 'detached',
      matchedFrameIndex: null,
    })
  })

  it('detaches a pin when a frame switches from image to iframe with the same src', () => {
    const switchedToIframe: CommentAnchorSlide[] = [
      {
        key: '1/1',
        indexH: 1,
        indexV: 1,
        ownSlug: 'etape-informations',
        frames: [{ index: 0, kind: 'iframe', src: IMG_V1 }],
      },
    ]

    expect(resolveThreadPlacement(baseThread(), switchedToIframe, 11)).toEqual({
      slideKey: '1/1',
      orphaned: false,
      staleVersion: true,
      pinState: 'detached',
      matchedFrameIndex: null,
    })
  })

  it('falls back to slide indices only for untitled slides and marks removed or renamed slides orphaned', () => {
    const slides: CommentAnchorSlide[] = [
      { key: '0/0', indexH: 0, indexV: 0, ownSlug: null, frames: [] },
      { key: '1/0', indexH: 1, indexV: 0, ownSlug: 'titre-ajoute', frames: [] },
    ]

    expect(resolveThreadPlacement(baseThread({
      slideIndexH: 0,
      slideIndexV: 0,
      slideSlug: null,
      frameIndex: null,
      frameKind: null,
      frameSrc: null,
      xRatio: null,
      yRatio: null,
    }), slides, 10)).toEqual({
      slideKey: '0/0',
      orphaned: false,
      staleVersion: false,
      pinState: 'none',
      matchedFrameIndex: null,
    })

    // Untitled thread does not match index 1/0 when that slide has a title
    expect(resolveThreadPlacement(baseThread({
      slideIndexH: 1,
      slideIndexV: 0,
      slideSlug: null,
      frameIndex: null,
      frameKind: null,
      frameSrc: null,
      xRatio: null,
      yRatio: null,
    }), slides, 11)).toEqual({
      slideKey: null,
      orphaned: true,
      staleVersion: true,
      pinState: 'none',
      matchedFrameIndex: null,
    })

    expect(resolveThreadPlacement(baseThread({
      slideSlug: 'diapo-supprimee',
    }), slides, 11)).toEqual({
      slideKey: null,
      orphaned: true,
      staleVersion: true,
      pinState: 'detached',
      matchedFrameIndex: null,
    })
  })
})
