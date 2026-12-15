// The images of the sandbox in IndexedDB, each under its media name, as its type
// and its bytes: the private windows of Safari keep no `Blob`. A browser that
// blocks the data of the site refuses every function.

const DATABASE = 'vignettes-sandbox'
const STORE = 'media'

interface KeptImage { type: string, bytes: ArrayBuffer }

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Runs `act` in a transaction, and settles once the browser has kept its writes or refused them. */
async function inTransaction(mode: IDBTransactionMode, act: (store: IDBObjectStore) => void): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      // `strict`: the image is on the disk before the text cites it.
      const transaction = database.transaction(STORE, mode, { durability: 'strict' })
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      act(transaction.objectStore(STORE))
    })
  }
  finally {
    database.close()
  }
}

/** The names of the images kept, and the images themselves for the names `wanted` picks; one the browser cannot read back stays out. */
export async function readSandboxMedia(wanted: (name: string) => boolean): Promise<{ names: ReadonlySet<string>, images: ReadonlyMap<string, Blob> }> {
  let names: string[] = []
  const images = new Map<string, Blob>()
  await inTransaction('readonly', (store) => {
    const keys = store.getAllKeys()
    keys.onsuccess = () => {
      names = keys.result.map(String)
      for (const name of names.filter(wanted)) {
        const image: IDBRequest<KeptImage> = store.get(name)
        image.onsuccess = () => images.set(name, new Blob([image.result.bytes], { type: image.result.type }))
        image.onerror = event => event.preventDefault()
      }
    }
  })
  return { names: new Set(names), images }
}

/** Keeps images by their names: all of them, or none when the browser refuses one. */
export async function writeSandboxMedia(images: ReadonlyMap<string, Blob>): Promise<void> {
  const kept = await Promise.all([...images].map(async ([name, image]): Promise<[string, KeptImage]> => [name, { type: image.type, bytes: await image.arrayBuffer() }]))
  await inTransaction('readwrite', store => kept.forEach(([name, image]) => store.put(image, name)))
}

/** Deletes the images `drop` picks among the names kept, read in the transaction that deletes them, and gives their names. */
export async function deleteSandboxMedia(drop: (names: readonly string[]) => readonly string[]): Promise<readonly string[]> {
  let dropped: readonly string[] = []
  await inTransaction('readwrite', (store) => {
    const keys = store.getAllKeys()
    keys.onsuccess = () => {
      dropped = drop(keys.result.map(String))
      dropped.forEach(name => store.delete(name))
    }
  })
  return dropped
}
