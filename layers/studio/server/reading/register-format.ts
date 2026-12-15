import { CHARTS_EXTENSION } from '@vignettes/charts/extension'
import { registerDeckComponents, registerDeckExtension } from '@vignettes/core/deck'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'

/** Registers in the reading thread the components and the extensions that the modules of the application register in the server. */
export function registerFormat(): void {
  registerDeckExtension(STORYBOOK_EXTENSION)
  registerDeckExtension(CHARTS_EXTENSION)
  registerDeckComponents(SCHEMA_COMPONENTS)
}
