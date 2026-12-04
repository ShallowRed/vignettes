import { defineNitroPlugin } from '#imports'
import { registerDeckExtension } from '@vignettes/core/deck'
import { CHARTS_EXTENSION } from '../../extension.ts'

// The server checks a deck before it publishes it, with the same register.
export default defineNitroPlugin(() => {
  registerDeckExtension(CHARTS_EXTENSION)
})
