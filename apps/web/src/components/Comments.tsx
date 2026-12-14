import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Heart, Trash2, CornerDownRight, Send, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { commentsApi } from '@/lib/api'
import { cn, formatDate } from '@/lib/utils'
import type { Comment } from '@/types'
import { useAuthStore } from '@/store/authStore'
import { useUIStore } from '@/store/uiStore'

const MAX_LENGTH = 2000
const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback

/**
 * A comment thread for one story or one chapter. Top-level comments are newest
 * first; replies are one level deep and oldest first. Every action writes to
 * the local store, so a reload keeps it.
 */
export function Comments({
  storyId,
  chapterId,
  title = 'Comments',
  onCountChange,
  className
}: {
  storyId: string
  chapterId?: string
  title?: string
  onCountChange?: (count: number) => void
  className?: string
}) {
  const { isAuthenticated, user } = useAuthStore()
  const { addToast } = useUIStore()
  const location = useLocation()

  const [items, setItems] = useState<Comment[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [draft, setDraft] = useState('')
  const [posting, setPosting] = useState(false)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [replyDraft, setReplyDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      const { data } = await commentsApi.list(storyId, chapterId)
      // A stored comment with no author (older data) cannot be shown or deleted.
      setItems(
        (data.items ?? [])
          .filter((comment) => !!comment.author)
          .map((comment) => ({
            ...comment,
            replies: (comment.replies ?? []).filter((reply) => !!reply.author)
          }))
      )
    } catch (err) {
      setFailed(true)
      addToast({ title: 'Could not load comments', description: errorText(err, ''), variant: 'error' })
    } finally {
      setLoading(false)
    }
  }, [storyId, chapterId, addToast])

  useEffect(() => {
    void load()
  }, [load])

  // The thread reports its own total so the page header stays in sync.
  const count = useMemo(
    () => items.reduce((sum, comment) => sum + 1 + (comment.replies?.length ?? 0), 0),
    [items]
  )
  useEffect(() => {
    if (!loading && !failed) onCountChange?.(count)
  }, [count, loading, failed, onCountChange])

  const signInHref = `/login?next=${encodeURIComponent(location.pathname + location.search)}`

  const makeOptimistic = (parentId?: string): Comment => ({
    _id: `pending-${crypto.randomUUID()}`,
    storyId,
    chapterId,
    parentId,
    author: {
      _id: user?._id ?? 'pending',
      username: user?.username ?? 'you',
      displayName: user?.displayName ?? 'You',
      avatar: user?.avatar
    },
    content: parentId ? replyDraft.trim() : draft.trim(),
    likeCount: 0,
    likedByMe: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  })

  const post = async (parentId?: string) => {
    const text = (parentId ? replyDraft : draft).trim()
    if (!text || posting) return

    const optimistic = makeOptimistic(parentId)
    setPosting(true)
    if (parentId) {
      setItems((prev) =>
        prev.map((comment) =>
          comment._id === parentId
            ? { ...comment, replies: [...(comment.replies ?? []), optimistic] }
            : comment
        )
      )
      setReplyDraft('')
    } else {
      setItems((prev) => [optimistic, ...prev])
      setDraft('')
    }

    try {
      const { data } = await commentsApi.create(storyId, {
        content: text,
        chapterId,
        parentId
      })
      const stored: Comment = { ...data, likedByMe: false }
      setItems((prev) =>
        parentId
          ? prev.map((comment) =>
              comment._id === parentId
                ? {
                    ...comment,
                    replies: (comment.replies ?? []).map((reply) =>
                      reply._id === optimistic._id ? stored : reply
                    )
                  }
                : comment
            )
          : prev.map((comment) => (comment._id === optimistic._id ? stored : comment))
      )
      if (parentId) setReplyTo(null)
    } catch (err) {
      // Undo the optimistic comment so the list matches what is stored.
      setItems((prev) =>
        parentId
          ? prev.map((comment) =>
              comment._id === parentId
                ? {
                    ...comment,
                    replies: (comment.replies ?? []).filter(
                      (reply) => reply._id !== optimistic._id
                    )
                  }
                : comment
            )
          : prev.filter((comment) => comment._id !== optimistic._id)
      )
      if (parentId) setReplyDraft(text)
      else setDraft(text)
      addToast({ title: 'Could not post the comment', description: errorText(err, ''), variant: 'error' })
    } finally {
      setPosting(false)
    }
  }

  const toggleLike = async (comment: Comment) => {
    if (!isAuthenticated) {
      addToast({ title: 'Sign in to like a comment', variant: 'error' })
      return
    }
    if (comment._id.startsWith('pending-')) return

    const liked = !comment.likedByMe
    const patch = (next: Comment): Comment => ({
      ...next,
      likedByMe: liked,
      likeCount: Math.max(0, next.likeCount + (liked ? 1 : -1))
    })
    const apply = (fn: (comment: Comment) => Comment) =>
      setItems((prev) =>
        prev.map((entry) =>
          entry._id === comment._id
            ? fn(entry)
            : {
                ...entry,
                replies: (entry.replies ?? []).map((reply) =>
                  reply._id === comment._id ? fn(reply) : reply
                )
              }
        )
      )

    apply(patch)
    try {
      const { data } = await commentsApi.like(comment._id)
      apply((entry) => ({ ...entry, likedByMe: data.liked, likeCount: data.likeCount }))
    } catch (err) {
      apply(patch)
      addToast({ title: 'Could not update the like', description: errorText(err, ''), variant: 'error' })
    }
  }

  const remove = async (comment: Comment) => {
    setConfirmDelete(null)
    if (comment._id.startsWith('pending-')) return

    const snapshot = items
    setItems((prev) =>
      prev
        .filter((entry) => entry._id !== comment._id)
        .map((entry) => ({
          ...entry,
          replies: (entry.replies ?? []).filter((reply) => reply._id !== comment._id)
        }))
    )
    try {
      await commentsApi.delete(comment._id)
      addToast({ title: 'Comment deleted', variant: 'success' })
    } catch (err) {
      setItems(snapshot)
      addToast({ title: 'Could not delete the comment', description: errorText(err, ''), variant: 'error' })
    }
  }

  const canDelete = (comment: Comment) =>
    isAuthenticated && !!user && comment.author._id === user._id

  const renderComment = (comment: Comment, isReply = false) =>
    !comment.author ? null : (
    <li
      key={comment._id}
      className={cn(
        'flex gap-2.5',
        isReply && 'ml-8 mt-3 pl-3 border-l border-cloudy-100'
      )}
    >
      <Avatar className="h-7 w-7 shrink-0">
        <AvatarImage src={comment.author.avatar} />
        <AvatarFallback className="text-[10px]">
          {(comment.author.displayName ?? '?').slice(0, 1)}
        </AvatarFallback>
      </Avatar>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2">
          <Link
            to={`/profile/${comment.author.username}`}
            className="text-sm font-medium hover:text-crail"
          >
            {comment.author.displayName}
          </Link>
          <span className="text-[11px] text-cloudy-400">{formatDate(comment.createdAt)}</span>
        </div>
        <p className="text-sm text-foreground/85 leading-relaxed whitespace-pre-line break-words mt-0.5">
          {comment.content}
        </p>
        <div className="flex items-center gap-3 mt-1.5 text-[11px] text-cloudy-500">
          <button
            type="button"
            onClick={() => void toggleLike(comment)}
            aria-label={comment.likedByMe ? 'Remove like from this comment' : 'Like this comment'}
            aria-pressed={!!comment.likedByMe}
            className={cn('flex items-center gap-1 hover:text-crail', comment.likedByMe && 'text-crail')}
          >
            <Heart className={cn('h-3.5 w-3.5', comment.likedByMe && 'fill-current')} />
            {comment.likeCount > 0 ? comment.likeCount : 'Like'}
          </button>

          {!isReply && (
            <button
              type="button"
              className="flex items-center gap-1 hover:text-crail"
              onClick={() => {
                setReplyTo(replyTo === comment._id ? null : comment._id)
                setReplyDraft('')
              }}
            >
              <CornerDownRight className="h-3.5 w-3.5" /> Reply
            </button>
          )}

          {canDelete(comment) &&
            (confirmDelete === comment._id ? (
              <span className="flex items-center gap-1.5">
                <span>Delete?</span>
                <button type="button" className="text-red-600 hover:underline" onClick={() => void remove(comment)}>
                  Yes
                </button>
                <button type="button" className="hover:underline" onClick={() => setConfirmDelete(null)}>
                  No
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="flex items-center gap-1 hover:text-red-600"
                onClick={() => setConfirmDelete(comment._id)}
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            ))}
        </div>

        {replyTo === comment._id && (
          <div className="mt-2">
            <Textarea
              value={replyDraft}
              maxLength={MAX_LENGTH}
              rows={2}
              className="min-h-[60px] text-sm"
              placeholder={`Reply to ${comment.author.displayName}…`}
              onChange={(event) => setReplyDraft(event.target.value)}
            />
            <div className="flex items-center gap-2 mt-1.5">
              <Button
                size="sm"
                className="gap-1"
                disabled={posting || !replyDraft.trim()}
                onClick={() => void post(comment._id)}
              >
                <Send className="h-3.5 w-3.5" /> Reply
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setReplyTo(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {!isReply && (comment.replies?.length ?? 0) > 0 && (
          <ul className="mt-1">
            {(comment.replies ?? []).map((reply) => renderComment(reply, true))}
          </ul>
        )}
      </div>
    </li>
  )

  return (
    <section className={cn('px-4', className)} aria-label={title}>
      <h2 className="font-serif text-base font-semibold mb-3 flex items-center gap-1.5">
        <MessageCircle className="h-4 w-4" />
        {title} ({count})
      </h2>

      {isAuthenticated ? (
        <div className="mb-4">
          <Textarea
            value={draft}
            maxLength={MAX_LENGTH}
            rows={2}
            className="min-h-[64px] text-sm"
            placeholder={chapterId ? 'Say something about this chapter…' : 'Say something about this story…'}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex items-center justify-between mt-1.5">
            <span className="text-[11px] text-cloudy-400">
              {draft.trim().length > 0 ? `${draft.trim().length}/${MAX_LENGTH}` : 'Be kind.'}
            </span>
            <Button
              size="sm"
              className="gap-1"
              disabled={posting || !draft.trim()}
              onClick={() => void post()}
            >
              <Send className="h-3.5 w-3.5" /> Post
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-cloudy-500 mb-4">
          <Link to={signInHref} className="text-crail font-medium hover:underline">
            Sign in
          </Link>{' '}
          to join the conversation.
        </p>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 2 }).map((_, index) => (
            <div key={index} className="h-12 rounded-lg bg-pampas-dark animate-pulse" />
          ))}
        </div>
      ) : failed ? (
        <div className="text-sm text-cloudy-500">
          Comments could not load.{' '}
          <button type="button" className="text-crail hover:underline" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-cloudy-400">
          No comments yet. {isAuthenticated ? 'Be the first.' : ''}
        </p>
      ) : (
        <ul className="space-y-4">{items.map((comment) => renderComment(comment))}</ul>
      )}
    </section>
  )
}
