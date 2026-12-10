// The languages of the site. Each one has its pages under `content/<code>/`
// and is published under `/<code>`; a visitor whose browser asks for none of
// them reads the default one.
export const locales = [
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'Français' },
] as const

export type Locale = typeof locales[number]['code']

export const defaultLocale: Locale = 'en'
