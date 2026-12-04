import { defineNuxtPlugin } from '#imports'
import { registerDeckExtension } from '@vignettes/core/deck'
import { CHARTS_EXTENSION } from '../../extension.ts'

export default defineNuxtPlugin(() => {
  registerDeckExtension(CHARTS_EXTENSION)
})
