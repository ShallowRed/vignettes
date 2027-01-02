import { describe, expect, it } from 'vitest'
import { isS3BucketConfigured, s3BucketConfigFromEnv } from '../../layers/studio/shared/storage/s3-bucket'
import {
  buildManifestKey,
  cacheControlOf,
  isLoadedBundleFile,
  newSecretPath,
  parsePublicationMark,
  publishedKey,
  secretPathOf,
  STATIC_S3_ENV_PREFIX,
  staticBase,
  staticObjectKey,
  unservedReferences,
} from '../../layers/studio/shared/storage/static-s3'

describe('the static bucket configuration', () => {
  it('reads the NUXT_STATIC_S3 variables, with Scaleway fr-par by default', () => {
    const config = s3BucketConfigFromEnv({
      NUXT_STATIC_S3_BUCKET: 'instance-static',
      NUXT_STATIC_S3_ACCESS_KEY_ID: 'id',
      NUXT_STATIC_S3_SECRET_ACCESS_KEY: 'secret',
    }, STATIC_S3_ENV_PREFIX)
    expect(config).toEqual({
      endpoint: 'https://s3.fr-par.scw.cloud',
      region: 'fr-par',
      bucket: 'instance-static',
      accessKeyId: 'id',
      secretAccessKey: 'secret',
    })
    expect(isS3BucketConfigured(config)).toBe(true)
  })

  it('is unconfigured without a bucket or a key', () => {
    expect(isS3BucketConfigured(s3BucketConfigFromEnv({}, STATIC_S3_ENV_PREFIX))).toBe(false)
    expect(isS3BucketConfigured(s3BucketConfigFromEnv({ NUXT_STATIC_S3_BUCKET: 'instance-static' }, STATIC_S3_ENV_PREFIX))).toBe(false)
  })
})

describe('staticBase', () => {
  it('keeps the origin and the path of an https url, without its trailing slashes', () => {
    expect(staticBase('https://cdn.example.org/app//')).toBe('https://cdn.example.org/app')
    expect(staticBase('https://instance-static.s3.fr-par.scw.cloud/')).toBe('https://instance-static.s3.fr-par.scw.cloud')
  })

  it.each([undefined, '', 'https://', 'not an address', 'http://cdn.example.org'])('gives none for %j', (value) => {
    expect(staticBase(value)).toBeUndefined()
  })
})

describe('staticObjectKey', () => {
  it('keeps the path of the file, without empty segments', () => {
    expect(staticObjectKey('/_nuxt//CAGkRBzC.js')).toBe('_nuxt/CAGkRBzC.js')
    expect(staticObjectKey('_fonts/Hc8sWnRk-Ue4lB3vZ.woff2')).toBe('_fonts/Hc8sWnRk-Ue4lB3vZ.woff2')
  })
})

describe('buildManifestKey', () => {
  it('names the manifest of a build under the build directory', () => {
    expect(buildManifestKey('b1')).toBe('_nuxt/builds/meta/b1.json')
  })
})

describe('cacheControlOf', () => {
  it('keeps a hashed build file for a year', () => {
    expect(cacheControlOf('_nuxt/CAGkRBzC.js')).toBe('public, max-age=31536000, immutable')
    expect(cacheControlOf(buildManifestKey('5f1c2b'))).toBe('public, max-age=31536000, immutable')
    expect(cacheControlOf('_fonts/Hc8sWnRk-Ue4lB3vZ.woff2')).toBe('public, max-age=31536000, immutable')
  })

  it('keeps a font of the public folder for a day, since its name carries no hash', () => {
    expect(cacheControlOf('themes/dsfr/fonts/Marianne-Regular.woff2')).toBe('public, max-age=86400')
  })

  it('revalidates the latest build manifest', () => {
    expect(cacheControlOf('_nuxt/builds/latest.json')).toBe('no-cache')
    expect(cacheControlOf('/_nuxt/builds/latest.json')).toBe('no-cache')
  })
})

