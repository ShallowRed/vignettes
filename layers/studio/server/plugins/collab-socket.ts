import { WebSocketServer } from 'ws'
import { MAX_MESSAGE_BYTES } from '../utils/collab'

/**
 * The WebSocket server of the instance. The configuration of Nitro 2 sets the
 * WebSocket support by the boolean `experimental.websocket` alone. Its node
 * server reads the `websocket` options of the h3 app once the plugins have run,
 * and hands them to the node adapter of crossws:
 * https://crossws.h3.dev/adapters/node
 *
 * `wss` gives that adapter the `ws` of the workspace. The default `maxPayload`
 * of `ws` reads 100 MiB into memory before the /collab route refuses a message
 * past `MAX_MESSAGE_BYTES`.
 *
 * The `upgrade` hook refuses an address without a WebSocket route that checks
 * its own upgrades.
 */
export default defineNitroPlugin(({ h3App }) => {
  Object.assign(h3App.options, {
    websocket: {
      ...h3App.options.websocket,
      wss: new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES }),
      hooks: {
        async upgrade(request: Request) {
          const route = await h3App.websocket.resolve?.(request)
          if (!route?.upgrade)
            return new Response('Not found', { status: 404 })
        },
      },
    },
  })
})
