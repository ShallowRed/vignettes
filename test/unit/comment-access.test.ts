import type { DeckGrant, Lifecycle, Role } from '#shared/access'
import {
  canComment,
  canDeleteCommentMessage,
  canEditCommentMessage,
  canReadComments,
  canResolveComment,
  inDeckCircle,
} from '#shared/access'
import { describe, expect, it } from 'vitest'

describe('comment access rules', () => {
  describe('inDeckCircle and canReadComments', () => {
    it.each<[Role, DeckGrant | undefined, boolean]>([
      ['anonymous', undefined, false],
      // Defensive check: anonymous stays refused even if a caller mistakenly passes a grant.
      ['anonymous', 'viewer', false],
      ['anonymous', 'editor', false],
      ['viewer', undefined, false],
      ['viewer', 'viewer', true],
      ['viewer', 'editor', true],
      ['editor', undefined, true],
      ['editor', 'viewer', true],
      ['owner', undefined, true],
      ['owner', 'viewer', true],
    ])('role=%s grant=%s -> %s', (role, grant, expected) => {
      expect(inDeckCircle(role, grant)).toBe(expected)
      expect(canReadComments(role, grant)).toBe(expected)
    })
  })

  describe('canComment', () => {
    it.each<[Role, DeckGrant | undefined, Lifecycle | undefined, boolean]>([
      ['viewer', 'viewer', undefined, true],
      ['viewer', 'viewer', 'live', true],
      ['viewer', 'viewer', 'frozen', false],
      ['viewer', 'viewer', 'archived', false],
      ['editor', undefined, 'live', true],
      ['editor', undefined, 'frozen', false],
      ['owner', undefined, 'live', true],
      ['owner', undefined, 'archived', false],
      ['viewer', undefined, 'live', false],
      ['anonymous', undefined, 'live', false],
    ])('role=%s grant=%s lifecycle=%s -> %s', (role, grant, lifecycle, expected) => {
      expect(canComment(role, grant, lifecycle)).toBe(expected)
    })
  })

  describe('canResolveComment', () => {
    it('allows deck editors and owners to resolve any thread on a live deck', () => {
      expect(canResolveComment({ id: 1, role: 'owner' }, 2, undefined, 'live')).toBe(true)
      expect(canResolveComment({ id: 1, role: 'editor' }, 2, undefined, 'live')).toBe(true)
      expect(canResolveComment({ id: 1, role: 'viewer' }, 2, 'editor', 'live')).toBe(true)
    })

    it('allows a viewer with a grant to resolve only their own thread', () => {
      expect(canResolveComment({ id: 7, role: 'viewer' }, 7, 'viewer', 'live')).toBe(true)
      expect(canResolveComment({ id: 7, role: 'viewer' }, 8, 'viewer', 'live')).toBe(false)
      expect(canResolveComment({ id: 7, role: 'viewer' }, null, 'viewer', 'live')).toBe(false)
      expect(canResolveComment({ role: 'viewer' }, 7, 'viewer', 'live')).toBe(false)
    })

    it('refuses a former author who lost their grant or any actor on frozen/archived decks', () => {
      expect(canResolveComment({ id: 7, role: 'viewer' }, 7, undefined, 'live')).toBe(false)
      expect(canResolveComment({ id: 1, role: 'owner' }, 1, undefined, 'frozen')).toBe(false)
      expect(canResolveComment({ id: 7, role: 'viewer' }, 7, 'viewer', 'archived')).toBe(false)
    })

    it('refuses anonymous across every grant, lifecycle and author combination', () => {
      const grants: (DeckGrant | undefined)[] = [undefined, 'viewer', 'editor']
      const lifecycles: (Lifecycle | undefined)[] = [undefined, 'live', 'frozen', 'archived']
      for (const grant of grants) {
        for (const lifecycle of lifecycles) {
          expect(canComment('anonymous', grant, lifecycle)).toBe(false)
          expect(canResolveComment({ id: 1, role: 'anonymous' }, 1, grant, lifecycle)).toBe(false)
          expect(canEditCommentMessage({ id: 1, role: 'anonymous' }, 1, grant, lifecycle)).toBe(false)
          expect(canDeleteCommentMessage({ id: 1, role: 'anonymous' }, 1, grant, lifecycle)).toBe(false)
        }
      }
    })
  })

  describe('canEditCommentMessage and canDeleteCommentMessage', () => {
    it('allows only the message author in the deck circle to edit', () => {
      expect(canEditCommentMessage({ id: 5, role: 'viewer' }, 5, 'viewer', 'live')).toBe(true)
      expect(canEditCommentMessage({ id: 5, role: 'owner' }, 6, undefined, 'live')).toBe(false)
      expect(canEditCommentMessage({ id: 5, role: 'editor' }, 6, undefined, 'live')).toBe(false)
      expect(canEditCommentMessage({ id: 5, role: 'viewer' }, 5, undefined, 'live')).toBe(false)
      expect(canEditCommentMessage({ id: 5, role: 'viewer' }, 5, 'viewer', 'frozen')).toBe(false)
      expect(canEditCommentMessage({ id: 5, role: 'viewer' }, null, 'viewer', 'live')).toBe(false)
    })

    it('allows a global owner to moderate any message on a live deck, but not editors', () => {
      expect(canDeleteCommentMessage({ id: 1, role: 'owner' }, 9, undefined, 'live')).toBe(true)
      expect(canDeleteCommentMessage({ id: 1, role: 'owner' }, null, undefined, 'live')).toBe(true)
      expect(canDeleteCommentMessage({ id: 1, role: 'owner' }, 9, undefined, 'frozen')).toBe(false)
      expect(canDeleteCommentMessage({ id: 2, role: 'editor' }, 9, undefined, 'live')).toBe(false)
      expect(canDeleteCommentMessage({ id: 3, role: 'viewer' }, 9, 'editor', 'live')).toBe(false)
      expect(canDeleteCommentMessage({ id: 9, role: 'viewer' }, 9, 'viewer', 'live')).toBe(true)
    })
  })
})
