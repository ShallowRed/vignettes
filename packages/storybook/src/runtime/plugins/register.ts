import { defineNuxtPlugin } from '#imports'
import { registerDeckExtension } from '@vignettes/core/deck'
import { STORYBOOK_EXTENSION } from '../../extension.ts'

export default defineNuxtPlugin(() => {
  registerDeckExtension(STORYBOOK_EXTENSION)
})
