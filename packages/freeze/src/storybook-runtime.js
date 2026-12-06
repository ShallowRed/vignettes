// Single pure definition of Storybook's runtime files and asset-root detection,
// shared by the scripts that prune and rebase a built Storybook.

// Storybook's own build output (shell, manifests, runtime dirs): never a
// staticDir asset, so never pruned or rebased.
export const STORYBOOK_RUNTIME = new Set([
  'index.html',
  'iframe.html',
  'index.json',
  'project.json',
  'nunjucks-env.js',
  'vite-inject-mocker-entry.js',
  'assets',
  'sb-addons',
  'sb-common-assets',
  'sb-manager',
  'sb-preview',
  '.well-known',
])

// Runtime = the RUNTIME set plus any `.js`/`.json` file.
/** @param {string} name */
export function isStorybookRuntime(name) {
  return STORYBOOK_RUNTIME.has(name) || name.endsWith('.js') || name.endsWith('.json')
}

// Re-baseable static-asset roots: entries that are neither runtime nor a dotfile.
// A root-absolute URL whose first segment is one of these points at a staticDir
// asset carried under `_storybook/<root>/`.
/**
 * @param {Iterable<string>} entryNames
 * @returns {string[]} the roots
 */
export function detectAssetRoots(entryNames) {
  /** @type {string[]} */
  const roots = []
  for (const name of entryNames) {
    if (isStorybookRuntime(name) || name.startsWith('.'))
      continue
    roots.push(name)
  }
  return roots
}
