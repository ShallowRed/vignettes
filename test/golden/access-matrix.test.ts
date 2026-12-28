import type { Role } from '../../layers/studio/shared/access'
import type { AccessAction } from '../../layers/studio/shared/access/decide'
import { describe, expect, it } from 'vitest'
import { canList, decideAccess, servedAccess } from '../../layers/studio/shared/access'
import { PUBLICATION_STATUSES } from '../../layers/studio/shared/access/status'

// Golden snapshot of the whole access policy: every role × status × action.
const ROLES: Role[] = ['anonymous', 'viewer', 'editor', 'owner']
const ACTIONS: AccessAction[] = ['view', 'admin', 'edit']

describe('access policy — golden', () => {
  it('view/admin/edit decision for every role × status (no password set)', () => {
    const table: Record<string, string> = {}
    for (const role of ROLES) {
      for (const status of PUBLICATION_STATUSES) {
        for (const action of ACTIONS) {
          const d = decideAccess({ role, status, action, hasPassword: false, passwordGranted: false, asksToSignIn: role === 'anonymous' })
          table[`${role} | ${status} | ${action}`]
            = d.outcome === 'deny' ? `deny:${d.reason}` : d.outcome
        }
      }
    }
    expect(table).toMatchInlineSnapshot(`
      {
        "anonymous | private | admin": "deny:auth-required",
        "anonymous | private | edit": "deny:auth-required",
        "anonymous | private | view": "deny:auth-required",
        "anonymous | public | admin": "deny:auth-required",
        "anonymous | public | edit": "deny:auth-required",
        "anonymous | public | view": "allow",
        "anonymous | semi-private | admin": "deny:auth-required",
        "anonymous | semi-private | edit": "deny:auth-required",
        "anonymous | semi-private | view": "deny:auth-required",
        "editor | private | admin": "allow",
        "editor | private | edit": "allow",
        "editor | private | view": "allow",
        "editor | public | admin": "allow",
        "editor | public | edit": "allow",
        "editor | public | view": "allow",
        "editor | semi-private | admin": "allow",
        "editor | semi-private | edit": "allow",
        "editor | semi-private | view": "allow",
        "owner | private | admin": "allow",
        "owner | private | edit": "allow",
        "owner | private | view": "allow",
        "owner | public | admin": "allow",
        "owner | public | edit": "allow",
        "owner | public | view": "allow",
        "owner | semi-private | admin": "allow",
        "owner | semi-private | edit": "allow",
        "owner | semi-private | view": "allow",
        "viewer | private | admin": "deny:forbidden",
        "viewer | private | edit": "deny:forbidden",
        "viewer | private | view": "deny:forbidden",
        "viewer | public | admin": "deny:forbidden",
        "viewer | public | edit": "deny:forbidden",
        "viewer | public | view": "allow",
        "viewer | semi-private | admin": "deny:forbidden",
        "viewer | semi-private | edit": "deny:forbidden",
        "viewer | semi-private | view": "deny:forbidden",
      }
    `)
  })

  it('decides and lists as for a private deck in a space that does not publish, whatever the status, the password and its cookie', () => {
    for (const role of ROLES) {
      for (const status of PUBLICATION_STATUSES) {
        const served = servedAccess({ status, accessPasswordHash: 'hash' }, false)
        expect(canList({ role, status: served.status })).toBe(canList({ role, status: 'private' }))
        for (const action of ACTIONS) {
          const request = { role, action, passwordGranted: true, asksToSignIn: role === 'anonymous' }
          expect(decideAccess({ ...request, status: served.status, hasPassword: Boolean(served.accessPasswordHash) }), `${role} | ${status} | ${action}`)
            .toEqual(decideAccess({ ...request, status: 'private', hasPassword: false }))
        }
      }
    }
  })

  it('catalog visibility (canList) for every role × status', () => {
    const table: Record<string, boolean> = {}
    for (const role of ROLES) {
      for (const status of PUBLICATION_STATUSES)
        table[`${role} | ${status}`] = canList({ role, status })
    }
    expect(table).toMatchInlineSnapshot(`
      {
        "anonymous | private": false,
        "anonymous | public": true,
        "anonymous | semi-private": false,
        "editor | private": true,
        "editor | public": true,
        "editor | semi-private": true,
        "owner | private": true,
        "owner | public": true,
        "owner | semi-private": true,
        "viewer | private": false,
        "viewer | public": true,
        "viewer | semi-private": false,
      }
    `)
  })
})
