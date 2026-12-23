import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const BOUNDARY_RULES = new Set(['node/no-restricted-import', 'no-restricted-imports', 'no-restricted-globals', 'no-restricted-properties'])

const CORE = '@vignettes/core is framework-free'
const PPTX = '@vignettes/pptx writes a PPTX'
const SHARED = 'shared/ is the domain the client and the server share'
const SHARED_ALIAS = 'shared/ imports its own files by relative path'
const SHARED_H3 = 'shared/ is the framework-free domain'
const SHARED_YJS = 'In shared/, yjs belongs to shared/collab/'
const DRIVER = 'The adapters (server/db/sqlite/, server/db/postgres/) read and write the tables'
const MDC = 'MDC is read by the render module'
const SDK = 'The error tracking SDK is read in'
const BINDING = 'a Yjs binding of another structure would hold a second source'
const EXTENSION = 'An extension package (@vignettes/charts, @vignettes/schemas, @vignettes/storybook)'
const RENDER = 'The render module (@vignettes/nuxt) imports no extension package'
const UMAMI = 'Send an event to Umami through track()'
const SITE = 'The site reads three script modules of the studio layer'
const CLI = '@vignettes/cli imports @vignettes/core'
const CLI_LAYERS = 'The CLI declares the answers it reads'
const CLI_KEYRING = 'packages/cli/src/storage.ts loads @napi-rs/keyring'
const CLI_FILES = 'packages/cli/src/files.ts reads the deck files'
const STORYBOOK_PURE = 'The files of @vignettes/storybook that the command line imports'
const CHARTS_PURE = 'The files of @vignettes/charts that the command line imports'
const CHECK = 'The server reads a deck in its thread'
const THREAD = 'deck-reading.ts opens the one thread of the server'
const SPACE = 'utils/space.ts holds the current space'
const WITH_SPACE = 'utils/space.ts opens a space outside a request'
const ARCHIVE_ZIP = 'fflate is read in packages/archive/src'
const PPTX_ZIP = 'jszip is read in packages/pptx/src'
const ARCHIVE = '@vignettes/archive reads and writes the zip of a deck'
const EDITOR = 'The editor (packages/editor) reaches no route of its host'
const EDITOR_ENTRIES = 'A host of the editor imports the modules that packages/editor/package.json lists under exports'
const EDITOR_EVENTS = 'packages/editor/src/events.ts imports @vignettes/core and zod only'
const SHARED_EDITOR = 'shared/ reads the events of the editor through @vignettes/editor/events'

function vue(script: string): string {
  return `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n  <div />\n</template>\n`
}

const EDITOR_SCRIPT = 'packages/editor/src/zz.ts'
const EDITOR_COMPONENT = 'packages/editor/src/components/Zz.vue'

