import { Buffer } from 'node:buffer'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { serverConfig } from './config'
import { secret } from './seal'
import { currentSpace } from './space'

/**
 * The unlock cookie of a semi-private deck: `<expiry>.<signature>`, an HMAC of
 * its space, its slug, the expiry and the stored password hash under the session
 * secret.
 */

const TTL_MS = 24 * 60 * 60 * 1000

/** The name holds the space: on the studio, the decks of every space share one origin. */
export function accessCookieName(slug: string): string {
  // `__Host-` keeps the cookie to the host that set it, over https: a page of
  // another subdomain of the deck domain can neither read nor replace it.
  return `${serverConfig().secureCookies ? '__Host-' : ''}access_${currentSpace()}_${slug}`
}

function sign(slug: string, expiry: number, storedHash: string): string {
  return createHmac('sha256', secret()).update(`${currentSpace()}:${slug}:${expiry}:${storedHash}`).digest('base64url')
}

export function mintAccessPass(slug: string, storedHash: string): { value: string, maxAge: number } {
  const expiry = Date.now() + TTL_MS
  return { value: `${expiry}.${sign(slug, expiry, storedHash)}`, maxAge: TTL_MS / 1000 }
}

export function verifyAccessPass(raw: string | undefined, slug: string, storedHash: string): boolean {
  if (!raw)
    return false
  const [expiryText, signature] = raw.split('.')
  const expiry = Number(expiryText)
  if (!signature || !Number.isInteger(expiry) || expiry <= Date.now())
    return false
  const expected = sign(slug, expiry, storedHash)
  return expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
}
