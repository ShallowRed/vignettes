/** A date as the catalog cards write it: day and short month, and the year when it is not the current one. */
export function shortDate(date: Date | string, locale: string): string {
  const value = new Date(date)
  const sameYear = value.getFullYear() === new Date().getFullYear()
  return value.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

/** A day with its month, in full unless said otherwise, and its year, read in UTC so that the server and the browser write the same one. */
export function longDate(value: Date | string, locale: string, month: 'long' | 'short' = 'long'): string {
  return new Date(value).toLocaleDateString(locale, { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' })
}
