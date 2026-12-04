// Why the server refuses to freeze or unfreeze a deck: the two routes send the
// code in the `data.reason` of a 409.

/** The refusals of a change of the lifecycle of a deck. */
export const LIFECYCLE_REFUSALS = [
  'no-alias',
  'no-bundle',
  'unpublished',
  'stale',
  'name-taken',
  'already',
  'not-frozen',
  'changed',
  'frozen',
] as const
export type LifecycleRefusal = typeof LIFECYCLE_REFUSALS[number]
