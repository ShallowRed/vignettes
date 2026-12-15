import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sirv from 'sirv'

// Serves the generated documentation site as its files and, as the server of the
// site does, the page `404.html` for an address without a file.

const PUBLIC = fileURLToPath(new URL('../../../site/.output/public', import.meta.url))

const missing = readFileSync(`${PUBLIC}/404.html`)

createServer(sirv(PUBLIC, {
  onNoMatch: (_, response) => response.writeHead(404, { 'content-type': 'text/html' }).end(missing),
})).listen(Number(process.env.PORT))