// [file the source is linted as, source, the message expected, or null for none]
const CASES: Array<[string, string, string | null]> = [
  ['packages/core/src/zz.ts', 'import { x } from \'../../nuxt/src/module\'\n\nexport const y = x\n', CORE],
  ['packages/core/src/zz.ts', 'export * from \'../../nuxt/src/module\'\n', CORE],
  ['packages/core/src/zz.ts', 'export const load = () => import(\'drizzle-orm\')\n', CORE],
  ['packages/core/src/zz.ts', 'export const load = () => import(\'../../../layers/studio/shared/access\')\n', CORE],
  ['packages/core/src/zz.ts', 'import { z } from \'zod\'\nimport { splitSlides } from \'./deck/split.ts\'\nimport { scanLines } from \'./deck/scan\'\n\nexport const y = [z, splitSlides, scanLines]\n', null],
  ['packages/pptx/src/zz.ts', 'export const load = () => import(\'mermaid\')\n', PPTX],
  ['packages/pptx/src/zz.ts', 'import { splitSlides } from \'@vignettes/core/deck\'\n\nexport const y = splitSlides\n', null],
  ['packages/pptx/src/zz.ts', 'import JSZip from \'jszip\'\n\nexport const y = JSZip\n', null],
  ['packages/pptx/src/zz.ts', 'import { unzipSync } from \'fflate\'\n\nexport const y = unzipSync\n', PPTX],
  ['layers/studio/src/zz.ts', 'export const load = () => import(\'fflate\')\n', ARCHIVE_ZIP],
  ['layers/studio/server/utils/zz.ts', 'import { Worker } from \'node:worker_threads\'\n\nexport const y = Worker\n', THREAD],
  ['layers/studio/server/api/zz.get.ts', 'export const y = () => useEvent()\n', SPACE],
  ['layers/studio/server/api/zz.get.ts', 'import { AsyncLocalStorage } from \'node:async_hooks\'\n\nexport const y = AsyncLocalStorage\n', SPACE],
  ['layers/studio/server/api/zz.get.ts', 'export const y = () => withSpace(2, () => 1)\n', WITH_SPACE],
  ['layers/studio/server/api/zz.get.ts', 'import { withSpace } from \'../utils/space\'\n\nexport const y = withSpace\n', WITH_SPACE],
  ['layers/studio/server/api/zz.get.ts', 'import { withSpace } from \'#imports\'\n\nexport const y = withSpace\n', WITH_SPACE],
  ['layers/studio/server/api/zz.get.ts', 'import { useEvent } from \'#imports\'\n\nexport const y = useEvent\n', SPACE],
  ['layers/studio/server/utils/collab.ts', 'import { withSpace } from \'./space\'\n\nexport const y = withSpace\n', null],
  ['layers/studio/server/utils/collab.ts', 'export const y = () => useEvent()\n', SPACE],
  ['layers/studio/server/utils/space.ts', 'import { AsyncLocalStorage } from \'node:async_hooks\'\n\nexport const y = [AsyncLocalStorage, useEvent()]\n', null],
  ['layers/studio/server/utils/zz.ts', 'import { checkDeck } from \'@vignettes/core/deck\'\n\nexport const y = checkDeck\n', CHECK],
  ['layers/studio/server/utils/zz.ts', 'import { readTitleSlide } from \'#shared/presentations\'\n\nexport const y = readTitleSlide\n', CHECK],
  ['layers/studio/server/utils/zz.ts', 'import { buildPresentationData } from \'@vignettes/nuxt/presentation-data\'\n\nexport const y = buildPresentationData\n', CHECK],
  ['layers/studio/server/utils/deck-reading.ts', 'import { Worker } from \'node:worker_threads\'\n\nexport const y = Worker\n', null],
  ['layers/studio/server/utils/deck-reading.ts', 'import { checkDeck } from \'@vignettes/core/deck\'\n\nexport const y = checkDeck\n', CHECK],
  ['layers/studio/server/reading/zz.ts', 'import threads from \'node:worker_threads\'\n\nexport const y = threads.Worker\n', THREAD],
  ['layers/studio/server/reading/zz.ts', 'import { Worker } from \'node:worker_threads\'\n\nexport const y = Worker\n', THREAD],
  ['layers/studio/server/reading/zz.ts', 'import { parentPort } from \'node:worker_threads\'\nimport { checkDeck } from \'@vignettes/core/deck\'\n\nexport const y = [parentPort, checkDeck]\n', null],
  ['packages/nuxt/src/zz.ts', 'import JSZip from \'jszip\'\n\nexport const y = JSZip\n', PPTX_ZIP],
  ['test/unit/pptx-write.test.ts', 'import JSZip from \'jszip\'\n\nexport const y = JSZip\n', null],
  ['test/unit/pptx-write.test.ts', 'import { unzipSync } from \'fflate\'\n\nexport const y = unzipSync\n', ARCHIVE_ZIP],
  ['packages/archive/src/zz.ts', 'import { Unzip } from \'fflate\'\nimport { deckArchiveLayout } from \'@vignettes/core/deck\'\n\nexport const y = [Unzip, deckArchiveLayout]\n', null],
  ['packages/archive/src/zz.ts', 'import { readFile } from \'node:fs/promises\'\n\nexport const y = readFile\n', ARCHIVE],
  ['packages/archive/src/zz.ts', 'import JSZip from \'jszip\'\n\nexport const y = JSZip\n', ARCHIVE],
  ['test/unit/helpers/zz.ts', 'import JSZip from \'jszip\'\n\nexport const y = JSZip\n', PPTX_ZIP],
  ['layers/studio/shared/zz.ts', 'import { serverConfig } from \'../server/utils/config\'\n\nexport const y = serverConfig\n', SHARED],
  ['layers/studio/shared/zz.ts', 'export const load = () => import(\'../src/composables/useCatalog\')\n', SHARED],
  ['layers/studio/shared/zz.ts', 'import { serverConfig } from \'#shared/../server/utils/config\'\n\nexport const y = serverConfig\n', SHARED_ALIAS],
  ['layers/studio/shared/zz.ts', 'export const load = () => import(\'h3\')\n', SHARED_H3],
  ['layers/studio/shared/zz.ts', 'import { migrate } from \'drizzle-orm/pglite/migrator\'\n\nexport const y = migrate\n', DRIVER],
  ['layers/studio/shared/zz.ts', 'import * as Y from \'yjs\'\n\nexport const y = Y\n', SHARED_YJS],
  ['layers/studio/shared/collab/zz.ts', 'import * as Y from \'yjs\'\n\nexport const y = Y\n', null],
  ['layers/studio/shared/telemetry/zz.ts', 'import { z } from \'zod\'\nimport { decide } from \'../access/decide\'\n\nexport const y = [z, decide]\n', null],
  ['layers/studio/shared/telemetry/zz.ts', 'import { editorInsertedSchema } from \'@vignettes/editor/events\'\n\nexport const y = editorInsertedSchema\n', null],
  ['layers/studio/shared/telemetry/zz.ts', 'import { imageDirectiveInsertion } from \'@vignettes/editor/editor-commands\'\n\nexport const y = imageDirectiveInsertion\n', SHARED_EDITOR],
  ['packages/editor/src/events.ts', 'import { computed } from \'vue\'\n\nexport const y = computed\n', EDITOR_EVENTS],
  ['packages/editor/src/events.ts', 'export const load = () => import(\'@nuxtjs/mdc/runtime\')\n', MDC],
  ['packages/editor/src/events.ts', 'import { z } from \'zod\'\nimport { BUILT_IN_COMPONENTS } from \'@vignettes/core/deck\'\n\nexport const y = [z, BUILT_IN_COMPONENTS]\n', null],
  ['layers/studio/src/zz.ts', 'export const load = () => import(\'@nuxtjs/mdc/runtime\')\n', MDC],
  ['layers/studio/src/zz.ts', 'import \'@sentry/nuxt/module\'\n', SDK],
  ['layers/studio/src/zz.ts', 'export const load = () => import(\'y-prosemirror\')\n', BINDING],
  ['layers/studio/server/api/zz.ts', 'export const load = () => import(\'drizzle-orm\')\n', DRIVER],
  ['layers/studio/server/db/sqlite/zz.ts', 'import { drizzle } from \'drizzle-orm/better-sqlite3\'\n\nexport const y = drizzle\n', null],
  ['packages/schemas/src/zz.ts', 'import * as api from \'../../cli/src/api\'\n\nexport const y = api\n', EXTENSION],
  ['packages/storybook/src/zz.ts', 'export const load = () => import(\'@vignettes/pptx\')\n', EXTENSION],
  ['packages/storybook/src/zz.ts', 'import { splitSlides } from \'@vignettes/core/deck\'\n\nexport const y = splitSlides\n', null],
  ['packages/storybook/src/story-check.ts', 'import { useFrameAttributes } from \'@vignettes/nuxt/frame-attributes\'\n\nexport const y = useFrameAttributes\n', STORYBOOK_PURE],
  ['packages/storybook/src/extension.ts', 'import { computed } from \'vue\'\n\nexport const y = computed\n', STORYBOOK_PURE],
  ['packages/storybook/src/extension.ts', 'import { splitSlides } from \'@vignettes/core/deck\'\nimport { buildStoryUrl } from \'./story-url.ts\'\n\nexport const y = [splitSlides, buildStoryUrl]\n', null],
  ['packages/nuxt/src/zz.ts', 'import * as schemas from \'@vignettes/schemas\'\n\nexport const y = schemas\n', RENDER],
  ['packages/charts/src/zz.ts', 'import { CHART_COMPONENTS } from \'@vignettes/schemas/components\'\n\nexport const y = CHART_COMPONENTS\n', EXTENSION],
  ['packages/charts/src/extension.ts', 'import { computed } from \'vue\'\n\nexport const y = computed\n', CHARTS_PURE],
  ['packages/charts/src/runtime/spec.ts', 'export const load = () => import(\'@observablehq/plot\')\n', CHARTS_PURE],
  ['packages/charts/src/runtime/data.ts', 'import { csvParseRows } from \'d3-dsv\'\n\nexport const y = csvParseRows\n', null],
  ['packages/charts/src/component-attributes.ts', 'import { DECK_METADATA } from \'@vignettes/nuxt/injection-keys\'\n\nexport const y = DECK_METADATA\n', CHARTS_PURE],
  ['packages/charts/src/components.ts', 'import { withAttributes } from \'@vignettes/core/deck\'\nimport { CHART_ATTRIBUTES } from \'./component-attributes.ts\'\n\nexport const y = [withAttributes, CHART_ATTRIBUTES]\n', null],
  ['packages/nuxt/src/zz.ts', 'export const load = () => import(\'@vignettes/charts/extension\')\n', RENDER],
  ['packages/nuxt/src/zz.ts', 'export const load = () => import(\'../../storybook/src/module\')\n', RENDER],
  ['packages/nuxt/src/zz.ts', 'import { splitSlides } from \'@vignettes/core/deck\'\n\nexport const y = splitSlides\n', null],
  ['site/app/zz.vue', vue('import { useCatalog } from \'../../layers/studio/src/composables/useCatalog\'\n\nuseCatalog()'), SITE],
  ['site/app/zz.ts', 'export const load = () => import(\'../../layers/studio/shared/access\')\n', SITE],
  ['site/app/zz.vue', vue('import { uiThemeMenuItems } from \'../../layers/studio/src/utils/ui-themes\'\n\nuiThemeMenuItems()'), null],
  ['site/app/zz.vue', vue('import { docsAddress } from \'../../packages/editor/src/utils/docs-address\'\n\ndocsAddress()'), EDITOR_ENTRIES],
  ['layers/studio/src/zz.ts', 'import { docsAddress } from \'../../../packages/editor/src/utils/docs-address\'\n\nexport const y = docsAddress\n', EDITOR_ENTRIES],
  ['layers/studio/src/zz.ts', 'import { docsAddress } from \'@vignettes/editor/docs-address\'\n\nexport const y = docsAddress\n', null],
  ['site/app/composables/useSandboxEvent.ts', 'import { sendToUmami } from \'../../../layers/studio/src/utils/page-view\'\n\nexport const y = sendToUmami\n', null],
  ['site/app/zz.ts', 'import { sendToUmami } from \'../../layers/studio/src/utils/page-view\'\n\nexport const y = sendToUmami\n', UMAMI],
  ['packages/cli/src/zz.ts', 'import * as access from \'../../../layers/studio/shared/access\'\n\nexport const y = access\n', CLI_LAYERS],
  ['packages/cli/src/zz.ts', 'export const load = () => import(\'@napi-rs/keyring\')\n', CLI_KEYRING],
  ['packages/cli/src/zz.ts', 'export const load = () => import(\'node:fs/promises\')\n', CLI_FILES],
  ['packages/cli/src/zz.ts', 'import { createError } from \'h3\'\n\nexport const y = createError\n', CLI],
  ['packages/cli/src/zz.ts', 'import { STORYBOOK_COMPONENTS } from \'@vignettes/storybook/components\'\n\nexport const y = STORYBOOK_COMPONENTS\n', CLI],
  ['packages/cli/src/zz.ts', 'import { STORYBOOK_EXTENSION } from \'@vignettes/storybook/extension\'\n\nexport const y = STORYBOOK_EXTENSION\n', null],
  ['packages/cli/src/storage.ts', 'export const load = () => import(\'@napi-rs/keyring\')\n', null],
  ['packages/cli/src/files.ts', 'import { readFile } from \'node:fs/promises\'\n\nexport const y = readFile\n', null],
  ['packages/cli/src/cli.ts', 'import manifest from \'../package.json\' with { type: \'json\' }\n\nexport const y = manifest\n', null],
  [EDITOR_SCRIPT, 'export const load = () => import(\'fflate\')\n', ARCHIVE_ZIP],
  [EDITOR_SCRIPT, 'import { peerColor } from \'../../../layers/studio/src/utils/editor-peers\'\n\nexport const y = peerColor\n', EDITOR],
  [EDITOR_SCRIPT, 'import { deckApi } from \'@@/layers/studio/src/api\'\n\nexport const y = deckApi\n', EDITOR],
  [EDITOR_COMPONENT, vue('import { componentEventName } from \'#shared/telemetry/events\'\n\ncomponentEventName(\'Quote\')'), EDITOR],
  [EDITOR_SCRIPT, 'import { useNuxtApp } from \'#imports\'\n\nexport const y = useNuxtApp\n', EDITOR],
  [EDITOR_COMPONENT, vue('import { deckApi } from \'~/api\'\n\nconsole.log(deckApi)'), EDITOR],
  [EDITOR_SCRIPT, 'import { useNuxtApp } from \'nuxt/app\'\n\nexport const y = useNuxtApp\n', EDITOR],
  [EDITOR_SCRIPT, 'import { useNuxtApp } from \'#app\'\n\nexport const y = useNuxtApp\n', EDITOR],
  [EDITOR_SCRIPT, 'export const load = () => import(\'ofetch\')\n', EDITOR],
  [EDITOR_COMPONENT, vue('import { useQuery } from \'@pinia/colada\'\n\nuseQuery({ key: [\'zz\'], query: async () => 1 })'), EDITOR],
  [EDITOR_SCRIPT, 'import * as Y from \'yjs\'\n\nexport const y = Y\n', EDITOR],
  [EDITOR_SCRIPT, 'export const load = () => import(\'@hocuspocus/provider\')\n', EDITOR],
  [EDITOR_COMPONENT, vue('import { yCollab } from \'y-codemirror.next\'\n\nconsole.log(yCollab)'), EDITOR],
  [EDITOR_SCRIPT, 'export const load = () => import(\'@nuxtjs/mdc/runtime\')\n', MDC],
  [EDITOR_SCRIPT, 'export const load = () => import(\'y-prosemirror\')\n', BINDING],
  [EDITOR_SCRIPT, 'export const y = fetch(\'/api/presentations\')\n', EDITOR],
  [EDITOR_COMPONENT, vue('fetch(\'/api/presentations\')'), EDITOR],
  [EDITOR_SCRIPT, 'export const y = globalThis.fetch(\'/api/presentations\')\n', EDITOR],
  [EDITOR_COMPONENT, vue('await $fetch(\'/api/presentations\')'), EDITOR],
  [EDITOR_COMPONENT, vue('useFetch(\'/api/presentations\')'), EDITOR],
  [EDITOR_COMPONENT, vue('useLazyFetch(\'/api/presentations\')'), EDITOR],
  [EDITOR_SCRIPT, 'export const y = () => useRequestFetch()\n', EDITOR],
  [EDITOR_COMPONENT, vue('useAsyncData(\'zz\', () => Promise.resolve(1))'), EDITOR],
  [EDITOR_COMPONENT, vue('useLazyAsyncData(\'zz\', () => Promise.resolve(1))'), EDITOR],
  [EDITOR_SCRIPT, 'export const y = () => useQuery({ key: [\'zz\'], query: async () => 1 })\n', EDITOR],
  [EDITOR_COMPONENT, vue('useMutation({ mutation: async () => 1 })'), EDITOR],
  [EDITOR_COMPONENT, vue('useCookie(\'editor_outline\')'), EDITOR],
  [EDITOR_SCRIPT, 'export const y = () => useRuntimeConfig().public\n', EDITOR],
  [EDITOR_SCRIPT, 'export const y = () => useRequestEvent()\n', EDITOR],
  [EDITOR_SCRIPT, 'export const y = new WebSocket(\'ws://localhost/collab\')\n', EDITOR],
  [EDITOR_COMPONENT, vue('const socket = new window.WebSocket(\'ws://localhost/collab\')\n\nsocket.close()'), EDITOR],
  [EDITOR_SCRIPT, 'export const y = new EventSource(\'/api/events\')\n', EDITOR],
  [EDITOR_COMPONENT, vue('new XMLHttpRequest().open(\'GET\', \'/api/presentations\')'), EDITOR],
  [EDITOR_SCRIPT, 'import { EditorView } from \'@codemirror/view\'\nimport { splitSlides } from \'@vignettes/core/deck\'\n\nexport const y = [EditorView, splitSlides]\n', null],
  [EDITOR_COMPONENT, vue('import { EditorView } from \'@codemirror/view\'\nimport { splitSlides } from \'@vignettes/core/deck\'\n\nconsole.log(EditorView, splitSlides)'), null],
]

describe('the import boundaries of eslint.config.js', () => {
  let eslint: ESLint
  beforeAll(() => {
    eslint = new ESLint({ cwd: root })
  })

  it.each(CASES)('%s: %s', async (file, source, expected) => {
    const [result] = await eslint.lintText(source, { filePath: join(root, file) })
    const messages = result!.messages.filter(message => message.ruleId && BOUNDARY_RULES.has(message.ruleId)).map(message => message.message)
    if (expected === null)
      expect(messages).toEqual([])
    else
      expect(messages).toEqual([expect.stringContaining(expected)])
  }, 30_000)
})
