import type { CurrentToken } from './api.ts'
import type { RemoteCall } from './remote.ts'
import type { Storage } from './storage.ts'
import type { CommandInput } from './usage.ts'
import { CURRENT_TOKEN } from './api.ts'
import { CliError } from './messages.ts'
import { callInstance } from './remote.ts'
import { readSpaceKey, spaceKey } from './space-key.ts'
import { resolveTarget } from './target.ts'

/** The space a command works in, or the whole of an instance whose addresses name no space. */
export interface OpenSpace {
  /** Sends the requests of the command under `address`, the address of the space on the studio, which the messages name. */
  call: RemoteCall & { address: string }
  /** The key of the space in the files of this machine, from `spaceKey`. */
  key: string
  /** The options that lead another command to this space. */
  spaceOptions: string
  /** The instance of a key, and the name of its space when it is one of this instance where the account has a role. */
  placeOf: (key: string) => { instance: string, space?: string }
  /** The role of the account of the token in the space. */
  role: string
  /** The scope of the token. */
  scope: string
  storage: Storage
}

/** The address of a space on the studio, as `spacePath` of the studio writes it, without a final slash. */
export function spaceAddress(origin: string, name: string): string {
  return `${origin}/${encodeURIComponent(name)}`
}

/** The space a command works in, and the role of the account there; no space on an instance whose addresses name none. */
interface ChosenSpace extends Pick<CurrentToken, 'role' | 'scope' | 'spaces'> {
  space?: NonNullable<CurrentToken['space']>
}

/** The space `--space` names, by its current name or an earlier one, among those of the account. */
async function namedSpace(call: RemoteCall, name: string): Promise<ChosenSpace> {
  let answer: CurrentToken
  try {
    answer = await callInstance(CURRENT_TOKEN, { ...call, address: spaceAddress(call.origin, name) })
  }
  catch (error) {
    // An instance whose addresses name no space answers that its token route has another address.
    throw error instanceof CliError && ['route-unknown', 'route-refused'].includes(error.code) ? new CliError('unknown-space', call.origin, name) : error
  }
  if (!answer.space || answer.role === 'anonymous')
    throw new CliError('unknown-space', call.origin, name)
  return answer
}

/** The only space of the account; an account of several spaces has to name one, so that no command writes in a space the person did not choose. */
async function onlySpace(call: RemoteCall): Promise<ChosenSpace> {
  const { spaces, role, scope } = await callInstance(CURRENT_TOKEN, call)
  if (!spaces)
    return { role, scope }
  const [space, ...others] = spaces
  if (!space)
    throw new CliError('no-space', call.origin)
  if (others.length)
    throw new CliError('missing-space', call.origin, spaces.map(({ slug }) => slug).join(', '))
  return { space, spaces, role: space.role, scope }
}

/**
 * Opens the space a command works in: the instance of `--instance`, then the
 * space of `--space`, else the only space of the account. It reads the token
 * there, with one request, and names the instance and the space in the JSON
 * document.
 */
export async function openSpace({ options, environment, output, keyring, fetch }: Omit<CommandInput, 'operands'>): Promise<OpenSpace> {
  const { origin, token, storage } = await resolveTarget({ instance: options.instance as string | undefined, environment, keyring })
  output.setInstance(origin)
  if (!token)
    throw new CliError('not-signed-in', origin)
  const call = { origin, token, fetch }
  const name = options.space as string | undefined
  const { space, spaces, role, scope } = name ? await namedSpace(call, name) : await onlySpace(call)
  if (space)
    output.setSpace(space.slug)
  const placeOf = (key: string) => {
    const { instance, id } = readSpaceKey(key)
    return { instance, space: instance === origin ? spaces?.find(other => other.id === id)?.slug : undefined }
  }
  return {
    call: { ...call, address: space ? spaceAddress(origin, space.slug) : origin },
    key: spaceKey(origin, space?.id),
    spaceOptions: `--instance ${origin}${space ? ` --space ${space.slug}` : ''}`,
    placeOf,
    role,
    scope,
    storage,
  }
}
