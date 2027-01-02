import { fileURLToPath } from 'node:url'
import antfu from '@antfu/eslint-config'

// Architecture boundaries (docs/decisions/0010), read by node/no-restricted-import
// of eslint-plugin-n: it reads import, export … from and import() of a literal,
// and compares a module name to the name written and an absolute path to the file
// the import resolves to. A type written import('x').T and an import() of a
// template literal pass it. A pattern starting with `!` takes back what the patterns
// before it matched. A later block replaces the options of an earlier one for the
// same rule, so the MDC boundary comes first and every narrower block repeats it.
const repo = path => fileURLToPath(new URL(path, import.meta.url))
const withSubpaths = names => names.flatMap(name => [name, `${name}/**`])

const MDC_READER = {
  name: withSubpaths(['@nuxtjs/mdc']),
  message: 'MDC is read by the render module (packages/nuxt): parse or render a deck through @vignettes/nuxt.',
}

const DATABASE_DRIVER = {
  name: withSubpaths(['drizzle-orm', 'better-sqlite3', 'pg', '@electric-sql/pglite']),
  message: 'The adapters (server/db/sqlite/, server/db/postgres/) read and write the tables: add a method to a port of server/db/ports.ts, reached through useStores() or, in a script, the inSpace() stores of openDatabaseFile().',
}

const ERROR_TRACKING_SDK = {
  name: ['@sentry/**'],
  message: 'The error tracking SDK is read in layers/studio/sentry.client.config.ts and layers/studio/sentry.server.config.ts: an error reaches it through Vue or Nitro.',
}
const SDK_HOME = ['layers/studio/sentry.*.config.ts']

// node/no-restricted-import has no importNames: no-restricted-imports keeps this
// one, and reads the static imports only.
const UMAMI_SENDER = {
  group: ['**/page-view', '**/page-view.ts'],
  importNames: ['sendToUmami'],
  message: 'Send an event to Umami through track() of layers/studio/src/composables/useStudioEvent.ts, declared in layers/studio/shared/telemetry/events.ts, or, from the sandbox of the site, through track() of site/app/composables/useSandboxEvent.ts, declared in site/app/utils/sandbox-events.ts.',
}
const UMAMI_SENDER_HOME = ['layers/studio/src/composables/useStudioEvent.ts', 'site/app/plugins/page-views.client.ts', 'site/app/composables/useSandboxEvent.ts']

const STRUCTURED_YJS_BINDING = {
  name: withSubpaths(['@tiptap/extension-collaboration', '@tiptap/y-tiptap', 'y-prosemirror']),
  message: 'Every editing mode writes into the Markdown text of the deck through the CodeMirror view (docs/decisions/0011-markdown-text-is-the-source.md): a Yjs binding of another structure would hold a second source.',
}

// A file takes one list of node/no-restricted-import, and the files of the server
// already have theirs: the core rule `no-restricted-imports` holds the two boundaries
// of the reading thread. Their `paths` match the static imports that name a package or
// an alias: a relative path and `import()` escape them.
const THREAD_OPENING = {
  name: 'node:worker_threads',
  importNames: ['Worker', 'default'],
  message: 'layers/studio/server/utils/deck-reading.ts opens the one thread of the server, which reads the decks (docs/decisions/0036-the-server-reads-the-decks-in-a-thread.md).',
}
const DECK_CHECK = {
  name: '@vignettes/core/deck',
  importNames: ['checkDeck', 'slideRanges'],
  message: 'The server reads a deck in its thread: ask checkForPublication() of layers/studio/server/utils/deck-reading.ts, or deckOutlines() of deck-outlines.ts.',
}
const DECK_READERS = [
  DECK_CHECK,
  { ...DECK_CHECK, name: '#shared/presentations', importNames: ['readTitleSlide'] },
  { ...DECK_CHECK, name: '#shared/presentations/title-slide', importNames: ['readTitleSlide'] },
  { ...DECK_CHECK, name: '@vignettes/nuxt/presentation-data', importNames: ['buildPresentationData', 'readPresentationText'] },
]
const THREAD_HOME = ['layers/studio/server/utils/deck-reading.ts']
const READING_THREAD = ['layers/studio/server/reading/**']

