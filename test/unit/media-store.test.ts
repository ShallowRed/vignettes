import { Buffer } from 'node:buffer'
import process from 'node:process'
import { S3Client } from '@aws-sdk/client-s3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readMedia, storeMedia } from '../../layers/studio/server/utils/media-store'
import { withSpace } from '../../layers/studio/server/utils/space'

vi.mock('../../layers/studio/server/utils/sources', () => ({ useMediaIndex: () => ({ reserve: async () => {} }) }))

const INSTANCE = { NUXT_FROZEN_S3_BUCKET: 'instance', NUXT_FROZEN_S3_ACCESS_KEY_ID: 'instance-key', NUXT_FROZEN_S3_SECRET_ACCESS_KEY: 'secret' }
const SPACES = { NUXT_SPACES_S3_BUCKET: 'spaces', NUXT_SPACES_S3_ACCESS_KEY_ID: 'spaces-key', NUXT_SPACES_S3_SECRET_ACCESS_KEY: 'secret' }

/** The bucket, the object and the key of the credentials of each command sent. */
let sent: string[]

beforeEach(() => {
  sent = []
  vi.spyOn(S3Client.prototype, 'send').mockImplementation(async function (this: S3Client, command: any) {
    const { accessKeyId } = await this.config.credentials()
    sent.push(`${accessKeyId} ${command.input.Bucket}/${command.input.Key}`)
    return { Body: { transformToByteArray: async () => new Uint8Array() } }
  } as any)
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const name of Object.keys({ ...INSTANCE, ...SPACES }))
    delete process.env[name]
})

async function storeAndRead(space: number): Promise<string[]> {
  sent = []
  await withSpace(space, async () => {
    await storeMedia('a.png', Buffer.from('image'), 'image/png')
    await readMedia('a.png')
  })
  return sent
}

describe('the bucket of an image', () => {
  it('is the one of the instance for the first space, and the one of the spaces for the others', async () => {
    Object.assign(process.env, INSTANCE, SPACES)
    expect(await storeAndRead(1)).toEqual(Array.from({ length: 2 }, () => 'instance-key instance/media/a.png'))
    expect(await storeAndRead(2)).toEqual(Array.from({ length: 2 }, () => 'spaces-key spaces/spaces/2/media/a.png'))
  })

  it('is the one of the instance for every space without the one of the spaces', async () => {
    Object.assign(process.env, INSTANCE)
    expect(await storeAndRead(2)).toEqual(Array.from({ length: 2 }, () => 'instance-key instance/spaces/2/media/a.png'))
  })
})
