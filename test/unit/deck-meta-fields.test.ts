import type { ListedDeck } from '../../packages/cli/src/commands/list.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOKEN_LIST_FIELDS } from '../../layers/studio/shared/presentations/list-item'
import { DeckMetaPatchSchema, SESSION_META_FIELDS, TOKEN_META_FIELDS } from '../../layers/studio/shared/presentations/requests'
import { runCommand } from './helpers/cli-run'

// The key of `vignettes list --json` that shows each field a token lists.
const LISTED_KEY_OF = {
  slug: 'slug',
  title: 'title',
  status: 'status',
  project: 'folder',
  alias: 'alias',
  lifecycle: 'lifecycle',
  published: 'published',
  canEdit: 'editable',
  unpublishedChanges: 'unpublishedChanges',
  theme: 'theme',
  family: 'family',
  variantLabel: 'variant',
  supersededBy: 'replacedBy',
  updatedAt: 'updatedAt',
} as const satisfies Record<typeof TOKEN_LIST_FIELDS[number], keyof ListedDeck>

describe('the deck fields open to a personal token', () => {
  it('splits the settings of a deck between a token and a session, each one once', () => {
    const fields = [...TOKEN_META_FIELDS, ...SESSION_META_FIELDS]
    expect(new Set(fields).size).toBe(fields.length)
    expect(fields.sort()).toEqual(Object.keys(DeckMetaPatchSchema.shape).sort())
  })

  it('gives a token in the catalog the fields that vignettes list shows', async () => {
    expect(Object.keys(LISTED_KEY_OF).sort()).toEqual([...TOKEN_LIST_FIELDS].sort())
    const deck = { slug: 'talk', title: 'Talk', status: 'public', project: 'client', alias: 'talk', lifecycle: 'live', published: true, canEdit: true, unpublishedChanges: false, theme: 'dsfr', family: 'Conf', variantLabel: 'FR', supersededBy: 'talk-2027', updatedAt: 0 }
    const home = mkdtempSync(join(tmpdir(), 'vignettes-fields-'))
    try {
      const listed = await runCommand('list', {
        fetch: async input => Response.json(String(input).endsWith('/api/tokens/current')
          ? { login: 'ann', role: 'editor', name: 'CLI', prefix: 'vgt_fields-', scope: 'read', expiresAt: '2027-01-01T00:00:00.000Z' }
          : [deck]),
        options: { instance: 'https://studio.example.test', json: true },
        environment: { configHome: home, token: 'vgt_fields-secret' },
      })
      const [result] = JSON.parse(listed.stdout).results
      expect(Object.keys(result).sort()).toEqual(Object.values(LISTED_KEY_OF).sort())
    }
    finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
