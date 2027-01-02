import type { Page, WebSocketRoute } from '@playwright/test'

/** Holds the connections of the shared draft, which the test cuts then lets through again. */
export async function holdConnections(page: Page) {
  let cut = false
  const open = new Set<{ page: WebSocketRoute, server: WebSocketRoute }>()
  await page.routeWebSocket(/\/collab/, (route) => {
    if (cut)
      return route.close()
    open.add({ page: route, server: route.connectToServer() })
  })
  return {
    async cut() {
      cut = true
      for (const { page, server } of open)
        await Promise.all([page.close(), server.close()])
      open.clear()
    },
    restore: () => {
      cut = false
    },
  }
}
