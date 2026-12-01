import { TRIAL_FEATURES } from '#shared/trials'
import { serverConfig } from '../utils/config'
import { isRecetteEnabled } from '../utils/recette'

// The features on trial open where the acceptance kit opens, in development and
// on staging, and on an instance that names them in `NUXT_TRIALS`
// (docs/decisions/0017).
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    event.context.trials = isRecetteEnabled() ? [...TRIAL_FEATURES] : serverConfig().trials
  })
})
