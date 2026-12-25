export type CommentStatus = 'open' | 'resolved'
export type CommentFrameKind = 'image' | 'iframe'
export type CommentImageFit = 'cover' | 'contain' | 'scale-down'

export interface CommentMessageDto {
  id: number
  threadId: number
  body: string
  authorLogin: string | null
  authorName: string | null
  authorAvatarUrl: string | null
  createdAt: string
  updatedAt: string
  editedAt: string | null
  /** Set on a first message deleted under its replies, which has neither text nor author. */
  deletedAt: string | null
  canEdit: boolean
  canDelete: boolean
}

export interface CommentThreadDto {
  id: number
  deckSlug: string
  versionId: number
  versionNumber: number
  slideIndexH: number
  slideIndexV: number
  slideSlug: string | null
  slideTitle: string | null
  frameIndex: number | null
  frameKind: CommentFrameKind | null
  frameSrc: string | null
  frameLabel: string | null
  xRatio: number | null
  yRatio: number | null
  status: CommentStatus
  authorLogin: string | null
  resolvedByLogin: string | null
  resolvedAt: string | null
  createdAt: string
  updatedAt: string
  canResolve: boolean
  messages: CommentMessageDto[]
}

export interface DeckCommentsResponse {
  currentVersionId: number | null
  currentVersionNumber: number | null
  threads: CommentThreadDto[]
}

export interface CommentAnchorFrame {
  index: number
  kind: CommentFrameKind
  src: string
}

export interface CommentAnchorSlide {
  key: string
  indexH: number
  indexV: number
  ownSlug: string | null
  frames: CommentAnchorFrame[]
}

export interface ResolvedThreadPlacement {
  slideKey: string | null
  orphaned: boolean
  staleVersion: boolean
  pinState: 'exact' | 'detached' | 'none'
  matchedFrameIndex: number | null
}
