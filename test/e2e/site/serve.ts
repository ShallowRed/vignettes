import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sirv from 'sirv'

// Serves the generated documentation site as its server does: a file by the `.br`
// file that the build wrote next to it, and an address without a file by the page
// `404.html`.

const PUBLIC = fileURLToPath(new URL('../../../site/.output/public', import.meta.url))

const missing = readFileSync(`${PUBLIC}/404.html`)

createServer(sirv(PUBLIC, {
  brotli: true,
  onNoMatch: (_, response) => response.writeHead(404, { 'content-type': 'text/html' }).end(missing),
})).listen(Number(process.env.PORT))
