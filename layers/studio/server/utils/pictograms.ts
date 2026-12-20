import { pictogramNames } from '@vignettes/core/deck-assets'
import { listDeckAssets } from './deck-assets'

/**
 * The pictograms a deck can name: the application's own, mounted as the Nitro
 * server assets `assets:pictograms` in the root Nuxt config
 * (https://nitro.build/guide/assets#server-assets), and those of the content directory.
 */
export async function listPictograms(): Promise<string[]> {
  const own = (await useStorage('assets:pictograms').getKeys()).map(key => key.replaceAll(':', '/'))
  return pictogramNames([...own, ...await listDeckAssets('pictograms')])
}
