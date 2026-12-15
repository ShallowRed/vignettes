/** The key of a value the sandbox keeps in `localStorage`. */
export function sandboxKey(name: string): string {
  return `vignettes:sandbox:${name}`
}

/** A value the sandbox keeps, none when the browser refuses its storage to the page. */
export function readSandbox(name: string): string | null {
  try {
    return localStorage.getItem(sandboxKey(name))
  }
  catch {
    return null
  }
}

/** Whether the browser gives the page a storage: one that blocks the data of the site gives none. */
export function hasSandboxStorage(): boolean {
  try {
    return Boolean(localStorage)
  }
  catch {
    return false
  }
}

/** Keeps a value and tells whether the browser took it: a full or refused storage takes none. */
export function writeSandbox(name: string, value: string): boolean {
  try {
    localStorage.setItem(sandboxKey(name), value)
    return true
  }
  catch {
    return false
  }
}
