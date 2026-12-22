import { boxPointToImageRatio, imageRatioToBoxPoint, renderedImageBox } from '#shared/comments'
import { describe, expect, it } from 'vitest'

describe('image geometry for object-fit cover and contain', () => {
  it('computes letterbox offsets for contain and rejects clicks in empty margins', () => {
    // 800x400 image inside 400x400 box -> drawn at 400x200 centered vertically (offsetY = 100)
    expect(renderedImageBox(400, 400, 800, 400, 'contain')).toEqual({
      offsetX: 0,
      offsetY: 100,
      width: 400,
      height: 200,
    })

    // Click in top letterbox margin
    expect(boxPointToImageRatio(200, 50, 400, 400, 800, 400, 'contain')).toBeNull()
    // Click in bottom letterbox margin
    expect(boxPointToImageRatio(200, 350, 400, 400, 800, 400, 'contain')).toBeNull()

    // Click at (100, 150) inside drawn image -> (0.25, 0.25)
    const ratio = boxPointToImageRatio(100, 150, 400, 400, 800, 400, 'contain')
    expect(ratio).toEqual({ xRatio: 0.25, yRatio: 0.25 })

    // Reproject onto a differently sized lightbox (1200x800, contain -> 1200x600, offsetY = 100)
    const projected = imageRatioToBoxPoint(0.25, 0.25, 1200, 800, 800, 400, 'contain')
    expect(projected).toEqual({ left: 300, top: 250, visible: true })
  })

  it('computes crop offsets for cover and flags points cropped outside the box', () => {
    // 800x400 image inside 400x400 box with cover -> drawn at 800x400 centered horizontally (offsetX = -200)
    expect(renderedImageBox(400, 400, 800, 400, 'cover')).toEqual({
      offsetX: -200,
      offsetY: 0,
      width: 800,
      height: 400,
    })

    // Click at box center maps to natural image center
    const center = boxPointToImageRatio(200, 200, 400, 400, 800, 400, 'cover')
    expect(center).toEqual({ xRatio: 0.5, yRatio: 0.5 })

    // Click near left edge of box (localX = 0) maps to xRatio = 0.25 of natural image
    const leftEdge = boxPointToImageRatio(0, 100, 400, 400, 800, 400, 'cover')
    expect(leftEdge).toEqual({ xRatio: 0.25, yRatio: 0.25 })

    // Round-trip back to a scaled viewport (200x200 box)
    expect(imageRatioToBoxPoint(0.25, 0.25, 200, 200, 800, 400, 'cover')).toEqual({
      left: 0,
      top: 50,
      visible: true,
    })

    // A point at xRatio = 0.1 was cropped out by cover on a square box, so visible is false
    const cropped = imageRatioToBoxPoint(0.1, 0.5, 400, 400, 800, 400, 'cover')
    expect(cropped).toEqual({ left: -120, top: 200, visible: false })
  })

  it('draws a scale-down image at its natural size at most', () => {
    // 200x100 image inside 400x400 box -> drawn at 200x100, centered
    expect(renderedImageBox(400, 400, 200, 100, 'scale-down')).toEqual({ offsetX: 100, offsetY: 150, width: 200, height: 100 })
    expect(boxPointToImageRatio(150, 175, 400, 400, 200, 100, 'scale-down')).toEqual({ xRatio: 0.25, yRatio: 0.25 })
    expect(boxPointToImageRatio(50, 200, 400, 400, 200, 100, 'scale-down')).toBeNull()
    // A larger image is drawn as with contain
    expect(renderedImageBox(400, 400, 800, 400, 'scale-down')).toEqual(renderedImageBox(400, 400, 800, 400, 'contain'))
  })

  it('keeps edge coordinates 0 and 1 visible and round-trippable on non-divisible dimensions', () => {
    expect(imageRatioToBoxPoint(0, 0, 100, 200, 735, 200, 'contain')?.visible).toBe(true)
    expect(imageRatioToBoxPoint(1, 1, 100, 200, 735, 200, 'contain')?.visible).toBe(true)
    expect(imageRatioToBoxPoint(0.5, 0, 100, 100, 200, 735, 'cover')?.visible).toBe(false)
    expect(imageRatioToBoxPoint(0.5, 0, 200, 100, 735, 735, 'cover')?.visible).toBe(false)
    expect(imageRatioToBoxPoint(0, 0.5, 200, 100, 200, 735, 'cover')?.visible).toBe(true)
    expect(imageRatioToBoxPoint(1, 0.5, 200, 100, 200, 735, 'cover')?.visible).toBe(true)

    const rightEdge = boxPointToImageRatio(100, 100, 100, 200, 387, 200, 'contain')
    expect(rightEdge).not.toBeNull()
    if (!rightEdge)
      return
    expect(rightEdge.xRatio).toBe(1)
    expect(imageRatioToBoxPoint(rightEdge.xRatio, rightEdge.yRatio, 100, 200, 387, 200, 'contain')).toEqual({
      left: 100,
      top: 100,
      visible: true,
    })
  })

  it('returns null for zero, negative or non-finite inputs', () => {
    expect(renderedImageBox(0, 400, 800, 400, 'contain')).toBeNull()
    expect(renderedImageBox(400, 400, 0, 400, 'cover')).toBeNull()
    expect(boxPointToImageRatio(-1, 10, 400, 400, 800, 400, 'cover')).toBeNull()
    expect(boxPointToImageRatio(Number.NaN, 10, 400, 400, 800, 400, 'cover')).toBeNull()
    expect(imageRatioToBoxPoint(Number.POSITIVE_INFINITY, 0.5, 400, 400, 800, 400, 'contain')).toBeNull()
    expect(imageRatioToBoxPoint(-0.25, 0.5, 400, 400, 800, 400, 'contain')).toBeNull()
    const coverEdge = boxPointToImageRatio(0, 100, 100, 100, 101, 370, 'cover')
    expect(coverEdge && imageRatioToBoxPoint(coverEdge.xRatio, coverEdge.yRatio, 100, 100, 101, 370, 'cover')?.visible).toBe(true)
  })
})
