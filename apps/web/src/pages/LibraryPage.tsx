import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  BookOpen, Clock, Bookmark, Heart, PenLine, Plus, TrendingUp, Play, AlertTriangle
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import StoryRow from '@/components/discovery/StoryRow'
import { storiesApi } from '@/lib/api'
import { formatDate, formatNumber } from '@/lib/utils'
import type { LibraryItem, StoryListItem } from '@/types'
import { useUIStore } from '@/store/uiStore'

type Tab = 'reading' | 'bookmarks' | 'my-stories'
type Sort = 'recent' | 'added'

const TABS: { id: Tab; icon: React.ElementType; label: string }[] = [
  { id: 'reading', icon: Clock, label: 'Reading' },
  { id: 'bookmarks', icon: Bookmark, label: 'Bookmarks' },
  { id: 'my-stories', icon: PenLine, label: 'My Stories' }
]

const SORTS: { id: Sort; label: string; myStories: string }[] = [
  { id: 'recent', label: 'Recently read', myStories: 'Recently updated' },
  { id: 'added', label: 'Recently added', myStories: 'Newest first' }
]

const parseTab = (value: string | null): Tab =>
  value === 'bookmarks' || value === 'my-stories' ? value : 'reading'

const parseSort = (value: string | null): Sort => (value === 'added' ? 'added' : 'recent')

