import type { NitroApp } from 'nitropack'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { createApp, createRouter, defineWebSocketHandler, eventHandler } from 'h3'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { WebSocketServer } from 'ws'

vi.mock('../../layers/studio/server/utils/collab', () => ({ MAX_MESSAGE_BYTES: 1024 }))
vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

// The node server of Nitro, with one WebSocket route and one page. It takes the
// adapter from the crossws of h3: Hocuspocus brings another release to the root.
const server = createServer()
const h3App = createApp()
beforeAll(async () => {
  const fromH3 = createRequire(createRequire(import.meta.url).resolve('h3'))
  const { default: wsAdapter } = await import(fromH3.resolve('crossws/adapters/node'))
  const { default: plugin } = await import('../../layers/studio/server/plugins/collab-socket')
  h3App.use(createRouter()
    .use('/collab', defineWebSocketHandler({ upgrade() {}, message: peer => void peer.send('received') }))
    .use('/**', eventHandler(() => 'page')))
  plugin({ h3App } as NitroApp)
  server.on('upgrade', wsAdapter(h3App.websocket).handleUpgrade)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
})
afterAll(() => {
  server.close()
  server.closeAllConnections()
})

function connect(path: string) {
  return new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}${path}`)
}

function nextEvent<T extends Event>(socket: WebSocket, type: string) {
  return new Promise<T>(resolve => socket.addEventListener(type, event => resolve(event as T), { once: true }))
}

it('gives the node adapter the ws of the workspace', () => {
  expect(h3App.options.websocket).toMatchObject({ wss: expect.any(WebSocketServer) })
})

it('opens a socket on the collaboration route', async () => {
  const socket = connect('/collab?deck=welcome')
  await nextEvent(socket, 'open')
  socket.send('edit')
  expect((await nextEvent<MessageEvent>(socket, 'message')).data).toBe('received')
  socket.close()
})

it('closes a socket whose message passes the largest size', async () => {
  const socket = connect('/collab?deck=welcome')
  await nextEvent(socket, 'open')
  socket.send('x'.repeat(1025))
  expect((await nextEvent<CloseEvent>(socket, 'close')).code).toBe(1009)
})

it.each(['/', '/nothing-here', '/collaboration'])('refuses a socket on %s', async (path) => {
  const socket = connect(path)
  const opened = nextEvent(socket, 'open').then(() => true)
  expect(await Promise.race([opened, nextEvent(socket, 'error').then(() => false)])).toBe(false)
})
