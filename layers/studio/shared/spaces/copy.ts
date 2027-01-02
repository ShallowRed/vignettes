import { z } from 'zod'

/** The body of `POST /api/admin/projects/:slug/copy`: the space that receives the folder. */
export const CopyFolderSchema = z.object({ space: z.number().int().positive() }).strict()
export type CopyFolder = z.infer<typeof CopyFolderSchema>

/** The body of `POST /api/presentations/:slug/copy`: the space that receives the deck, and a folder of that space. */
export const CopyDeckSchema = CopyFolderSchema.extend({ folder: z.string().min(1).optional() })
export type CopyDeck = z.infer<typeof CopyDeckSchema>
