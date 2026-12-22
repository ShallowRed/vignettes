import type { CommentImageFit } from './types'

export interface RenderedImageBox {
  offsetX: number
  offsetY: number
  width: number
  height: number
}

export interface ImageRatioPoint {
  xRatio: number
  yRatio: number
}

export interface BoxProjectedPoint {
  left: number
  top: number
  visible: boolean
}

function positiveDimensions(...values: number[]): boolean {
  return values.every(value => Number.isFinite(value) && value > 0)
}

/**
 * Rectangle occupied by the drawn image inside its element box for
 * `object-fit: cover` (negative offsets when cropped), `contain` (positive
 * offsets for letterbox margins) or `scale-down` (`contain`, at most at the
 * natural size), assuming default `object-position: 50% 50%`.
 */
export function renderedImageBox(
  boxWidth: number,
  boxHeight: number,
  naturalWidth: number,
  naturalHeight: number,
  fit: CommentImageFit,
): RenderedImageBox | null {
  if (!positiveDimensions(boxWidth, boxHeight, naturalWidth, naturalHeight))
    return null
  const scaleX = boxWidth / naturalWidth
  const scaleY = boxHeight / naturalHeight
  // Pin the constrained axis directly to the box size to avoid 1-ULP drift at edges 0 and 1.
  const fitByWidth = fit === 'cover' ? scaleX >= scaleY : scaleX <= scaleY
  const naturalSize = fit === 'scale-down' && scaleX >= 1 && scaleY >= 1
  const width = naturalSize ? naturalWidth : fitByWidth ? boxWidth : naturalWidth * scaleY
  const height = naturalSize ? naturalHeight : fitByWidth ? naturalHeight * scaleX : boxHeight
  return {
    offsetX: (boxWidth - width) / 2,
    offsetY: (boxHeight - height) / 2,
    width,
    height,
  }
}

/**
 * Converts a click in element-local pixels into normalized `[0, 1]` coordinates
 * in the natural image. Returns `null` when the click lands on empty letterbox
 * margins of a `contain` or `scale-down` image or outside the box.
 */
export function boxPointToImageRatio(
  localX: number,
  localY: number,
  boxWidth: number,
  boxHeight: number,
  naturalWidth: number,
  naturalHeight: number,
  fit: CommentImageFit,
): ImageRatioPoint | null {
  if (!Number.isFinite(localX) || !Number.isFinite(localY))
    return null
  if (localX < 0 || localX > boxWidth || localY < 0 || localY > boxHeight)
    return null
  const drawn = renderedImageBox(boxWidth, boxHeight, naturalWidth, naturalHeight, fit)
  if (!drawn)
    return null
  const xRatio = (localX - drawn.offsetX) / drawn.width
  const yRatio = (localY - drawn.offsetY) / drawn.height
  if (xRatio < 0 || xRatio > 1 || yRatio < 0 || yRatio > 1)
    return null
  return { xRatio, yRatio }
}

/**
 * Projects normalized natural-image coordinates back into element-local pixels.
 * Marks `visible: false` when `object-fit: cover` crops the point outside the box.
 */
export function imageRatioToBoxPoint(
  xRatio: number,
  yRatio: number,
  boxWidth: number,
  boxHeight: number,
  naturalWidth: number,
  naturalHeight: number,
  fit: CommentImageFit,
): BoxProjectedPoint | null {
  if (!Number.isFinite(xRatio) || !Number.isFinite(yRatio) || xRatio < 0 || xRatio > 1 || yRatio < 0 || yRatio > 1)
    return null
  const drawn = renderedImageBox(boxWidth, boxHeight, naturalWidth, naturalHeight, fit)
  if (!drawn)
    return null
  const left = drawn.offsetX + xRatio * drawn.width
  const top = drawn.offsetY + yRatio * drawn.height
  const visible = left >= -1e-9 && left <= boxWidth + 1e-9 && top >= -1e-9 && top <= boxHeight + 1e-9
  return { left: visible ? Math.min(boxWidth, Math.max(0, left)) : left, top: visible ? Math.min(boxHeight, Math.max(0, top)) : top, visible }
}
