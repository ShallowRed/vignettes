import type { DeckExtension } from '@vignettes/core/deck'
import { DeckAddressSchema } from '@vignettes/core/deck'
import { STORYBOOK_COMPONENTS } from './components.ts'
import { STORY_CHECK, STORY_SCHEME } from './story-check.ts'
import { buildStoryUrl, deckStorybook } from './story-url.ts'

/**
 * The stories of a Storybook in a deck: the components that embed them, the
 * media scheme `story` of `:layout{src="story:<id>"}`, the `storybook` key of
 * the frontmatter, the address of that Storybook, and the check of the stories
 * a deck cites.
 */
export const STORYBOOK_EXTENSION: DeckExtension = {
  name: 'storybook',
  components: STORYBOOK_COMPONENTS,
  componentGroup: {
    name: 'storybook',
    label: { fr: 'Storybook', en: 'Storybook' },
    icon: 'i-lucide-app-window',
    after: 'diagram',
    media: true,
  },
  mediaSchemes: [{
    name: STORY_SCHEME,
    label: { fr: 'Story du Storybook', en: 'Storybook story' },
    placeholder: { fr: 'composant--story', en: 'component--story' },
    icon: 'i-lucide-book-open',
    resolve: (id, meta) => buildStoryUrl(deckStorybook(meta), id),
  }],
  headerKey: {
    schema: DeckAddressSchema,
    embed: true,
    description: {
      fr: 'Adresse du Storybook publié, sans iframe.html, qui sert aux ::StoryFrame et aux références src="story:…" de :layout',
      en: 'Address of the published Storybook, without iframe.html, used by ::StoryFrame and by the src="story:…" references of :layout',
    },
  },
  checks: [STORY_CHECK],
}
