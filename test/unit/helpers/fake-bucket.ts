/** A command an S3 bucket received, as the tests read it. */
export interface Command { bucket: string, name: string, key?: string, contentType?: string, cacheControl?: string }

/**
 * An S3 bucket held in memory, that records each command in a log shared by the
 * buckets of a test. With `keepOnDelete`, it refuses every deletion. It lists
 * `pageSize` keys at a time.
 */
export function fakeBucket(name: string, log: Command[] = [], objects: Record<string, string> = {}, { keepOnDelete = false, pageSize = 1000 } = {}) {
  return {
    objects,
    log,
    /** The commands that change the bucket. */
    writes: () => log.filter(command => command.bucket === name && !['GetObjectCommand', 'ListObjectsV2Command'].includes(command.name)),
    send: async (command: { constructor: { name: string }, input: any }) => {
      const { input } = command
      const kind = command.constructor.name
      log.push({ bucket: name, name: kind, key: input.Key ?? input.Prefix, contentType: input.ContentType, cacheControl: input.CacheControl })
      if (kind === 'GetObjectCommand') {
        if (!(input.Key in objects))
          throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' })
        return { Body: { transformToString: async () => objects[input.Key] } }
      }
      if (kind === 'PutObjectCommand') {
        objects[input.Key] = typeof input.Body === 'string' ? input.Body : 'file'
        // A file body is read to its end, as S3 reads it, before the test removes the file.
        if (typeof input.Body?.resume === 'function')
          await new Promise(done => input.Body.on('end', done).on('error', done).resume())
      }
      if (kind === 'ListObjectsV2Command') {
        const keys = Object.keys(objects).filter(key => key.startsWith(input.Prefix)).sort().filter(key => key > (input.ContinuationToken ?? ''))
        const page = keys.slice(0, pageSize)
        return { Contents: page.map(Key => ({ Key })), IsTruncated: keys.length > pageSize, NextContinuationToken: page.at(-1) }
      }
      if (kind === 'DeleteObjectsCommand') {
        if (keepOnDelete)
          return { Errors: [{ Key: input.Delete.Objects[0].Key, Code: 'AccessDenied' }] }
        for (const { Key } of input.Delete.Objects)
          delete objects[Key]
      }
      return {}
    },
  }
}

export type FakeBucket = ReturnType<typeof fakeBucket>
