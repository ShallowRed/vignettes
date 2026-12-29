import { opensSpaces } from './config'

/** 404 on an instance whose accounts create no space. */
export function assertOpensSpaces(): void {
  if (!opensSpaces())
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}
