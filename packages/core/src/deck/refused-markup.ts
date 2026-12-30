/**
 * The elements a slide never draws: those that load another document or change
 * the page around the slide, then the fields, the buttons and the dialogs, with
 * which a deck shown in the studio could imitate one of its pages. The disabled
 * checkbox of a task list is the one `input` a slide draws.
 */
const REFUSED_ELEMENTS: ReadonlySet<string> = new Set([
  'frame',
  'frameset',
  'embed',
  'object',
  'portal',
  'base',
  'meta',
  'link',
  'style',
  'form',
  'button',
  'datalist',
  'dialog',
  'input',
  'optgroup',
  'option',
  'select',
  'textarea',
])

/** Whether a slide leaves out the element `tag`, with its content. */
export function isRefusedElement(tag: string): boolean {
  return REFUSED_ELEMENTS.has(tag.toLowerCase())
}

/**
 * The attributes no element of a slide keeps, by name in lower case without
 * hyphens or colons: they open an element over the whole page, let the reader
 * type in the slide, or take the focus and the keys of the page.
 */
export const REFUSED_ATTRIBUTES: ReadonlySet<string> = new Set([
  'accesskey',
  'autofocus',
  'command',
  'commandfor',
  'contenteditable',
  'popover',
  'popovertarget',
  'popovertargetaction',
])
