import { fileURLToPath } from 'node:url'
import { addComponentsDir, addPlugin, addServerPlugin, createResolver, defineNuxtModule } from '@nuxt/kit'

/**
 * Draws a chart on a slide with Observable Plot, from the description the YAML
 * head of `::Chart` writes and the CSV or TSV data of its content.
 */
export default defineNuxtModule({
  meta: {
    name: '@vignettes/charts',
    configKey: 'vignettesCharts',
    compatibility: { nuxt: '>=4.0.0' },
  },
  setup(_options, nuxt) {
    const resolver = createResolver(import.meta.url)
    const runtime = fileURLToPath(new URL('./runtime', import.meta.url))

    nuxt.options.build.transpile.push(runtime)
    nuxt.options.nitro.externals ||= {}
    nuxt.options.nitro.externals.inline ||= []
    nuxt.options.nitro.externals.inline.push(runtime)

    addComponentsDir({
      path: resolver.resolve('./runtime/components'),
      pathPrefix: false,
      global: true,
    })
    addPlugin(resolver.resolve('./runtime/plugins/register'))
    addServerPlugin(resolver.resolve('./runtime/server/register'))
  },
})
