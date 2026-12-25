import type {
  CommentAnchorSchema,
  CommentMessageDto,
  CommentStatus,
  CommentThreadDto,
  CreateCommentThreadSchema,
  DeckCommentsResponse,
} from '#shared/comments'
import type { z } from 'zod'
import type { Fetcher } from './http'

export type CreateCommentThreadPayload = z.input<typeof CreateCommentThreadSchema>
export interface MoveCommentThreadPayload {
  anchor: z.input<typeof CommentAnchorSchema>
  versionId?: number
}

function commentsPath(slug: string): string {
  return `/api/presentations/${encodeURIComponent(slug)}/comments`
}

/** Comment threads and messages on a published deck. */
export const commentsApi = {
  list: (fetch: Fetcher, slug: string, status: CommentStatus | 'all' = 'all') =>
    fetch<DeckCommentsResponse>(commentsPath(slug), status === 'all' ? undefined : { query: { status } }),
  createThread: (fetch: Fetcher, slug: string, body: CreateCommentThreadPayload) =>
    fetch<CommentThreadDto>(commentsPath(slug), { method: 'POST', body }),
  reply: (fetch: Fetcher, slug: string, threadId: number, body: string) =>
    fetch<CommentMessageDto>(`${commentsPath(slug)}/${threadId}/replies`, { method: 'POST', body: { body } }),
  setStatus: (fetch: Fetcher, slug: string, threadId: number, status: CommentStatus) =>
    fetch<CommentThreadDto>(`${commentsPath(slug)}/${threadId}`, { method: 'PATCH', body: { status } }),
  moveThread: (fetch: Fetcher, slug: string, threadId: number, body: MoveCommentThreadPayload) =>
    fetch<CommentThreadDto>(`${commentsPath(slug)}/${threadId}`, { method: 'PATCH', body }),
  editMessage: (fetch: Fetcher, slug: string, threadId: number, messageId: number, body: string) =>
    fetch<CommentMessageDto>(`${commentsPath(slug)}/${threadId}/replies/${messageId}`, { method: 'PATCH', body: { body } }),
  deleteMessage: (fetch: Fetcher, slug: string, threadId: number, messageId: number) =>
    fetch<{ deleted: true, deletedThread: boolean, message: CommentMessageDto | null }>(`${commentsPath(slug)}/${threadId}/replies/${messageId}`, { method: 'DELETE' }),
}
