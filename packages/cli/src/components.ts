import { CHARTS_EXTENSION } from '@vignettes/charts/extension'
import { registerDeckComponents, registerDeckExtension } from '@vignettes/core/deck'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'

/** Adds the extensions of the repository to the format the checks read: the components, media schemes, frontmatter key and checks of each one. */
export function registerKnownComponents(): void {
  registerDeckExtension(STORYBOOK_EXTENSION)
  registerDeckExtension(CHARTS_EXTENSION)
  registerDeckComponents(SCHEMA_COMPONENTS)
}
