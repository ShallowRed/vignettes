const LONGEST = 60

/** The name of a file as a message writes it: the middle of a long one left out, and no control character, which could turn the text around. */
export function shortName(name: string): string {
  const shown = [...name.replace(/[\p{Cc}\p{Cf}]/gu, '')]
  return shown.length > LONGEST ? `${shown.slice(0, LONGEST - 21).join('')}…${shown.slice(-20).join('')}` : shown.join('')
}
