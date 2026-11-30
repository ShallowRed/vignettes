import { bundleBuildEnv } from '@vignettes/freeze'
import { buildFreezeDescriptor } from '@vignettes/freeze/descriptor'
import { describe, expect, it } from 'vitest'

describe('bundleBuildEnv', () => {
  const descriptor = buildFreezeDescriptor({ alias: 'conference-talk' })

  it('builds the bundle under its own base, without the static url of the instance', () => {
    expect(bundleBuildEnv(descriptor, '/tmp/public')).toMatchObject({
      BUNDLE_ONLY_SLUG: 'conference-talk',
      BUNDLE_PUBLIC_DIR: '/tmp/public',
      NUXT_APP_BASE_URL: '/frozen/conference-talk/',
      NUXT_APP_CDN_URL: '',
    })
  })

  it('keeps the static url out even when the caller passes one', () => {
    expect(bundleBuildEnv(descriptor, '/tmp/public', { NUXT_APP_CDN_URL: 'https://cdn.example.org/' }).NUXT_APP_CDN_URL).toBe('')
  })
})
