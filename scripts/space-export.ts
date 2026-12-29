/**
 * Write the files of a space into a folder, as its own download gives them,
 * suspended or not: the published texts, the drafts, the trash and the images.
 * The folder holds the data of the people of the space. The command reads the
 * drafts the database has, a few seconds behind an open editor. It ends with the
 * code 1 when images are missing, which `images-manquantes.txt` lists.
 *
 *   node scripts/space-export.ts <current or earlier name> <empty or new folder>
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { safePathSegments } from '@vignettes/core/paths'
import { ARCHIVE_NAMES, spaceEntries } from '../layers/studio/server/space-archive/entries.ts'
import { readSpaceImage } from '../layers/studio/server/storage/space-images.ts'
import { yDocUpdateToMarkdown } from '../layers/studio/shared/collab/ydoc.ts'
import { readOrigins } from '../layers/studio/shared/origins/instance.ts'
import { frozenS3ConfigFromEnv } from '../layers/studio/shared/storage/frozen-s3.ts'
import { s3BucketConfigFromEnv } from '../layers/studio/shared/storage/s3-bucket.ts'
import { namedSpace, Refusal, withDatabase } from './lib/database.ts'

const [name, target, ...rest] = process.argv.slice(2)
if (!name || !target || rest.length > 0) {
  console.error('Usage : space-export <nom> <dossier vide ou nouveau>')
  process.exit(2)
}
const { studio } = readOrigins(process.env, { enabled: false })
if (!studio) {
  console.error('NUXT_STUDIO_URL manque ou n\'est pas une adresse : chaque fichier exporté nomme le studio d\'où il vient.')
  process.exit(2)
}
const buckets = { frozenS3: frozenS3ConfigFromEnv(process.env), spacesS3: s3BucketConfigFromEnv(process.env, 'NUXT_SPACES_S3') }
const folder = resolve(target)

await withDatabase(async (database, place) => {
  const { id, name: title } = await namedSpace(database, name, place)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  if ((await readdir(folder)).length > 0)
    throw new Refusal(`Le dossier ${folder} contient déjà des fichiers.`)

  const stores = database.inSpace(id)
  const missing: string[] = []
  const entries = spaceEntries({
    space: id,
    instance: studio,
    stores,
    readImage: async image => (await readSpaceImage(id, image, buckets))?.body,
    async readDraft(slug) {
      const draft = await stores.drafts.load(slug)
      return draft && yDocUpdateToMarkdown(draft)
    },
    async assertReadable() {
      if ((await database.instance.spaces.state(id)).erased)
        throw new Refusal(`L'espace ${name} est effacé pendant son export.`)
    },
  }, ARCHIVE_NAMES.fr, missing)
  let files = 0
  try {
    for await (const { path, data } of entries) {
      const segments = safePathSegments(path)
      if (!segments?.length)
        throw new Refusal(`${path} sort du dossier.`)
      const file = join(folder, ...segments)
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      // `wx`: two files of one name on a disk that ignores the case stop the export.
      await writeFile(file, data, { flag: 'wx', mode: 0o600 })
      files++
    }
  }
  catch (error) {
    console.error(`Export incomplet : supprimer le contenu de ${folder}, qui contient les données de l'espace, avant de recommencer.`)
    throw error
  }
  console.log(`espace ${id} « ${title} » exporté dans ${folder}, fichiers écrits : ${files}, depuis ${place}`)
  if (missing.length > 0)
    throw new Refusal(`Images manquantes : ${missing.length}, dont la liste est dans ${ARCHIVE_NAMES.fr.missing}.`)
})