// The current space: server/utils/space.ts reads it from the event of the
// request, auto-imported by Nitro, or from the space withSpace() sets outside a
// request. A block per group of modules lifts what each may reach.
const SPACE_HOME = 'layers/studio/server/utils/space.ts'
const SPACE_MESSAGE = 'layers/studio/server/utils/space.ts holds the current space: reach the stores of a space through useStores() of server/utils/db.ts.'
const SPACE_CONTEXT = [
  ...['node:async_hooks', 'async_hooks'].map(name => ({ name, importNames: ['AsyncLocalStorage'], message: SPACE_MESSAGE })),
  ...['nitropack/runtime', '#imports'].map(name => ({ name, importNames: ['useEvent'], message: SPACE_MESSAGE })),
]
const WITH_SPACE_HOME = ['plugins/recette-dataset.ts', 'utils/collab.ts', 'routes/collab.ts', 'utils/users.ts', 'utils/space-export.ts', 'utils/space-copy.ts'].map(file => `layers/studio/server/${file}`)
const WITH_SPACE_MESSAGE = `withSpace() of layers/studio/server/utils/space.ts opens a space outside a request, or another one than the space of the request, in ${WITH_SPACE_HOME.join(', ')}; server/db/ and the scripts open one through Database.inSpace().`
const WITH_SPACE = { group: ['**/utils/space', '**/utils/space.ts', './space', './space.ts'], importNames: ['withSpace'], message: WITH_SPACE_MESSAGE }
const WITH_SPACE_IMPORTS = { name: '#imports', importNames: ['withSpace'], message: WITH_SPACE_MESSAGE }
const USE_EVENT_GLOBAL = { name: 'useEvent', message: SPACE_MESSAGE }
const WITH_SPACE_GLOBAL = { name: 'withSpace', message: WITH_SPACE_MESSAGE }

const SITE_HOME = ['site/**']
const STUDIO_FOR_SITE = {
  name: [repo('./layers/studio/**'), ...['src/utils/ui-themes.ts', 'src/utils/page-view.ts', 'src/components/VignettesIcon.vue'].map(file => `!${repo(`./layers/studio/${file}`)}`)],
  message: 'The site reads three script modules of the studio layer: utils/ui-themes.ts, utils/page-view.ts and components/VignettesIcon.vue. Move a module both use to a package of packages/.',
}

// The zip libraries: fflate reads and writes the archive of a deck, jszip the
// PowerPoint file.
const ARCHIVE_ZIP = {
  name: withSubpaths(['fflate']),
  message: 'fflate is read in packages/archive/src: read or write the archive of a deck through @vignettes/archive.',
}
const PPTX_ZIP = {
  name: withSubpaths(['jszip']),
  message: 'jszip is read in packages/pptx/src, for the PowerPoint file: read or write the archive of a deck through @vignettes/archive.',
}
const ZIP_LIBRARIES = [ARCHIVE_ZIP, PPTX_ZIP]
// The tests that open a written file with another library: the PowerPoint export and the archive of a space.
const JSZIP_TESTS = ['test/unit/space-archive.test.ts', 'test/unit/space-export.test.ts', 'test/unit/pptx-write.test.ts', 'test/unit/pptx-forms.test.ts', 'test/e2e/origins.e2e.ts']

const DOMAIN_IO = [
  MDC_READER,
  DATABASE_DRIVER,
  ERROR_TRACKING_SDK,
  STRUCTURED_YJS_BINDING,
  ...ZIP_LIBRARIES,
  { name: [repo('./layers/studio/server/**'), repo('./layers/studio/src/**')], message: 'shared/ is the domain the client and the server share: they import it, and it imports neither.' },
  { name: ['#*', '#*/**', '~/**', '~~/**', '@/**'], message: 'shared/ imports its own files by relative path: an alias can reach outside it.' },
  { name: withSubpaths(['h3']), message: 'shared/ is the framework-free domain: move request handling to server/utils/.' },
  { name: ['@aws-sdk/**'], message: 'shared/ has no I/O: place the S3 access in server/utils/.' },
  { name: ['node:*', 'node:*/**'], message: 'shared/ runs on the client and the server: take the value as an argument from an entry point.' },
  { name: withSubpaths(['@vignettes/nuxt']), message: 'shared/ must not depend on the render module: use @vignettes/core.' },
  {
    name: [...withSubpaths(['@vignettes/editor']), '!@vignettes/editor/events', repo('./packages/editor/**'), `!${repo('./packages/editor/src/events.ts')}`],
    message: 'shared/ reads the events of the editor through @vignettes/editor/events, a module without Vue or Nuxt; the rest of the editor runs in the browser.',
  },
]

const YJS = { name: withSubpaths(['yjs']), message: 'In shared/, yjs belongs to shared/collab/.' }

const MDC_HOME = ['packages/nuxt/**', 'nuxt.config.ts', 'test/**']

