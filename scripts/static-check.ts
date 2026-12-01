#!/usr/bin/env node
/**
 * Check, before the server starts, that the static bucket holds the build the
 * container is about to serve, when the pages load their files from it
 * (`NUXT_APP_CDN_URL`). The `web` process of the `Procfile` runs it before
 * `.output/server/index.mjs`, so a container whose pages would name missing
 * files never listens. A bucket that answers 403 or 404 for the manifest of the
 * build stops the start: without a public listing, S3 answers 403 for a missing
 * key. A network error, a 5xx or a bucket silent for 5 seconds lets the server
 * start, so a passing fault of the bucket never stops the studio. A static url
 * that is no https address stops the start too: the page policy would refuse
 * every file it names.
 *
 * Usage: node scripts/static-check.ts
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { BUILD_DIR, buildManifestKey, staticBase } from '../layers/studio/shared/storage/static-s3.ts'

export type StaticCheck = 'skipped' | 'invalid' | 'present' | 'missing' | 'unreachable'

/** The address of the manifest of a build under the base of the static url. */
export function manifestUrl(base: string, buildId: string): string {
  return `${base}/${buildManifestKey(buildId)}`
}

/** Scalingo waits 60 seconds for the port: a bucket that does not answer within 5 lets the server start. */
const TIMEOUT_MS = 5000

export async function checkStaticBuild(cdnURL: string | undefined, buildId: string, fetchFn: typeof fetch = fetch, timeoutMs = TIMEOUT_MS): Promise<StaticCheck> {
  if (!cdnURL)
    return 'skipped'
  const base = staticBase(cdnURL)
  if (!base)
    return 'invalid'
  try {
    const response = await fetchFn(manifestUrl(base, buildId), { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) })
    if (response.ok)
      return 'present'
    return response.status === 403 || response.status === 404 ? 'missing' : 'unreachable'
  }
  catch {
    return 'unreachable'
  }
}

async function main() {
  const cdnURL = process.env.NUXT_APP_CDN_URL
  if (!cdnURL)
    return
  const latest = join(dirname(fileURLToPath(import.meta.url)), '..', '.output', 'public', BUILD_DIR, 'builds', 'latest.json')
  let id: string
  try {
    id = (JSON.parse(readFileSync(latest, 'utf8')) as { id: string }).id
  }
  catch {
    console.error(`static-check: ${latest} is missing or unreadable; the build is incomplete`)
    process.exit(1)
  }
  const result = await checkStaticBuild(cdnURL, id)
  if (result === 'invalid') {
    console.error(`static-check: NUXT_APP_CDN_URL is no https address (${cdnURL})`)
    process.exit(1)
  }
  const manifest = manifestUrl(staticBase(cdnURL)!, id)
  if (result === 'missing') {
    console.error(`static-check: ${manifest} is missing; the pages would load files the static bucket lacks`)
    process.exit(1)
  }
  if (result === 'unreachable')
    console.error(`static-check: ${manifest} did not answer; the server starts anyway`)
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main()
