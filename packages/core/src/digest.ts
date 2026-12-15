import { z } from 'zod'

/**
 * The SHA-256 of some bytes, in lowercase hexadecimal, by the Web Crypto API
 * that Node and the browsers expose as a global.
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** The digest of a text: the SHA-256 of its UTF-8 bytes. */
export function textDigest(text: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(text))
}

/** Whether a value has the form of a digest: 64 lowercase hexadecimal digits. */
export function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

const DigestSchema = z.string().refine(isDigest)

/**
 * The base of a deck: the digest of the published version and of the draft
 * that a text was pulled, pushed or downloaded from; `published` is null when
 * the deck had no published version, and `draft` absent when the text came
 * from the published version.
 */
export const BaseSchema = z.strictObject({ published: DigestSchema.nullable(), draft: DigestSchema.optional() })
export type Base = z.infer<typeof BaseSchema>

/** The base of a text read on an instance, from the published version the instance holds, null without one, and its draft when the text is the draft. */
export async function textBase({ published, draft }: { published: string | null, draft?: string }): Promise<Base> {
  return {
    published: published === null ? null : await textDigest(published),
    ...(draft !== undefined && { draft: await textDigest(draft) }),
  }
}
