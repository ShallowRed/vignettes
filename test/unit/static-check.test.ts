import { describe, expect, it } from 'vitest'
import { checkStaticBuild, manifestUrl } from '../../scripts/static-check.ts'

function answering(status: number) {
  const urls: string[] = []
  const fetchFn = (async (url: string) => {
    urls.push(url)
    return new Response(null, { status })
  }) as unknown as typeof fetch
  return { urls, fetchFn }
}

describe('checkStaticBuild', () => {
  it('asks for the manifest of the build under the static url', async () => {
    const { urls, fetchFn } = answering(200)
    expect(await checkStaticBuild('https://instance-static.s3.fr-par.scw.cloud/', 'b1', fetchFn)).toBe('present')
    expect(urls).toEqual(['https://instance-static.s3.fr-par.scw.cloud/_nuxt/builds/meta/b1.json'])
  })

  it.each([403, 404])('calls the build missing when the bucket answers %i', async (status) => {
    expect(await checkStaticBuild('https://instance-static.s3.fr-par.scw.cloud', 'b1', answering(status).fetchFn)).toBe('missing')
  })

  it('lets the server start on a 5xx or a network error', async () => {
    expect(await checkStaticBuild('https://instance-static.s3.fr-par.scw.cloud', 'b1', answering(503).fetchFn)).toBe('unreachable')
    const failing = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect(await checkStaticBuild('https://instance-static.s3.fr-par.scw.cloud', 'b1', failing)).toBe('unreachable')
  })

  it('lets the server start when the bucket stays silent', async () => {
    const silent = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
    })) as unknown as typeof fetch
    expect(await checkStaticBuild('https://instance-static.s3.fr-par.scw.cloud', 'b1', silent, 10)).toBe('unreachable')
  })

  it.each(['http://instance-static.s3.fr-par.scw.cloud', 'https://', 'not an address'])('refuses %j without asking', async (value) => {
    const { urls, fetchFn } = answering(200)
    expect(await checkStaticBuild(value, 'b1', fetchFn)).toBe('invalid')
    expect(urls).toEqual([])
  })

  it('asks nothing without a static url', async () => {
    const { urls, fetchFn } = answering(200)
    expect(await checkStaticBuild(undefined, 'b1', fetchFn)).toBe('skipped')
    expect(urls).toEqual([])
  })
})

describe('manifestUrl', () => {
  it('names the manifest of a build under the base of the static url', () => {
    expect(manifestUrl('https://cdn.example.org/app', 'b1')).toBe('https://cdn.example.org/app/_nuxt/builds/meta/b1.json')
  })
})