export default function LibraryPage() {
  // The URL is the only place the tab and sort live, so a click, a back
  // button and a shared link always agree.
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = parseTab(searchParams.get('tab'))
  const sort = parseSort(searchParams.get('sort'))

  const { addToast } = useUIStore()
  const [items, setItems] = useState<LibraryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { data } = await storiesApi.library({ tab, sort })
      setItems(data.items ?? [])
    } catch (err) {
      setItems([])
      setError(err instanceof Error ? err.message : 'The library could not load.')
    } finally {
      setLoading(false)
    }
  }, [tab, sort])

  useEffect(() => {
    void load()
  }, [load])

  const updateParams = (next: { tab?: Tab; sort?: Sort }) => {
    const params = new URLSearchParams(searchParams)
    if (next.tab) params.set('tab', next.tab)
    if (next.sort) params.set('sort', next.sort)
    setSearchParams(params, { replace: true })
  }

  const removeFromList = (id: string) => {
    setItems((prev) => prev.filter((item) => item._id !== id))
  }

  const toggleBookmark = async (item: LibraryItem) => {
    try {
      const { data } = await storiesApi.toggleBookmark(item._id)
      if (tab === 'bookmarks' && !data.bookmarked) {
        removeFromList(item._id)
        addToast({ title: 'Removed from bookmarks', variant: 'success' })
        return
      }
      setItems((prev) =>
        prev.map((entry) => (entry._id === item._id ? { ...entry, bookmarked: data.bookmarked } : entry))
      )
      addToast({
        title: data.bookmarked ? 'Added to library' : 'Removed from library',
        variant: 'success'
      })
    } catch (err) {
      addToast({
        title: 'Could not update the bookmark',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      })
    }
  }

  const toggleLike = async (item: LibraryItem) => {
    try {
      const { data } = await storiesApi.toggleLike(item._id)
      setItems((prev) =>
        prev.map((entry) =>
          entry._id === item._id
            ? {
                ...entry,
                liked: data.liked,
                likeCount: Math.max(0, entry.likeCount + (data.liked ? 1 : -1))
              }
            : entry
        )
      )
      addToast({ title: data.liked ? 'Story liked' : 'Like removed', variant: 'success' })
    } catch (err) {
      addToast({
        title: 'Could not update the like',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      })
    }
  }

  const emptyState = () => {
    if (tab === 'reading') {
      return (
        <EmptyState
          icon={BookOpen}
          title="Nothing in progress"
          description="Start reading a story to see it here"
        />
      )
    }
    if (tab === 'bookmarks') {
      return (
        <EmptyState
          icon={Bookmark}
          title="No bookmarks yet"
          description="Bookmark stories to find them later"
        />
      )
    }
    return (
      <EmptyState icon={PenLine} title="No stories yet" description="Start writing your first story today" />
    )
  }

  return (
    <div className="pb-24 md:pb-8">
      {/* Header */}
      <div className="px-4 pt-6 pb-4">
        <h1 className="font-serif text-2xl font-bold">My Library</h1>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-cloudy-200 px-4">
        {TABS.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            onClick={() => updateParams({ tab: id })}
            aria-current={tab === id ? 'page' : undefined}
            className={`flex items-center gap-2 py-3 px-4 text-sm font-medium border-b-2 transition-colors -mb-px ${
              tab === id ? 'border-crail text-crail' : 'border-transparent text-cloudy-400'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Sort */}
      <div className="px-4 mt-4 flex items-center justify-end gap-2">
        <label htmlFor="library-sort" className="text-xs text-cloudy-500">
          Sort
        </label>
        <select
          id="library-sort"
          value={sort}
          onChange={(event) => updateParams({ sort: parseSort(event.target.value) })}
          className="text-sm bg-white border border-cloudy-200 rounded-lg px-2 py-1.5"
        >
          {SORTS.map((option) => (
            <option key={option.id} value={option.id}>
              {tab === 'my-stories' ? option.myStories : option.label}
            </option>
          ))}
        </select>
      </div>

      {/* Content */}
      <div className="px-4 mt-4 space-y-2">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-cloudy-200 shimmer" />
          ))
        ) : error ? (
          <div className="text-center py-16">
            <AlertTriangle className="h-8 w-8 text-amber-500 mx-auto mb-3" />
            <h3 className="font-serif text-lg font-semibold mb-1">Library unavailable</h3>
            <p className="text-sm text-cloudy-500 mb-4">{error}</p>
            <Button variant="outline" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : tab === 'my-stories' ? (
          <>
            <Link to="/write">
              <Button className="w-full gap-2 mb-4">
                <Plus className="h-4 w-4" /> Start a new story
              </Button>
            </Link>
            {items.length === 0 ? (
              emptyState()
            ) : (
              items.map((story, i) => (
                <Link key={story._id} to={`/write/${story._id}`}>
                  <StoryRow story={story as StoryListItem} index={i} />
                </Link>
              ))
            )}
          </>
        ) : items.length === 0 ? (
          emptyState()
        ) : (
          items.map((item, index) => (
            <LibraryRow
              key={item._id}
              item={item}
              index={index}
              onToggleBookmark={() => void toggleBookmark(item)}
              onToggleLike={() => void toggleLike(item)}
            />
          ))
        )}
      </div>
    </div>
  )
}

function LibraryRow({
  item,
  index,
  onToggleBookmark,
  onToggleLike
}: {
  item: LibraryItem
  index: number
  onToggleBookmark: () => void
  onToggleLike: () => void
}) {
  const percent = item.resume?.percent ?? 0
  return (
    <motion.div
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.04 }}
      className="p-3 rounded-xl bg-white border border-cloudy-200 shadow-card"
    >
      <div className="flex gap-3">
        <Link to={`/story/${item.slug}`} className="w-14 h-20 shrink-0 rounded-lg overflow-hidden bg-pampas-dark block">
          {item.coverImage ? (
            <img src={item.coverImage} alt={item.title} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-crail-50 to-crail-100">
              <span className="font-serif text-xl font-bold text-crail-200">
                {item.title?.slice(0, 1) ?? '?'}
              </span>
            </div>
          )}
        </Link>

        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2">
            <Link to={`/story/${item.slug}`} className="flex-1 min-w-0">
              <h3 className="font-serif font-semibold text-sm leading-snug line-clamp-2">{item.title}</h3>
              <p className="text-xs text-cloudy-500 mt-0.5">
                {item.author.displayName}
                <span className="text-cloudy-300"> · </span>
                {formatNumber(item.likeCount)} likes
              </p>
            </Link>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onToggleLike}
                aria-label={item.liked ? 'Remove like' : 'Like this story'}
                aria-pressed={item.liked}
                className={`p-1.5 rounded-lg border ${item.liked ? 'border-crail text-crail bg-crail-50' : 'border-cloudy-200 text-cloudy-400'}`}
              >
                <Heart className={`h-4 w-4 ${item.liked ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onToggleBookmark}
                aria-label={item.bookmarked ? 'Remove bookmark' : 'Bookmark this story'}
                aria-pressed={item.bookmarked}
                className={`p-1.5 rounded-lg border ${item.bookmarked ? 'border-crail text-crail bg-crail-50' : 'border-cloudy-200 text-cloudy-400'}`}
              >
                <Bookmark className={`h-4 w-4 ${item.bookmarked ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>

          {item.genre.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {item.genre.slice(0, 2).map((genre) => (
                <Badge key={genre} variant="genre" className="text-[10px] px-1.5 py-0">
                  {genre}
                </Badge>
              ))}
            </div>
          )}

          {item.resume ? (
            <div className="mt-2">
              <div className="flex items-center justify-between text-[11px] text-cloudy-500 mb-1">
                <span>Chapter {item.resume.chapterNumber} · {percent}% of the story</span>
              </div>
              <div className="h-1.5 bg-cloudy-100 rounded-full overflow-hidden mb-2">
                <div className="h-full bg-crail rounded-full" style={{ width: `${percent}%` }} />
              </div>
              <Link to={`/read/${item._id}/${item.resume.chapterId}`}>
                <Button size="sm" className="w-full gap-1.5">
                  <Play className="h-3.5 w-3.5" />
                  {percent >= 100 ? 'Read again · finished' : `Resume · ${percent}% read`}
                </Button>
              </Link>
            </div>
          ) : (
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[11px] text-cloudy-400">
                Saved {formatDate(item.addedAt) || 'just now'}
              </span>
              <Link to={`/story/${item.slug}`}>
                <Button size="sm" variant="outline" className="gap-1.5">
                  <BookOpen className="h-3.5 w-3.5" /> Open story
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  )
}

function EmptyState({ icon: Icon, title, description }: {
  icon: React.ElementType; title: string; description: string
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="text-center py-16"
    >
      <div className="w-16 h-16 rounded-full bg-pampas-dark flex items-center justify-center mx-auto mb-4">
        <Icon className="h-8 w-8 text-cloudy-300" />
      </div>
      <h3 className="font-serif text-lg font-semibold mb-1">{title}</h3>
      <p className="text-sm text-cloudy-400">{description}</p>
      <Link to="/explore" className="inline-block mt-4">
        <Button variant="outline" className="gap-2">
          <TrendingUp className="h-4 w-4" /> Explore stories
        </Button>
      </Link>
    </motion.div>
  )
}
