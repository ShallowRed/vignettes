import { createServer } from 'node:http'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sirv from 'sirv'

// Serves the generated documentation site as its files, with a 404 for an
// address without a file.

const PUBLIC = fileURLToPath(new URL('../../../site/.output/public', import.meta.url))

createServer(sirv(PUBLIC)).listen(Number(process.env.PORT))
