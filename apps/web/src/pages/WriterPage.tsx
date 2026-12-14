import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ChevronLeft, Plus, Eye, EyeOff, Sparkles, Timer, BookOpen, PanelLeft, X, Check,
  PenLine, Pencil, Settings2, History, ArrowUp, ArrowDown, Trash2, Pause, Play
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { storiesApi, chaptersApi, aiApi } from '@/lib/api'
import { useAutosave } from '@/hooks/useAutosave'
import { useUIStore } from '@/store/uiStore'
import { readSprint, writeSprint, type SprintState } from '@/lib/storage'
import type { Story, ChapterListItem, Version } from '@/types'

const GENRES = ['Fantasy', 'Sci-Fi', 'Romance', 'Horror', 'Mystery', 'Thriller', 'Historical', 'Contemporary', 'Adventure', 'Drama']
const RATINGS = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'teen', label: 'Teen' },
  { value: 'mature', label: 'Mature' }
]
const STORY_STATUSES = [
  { value: 'draft', label: 'Draft' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'completed', label: 'Completed' },
  { value: 'hiatus', label: 'Hiatus' }
]
const SPRINT_GOALS = [250, 500, 1000]

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback

// ─── Small modal shell ───────────────────────────────────────────────────────
function Modal({
  title,
  children,
  onClose,
  wide
}: {
  title: string
  children: React.ReactNode
  onClose: () => void
  wide?: boolean
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <motion.div
        initial={{ scale: 0.96, opacity: 0, y: 10 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.96, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        className={`bg-white rounded-2xl shadow-paper-lg p-6 w-full ${wide ? 'max-w-xl' : 'max-w-sm'} max-h-[90vh] overflow-y-auto`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <h3 className="font-serif font-semibold text-base">{title}</h3>
          <button onClick={onClose} className="text-cloudy-400 p-1" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  )
}

// ─── New Story Modal ─────────────────────────────────────────────────────────
function NewStoryModal({ onCreated }: { onCreated: (id: string) => void }) {
  const { addToast } = useUIStore()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [genre, setGenre] = useState('')
  const [loading, setLoading] = useState(false)

  const handleCreate = async () => {
    if (!title.trim()) return
    setLoading(true)
    try {
      const form = new FormData()
      form.append('title', title)
      form.append('description', description)
      form.append('genre', genre)
      const { data } = await storiesApi.create(form)
      addToast({ title: 'Story created!', variant: 'success' })
      onCreated(data._id)
    } catch (err) {
      addToast({ title: 'Failed to create story', description: errorText(err, ''), variant: 'error' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-crail-50 border border-crail-100 flex items-center justify-center mx-auto mb-4">
            <PenLine className="h-7 w-7 text-crail" />
          </div>
          <h2 className="font-serif text-2xl font-bold">Start a new story</h2>
          <p className="text-sm text-cloudy-500 mt-1">Give your story a title to begin</p>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-sm font-medium mb-1.5 block">Story title <span className="text-crail">*</span></label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)}
              placeholder="The name of your story…" autoFocus
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()} />
          </div>
          <div>
            <label className="text-sm font-medium mb-1.5 block">Short description</label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder="What's it about? (optional)" />
          </div>
          <div>
            <label className="text-sm font-medium mb-1.5 block">Genre</label>
            <Input value={genre} onChange={(e) => setGenre(e.target.value)}
              placeholder="Fantasy, Romance, Sci-Fi… (optional)" />
          </div>
          <Button className="w-full gap-2 mt-2" onClick={handleCreate}
            disabled={!title.trim() || loading}>
            {loading ? 'Creating…' : <><Check className="h-4 w-4" /> Create story</>}
          </Button>
        </div>
      </motion.div>
    </div>
  )
}

// ─── New Chapter Modal ───────────────────────────────────────────────────────
function NewChapterModal({
  chapterNumber,
  onConfirm,
  onCancel
}: {
  chapterNumber: number
  onConfirm: (title: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(`Chapter ${chapterNumber}`)

  const handleSubmit = () => {
    if (!title.trim()) return
    onConfirm(title.trim())
  }

  return (
    <Modal title="New chapter" onClose={onCancel}>
      <p className="text-xs text-cloudy-400 mb-3">Chapter {chapterNumber}</p>
      <label className="text-sm font-medium mb-1.5 block">Chapter title</label>
      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="e.g. The Beginning, Arrival, Part One…"
        autoFocus
        onKeyDown={(e) => {
          if (e.key === 'Enter') handleSubmit()
        }}
      />
      <p className="text-xs text-cloudy-400 mt-1">You can change this at any time from the editor.</p>
      <div className="flex gap-2 pt-4">
        <Button variant="outline" className="flex-1" onClick={onCancel}>Cancel</Button>
        <Button className="flex-1 gap-1" onClick={handleSubmit} disabled={!title.trim()}>
          <Plus className="h-4 w-4" /> Create
        </Button>
      </div>
    </Modal>
  )
}

// ─── Rename Chapter Modal ────────────────────────────────────────────────────
function RenameChapterModal({
  currentTitle,
  onConfirm,
  onCancel
}: {
  currentTitle: string
  onConfirm: (title: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(currentTitle)

  return (
    <Modal title="Rename chapter" onClose={onCancel}>
      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === 'Enter' && title.trim()) onConfirm(title.trim())
        }}
      />
      <div className="flex gap-2 mt-4">
        <Button variant="outline" className="flex-1" onClick={onCancel}>Cancel</Button>
        <Button className="flex-1" onClick={() => title.trim() && onConfirm(title.trim())}
          disabled={!title.trim()}>
          <Check className="h-4 w-4 mr-1" /> Save
        </Button>
      </div>
    </Modal>
  )
}

// ─── Story settings ──────────────────────────────────────────────────────────
function StorySettingsModal({
  story,
  onSaved,
  onClose
}: {
  story: Story
  onSaved: (story: Story) => void
  onClose: () => void
}) {
  const { addToast } = useUIStore()
  const [title, setTitle] = useState(story.title)
  const [description, setDescription] = useState(story.description)
  const [genres, setGenres] = useState<string[]>(story.genre)
  const [tags, setTags] = useState(story.tags.join(', '))
  const [language, setLanguage] = useState(story.language)
  const [rating, setRating] = useState(story.contentRating)
  const [status, setStatus] = useState(story.status)
  const [cover, setCover] = useState(story.coverImage ?? '')
  const [saving, setSaving] = useState(false)

  const toggleGenre = (genre: string) => {
    setGenres((current) =>
      current.includes(genre) ? current.filter((entry) => entry !== genre) : [...current, genre]
    )
  }

  const pickCover = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      addToast({ title: 'Cover is too large', description: 'Use an image under 2 MB.', variant: 'error' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => setCover(String(reader.result ?? ''))
    reader.onerror = () => addToast({ title: 'Could not read that image', variant: 'error' })
    reader.readAsDataURL(file)
  }

  const save = async () => {
    if (!title.trim()) {
      addToast({ title: 'A story needs a title', variant: 'error' })
      return
    }
    setSaving(true)
    try {
      const form = new FormData()
      form.append('title', title)
      form.append('description', description)
      form.append('genre', genres.join(', '))
      form.append('tags', tags)
      form.append('language', language)
      form.append('contentRating', rating)
      form.append('status', status)
      form.append('coverImage', cover)
      const { data } = await storiesApi.update(story._id, form)
      onSaved(data)
      addToast({ title: 'Story settings saved', variant: 'success' })
      onClose()
    } catch (err) {
      addToast({
        title: "Couldn't save story settings",
        description: errorText(err, ''),
        variant: 'error'
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Story settings" onClose={onClose} wide>
      <div className="space-y-4">
        <div>
          <label className="text-sm font-medium mb-1.5 block">Title</label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>

        <div>
          <label className="text-sm font-medium mb-1.5 block">Description</label>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
        </div>

        <div>
          <label className="text-sm font-medium mb-1.5 block">Genres</label>
          <div className="flex flex-wrap gap-2">
            {GENRES.map((genre) => (
              <button
                key={genre}
                onClick={() => toggleGenre(genre)}
                aria-pressed={genres.includes(genre)}
                className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                  genres.includes(genre)
                    ? 'bg-crail text-white border-crail'
                    : 'bg-white border-cloudy-200 text-foreground'
                }`}
              >
                {genre}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-sm font-medium mb-1.5 block">Tags</label>
          <Input value={tags} onChange={(e) => setTags(e.target.value)}
            placeholder="slow burn, found family, magic archives" />
          <p className="text-xs text-cloudy-400 mt-1">Separate tags with commas.</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-sm font-medium mb-1.5 block">Rating</label>
            <select
              value={rating}
              onChange={(e) => setRating(e.target.value as Story['contentRating'])}
              className="w-full h-10 rounded-lg border border-cloudy-200 bg-white px-3 text-sm"
            >
              {RATINGS.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-sm font-medium mb-1.5 block">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as Story['status'])}
              className="w-full h-10 rounded-lg border border-cloudy-200 bg-white px-3 text-sm"
            >
              {STORY_STATUSES.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="text-sm font-medium mb-1.5 block">Language</label>
          <Input value={language} onChange={(e) => setLanguage(e.target.value)} />
        </div>

        <div>
          <label className="text-sm font-medium mb-1.5 block">Cover</label>
          <div className="flex items-center gap-3">
            {cover ? (
              <img src={cover} alt="Story cover" className="w-14 h-20 rounded-lg object-cover border border-cloudy-200" />
            ) : (
              <div className="w-14 h-20 rounded-lg bg-pampas-dark border border-cloudy-200" />
            )}
            <div>
              <input
                type="file"
                accept="image/*"
                onChange={pickCover}
                className="block text-xs text-cloudy-500 file:mr-3 file:rounded-lg file:border-0 file:bg-crail-50 file:px-3 file:py-1.5 file:text-crail file:text-xs"
              />
              <p className="text-xs text-cloudy-400 mt-1">JPG, PNG or WebP. Max 2 MB.</p>
            </div>
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <Button variant="outline" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button className="flex-1 gap-1" onClick={save} disabled={saving}>
            <Check className="h-4 w-4" /> {saving ? 'Saving…' : 'Save settings'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// ─── Chapter panel: schedule and version history ─────────────────────────────
function ChapterPanel({
  chapter,
  versions,
  onPublish,
  onUnpublish,
  onSchedule,
  onRestore,
  onClose
}: {
  chapter: ChapterListItem
  versions: Version[]
  onPublish: () => Promise<void>
  onUnpublish: () => Promise<void>
  onSchedule: (at: string | null) => Promise<void>
  onRestore: (versionId: string) => Promise<void>
  onClose: () => void
}) {
  const [scheduleAt, setScheduleAt] = useState(
    chapter.scheduledAt ? chapter.scheduledAt.slice(0, 16) : ''
  )
  const [busy, setBusy] = useState(false)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Chapter ${chapter.number} publishing`} onClose={onClose} wide>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-pampas">
          <div>
            <p className="text-sm font-medium">{chapter.title}</p>
            <p className="text-xs text-cloudy-400">
              {chapter.isPublished
                ? chapter.scheduledAt
                  ? `Scheduled for ${new Date(chapter.scheduledAt).toLocaleString()}`
                  : 'Published'
                : 'Draft — only you can see it'}
            </p>
          </div>
          {chapter.isPublished ? (
            <Button size="sm" variant="outline" className="gap-1"
              disabled={busy}
              onClick={() => run(onUnpublish)}>
              <EyeOff className="h-4 w-4" /> Unpublish
            </Button>
          ) : (
            <Button size="sm" className="gap-1" disabled={busy} onClick={() => run(onPublish)}>
              <Eye className="h-4 w-4" /> Publish now
            </Button>
          )}
        </div>

        <div>
          <label className="text-sm font-medium mb-1.5 block">Schedule publish</label>
          <div className="flex gap-2">
            <input
              type="datetime-local"
              value={scheduleAt}
              onChange={(e) => setScheduleAt(e.target.value)}
              className="flex-1 h-10 rounded-lg border border-cloudy-200 bg-white px-3 text-sm"
            />
            <Button size="sm" disabled={!scheduleAt || busy}
              onClick={() => run(() => onSchedule(scheduleAt))}>
              Schedule
            </Button>
            <Button size="sm" variant="outline" disabled={!chapter.scheduledAt || busy}
              onClick={() => run(async () => {
                await onSchedule(null)
                setScheduleAt('')
              })}>
              Clear
            </Button>
          </div>
          <p className="text-xs text-cloudy-400 mt-1">
            A scheduled chapter is visible only when its time arrives.
          </p>
        </div>

        <div>
          <p className="text-sm font-medium mb-2">Version history</p>
          {versions.length === 0 ? (
            <p className="text-xs text-cloudy-400">
              Each publish stores a snapshot here, so you can restore an older draft.
            </p>
          ) : (
            <ul className="space-y-2">
              {versions.map((version) => (
                <li key={version._id}
                  className="flex items-center justify-between gap-3 p-2 rounded-lg border border-cloudy-100">
                  <div>
                    <p className="text-sm">Version {version.versionNumber}</p>
                    <p className="text-xs text-cloudy-400">
                      {new Date(version.createdAt).toLocaleString()} · {version.wordCount} words
                    </p>
                  </div>
                  <Button size="sm" variant="outline" disabled={busy}
                    onClick={() => run(() => onRestore(version._id))}>
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ─── Writing assist (simulated, local only) ──────────────────────────────────
function AssistModal({
  storyId,
  chapterId,
  content,
  existingTags,
  onStorySaved,
  onClose
}: {
  storyId: string
  chapterId: string
  content: string
  /** Tags the story already has. Suggestions add to these, never replace them. */
  existingTags: string[]
  onStorySaved: (story: Story) => void
  onClose: () => void
}) {
  const { addToast } = useUIStore()
  const available = useMemo(
    () => new Set(existingTags.map((tag) => tag.trim().toLowerCase())),
    [existingTags]
  )
  const [tags, setTags] = useState<string[]>([])
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState<'tags' | 'summary' | null>(null)

  // The story keeps every tag it had; new suggestions are added to the end.
  const mergedTags = [
    ...existingTags,
    ...tags.filter((tag) => !available.has(tag.toLowerCase()))
  ]

  const suggestTags = async () => {
    setBusy('tags')
    try {
      const { data } = await aiApi.generateTags(content)
      setTags(data.tags ?? [])
    } catch (err) {
      addToast({ title: 'Could not suggest tags', description: errorText(err, ''), variant: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const saveTags = async () => {
    if (mergedTags.length === 0) return
    setBusy('tags')
    try {
      const form = new FormData()
      form.append('tags', mergedTags.join(', '))
      const { data } = await storiesApi.update(storyId, form)
      onStorySaved(data)
      addToast({
        title: 'Tags saved to the story',
        description: `${mergedTags.length} tags, keeping the ones you had.`,
        variant: 'success'
      })
      setTags([])
    } catch (err) {
      addToast({ title: 'Could not save tags', description: errorText(err, ''), variant: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const writeRecap = async () => {
    setBusy('summary')
    try {
      const { data } = await aiApi.previouslySummary(content)
      setSummary(data.summary)
    } catch (err) {
      addToast({ title: 'Could not write a recap', description: errorText(err, ''), variant: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const saveRecap = async () => {
    if (!summary.trim()) return
    setBusy('summary')
    try {
      await chaptersApi.update(storyId, chapterId, { authorNote: summary.trim() })
      addToast({ title: 'Recap saved as the author note', variant: 'success' })
    } catch (err) {
      addToast({ title: 'Could not save the recap', description: errorText(err, ''), variant: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal title="Writing assist" onClose={onClose} wide>
      <p className="text-xs text-cloudy-400 mb-4">
        These suggestions are generated in this browser with no AI service. Nothing leaves your device.
      </p>

      <div className="space-y-4">
        <div className="p-3 rounded-xl border border-cloudy-100">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Story tags</p>
            <Button size="sm" variant="outline" className="gap-1"
              disabled={busy !== null || !content.trim()} onClick={suggestTags}>
              <Sparkles className="h-3.5 w-3.5" /> Suggest
            </Button>
          </div>
          {existingTags.length > 0 && (
            <div className="mt-3">
              <p className="text-[11px] text-cloudy-400 mb-1">On the story now</p>
              <div className="flex flex-wrap gap-1.5">
                {existingTags.map((tag) => (
                  <span key={tag} className="text-xs bg-pampas-dark text-cloudy-600 px-2 py-1 rounded-full">
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {tags.length > 0 && (
            <>
              <p className="text-[11px] text-cloudy-400 mt-3 mb-1">New suggestions</p>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const duplicate = available.has(tag.toLowerCase())
                  return (
                    <button
                      key={tag}
                      type="button"
                      title={duplicate ? 'Already on the story' : 'Remove this suggestion'}
                      onClick={() => setTags((prev) => prev.filter((entry) => entry !== tag))}
                      className={`text-xs px-2 py-1 rounded-full border ${
                        duplicate
                          ? 'border-dashed border-cloudy-300 text-cloudy-400'
                          : 'bg-crail-50 border-crail-100 text-crail'
                      }`}
                    >
                      #{tag}{duplicate ? ' (already added)' : ' \u00d7'}
                    </button>
                  )
                })}
              </div>
              <Button size="sm" className="mt-3 gap-1" disabled={busy !== null} onClick={saveTags}>
                <Check className="h-3.5 w-3.5" /> Save tags ({mergedTags.length})
              </Button>
            </>
          )}
        </div>

        <div className="p-3 rounded-xl border border-cloudy-100">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Previously, in this chapter</p>
            <Button size="sm" variant="outline" className="gap-1"
              disabled={busy !== null || !content.trim()} onClick={writeRecap}>
              <Sparkles className="h-3.5 w-3.5" /> Write
            </Button>
          </div>
          {summary && (
            <>
              <p className="text-sm text-foreground/80 mt-3">{summary}</p>
              <Button size="sm" className="mt-3 gap-1" disabled={busy !== null} onClick={saveRecap}>
                <Check className="h-3.5 w-3.5" /> Save as author note
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ─── Main WriterPage ─────────────────────────────────────────────────────────
export default function WriterPage() {
  const { storyId: paramStoryId } = useParams<{ storyId: string }>()
  const navigate = useNavigate()
  const { addToast } = useUIStore()

  const [storyId, setStoryId] = useState<string | null>(paramStoryId ?? null)
  const [story, setStory] = useState<Story | null>(null)
  const [chapters, setChapters] = useState<ChapterListItem[]>([])
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [wordCount, setWordCount] = useState(0)
  const [sidebarOpen, setSidebarOpen] = useState(false)

  // Modal states
  const [showNewChapter, setShowNewChapter] = useState(false)
  const [renamingChapterId, setRenamingChapterId] = useState<string | null>(null)
  const [showStorySettings, setShowStorySettings] = useState(false)
  const [showChapterPanel, setShowChapterPanel] = useState(false)
  const [showAssist, setShowAssist] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ChapterListItem | null>(null)
  const [versions, setVersions] = useState<Version[]>([])
  const renamingChapter = chapters.find((c) => c._id === renamingChapterId)
  const activeChapter = chapters.find((c) => c._id === activeChapterId)

  // Sprint
  const [showSprint, setShowSprint] = useState(false)
  const [sprint, setSprint] = useState<SprintState | null>(() => readSprint())
  const [, setTick] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // One debounced save for the whole screen. It flushes on unmount, so leaving
  // the editor never loses the last keystrokes.
  const autosave = useAutosave(async () => {
    if (!storyId || !activeChapterId) return
    const { data } = await chaptersApi.update(storyId, activeChapterId, { title, content, wordCount })
    setChapters((prev) =>
      prev.map((chapter) =>
        chapter._id === activeChapterId
          ? { ...chapter, title: data.title, wordCount: data.wordCount }
          : chapter
      )
    )
  })

  const saveLabel =
    autosave.status === 'saving' ? 'Saving…'
      : autosave.status === 'error' ? "Couldn't save"
        : autosave.status === 'pending' ? 'Unsaved changes'
          : autosave.status === 'saved' ? 'Saved'
            : 'Auto-saved'

  useEffect(() => {
    if (autosave.status === 'error' && autosave.error) {
      addToast({ title: "Couldn't save", description: autosave.error, variant: 'error' })
    }
  }, [autosave.status, autosave.error, addToast])

  useEffect(() => {
    if (!storyId) return
    const load = async () => {
      try {
        const [storyRes, chapRes] = await Promise.all([
          storiesApi.bySlug(storyId),
          chaptersApi.list(storyId)
        ])
        setStory(storyRes.data)
        const items: ChapterListItem[] = chapRes.data.items ?? []
        setChapters(items)
        if (items.length > 0 && !activeChapterId) {
          loadChapter(items[items.length - 1]._id)
        }
      } catch (err) {
        addToast({ title: 'Failed to load story', description: errorText(err, ''), variant: 'error' })
      }
    }
    load()
  }, [storyId])

  useEffect(() => {
    if (!sprint?.active || sprint.paused) return
    const timer = setInterval(() => setTick((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [sprint?.active, sprint?.paused])

  const loadChapter = async (chapterId: string) => {
    if (!storyId) return
    await autosave.flush()
    try {
      const { data } = await chaptersApi.get(storyId, chapterId)
      setActiveChapterId(data._id)
      setTitle(data.title ?? '')
      setContent(data.content ?? '')
      setWordCount(data.wordCount ?? 0)
      setSidebarOpen(false)
    } catch (err) {
      addToast({ title: 'Failed to load chapter', description: errorText(err, ''), variant: 'error' })
    }
  }

  const handleContentChange = (value: string) => {
    setContent(value)
    setWordCount(value.trim().split(/\s+/).filter(Boolean).length)
    autosave.schedule()
  }

  const clearEditor = () => {
    setActiveChapterId(null)
    setTitle('')
    setContent('')
    setWordCount(0)
  }

  const refreshChapters = async () => {
    if (!storyId) return
    const { data } = await chaptersApi.list(storyId)
    setChapters(data.items ?? [])
  }

  // Called when user confirms the new-chapter modal
  const createChapter = async (chapterTitle: string) => {
    if (!storyId) return
    setShowNewChapter(false)
    await autosave.flush()
    try {
      const { data } = await chaptersApi.create(storyId, {
        number: chapters.length + 1,
        title: chapterTitle,
        content: ''
      })
      setChapters((prev) => [...prev, data])
      setActiveChapterId(data._id)
      setTitle(chapterTitle)
      setContent('')
      setWordCount(0)
      setSidebarOpen(false)
      addToast({ title: `"${chapterTitle}" created`, variant: 'success' })
      setTimeout(() => textareaRef.current?.focus(), 200)
    } catch (err) {
      addToast({ title: 'Failed to create chapter', description: errorText(err, ''), variant: 'error' })
    }
  }

  // Called when user renames a chapter from the sidebar
  const renameChapter = async (chapterId: string, newTitle: string) => {
    if (!storyId) return
    setRenamingChapterId(null)
    try {
      await chaptersApi.update(storyId, chapterId, { title: newTitle })
      setChapters((prev) =>
        prev.map((c) => c._id === chapterId ? { ...c, title: newTitle } : c)
      )
      if (chapterId === activeChapterId) setTitle(newTitle)
      addToast({ title: 'Chapter renamed', variant: 'success' })
    } catch (err) {
      addToast({ title: 'Failed to rename', description: errorText(err, ''), variant: 'error' })
    }
  }

  const publishChapter = async () => {
    if (!storyId || !activeChapterId) return
    await autosave.flush()
    try {
      const { data } = await chaptersApi.publish(storyId, activeChapterId)
      setChapters((prev) =>
        prev.map((c) => c._id === activeChapterId
          ? { ...c, isPublished: data.isPublished, publishedAt: data.publishedAt, scheduledAt: data.scheduledAt }
          : c)
      )
      addToast({ title: 'Chapter published', variant: 'success' })
    } catch (err) {
      addToast({ title: 'Not published', description: errorText(err, ''), variant: 'error' })
    }
  }

  const unpublishChapter = async () => {
    if (!storyId || !activeChapterId) return
    try {
      const { data } = await chaptersApi.unpublish(storyId, activeChapterId)
      setChapters((prev) =>
        prev.map((c) => c._id === activeChapterId
          ? { ...c, isPublished: data.isPublished, publishedAt: data.publishedAt, scheduledAt: data.scheduledAt }
          : c)
      )
      addToast({ title: 'Chapter unpublished', variant: 'success' })
    } catch (err) {
      addToast({ title: 'Not unpublished', description: errorText(err, ''), variant: 'error' })
    }
  }

  const moveChapter = async (chapterId: string, direction: 'up' | 'down') => {
    if (!storyId) return
    await autosave.flush()
    try {
      await chaptersApi.reorder(storyId, chapterId, direction)
      await refreshChapters()
    } catch (err) {
      addToast({ title: 'Could not reorder', description: errorText(err, ''), variant: 'error' })
    }
  }

  const deleteChapter = async () => {
    if (!storyId || !deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      await chaptersApi.remove(storyId, target._id)
      await refreshChapters()
      if (target._id === activeChapterId) clearEditor()
      addToast({ title: `"${target.title}" deleted`, variant: 'success' })
    } catch (err) {
      addToast({ title: 'Could not delete the chapter', description: errorText(err, ''), variant: 'error' })
    }
  }

  const openChapterPanel = async () => {
    if (!storyId || !activeChapterId) return
    await autosave.flush()
    setShowChapterPanel(true)
    try {
      const { data } = await chaptersApi.versions(storyId, activeChapterId)
      setVersions(data.items ?? [])
    } catch (err) {
      setVersions([])
      addToast({ title: 'Could not load versions', description: errorText(err, ''), variant: 'error' })
    }
  }

  const scheduleChapter = async (at: string | null) => {
    if (!storyId || !activeChapterId) return
    await autosave.flush()
    try {
      const { data } = await chaptersApi.schedule(storyId, activeChapterId, at ? new Date(at).toISOString() : null)
      setChapters((prev) =>
        prev.map((c) => c._id === activeChapterId
          ? { ...c, isPublished: data.isPublished, publishedAt: data.publishedAt, scheduledAt: data.scheduledAt }
          : c)
      )
      addToast({
        title: at ? 'Chapter scheduled' : 'Schedule cleared',
        variant: 'success'
      })
    } catch (err) {
      addToast({ title: 'Schedule not saved', description: errorText(err, ''), variant: 'error' })
    }
  }

  const restoreVersion = async (versionId: string) => {
    if (!storyId || !activeChapterId) return
    try {
      const { data } = await chaptersApi.restoreVersion(storyId, activeChapterId, versionId)
      setTitle(data.title)
      setContent(data.content)
      setWordCount(data.wordCount)
      await refreshChapters()
      addToast({ title: 'Version restored', variant: 'success' })
    } catch (err) {
      addToast({ title: 'Could not restore that version', description: errorText(err, ''), variant: 'error' })
    }
  }

  // ── Sprint ─────────────────────────────────────────────────────────────────
  const elapsedSeconds = sprint
    ? Math.max(0, Math.round(
      sprint.elapsedSeconds + (sprint.runningSince ? (Date.now() - sprint.runningSince) / 1000 : 0)
    ))
    : 0
  const sprintWords = sprint && sprint.chapterId === activeChapterId
    ? Math.max(0, wordCount - sprint.baselineWords)
    : 0

  const updateSprint = (next: SprintState | null) => {
    setSprint(next)
    writeSprint(next)
  }

  const startSprint = (goal: number) => {
    if (!activeChapterId) {
      addToast({ title: 'Open a chapter before you start a sprint', variant: 'error' })
      return
    }
    updateSprint({
      chapterId: activeChapterId,
      active: true,
      paused: false,
      elapsedSeconds: 0,
      runningSince: Date.now(),
      baselineWords: wordCount,
      goal
    })
  }

  const pauseSprint = () => {
    if (!sprint) return
    updateSprint({
      ...sprint,
      paused: true,
      elapsedSeconds,
      runningSince: null
    })
  }

  const resumeSprint = () => {
    if (!sprint) return
    updateSprint({ ...sprint, paused: false, runningSince: Date.now() })
  }

  const stopSprint = () => {
    if (sprint) {
      addToast({
        title: `Sprint finished: ${sprintWords} words in ${fmtTime(elapsedSeconds)}`,
        variant: 'success'
      })
    }
    updateSprint(null)
  }

  const fmtTime = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`

  // ── Sidebar ────────────────────────────────────────────────────────────────
  const Sidebar = (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-3 border-b border-cloudy-100 shrink-0">
        <span className="text-xs font-semibold text-cloudy-400 uppercase tracking-wide">
          Chapters ({chapters.length})
        </span>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            className="h-7 gap-1 text-xs"
            onClick={() => setShowNewChapter(true)}
          >
            <Plus className="h-3 w-3" /> Add
          </Button>
          <button className="sm:hidden ml-1 text-cloudy-400" aria-label="Close chapter list"
            onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Chapter list */}
      <div className="flex-1 overflow-y-auto py-1">
        {chapters.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <BookOpen className="h-8 w-8 text-cloudy-200 mx-auto mb-3" />
            <p className="text-sm font-medium text-foreground mb-1">No chapters yet</p>
            <p className="text-xs text-cloudy-400 mb-4">
              Add your first chapter to start writing
            </p>
            <Button size="sm" className="gap-1 w-full" onClick={() => setShowNewChapter(true)}>
              <Plus className="h-3 w-3" /> New chapter
            </Button>
          </div>
        ) : (
          chapters.map((ch, index) => {
            const isActive = activeChapterId === ch._id

            return (
              <div
                key={ch._id}
                className={`group relative flex items-stretch border-b border-cloudy-50 last:border-0 ${
                  isActive ? 'bg-crail-50' : ''
                }`}
              >
                {/* Chapter button */}
                <button
                  onClick={() => loadChapter(ch._id)}
                  className={`flex-1 text-left pl-3 pr-2 py-2.5 text-sm transition-colors ${
                    isActive ? 'text-crail' : 'text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="flex-1 truncate font-medium">{ch.title}</span>
                    {ch.isPublished && (
                      <span className="w-1.5 h-1.5 rounded-full bg-green-400 shrink-0" title="Published" />
                    )}
                  </div>
                  <span className="text-[11px] text-cloudy-400 mt-0.5 block">
                    Ch. {ch.number} · {ch.wordCount.toLocaleString()} words
                    {ch.scheduledAt ? ` · scheduled` : ''}
                  </span>
                </button>

                {/* Row actions: reorder, rename, delete */}
                <div className="flex items-center gap-0.5 pr-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    onClick={() => moveChapter(ch._id, 'up')}
                    disabled={index === 0}
                    className="p-1 rounded text-cloudy-400 disabled:opacity-30"
                    aria-label={`Move ${ch.title} up`}
                    title="Move up"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => moveChapter(ch._id, 'down')}
                    disabled={index === chapters.length - 1}
                    className="p-1 rounded text-cloudy-400 disabled:opacity-30"
                    aria-label={`Move ${ch.title} down`}
                    title="Move down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setRenamingChapterId(ch._id)}
                    className="p-1 rounded text-cloudy-400"
                    aria-label={`Rename ${ch.title}`}
                    title="Rename"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setDeleteTarget(ch)}
                    className="p-1 rounded text-cloudy-400 hover:text-red-600"
                    aria-label={`Delete ${ch.title}`}
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-white">
      {/* Modals */}
      <AnimatePresence>
        {showNewChapter && (
          <NewChapterModal
            chapterNumber={chapters.length + 1}
            onConfirm={createChapter}
            onCancel={() => setShowNewChapter(false)}
          />
        )}
        {renamingChapterId && renamingChapter && (
          <RenameChapterModal
            currentTitle={renamingChapter.title}
            onConfirm={(t) => renameChapter(renamingChapterId, t)}
            onCancel={() => setRenamingChapterId(null)}
          />
        )}
        {showStorySettings && story && (
          <StorySettingsModal
            story={story}
            onSaved={setStory}
            onClose={() => setShowStorySettings(false)}
          />
        )}
        {showChapterPanel && activeChapter && (
          <ChapterPanel
            chapter={activeChapter}
            versions={versions}
            onPublish={publishChapter}
            onUnpublish={unpublishChapter}
            onSchedule={scheduleChapter}
            onRestore={restoreVersion}
            onClose={() => setShowChapterPanel(false)}
          />
        )}
        {showAssist && storyId && activeChapterId && (
          <AssistModal
            storyId={storyId}
            chapterId={activeChapterId}
            content={content}
            existingTags={story?.tags ?? []}
            onStorySaved={setStory}
            onClose={() => setShowAssist(false)}
          />
        )}
        {deleteTarget && (
          <Modal title="Delete chapter" onClose={() => setDeleteTarget(null)}>
            <p className="text-sm text-cloudy-600">
              Delete “{deleteTarget.title}”? Its text and version history are removed for good.
              The other chapters are renumbered.
            </p>
            <div className="flex gap-2 mt-5">
              <Button variant="outline" className="flex-1" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button variant="destructive" className="flex-1 gap-1" onClick={deleteChapter}>
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* ── Toolbar ── */}
      <div className="flex items-center gap-2 px-3 h-12 border-b border-cloudy-200 bg-white shrink-0">
        <Button size="sm" variant="ghost" onClick={() => navigate(-1)}
          className="gap-1 -ml-1 shrink-0">
          <ChevronLeft className="h-4 w-4" />
          <span className="hidden sm:inline max-w-[120px] truncate">
            {story?.title ?? 'Stories'}
          </span>
        </Button>

        {storyId && (
          <Button size="icon" variant="ghost"
            className="sm:hidden h-8 w-8 shrink-0"
            aria-label="Open chapter list"
            onClick={() => setSidebarOpen(true)}>
            <PanelLeft className="h-4 w-4" />
          </Button>
        )}

        <div className="flex-1 min-w-0 text-center">
          {storyId && activeChapterId && (
            <span className={`text-xs truncate hidden sm:inline ${autosave.status === 'error' ? 'text-red-600' : 'text-cloudy-400'}`}>
              {saveLabel}
            </span>
          )}
        </div>

        {/* Sprint */}
        <div className="relative shrink-0">
          <Button size="sm" variant={sprint?.active ? 'default' : 'ghost'} className="gap-1"
            aria-expanded={showSprint}
            onClick={() => setShowSprint((open) => !open)}>
            <Timer className="h-4 w-4" />
            <span className="hidden sm:inline">
              {sprint?.active ? fmtTime(elapsedSeconds) : 'Sprint'}
            </span>
          </Button>

          <AnimatePresence>
            {showSprint && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="absolute right-0 top-11 z-40 w-64 p-3 bg-white border border-cloudy-200 rounded-xl shadow-paper-lg"
              >
                {sprint?.active ? (
                  <>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-mono">{fmtTime(elapsedSeconds)}</span>
                      <span className={sprintWords >= sprint.goal ? 'text-green-600 font-semibold' : 'text-crail font-semibold'}>
                        {sprintWords} / {sprint.goal}
                      </span>
                    </div>
                    <div className="h-1.5 bg-cloudy-100 rounded-full overflow-hidden mt-2">
                      <div className="h-full bg-crail"
                        style={{ width: `${Math.min(100, (sprintWords / Math.max(1, sprint.goal)) * 100)}%` }} />
                    </div>
                    {sprint.chapterId !== activeChapterId && (
                      <p className="text-xs text-cloudy-400 mt-2">
                        This sprint started on another chapter, so the word count pauses here.
                      </p>
                    )}
                    <div className="flex gap-2 mt-3">
                      <Button size="sm" variant="outline" className="flex-1 gap-1"
                        onClick={sprint.paused ? resumeSprint : pauseSprint}>
                        {sprint.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                        {sprint.paused ? 'Resume' : 'Pause'}
                      </Button>
                      <Button size="sm" className="flex-1" onClick={stopSprint}>Stop</Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium mb-2">Start a sprint</p>
                    <p className="text-xs text-cloudy-400 mb-3">
                      Word count starts from now, so only new words count.
                    </p>
                    <div className="flex gap-2">
                      {SPRINT_GOALS.map((goal) => (
                        <Button key={goal} size="sm" variant="outline" className="flex-1"
                          onClick={() => { startSprint(goal); setShowSprint(false) }}>
                          {goal}
                        </Button>
                      ))}
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Writing assist */}
        {storyId && activeChapterId && (
          <Button size="sm" variant="ghost" className="gap-1 shrink-0"
            onClick={() => setShowAssist(true)} disabled={!content.trim()}>
            <Sparkles className="h-4 w-4" />
            <span className="hidden sm:inline">Assist</span>
          </Button>
        )}

        {/* Story settings */}
        {storyId && story && (
          <Button size="sm" variant="ghost" className="gap-1 shrink-0"
            aria-label="Story settings"
            onClick={() => setShowStorySettings(true)}>
            <Settings2 className="h-4 w-4" />
            <span className="hidden sm:inline">Story</span>
          </Button>
        )}

        {/* Publish / unpublish */}
        {activeChapterId && (
          <Button size="sm" className="gap-1 shrink-0"
            variant={activeChapter?.isPublished ? 'outline' : 'default'}
            onClick={activeChapter?.isPublished ? unpublishChapter : publishChapter}>
            {activeChapter?.isPublished ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            <span className="hidden sm:inline">{activeChapter?.isPublished ? 'Unpublish' : 'Publish'}</span>
          </Button>
        )}
      </div>

      {/* ── Body ── */}
      <div className="flex flex-1 overflow-hidden">
        {/* Desktop sidebar */}
        {storyId && (
          <aside className="hidden sm:flex flex-col w-56 shrink-0 border-r border-cloudy-200 bg-white overflow-hidden">
            {Sidebar}
          </aside>
        )}

        {/* Mobile sidebar overlay */}
        <AnimatePresence>
          {sidebarOpen && storyId && (
            <>
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="fixed inset-0 z-40 bg-black/30"
                onClick={() => setSidebarOpen(false)} />
              <motion.div
                initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }}
                transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                className="fixed left-0 top-0 bottom-0 z-50 w-72 bg-white border-r border-cloudy-200 flex flex-col overflow-hidden">
                {Sidebar}
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* ── Main editor ── */}
        <div className="flex-1 flex flex-col overflow-hidden bg-pampas">
          {!storyId && (
            <NewStoryModal onCreated={(id) => {
              setStoryId(id)
              navigate(`/write/${id}`, { replace: true })
            }} />
          )}

          {storyId && !activeChapterId && (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <BookOpen className="h-12 w-12 text-cloudy-300 mb-4" />
              <h3 className="font-serif text-xl font-semibold mb-2">
                {chapters.length === 0 ? 'No chapters yet' : 'Select a chapter'}
              </h3>
              <p className="text-sm text-cloudy-400 mb-6">
                {chapters.length === 0
                  ? 'Create your first chapter to start writing'
                  : 'Pick a chapter from the sidebar to edit'}
              </p>
              <div className="flex gap-3 flex-wrap justify-center">
                <Button onClick={() => setShowNewChapter(true)} className="gap-2">
                  <Plus className="h-4 w-4" /> New chapter
                </Button>
                {chapters.length > 0 && (
                  <Button variant="outline" className="gap-2 sm:hidden"
                    onClick={() => setSidebarOpen(true)}>
                    <PanelLeft className="h-4 w-4" /> View chapters
                  </Button>
                )}
              </div>
            </div>
          )}

          {storyId && activeChapterId && (
            <>
              {/* Title bar — inline editing with rename and publishing controls */}
              <div className="px-4 md:px-8 pt-5 pb-2 bg-pampas">
                <div className="flex items-center gap-2 mb-1">
                  <input
                    value={title}
                    onChange={(e) => { setTitle(e.target.value); autosave.schedule() }}
                    placeholder="Chapter title…"
                    aria-label="Chapter title"
                    className="flex-1 text-xl font-serif font-semibold bg-transparent border-0 outline-none text-foreground placeholder:text-cloudy-300"
                  />
                  <button
                    onClick={() => setRenamingChapterId(activeChapterId)}
                    className="text-cloudy-300 p-1 rounded-lg shrink-0"
                    aria-label="Rename chapter"
                    title="Rename chapter"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    onClick={openChapterPanel}
                    className="text-cloudy-300 p-1 rounded-lg shrink-0"
                    aria-label="Publishing and versions"
                    title="Publishing and versions"
                  >
                    <History className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex items-center gap-4 text-xs text-cloudy-400 font-mono">
                  <span>{wordCount.toLocaleString()} words</span>
                  {activeChapter?.scheduledAt && (
                    <span className="text-amber-600">
                      Scheduled for {new Date(activeChapter.scheduledAt).toLocaleString()}
                    </span>
                  )}
                  {sprint?.active && (
                    <span className={sprintWords >= sprint.goal
                      ? 'text-green-600 font-semibold'
                      : 'text-crail font-semibold'}>
                      Sprint: {sprintWords}/{sprint.goal}
                    </span>
                  )}
                  <span className={`ml-auto ${autosave.status === 'error' ? 'text-red-600' : ''}`}>
                    {saveLabel}
                  </span>
                </div>
              </div>

              {/* Paper */}
              <div className="flex-1 overflow-auto px-4 md:px-8 pb-8 pt-2">
                <div className="max-w-2xl mx-auto bg-white shadow-paper rounded-sm min-h-full">
                  <textarea
                    ref={textareaRef}
                    value={content}
                    onChange={(e) => handleContentChange(e.target.value)}
                    onPaste={(e) => {
                      e.preventDefault()
                      const pasted = e.clipboardData.getData('text/plain')
                      // Normalize line breaks:
                      // - \r\n (Windows) → \n
                      // - Single \n between non-empty lines → \n\n (paragraph break)
                      // - Already double \n → keep
                      // - More than 2 consecutive \n → collapse to 2
                      const normalized = pasted
                        .replace(/\r\n/g, '\n')          // Windows line endings
                        .replace(/\r/g, '\n')             // old Mac line endings
                        .replace(/\n{3,}/g, '\n\n')       // collapse 3+ newlines to 2
                        .replace(/([^\n])\n([^\n])/g, '$1\n\n$2') // single \n between text → double
                        .trim()

                      // Insert at cursor position
                      const el = e.currentTarget
                      const start = el.selectionStart
                      const end = el.selectionEnd
                      const newValue = content.slice(0, start) + normalized + content.slice(end)
                      handleContentChange(newValue)

                      // Restore cursor after the pasted content
                      requestAnimationFrame(() => {
                        el.selectionStart = start + normalized.length
                        el.selectionEnd = start + normalized.length
                      })
                    }}
                    placeholder={`Begin "${title || `Chapter ${activeChapter?.number ?? 1}`}" here…\n\nUse double line breaks to separate paragraphs.`}
                    className="w-full min-h-[calc(100vh-220px)] p-6 md:p-10 font-serif text-base resize-none border-0 bg-transparent focus:outline-none text-foreground placeholder:text-cloudy-200"
                    style={{ lineHeight: 1.9 }}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
