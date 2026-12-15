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

/** Keeps a value, or takes it out for `null`, and tells whether the browser did: a full or refused storage keeps the earlier one. */
export function writeSandbox(name: string, value: string | null): boolean {
  try {
    if (value === null)
      localStorage.removeItem(sandboxKey(name))
    else
      localStorage.setItem(sandboxKey(name), value)
    return true
  }
  catch {
    return false
  }
}
