/**
 * The features on trial, which `server/plugins/trials.ts` opens. A feature
 * leaves this list when it ships to everyone; the type check then points to
 * the places that read it.
 */
export const TRIAL_FEATURES = [
  /** The menu that tries another interface theme. */
  'ui-themes',
  /** The click that selects the source of an element of the preview, and the edit of a text on the slide. */
  'edit-on-slide',
  /** The command of the deck controls that exports the deck as a PowerPoint file. */
  'pptx-export',
] as const

export type TrialFeature = typeof TRIAL_FEATURES[number]

/**
 * The features on trial that an instance opens by `NUXT_TRIALS`, a list of
 * names separated by commas: a name outside `TRIAL_FEATURES` opens nothing.
 */
export function readTrials(value: string | undefined): TrialFeature[] {
  const names = new Set((value ?? '').split(',').map(name => name.trim()))
  return TRIAL_FEATURES.filter(feature => names.has(feature))
}
