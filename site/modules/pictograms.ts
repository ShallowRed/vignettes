import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { addTemplate, defineNuxtModule } from '@nuxt/kit'
import { pictogramNames } from '@vignettes/core/deck-assets'

const FOLDER = fileURLToPath(new URL('../../public/pictograms', import.meta.url))

/**
 * The names of the pictograms the site serves under `/pictograms`, written at
 * the build in `#build/pictograms`: a static site has no route that lists them.
 */
export default defineNuxtModule({
  meta: { name: 'vignettes-site:pictograms' },
  setup() {
    addTemplate({
      filename: 'pictograms.ts',
      write: true,
      getContents: () => `export const PICTOGRAMS: string[] = ${JSON.stringify(pictogramNames(readdirSync(FOLDER, { recursive: true }) as string[]))}\n`,
    })
  },
})
