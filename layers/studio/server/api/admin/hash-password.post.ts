import { ACCESS_PASSWORD_MIN_LENGTH, AccessPasswordSchema } from '#shared/presentations'
import { assertPrivileged } from '../../utils/access'

import { hashAccessPassword } from '../../utils/password'

/**
 * POST /api/admin/hash-password, body `{ password }`: the hash that
 * `accessPassword` takes in the frontmatter of a semi-private deck, with the
 * lines to paste. Owners and editors.
 *
 * @throws {400} the password is missing or shorter than `ACCESS_PASSWORD_MIN_LENGTH`
 */
export default defineEventHandler(async (event) => {
  await assertPrivileged(event)

  const body = await readBody(event)
  const password = body?.password

  if (!password || typeof password !== 'string') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Password is required',
    })
  }

  if (!AccessPasswordSchema.safeParse(password).success) {
    throw createError({
      statusCode: 400,
      statusMessage: `Password must be at least ${ACCESS_PASSWORD_MIN_LENGTH} characters`,
    })
  }

  const hash = await hashAccessPassword(password)

  return {
    hash,
    usage: `Add this to your presentation frontmatter:\n---\naccessPassword: "${hash}"\n---`,
  }
})
