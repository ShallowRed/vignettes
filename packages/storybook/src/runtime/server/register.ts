import { defineNitroPlugin } from '#imports'
import { registerDeckComponents } from '@vignettes/core/deck'
import { STORYBOOK_COMPONENTS } from '../../components.ts'

// The server checks a deck before it publishes it, with the same register.
export default defineNitroPlugin(() => {
  registerDeckComponents(STORYBOOK_COMPONENTS)
})