const EXTENSION_PACKAGES = ['charts', 'schemas', 'storybook']
function extensionPackage(own) {
  return {
    name: [
      '@vignettes/**',
      ...withSubpaths(['@vignettes/core', '@vignettes/nuxt']).map(name => `!${name}`),
      repo('./packages/**'),
      ...['core', 'nuxt', own].map(dir => `!${repo(`./packages/${dir}/**`)}`),
    ],
    message: 'An extension package (@vignettes/charts, @vignettes/schemas, @vignettes/storybook) imports @vignettes/core and @vignettes/nuxt, and no other package of the repository: a component two extensions share belongs to @vignettes/nuxt or @vignettes/core.',
  }
}

// The files of an extension package that the command line imports, through
// its entry `./extension`: they run in Node, without Vue or Nuxt.
function extensionPure(pkg, files, libraries = []) {
  return {
    files: files.map(name => `packages/${pkg}/src/${name}.ts`),
    rule: {
      name: ['**', ...['@vignettes/core/**', ...libraries, ...files.map(name => repo(`./packages/${pkg}/src/${name}.ts`))].map(name => `!${name}`)],
      message: `The files of @vignettes/${pkg} that the command line imports (${files.map(name => `${name}.ts`).join(', ')}) import ${['@vignettes/core', ...libraries].join(', ')} and one another.`,
    },
  }
}
const STORYBOOK_PURE = extensionPure('storybook', ['extension', 'story-url', 'story-check', 'components', 'component-attributes'])
const CHARTS_PURE = extensionPure('charts', ['extension', 'chart-check', 'components', 'component-attributes', 'runtime/data', 'runtime/messages', 'runtime/spec'], ['d3-dsv', 'zod'])

const RENDER_MODULE = {
  name: [...withSubpaths(['@vignettes/charts', '@vignettes/schemas', '@vignettes/storybook']), ...EXTENSION_PACKAGES.map(dir => repo(`./packages/${dir}/**`))],
  message: 'The render module (@vignettes/nuxt) imports no extension package: @vignettes/charts, @vignettes/schemas and @vignettes/storybook import it and register their components with registerDeckComponents of @vignettes/core/deck.',
}

const DRIVER_HOME = ['layers/studio/server/db/sqlite/**', 'layers/studio/server/db/postgres/**']
// The test helpers open each adapter; migrations.test.ts applies the SQLite migrations by hand;
// table-ownership.test.ts reads the tables of both schemas; row-security.test.ts and
// database-ready.test.ts read and change the database past the stores.
const DRIVER_TESTS = ['test/unit/helpers/**', 'test/unit/migrations.test.ts', 'test/unit/table-ownership.test.ts', 'test/unit/row-security.test.ts', 'test/unit/database-ready.test.ts']

const SERVER_ENV = {
  object: 'process',
  property: 'env',
  message: 'The server reads its configuration in server/utils/config.ts: add the value to serverConfig().',
}

const REQUEST_HOST_MESSAGE = 'The host a request reaches is read in server/utils/deck-origin.ts: use requestOrigin() or requestSide().'
const HOST_HEADER = '/^(?:host|x-forwarded-host)$/i'
// The entries of @antfu/eslint-config, which a block that sets the rule replaces.
const ANTFU_RESTRICTED_SYNTAX = ['TSEnumDeclaration[const=true]', 'TSExportAssignment']
const ANTFU_RESTRICTED_GLOBALS = ['global', 'self'].map(name => ({ name, message: 'Use `globalThis` instead.' }))
const ANTFU_RESTRICTED_PROPERTIES = [
  { property: '__proto__', message: 'Use `Object.getPrototypeOf` or `Object.setPrototypeOf` instead.' },
  { property: '__defineGetter__', message: 'Use `Object.defineProperty` instead.' },
  { property: '__defineSetter__', message: 'Use `Object.defineProperty` instead.' },
  { property: '__lookupGetter__', message: 'Use `Object.getOwnPropertyDescriptor` instead.' },
  { property: '__lookupSetter__', message: 'Use `Object.getOwnPropertyDescriptor` instead.' },
]
const REQUEST_HOST = [
  ...ANTFU_RESTRICTED_SYNTAX,
  { selector: 'CallExpression[callee.name=/^getRequest(?:URL|Host)$/]', message: REQUEST_HOST_MESSAGE },
  { selector: `CallExpression[callee.name='getRequestHeader'][arguments.1.value=${HOST_HEADER}]`, message: REQUEST_HOST_MESSAGE },
  { selector: `MemberExpression[object.callee.name='getRequestHeaders'][property.name=${HOST_HEADER}]`, message: REQUEST_HOST_MESSAGE },
  { selector: `CallExpression[callee.property.name='get'][callee.object.property.name='headers'][arguments.0.value=${HOST_HEADER}]`, message: REQUEST_HOST_MESSAGE },
]

// One Yjs lineage per draft: the server writes a draft through collab.ts, whose
// store merges each write into the stored draft and refuses another lineage.
const DRAFT_STORE_MESSAGE = 'Write a draft through useDraftStore() or writeDraftText() of server/utils/collab.ts, which keep its Yjs lineage.'
// The name of the space in the address of a request: plugins/space-path.ts writes it.
const SPACE_SLUG_READERS = [SPACE_HOME, 'layers/studio/server/plugins/space-path.ts']
const SPACE_SLUG = { selector: 'Identifier[name="spaceSlug"]', message: 'The name of the space in the address of a request is read in server/utils/space.ts: use spaceOfRequest(), or the current space.' }
// An address that leaves the router of the page names the space of the page: a
// Nuxt UI link leaves it with `external` and with a `target`. The login page
// opens the routes of the instance, and AccountMenu.vue and LegalLink.vue the
// links of its settings.
const SPACE_ADDRESS_HOME = 'layers/studio/src/composables/useSpaceAddress.ts'
const SPACE_ADDRESS_MESSAGE = 'An address that leaves the router names the space: write it with useSpaceAddress() of layers/studio/src/composables/.'
const SPACE_ADDRESS = [
  { selector: 'Identifier[name="loginHref"]', message: SPACE_ADDRESS_MESSAGE },
  ...['callee.object.name', 'callee.object.property.name'].map(owner => ({ selector: `CallExpression[callee.property.name=/^(?:assign|replace)$/][${owner}="location"] > .arguments:not(CallExpression[callee.name="pageAddress"])`, message: SPACE_ADDRESS_MESSAGE })),
  ...['left.name', 'left.property.name', 'left.object.name', 'left.object.property.name'].map(owner => ({ selector: `AssignmentExpression[${owner}="location"]`, message: SPACE_ADDRESS_MESSAGE })),
  { selector: 'CallExpression[callee.object.name="window"][callee.property.name="open"] > .arguments:first-child:not(CallExpression[callee.name="pageAddress"])', message: SPACE_ADDRESS_MESSAGE },
  { selector: 'CallExpression[callee.name="navigateTo"] > .arguments:not(CallExpression[callee.name="pageAddress"]) ~ ObjectExpression:has(> Property[key.name="external"])', message: SPACE_ADDRESS_MESSAGE },
  { selector: 'ObjectExpression:has(> Property[key.name="external"], > Property[key.name="target"][value.value="_blank"]) > Property[key.name="to"] > .value:not(CallExpression[callee.name="pageAddress"])', message: SPACE_ADDRESS_MESSAGE },
]
const LEAVES_ROUTER = 'VStartTag:has(> VAttribute[key.name=/^(?:external|target)$/], > VAttribute[key.argument.name=/^(?:external|target)$/])'
const EXTERNAL_LINKS = [
  { selector: `${LEAVES_ROUTER} > VAttribute[key.argument.name="to"] > VExpressionContainer > .expression:not(CallExpression[callee.name="pageAddress"])`, message: SPACE_ADDRESS_MESSAGE },
  { selector: `${LEAVES_ROUTER} > VAttribute[key.name="to"][value.value=/^\\u002F/]`, message: SPACE_ADDRESS_MESSAGE },
]
const DECK_META_HOME = 'layers/studio/server/utils/sources.ts'
const DECK_META_MESSAGE = 'Read the rows of the decks through useDeckMeta() of server/utils/sources.ts, which gives each the access its space serves (servedAccess).'
const DECK_META = [
  { selector: 'MemberExpression[property.name="deckMeta"]', message: DECK_META_MESSAGE },
  { selector: 'ObjectPattern > Property[key.name="deckMeta"]', message: DECK_META_MESSAGE },
]
const DRAFT_STORE = [
  { selector: 'MemberExpression[property.name="drafts"][object.type="CallExpression"][object.callee.name="useStores"]', message: DRAFT_STORE_MESSAGE },
  { selector: 'VariableDeclarator[init.callee.name="useStores"] > ObjectPattern > Property[key.name="drafts"]', message: DRAFT_STORE_MESSAGE },
]

const PROCESS_ENV = {
  object: 'process',
  property: 'env',
  message: 'Configuration is read in an entry point (nuxt.config.ts, server plugins, scripts) and passed as an argument.',
}

// The globals of the browser that the PowerPoint writer and the archive of a deck leave to their hosts.
const BROWSER_GLOBALS = ['fetch', 'XMLHttpRequest', 'document', 'window', 'Image', 'navigator']
const PPTX_WRITER_MESSAGE = '@vignettes/pptx writes a PPTX from the slides of a deck: it imports @vignettes/core, pptxgenjs, jszip and pptx-embed-fonts. Image and font loading, the DOM and the download belong to packages/nuxt/src/runtime/utils/pptx-export.ts.'

// The archive of a deck runs in the browser and in Node, and reaches no resource itself.
const ARCHIVE_MESSAGE = '@vignettes/archive reads and writes the zip of a deck: it imports @vignettes/core and fflate. Reading the file and the download belong to the command line and the studio.'
const EDITOR_ENTRIES = {
  name: [repo('./packages/editor/**'), ...withSubpaths(['@vignettes/editor']).map(name => `!${name}`)],
  message: 'A host of the editor imports the modules that packages/editor/package.json lists under exports, by the name of the package.',
}
const EDITOR_WITHOUT_SERVER_MESSAGE = 'The editor (packages/editor) reaches no route of its host: its host page passes what it reads from a server as a prop of DeckEditor (layers/studio/src/pages/edit/[slug].vue, site/app/pages/sandbox/index.vue).'
// The Nuxt composables are auto-imported: a call without an import reads a global
// name, and an explicit import comes from `#imports`, `#app` or `nuxt/app`.
const EDITOR_SERVER_CALLS = ['fetch', '$fetch', 'useFetch', 'useLazyFetch', 'useRequestFetch', 'useAsyncData', 'useLazyAsyncData', 'useQuery', 'useMutation', 'useCookie', 'useRuntimeConfig', 'useRequestEvent', 'WebSocket', 'EventSource', 'XMLHttpRequest']
// The events of the editor, which the shared code of the studio reads.
const EDITOR_EVENTS = 'packages/editor/src/events.ts'
const EDITOR_EVENTS_PURE = {
  name: ['**', ...['@vignettes/core/**', ...withSubpaths(['zod'])].map(name => `!${name}`)],
  message: 'packages/editor/src/events.ts imports @vignettes/core and zod only: the shared code of the studio reads it without Vue or Nuxt.',
}
const EDITOR_WITHOUT_SERVER = {
  'node/no-restricted-import': ['error', [MDC_READER, DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES, {
    name: [repo('./layers/**'), '#*', '#*/**', '~/**', '~~/**', '@/**', '@@/**', ...withSubpaths(['nuxt/app', 'ofetch', '@pinia/colada', 'yjs', '@hocuspocus/provider', 'y-codemirror.next'])],
    message: EDITOR_WITHOUT_SERVER_MESSAGE,
  }]],
  'no-restricted-globals': ['error', ...ANTFU_RESTRICTED_GLOBALS, ...EDITOR_SERVER_CALLS.map(name => ({ name, message: EDITOR_WITHOUT_SERVER_MESSAGE }))],
  'no-restricted-properties': ['error', ...ANTFU_RESTRICTED_PROPERTIES, ...['globalThis', 'window'].flatMap(object => EDITOR_SERVER_CALLS.map(property => ({ object, property, message: EDITOR_WITHOUT_SERVER_MESSAGE })))],
}

// The command line: each resource has one module of packages/cli/src, and a
// block per module lifts the rule of its own resource.
const CLI_HOMES = {
  env: 'packages/cli/src/cli.ts',
  output: 'packages/cli/src/output.ts',
  prompt: 'packages/cli/src/prompt.ts',
  storage: 'packages/cli/src/storage.ts',
  remote: 'packages/cli/src/remote.ts',
  files: 'packages/cli/src/files.ts',
}
const CLI_ENV_MESSAGE = 'packages/cli/src/cli.ts reads the environment and passes the values as arguments.'
const CLI_OUTPUT_MESSAGE = 'packages/cli/src/output.ts writes the standard output and sets the exit code.'
const CLI_KEYRING_MESSAGE = 'packages/cli/src/storage.ts loads @napi-rs/keyring, with import() when a command needs a secret, so that check runs without it.'
const CLI_FETCH_MESSAGE = 'packages/cli/src/remote.ts calls the instances and the addresses of the checks.'
const CLI_FILES_MESSAGE = 'packages/cli/src/files.ts reads the deck files, the archives and the images, writes the pulled files, and reads and writes the state file.'

function cliBoundaries(home) {
  return {
    'node/no-restricted-import': ['error', [
      { name: [repo('./layers/**')], message: 'The CLI declares the answers it reads in packages/cli/src/api.ts.' },
      ...(home === 'prompt' ? [] : [{ name: ['@clack/prompts'], message: 'packages/cli/src/prompt.ts asks the questions, on the standard error.' }]),
      ...(home === 'storage' ? [] : [{ name: ['@napi-rs/keyring'], message: CLI_KEYRING_MESSAGE }]),
      // storage.ts keeps config.json and credentials.json.
      ...(home === 'files' || home === 'storage' ? [] : [{ name: ['node:fs', 'node:fs/promises', 'fs', 'fs/promises'], message: CLI_FILES_MESSAGE }]),
      {
        name: ['**', ...['@vignettes/core/**', '@vignettes/archive', '@vignettes/charts/extension', '@vignettes/schemas/components', '@vignettes/storybook/extension', 'zod', 'node:*', 'node:*/**', '@clack/prompts', '@napi-rs/keyring', repo('./packages/cli/**')].map(name => `!${name}`)],
        message: '@vignettes/cli imports @vignettes/core, @vignettes/archive, @vignettes/charts/extension, @vignettes/schemas/components, @vignettes/storybook/extension, zod, the node: modules and its own files.',
      },
    ]],
    // node/no-restricted-import has no importNames: the names of node:process stay here.
    'no-restricted-imports': ['error', {
      paths: [
        ...(home === 'env' ? [] : [{ name: 'node:process', importNames: ['env'], message: CLI_ENV_MESSAGE }]),
        ...(home === 'output' ? [] : [{ name: 'node:process', importNames: ['stdout', 'exit', 'exitCode'], message: CLI_OUTPUT_MESSAGE }]),
      ],
      // storage.ts loads the keyring with import() alone.
      patterns: home === 'storage' ? [{ group: ['@napi-rs/keyring'], message: CLI_KEYRING_MESSAGE }] : [],
    }],
    'no-restricted-properties': ['error', ...[
      ...(home === 'env' ? [] : [{ object: 'process', property: 'env', message: CLI_ENV_MESSAGE }]),
      ...(home === 'output' ? [] : ['stdout', 'exit', 'exitCode'].map(property => ({ object: 'process', property, message: CLI_OUTPUT_MESSAGE }))),
      ...(home === 'remote' ? [] : [{ object: 'globalThis', property: 'fetch', message: CLI_FETCH_MESSAGE }]),
    ]],
    'no-restricted-globals': ['error', ...[
      ...(home === 'output' ? [] : [{ name: 'console', message: CLI_OUTPUT_MESSAGE }]),
      ...(home === 'remote' ? [] : [{ name: 'fetch', message: CLI_FETCH_MESSAGE }]),
    ]],
  }
}

export default antfu({
  vue: true,
  // Drizzle rewrites these on every `drizzle-kit generate` (no trailing newline),
  // so linting them only invites `--fix` to churn generated files.
  // `.claude/` holds the worktrees of the agent sessions. Playwright writes the
  // `.aria.yml` snapshots on `--update-snapshots`.
  ignores: ['layers/studio/server/db/sqlite/migrations/**', 'layers/studio/server/db/postgres/migrations/**', 'packages/core/src/theme/tokens.generated.ts', '.claude/**', '**/*.aria.yml'],
  rules: {
    'no-console': 'off',
    'no-debugger': 'off',
    'eslint-comments/no-unlimited-disable': 'off',
    'ts/ban-ts-comment': 'off',
  },
}, {
  // Command-line helpers the freeze runs with node, where top-level await is the
  // plain way to write them.
  files: ['packages/freeze/src/*.js'],
  rules: {
    'antfu/no-top-level-await': 'off',
  },
}, {
  files: ['**/*.vue'],
  rules: {
    'vue/max-attributes-per-line': [
      'error',
      {
        singleline: {
          max: 1,
        },
        multiline: {
          max: 1,
        },
      },
    ],
  },
}, {
  // Resolve an import without extension the same way from a .ts and a .vue file.
  settings: {
    node: { tryExtensions: ['.ts', '.mts', '.js', '.mjs', '.vue', '.json'] },
  },
}, {
  files: ['**/*.{js,ts,vue}'],
  ignores: UMAMI_SENDER_HOME,
  rules: {
    'no-restricted-imports': ['error', { patterns: [UMAMI_SENDER] }],
  },
}, {
  files: ['layers/studio/server/**'],
  rules: {
    'no-restricted-imports': ['error', { paths: [THREAD_OPENING, ...DECK_READERS, ...SPACE_CONTEXT, WITH_SPACE_IMPORTS], patterns: [UMAMI_SENDER, WITH_SPACE] }],
  },
}, {
  files: WITH_SPACE_HOME,
  rules: {
    'no-restricted-imports': ['error', { paths: [THREAD_OPENING, ...DECK_READERS, ...SPACE_CONTEXT], patterns: [UMAMI_SENDER] }],
  },
}, {
  files: [SPACE_HOME],
  rules: {
    'no-restricted-imports': ['error', { paths: [THREAD_OPENING, ...DECK_READERS], patterns: [UMAMI_SENDER] }],
  },
}, {
  files: THREAD_HOME,
  rules: {
    'no-restricted-imports': ['error', { paths: [...DECK_READERS, ...SPACE_CONTEXT, WITH_SPACE_IMPORTS], patterns: [UMAMI_SENDER, WITH_SPACE] }],
  },
}, {
  files: READING_THREAD,
  rules: {
    'no-restricted-imports': ['error', { paths: [THREAD_OPENING, ...SPACE_CONTEXT, WITH_SPACE_IMPORTS], patterns: [UMAMI_SENDER, WITH_SPACE] }],
  },
}, {
  files: ['layers/studio/server/**'],
  ignores: [SPACE_HOME, ...WITH_SPACE_HOME],
  rules: {
    'no-restricted-globals': ['error', ...ANTFU_RESTRICTED_GLOBALS, USE_EVENT_GLOBAL, WITH_SPACE_GLOBAL],
  },
}, {
  files: WITH_SPACE_HOME,
  rules: {
    'no-restricted-globals': ['error', ...ANTFU_RESTRICTED_GLOBALS, USE_EVENT_GLOBAL],
  },
}, {
  files: ['**/*.{js,ts,vue}'],
  ignores: [...MDC_HOME, ...DRIVER_HOME],
  rules: {
    'node/no-restricted-import': ['error', [MDC_READER, DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES]],
  },
}, {
  files: ['layers/studio/src/**'],
  rules: {
    'node/no-restricted-import': ['error', [MDC_READER, DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES, EDITOR_ENTRIES]],
  },
}, ...EXTENSION_PACKAGES.map(own => ({
  files: [`packages/${own}/src/**`],
  rules: {
    'node/no-restricted-import': ['error', [MDC_READER, DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES, extensionPackage(own)]],
  },
})), ...[['storybook', STORYBOOK_PURE], ['charts', CHARTS_PURE]].map(([own, pure]) => ({
  files: pure.files,
  rules: {
    'node/no-restricted-import': ['error', [MDC_READER, DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES, extensionPackage(own), pure.rule]],
  },
})), {
  files: SDK_HOME,
  rules: {
    'node/no-restricted-import': ['error', [MDC_READER, DATABASE_DRIVER, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES]],
  },
}, {
  files: DRIVER_HOME,
  rules: {
    'node/no-restricted-import': ['error', [MDC_READER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES]],
  },
}, {
  files: MDC_HOME,
  ignores: DRIVER_TESTS,
  rules: {
    'node/no-restricted-import': ['error', [DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES]],
  },
}, {
  files: DRIVER_TESTS,
  rules: {
    'node/no-restricted-import': ['error', [ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES]],
  },
}, {
  files: JSZIP_TESTS,
  rules: {
    'node/no-restricted-import': ['error', [DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ARCHIVE_ZIP]],
  },
}, {
  files: ['packages/nuxt/**'],
  rules: {
    'node/no-restricted-import': ['error', [DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES, RENDER_MODULE]],
  },
}, {
  files: ['layers/studio/server/**'],
  ignores: ['layers/studio/server/utils/config.ts'],
  rules: {
    'no-restricted-properties': ['error', SERVER_ENV],
  },
}, {
  files: ['layers/studio/server/**'],
  ignores: ['layers/studio/server/utils/deck-origin.ts', 'layers/studio/server/utils/collab.ts'],
  rules: {
    'no-restricted-syntax': ['error', ...REQUEST_HOST, ...DRAFT_STORE, ...DECK_META, SPACE_SLUG],
  },
}, {
  files: [DECK_META_HOME],
  rules: {
    'no-restricted-syntax': ['error', ...REQUEST_HOST, ...DRAFT_STORE, SPACE_SLUG],
  },
}, {
  files: ['layers/studio/server/utils/deck-origin.ts'],
  rules: { 'no-restricted-syntax': ['error', ...ANTFU_RESTRICTED_SYNTAX, ...DRAFT_STORE, ...DECK_META, SPACE_SLUG] },
}, {
  files: SPACE_SLUG_READERS,
  rules: {
    'no-restricted-syntax': ['error', ...REQUEST_HOST, ...DRAFT_STORE, ...DECK_META],
  },
}, {
  files: ['layers/studio/src/**'],
  ignores: [SPACE_ADDRESS_HOME, 'layers/studio/src/components/AccountMenu.vue'],
  rules: {
    'no-restricted-syntax': ['error', ...ANTFU_RESTRICTED_SYNTAX, ...SPACE_ADDRESS],
  },
}, {
  files: ['layers/studio/src/**/*.vue'],
  ignores: ['layers/studio/src/pages/login.vue', 'layers/studio/src/components/LegalLink.vue'],
  rules: {
    'vue/no-restricted-syntax': ['error', 'DebuggerStatement', 'LabeledStatement', 'WithStatement', ...EXTERNAL_LINKS],
  },
}, {
  files: ['layers/studio/server/utils/collab.ts'],
  rules: {
    'no-restricted-syntax': ['error', ...REQUEST_HOST, ...DECK_META, SPACE_SLUG],
  },
}, {
  files: ['packages/core/src/**'],
  rules: {
    'node/no-restricted-import': ['error', [{
      name: ['**', ...['zod', 'js-yaml', 'yaml', 'flat', 'slugify', repo('./packages/core/src/**')].map(name => `!${name}`)],
      message: '@vignettes/core is framework-free: it imports zod, js-yaml, yaml, flat, slugify and its own files.',
    }]],
    'no-restricted-properties': ['error', PROCESS_ENV],
  },
}, {
  files: ['packages/pptx/src/**'],
  rules: {
    'node/no-restricted-import': ['error', [{
      name: ['**', ...[...withSubpaths(['@vignettes/core']), 'pptxgenjs', 'jszip', 'pptx-embed-fonts', repo('./packages/pptx/src/**')].map(name => `!${name}`)],
      message: PPTX_WRITER_MESSAGE,
    }]],
    'no-restricted-globals': ['error', ...BROWSER_GLOBALS.map(name => ({ name, message: PPTX_WRITER_MESSAGE }))],
    'no-restricted-properties': ['error', PROCESS_ENV, ...BROWSER_GLOBALS.map(property => ({ object: 'globalThis', property, message: PPTX_WRITER_MESSAGE }))],
  },
}, {
  files: ['packages/archive/src/**'],
  rules: {
    'node/no-restricted-import': ['error', [{
      name: ['**', ...[...withSubpaths(['@vignettes/core']), ...withSubpaths(['fflate']), repo('./packages/archive/src/**')].map(name => `!${name}`)],
      message: ARCHIVE_MESSAGE,
    }]],
    'no-restricted-globals': ['error', ...BROWSER_GLOBALS.map(name => ({ name, message: ARCHIVE_MESSAGE }))],
    'no-restricted-properties': ['error', PROCESS_ENV, ...BROWSER_GLOBALS.map(property => ({ object: 'globalThis', property, message: ARCHIVE_MESSAGE }))],
  },
}, {
  files: ['layers/studio/shared/**'],
  ignores: ['layers/studio/shared/collab/**'],
  rules: {
    'node/no-restricted-import': ['error', [...DOMAIN_IO, YJS]],
    'no-restricted-properties': ['error', PROCESS_ENV],
  },
}, {
  files: ['layers/studio/shared/collab/**'],
  rules: {
    'node/no-restricted-import': ['error', DOMAIN_IO],
    'no-restricted-properties': ['error', PROCESS_ENV],
  },
}, {
  files: SITE_HOME,
  rules: {
    'node/no-restricted-import': ['error', [MDC_READER, DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES, STUDIO_FOR_SITE, EDITOR_ENTRIES]],
  },
}, {
  files: ['packages/editor/**'],
  rules: EDITOR_WITHOUT_SERVER,
}, {
  files: [EDITOR_EVENTS],
  rules: {
    'node/no-restricted-import': ['error', [MDC_READER, DATABASE_DRIVER, ERROR_TRACKING_SDK, STRUCTURED_YJS_BINDING, ...ZIP_LIBRARIES, EDITOR_EVENTS_PURE]],
  },
}, {
  files: ['packages/cli/src/**'],
  rules: cliBoundaries(),
}, ...Object.entries(CLI_HOMES).map(([home, file]) => ({
  files: [file],
  rules: cliBoundaries(home),
})))