describe('unservedReferences', () => {
  it('accepts the references to the app file directories', () => {
    expect(unservedReferences('@font-face{src:url(../themes/dsfr/fonts/Marianne-Bold.woff2) format("woff2"),url("../_fonts/a.woff2")}a{background:url(../_nuxt/b.svg)}')).toEqual([])
  })

  it('names a file of the public folder outside them, once', () => {
    expect(unservedReferences('a{background:url(../themes/minimal/bg.png)}b{background:url("../themes/minimal/bg.png")}')).toEqual(['themes/minimal/bg.png'])
  })

  it('names a root url outside them, which the browser asks of the static url too', () => {
    expect(unservedReferences('a{background:url(/backgrounds/x.svg)}b{src:url(/_fonts/a.woff2)}')).toEqual(['backgrounds/x.svg'])
  })

  it('leaves a data url and a url of another host', () => {
    expect(unservedReferences('a{background:url(data:image/png;base64,AA)}b{background:url(//cdn.example.org/x.svg)}c{background:url(https://cdn.example.org/y.svg)}')).toEqual([])
  })
})

// The folders and root files of the bundle of a published deck, recorded on
// 2026-12-01 in the private bucket of an instance, without their file names.
const BUNDLE_LAYOUT = {
  loaded: ['_fonts/a.woff2', '_nuxt/a.css', '_storybook/iframe.html', '_storybook/assets/a.js', '_storybook/sb-addons/a.js', '_storybook/sb-common-assets/a.woff2', '_storybook/sb-manager/a.js', 'images/a.png', 'pictograms/digital/a.svg', 'reveal/reveal.js', 'themes/dsfr/a.css'],
  kept: ['_nuxt/builds/latest.json', '_nuxt/builds/meta/a.json', 'apple-touch-icon.png', 'favicon.svg', 'scaled-frame.js', 'slides/talk--standalone/index.html', 'source/talk.md', 'source/provenance.json', 'static-base'],
}

describe('isLoadedBundleFile', () => {
  it('takes the files of each folder a bundle page loads from', () => {
    for (const path of [...BUNDLE_LAYOUT.loaded, 'backgrounds/b.svg', '_nuxt/a.woff2'])
      expect(isLoadedBundleFile(path), path).toBe(true)
  })

  it('leaves the page, the build manifests, the source of the deck and the root files to the private bucket', () => {
    for (const path of [...BUNDLE_LAYOUT.kept, '_nuxt/a.js'])
      expect(isLoadedBundleFile(path), path).toBe(false)
  })
})

describe('publishedKey', () => {
  it('puts a loaded file under the secret path', () => {
    expect(publishedKey('s1', '/reveal/reveal.js')).toBe('frozen/s1/reveal/reveal.js')
  })
})

describe('newSecretPath', () => {
  it('draws 128 bits, in base64url', () => {
    const path = newSecretPath()
    expect(path).toMatch(/^[\w-]{22}$/)
    expect(newSecretPath()).not.toBe(path)
  })
})

describe('parsePublicationMark', () => {
  const s1 = 'a'.repeat(22)
  const s2 = 'b'.repeat(22)

  it('reads the address and the secret paths of a mark', () => {
    const mark = parsePublicationMark(`{"base":"https://s.example.org/frozen/${s2}/","previous":["${s1}"]}`)
    expect(mark).toEqual({ base: `https://s.example.org/frozen/${s2}/`, previous: [s1], pending: [] })
    expect(secretPathOf(mark!)).toBe(s2)
  })

  it('reads a pending mark, which serves nothing from the static bucket', () => {
    const mark = parsePublicationMark(`{"base":null,"previous":["${s1}"],"pending":["${s2}"]}`)
    expect(mark).toEqual({ base: null, previous: [s1], pending: [s2] })
    expect(secretPathOf(mark!)).toBeUndefined()
  })

  it.each([
    'not json',
    'null',
    '[]',
    `{"base":"http://s.example.org/frozen/${s2}/","previous":[]}`,
    '{"base":"https://s.example.org/elsewhere/","previous":[]}',
    '{"base":"https://s.example.org/frozen/short/","previous":[]}',
    `{"base":"https://s.example.org/frozen/${s2}/"}`,
    `{"base":"https://s.example.org/frozen/${s2}/","previous":["../x"]}`,
  ])('reads none from %j', (text) => {
    expect(parsePublicationMark(text)).toBeUndefined()
  })
})
