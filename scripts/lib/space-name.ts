import process from 'node:process'
import { spaceNameRefusal } from '../../layers/studio/shared/origins/space-address.ts'

/**
 * Why a script gives this name to no space, undefined for a name a space can
 * take. The rule reads the addresses of the studio and of the decks: without
 * one of them, the script cannot tell the name that the studio has.
 */
export function refusedSpaceName(name: string, env: Record<string, string | undefined> = process.env): string | undefined {
  const missing = ['NUXT_STUDIO_URL', 'NUXT_PUBLIC_DECKS_URL'].filter(variable => !env[variable]?.trim())
  if (missing.length > 0)
    return `${missing.join(' et ')} ${missing.length > 1 ? 'manquent' : 'manque'} : le nom d'un espace se vérifie avec les adresses du studio et des présentations.`
  switch (spaceNameRefusal(name, { studio: env.NUXT_STUDIO_URL, decks: env.NUXT_PUBLIC_DECKS_URL })) {
    case 'not-a-name':
      return `${name} : un nom d'espace s'écrit en minuscules, chiffres et tirets, et n'est pas réservé à l'instance.`
    case 'studio':
      return `${name} : le studio porte ce nom sous le domaine des decks.`
  }
}
