import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useSpaceAddress } from '../../layers/studio/src/composables/useSpaceAddress'
import { deckImageUrl } from '../../packages/nuxt/src/runtime/composables/useDeckImageUrl.ts'

// What the server gives to the page: the name of its space, and the side of its origin.
let space: string | null
let linkedSpace: string | null
let side: string
let session: { spaces?: object[] } | null
vi.stubGlobal('useState', (key: string) => ref({ 'space-name': space, 'linked-space-name': linkedSpace, 'app-session': session }[key]))
vi.stubGlobal('useOriginSide', () => ref(side))
beforeEach(() => {
  space = 'atelier'
  linkedSpace = 'atelier'
  side = 'studio'
  session = null
})

describe('the addresses of a page of a space', () => {
  it('names the space on the studio, and leaves it to the host of a deck page', () => {
    expect(useSpaceAddress().pageAddress('/edit/talk?solo')).toBe('/atelier/edit/talk?solo')
    side = 'decks'
    expect(useSpaceAddress().pageAddress('/slides/talk?draft')).toBe('/slides/talk?draft')
  })

  it.each(['studio', 'decks'])('returns to the space after a login from the %s origin', (origin) => {
    side = origin
    expect(useSpaceAddress().loginAddress('/slides/talk#/2/0')).toBe(`/login?redirect=${encodeURIComponent('/atelier/slides/talk#/2/0')}`)
  })

  it('signs in from the header back to the page of a space, and to the home page elsewhere', () => {
    expect(useSpaceAddress().signInAddress('/projects/divers')).toBe(`/login?redirect=${encodeURIComponent('/atelier/projects/divers')}`)
    // A page of the instance, and any page without the space addresses.
    space = null
    expect(useSpaceAddress().signInAddress('/projects/divers')).toBe('/login')
  })

  it('names the space of a shared draft in the query of its socket', () => {
    expect(useSpaceAddress().collabAddress('talk')).toBe('/collab?deck=talk&space=atelier')
  })

  it('names the space of the files that belong to it, and leaves the others at their address', () => {
    const { deckFileAddress } = useSpaceAddress()
    expect(deckFileAddress('/media/abc.png')).toBe('/atelier/media/abc.png')
    expect(deckFileAddress('/images/plan.svg')).toBe('/atelier/images/plan.svg')
    // The prose image adds the base of the router to an address that nothing resolved.
    for (const src of ['/backgrounds/title.svg', '/pictograms/x.svg#artwork-major', '/themes/dsfr/logo.svg'])
      expect(deckImageUrl(src, { baseURL: '/atelier/', resolve: deckFileAddress })).toBe(src)
    for (const src of ['photo.png', '//other.example/media/x.png', 'https://other.example/media/x.png', 'data:image/png;base64,AA=='])
      expect(deckFileAddress(src)).toBeUndefined()
  })

  it('links to a page of the space within the router, and from a page of the instance by a page load', () => {
    expect(useSpaceAddress().spaceLink('/users')).toEqual({ to: '/users' })
    space = null
    expect(useSpaceAddress().spaceLink('/users')).toEqual({ to: '/atelier/users', external: true })
    expect(useSpaceAddress().spaceLink('/', 'club')).toEqual({ to: '/club/', external: true })
    expect(useSpaceAddress().loginAddress('/tokens')).toBe('/login?redirect=%2Ftokens')
  })

  it('leaves a page that knows no space to the server for a member, and within the router for another account', () => {
    space = linkedSpace = null
    session = { spaces: [{ id: 2 }] }
    expect(useSpaceAddress().spaceLink('/')).toEqual({ to: '/', external: true })
    session = { spaces: [] }
    expect(useSpaceAddress().spaceLink('/')).toEqual({ to: '/' })
  })

  it('writes the paths alone without the space addresses', () => {
    space = linkedSpace = null
    const { pageAddress, spaceLink, loginAddress, collabAddress, deckFileAddress } = useSpaceAddress()
    expect(pageAddress('/edit/talk')).toBe('/edit/talk')
    expect(loginAddress('/edit/talk')).toBe('/login?redirect=%2Fedit%2Ftalk')
    expect(spaceLink('/')).toEqual({ to: '/' })
    expect(collabAddress('talk')).toBe('/collab?deck=talk')
    expect(deckFileAddress('/media/abc.png')).toBe('/media/abc.png')
  })
})
