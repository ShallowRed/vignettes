/** How long a login waits for the addresses of the account. */
const TIMEOUT_MS = 5_000

interface GitHubEmail {
  email: string
  primary: boolean
  verified: boolean
}

/**
 * The primary address of a GitHub account, from the token of its login: null
 * when GitHub has not verified it, undefined when GitHub did not answer. The
 * login goes on without it.
 */
export async function verifiedGitHubEmail(token: string): Promise<string | null | undefined> {
  try {
    const emails = await $fetch<GitHubEmail[]>('https://api.github.com/user/emails?per_page=100', {
      headers: { 'accept': 'application/vnd.github+json', 'authorization': `Bearer ${token}`, 'user-agent': 'vignettes' },
      timeout: TIMEOUT_MS,
      retry: 0,
    })
    return emails.find(({ primary, verified }) => primary && verified)?.email ?? null
  }
  catch (error) {
    // The message of the request names its address alone.
    console.warn(`[auth] GitHub did not give the addresses of an account: ${(error as { statusCode?: number }).statusCode ?? 'no answer'}`)
    return undefined
  }
}
