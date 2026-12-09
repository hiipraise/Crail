import type { Chapter, ChapterListItem, ReadingProgress, Story, StoryAnalytics, User } from '@/types'
import { demoChapters, demoComments, demoStories, demoUsers, toListItem } from '@/lib/mockData'
import { readJson, StorageError, writeJson, type WriteResult } from '@/lib/storage'

// Frontend-only data layer. It intentionally mimics the tiny subset of the old
// HTTP client response shape ({ data }) so existing screens can stay focused on
// UI while every read/write happens in browser storage.

type ClientState = {
  users: User[]
  stories: Story[]
  chapters: Chapter[]
  comments: typeof demoComments
  progress: Record<string, ReadingProgress>
  likedStoryIds: string[]
  bookmarkedStoryIds: string[]
}

type Query = Record<string, unknown> | undefined

const STATE_KEY = 'crail_frontend_state_v2'
const STATE_VERSION = 2
const LATENCY = 160

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const response = async <T>(data: T): Promise<{ data: T }> =>
  new Promise((resolve) => window.setTimeout(() => resolve({ data: clone(data) }), LATENCY))

const slugify = (value: string) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
const words = (value: string) => value.trim().split(/\s+/).filter(Boolean).length

function initialState(): ClientState {
  return {
    users: demoUsers,
    stories: demoStories,
    chapters: demoChapters,
    comments: demoComments,
    progress: {},
    likedStoryIds: [],
    bookmarkedStoryIds: []
  }
}

// Holds the newest state when a write failed, so the session keeps the work.
let fallbackState: ClientState | null = null

// Stored blobs older than STATE_VERSION are lifted to the current shape here.
function migrateState(raw: unknown): Partial<ClientState> {
  if (!raw || typeof raw !== 'object') return {}
  const data = raw as Record<string, unknown>
  const version = typeof data.version === 'number' ? data.version : 0

  if (version < 1) {
    data.likedStoryIds = Array.isArray(data.likedStoryIds) ? data.likedStoryIds : []
    data.bookmarkedStoryIds = Array.isArray(data.bookmarkedStoryIds) ? data.bookmarkedStoryIds : []
    data.progress = data.progress && typeof data.progress === 'object' ? data.progress : {}
  }

  delete data.version
  return data as Partial<ClientState>
}

function readState(): ClientState {
  if (fallbackState) return clone(fallbackState)
  return { ...initialState(), ...migrateState(readJson(STATE_KEY)) }
}

// Saves the state. A failed write keeps the data in memory and reports the failure.
function writeState(state: ClientState): WriteResult {
  const result = writeJson(STATE_KEY, { ...state, version: STATE_VERSION })
  fallbackState = result.ok ? null : clone(state)
  return result
}

// Saves the state and throws when the browser cannot store it.
function persist(state: ClientState) {
  const result = writeState(state)
  if (!result.ok) throw new StorageError(result.failure, result.message)
}

function currentUser(): User {
  try {
    const raw = sessionStorage.getItem('crail-auth')
    const parsed = raw ? JSON.parse(raw) : null
    if (parsed?.state?.user) return parsed.state.user
  } catch { /* ignore malformed persisted auth */ }
  return {
    _id: 'user-demo-reader',
    username: 'demo_reader',
    email: 'reader@crail.local',
    displayName: 'Demo Reader',
    bio: 'Exploring Crail in offline demo mode.',
    followersCount: 128,
    followingCount: 34,
    storiesCount: 0,
    joinedAt: new Date().toISOString()
  }
}

function findStory(state: ClientState, idOrSlug: string) {
  return state.stories.find((story) => story._id === idOrSlug || story.slug === idOrSlug)
}

const AVATAR_MAX_BYTES = 5 * 1024 * 1024

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('The image could not be read.'))
    reader.readAsDataURL(file)
  })
}

// A photo stored in localStorage must be small, so crop it to a square thumbnail.
async function avatarDataUrl(file: File): Promise<string> {
  if (file.size > AVATAR_MAX_BYTES) throw new Error('Pick an image smaller than 5 MB.')
  const dataUrl = await readAsDataUrl(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('Not an image.'))
      element.src = dataUrl
    })
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 256
    const context = canvas.getContext('2d')
    if (!context) return dataUrl
    const side = Math.min(image.width, image.height)
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256
    )
    return canvas.toDataURL('image/jpeg', 0.85)
  } catch {
    return dataUrl
  }
}

function listStories(params: Query) {
  const state = readState()
  let items = [...state.stories]
  const q = String(params?.q ?? '').toLowerCase().trim()
  const genre = String(params?.genre ?? '').trim()
  const sort = String(params?.sort ?? 'trending')

  if (q) {
    items = items.filter((story) =>
      [story.title, story.description, story.summary, story.author.displayName, ...story.genre, ...story.tags]
        .join(' ')
        .toLowerCase()
        .includes(q)
    )
  }
  if (genre) items = items.filter((story) => story.genre.includes(genre))
  if (params?.mine) items = items.filter((story) => story.author._id === currentUser()._id)

  // Only the types below exist. An unknown type returns nothing, never everything.
  if (params?.type) {
    const type = String(params.type)
    const known = ['bookmarked', 'liked', 'history', 'reading', 'in-progress', 'completed']
    if (!known.includes(type)) {
      items = []
    } else if (type === 'bookmarked') {
      items = items.filter((story) => state.bookmarkedStoryIds.includes(story._id))
    } else if (type === 'liked') {
      items = items.filter((story) => state.likedStoryIds.includes(story._id))
    } else if (type === 'history') {
      items = items.filter((story) => Boolean(state.progress[story._id]))
    } else if (type === 'completed') {
      items = items.filter((story) => (state.progress[story._id]?.progress ?? 0) >= 1)
    } else {
      items = items.filter((story) => {
        const entry = state.progress[story._id]
        return Boolean(entry) && entry.progress < 1
      })
    }
  }

  items.sort((a, b) => {
    if (sort === 'newest') return Date.parse(b.createdAt) - Date.parse(a.createdAt)
    if (sort === 'updated') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    if (sort === 'likes') return b.likeCount - a.likeCount
    return (b.viewCount + b.likeCount * 8) - (a.viewCount + a.likeCount * 8)
  })

  const page = Number(params?.page ?? 1)
  const pageSize = Number(params?.pageSize ?? (items.length || 12))
  const start = (page - 1) * pageSize
  const paged = items.slice(start, start + pageSize).map(toListItem)

  return { items: paged, total: items.length, page, pageSize, hasMore: start + pageSize < items.length }
}

type AuthPayload = { user: User; token: string }

export const apiClient: {
  defaults: { headers: { common: Record<string, string> } }
  post: (path: string, body?: any) => Promise<{ data: AuthPayload }>
} = {
  defaults: { headers: { common: {} as Record<string, string> } },
  post: async (path: string, body?: any) => {
    if (path === '/auth/login') return authApi.login(body?.identifier, body?.password)
    if (path === '/auth/register') return authApi.register(body)
    if (path === '/auth/refresh') return authApi.refreshToken(body?.token)
    return authApi.refreshToken(body?.token)
  }
}

export const authApi = {
  login: async (identifier: string, _password: string) => {
    const state = readState()
    const user = state.users.find((u) => [u.username, u.email].includes(identifier)) ?? currentUser()
    return response({ user, token: `frontend-demo-${user._id}` })
  },
  register: async (data: { username: string; email: string; password: string; displayName: string }) => {
    const state = readState()
    const user: User = {
      _id: `user-${crypto.randomUUID()}`,
      username: data.username,
      email: data.email,
      displayName: data.displayName,
      bio: 'New Crail author in frontend-only demo mode.',
      followersCount: 0,
      followingCount: 0,
      storiesCount: 0,
      joinedAt: new Date().toISOString()
    }
    state.users = [user, ...state.users.filter((u) => u.username !== user.username)]
    persist(state)
    return response({ user, token: `frontend-demo-${user._id}` })
  },
  forgotPassword: async (_email: string) => response({ message: 'Demo reset link generated locally.' }),
  resetPassword: async () => response({ ok: true }),
  refreshToken: async (_token: string) => response({ user: currentUser(), token: `frontend-demo-${currentUser()._id}` })
}

export const storiesApi = {
  list: (params?: Query) => response(listStories(params)),
  trending: () => response(listStories({ sort: 'trending', pageSize: 6 })),
  featured: () => response(listStories({ sort: 'likes', pageSize: 4 })),
  bySlug: async (slug: string) => {
    const story = findStory(readState(), slug)
    if (!story) throw new Error('Story not found')
    return response(story)
  },
  create: async (form: FormData) => {
    const state = readState()
    const author = currentUser()
    const title = String(form.get('title') ?? 'Untitled Story')
    const genre = String(form.get('genre') ?? '').split(',').map((g) => g.trim()).filter(Boolean)
    const now = new Date().toISOString()
    const story: Story = {
      _id: `story-${crypto.randomUUID()}`,
      title,
      slug: `${slugify(title)}-${Date.now().toString(36)}`,
      description: String(form.get('description') ?? 'A new story taking shape in your local Crail workspace.'),
      summary: String(form.get('description') ?? 'A new story taking shape in your local Crail workspace.'),
      author,
      genre: genre.length ? genre : ['Drama'],
      tags: ['draft', 'local-first'],
      status: 'draft',
      contentRating: 'teen',
      language: 'English',
      viewCount: 0,
      likeCount: 0,
      commentCount: 0,
      bookmarkCount: 0,
      chapterCount: 0,
      wordCount: 0,
      isComplete: false,
      createdAt: now,
      updatedAt: now
    }
    state.stories = [story, ...state.stories]
    persist(state)
    return response(story)
  },
  update: async (id: string, form: FormData) => {
    const state = readState()
    const story = findStory(state, id)
    if (!story) throw new Error('Story not found')
    story.title = String(form.get('title') ?? story.title)
    story.description = String(form.get('description') ?? story.description)
    story.updatedAt = new Date().toISOString()
    persist(state)
    return response(story)
  },
  delete: async (id: string) => {
    const state = readState()
    state.stories = state.stories.filter((s) => s._id !== id)
    state.chapters = state.chapters.filter((c) => c.storyId !== id)
    persist(state)
    return response({ ok: true })
  },
  // Toggles: a second call removes the like and lowers the count, never below zero.
  like: async (id: string) => {
    const state = readState()
    const story = findStory(state, id)
    if (!story) throw new Error('Story not found')
    const liked = !state.likedStoryIds.includes(story._id)
    state.likedStoryIds = liked
      ? [...state.likedStoryIds, story._id]
      : state.likedStoryIds.filter((storyId) => storyId !== story._id)
    story.likeCount = Math.max(0, story.likeCount + (liked ? 1 : -1))
    persist(state)
    return response({ liked, likeCount: story.likeCount })
  },
  bookmark: async (id: string) => {
    const state = readState()
    const story = findStory(state, id)
    if (!story) throw new Error('Story not found')
    const bookmarked = !state.bookmarkedStoryIds.includes(story._id)
    state.bookmarkedStoryIds = bookmarked
      ? [...state.bookmarkedStoryIds, story._id]
      : state.bookmarkedStoryIds.filter((storyId) => storyId !== story._id)
    story.bookmarkCount = Math.max(0, story.bookmarkCount + (bookmarked ? 1 : -1))
    persist(state)
    return response({ bookmarked, bookmarkCount: story.bookmarkCount })
  },
  engagement: async (id: string) => {
    const state = readState()
    const story = findStory(state, id)
    if (!story) throw new Error('Story not found')
    return response({
      liked: state.likedStoryIds.includes(story._id),
      bookmarked: state.bookmarkedStoryIds.includes(story._id)
    })
  },
  analytics: async (id: string) => response<StoryAnalytics>({
    storyId: id,
    totalViews: 24800,
    uniqueReaders: 9100,
    averageReadTime: 14,
    completionRate: 68,
    chapterDropoff: [1, 2, 3, 4].map((chapterNumber) => ({ chapterNumber, dropRate: 12 + chapterNumber * 4 })),
    pageHeatmap: [1, 2, 3, 4, 5].map((pageNumber) => ({ pageNumber, avgTimeSpent: 45 + pageNumber * 9 })),
    readerLocations: [{ country: 'Local demo', count: 100 }],
    dailyViews: Array.from({ length: 7 }).map((_, index) => ({ date: `Day ${index + 1}`, count: 200 + index * 30 }))
  })
}

export const chaptersApi = {
  list: async (storyId: string) => {
    const state = readState()
    const story = findStory(state, storyId)
    const items = state.chapters
      .filter((chapter) => chapter.storyId === (story?._id ?? storyId))
      .sort((a, b) => a.number - b.number)
      .map(({ _id, number, title, wordCount, isPublished, publishedAt, scheduledAt }) => ({ _id, number, title, wordCount, isPublished, publishedAt, scheduledAt }))
    return response({ items, total: items.length })
  },
  get: async (storyId: string, chapterId: string) => {
    const state = readState()
    const story = findStory(state, storyId)
    const chapter = state.chapters.find((c) => c._id === chapterId && (!story || c.storyId === story._id))
    if (!chapter) throw new Error('Chapter not found')

    // Resolve neighbours from the story's chapters so the reader can always
    // navigate, instead of relying on pre-baked previousChapter/nextChapter ids.
    const siblings = state.chapters
      .filter((c) => c.storyId === chapter.storyId)
      .sort((a, b) => a.number - b.number)
    const publishedSiblings = siblings.filter((c) => c.isPublished)
    const pool = chapter.isPublished && publishedSiblings.length > 0 ? publishedSiblings : siblings
    const previous = pool.filter((c) => c.number < chapter.number).pop()
    const next = pool.find((c) => c.number > chapter.number)

    return response({
      ...chapter,
      previousChapter: previous?._id,
      nextChapter: next?._id
    })
  },
  create: async (storyId: string, data: Partial<Chapter>) => {
    const state = readState()
    const story = findStory(state, storyId)
    if (!story) throw new Error('Story not found')
    const now = new Date().toISOString()
    const chapter: Chapter = {
      _id: `chapter-${crypto.randomUUID()}`,
      storyId: story._id,
      number: data.number ?? state.chapters.filter((c) => c.storyId === story._id).length + 1,
      title: data.title ?? 'Untitled Chapter',
      content: data.content ?? '',
      wordCount: words(data.content ?? ''),
      isPublished: false,
      createdAt: now,
      updatedAt: now
    }
    state.chapters.push(chapter)
    story.chapterCount += 1
    story.updatedAt = now
    persist(state)
    return response(chapter as ChapterListItem)
  },
  update: async (storyId: string, chapterId: string, data: Partial<Chapter> & { word_count?: number }) => {
    const state = readState()
    const story = findStory(state, storyId)
    const chapter = state.chapters.find((c) => c._id === chapterId)
    if (!chapter) throw new Error('Chapter not found')
    chapter.title = data.title ?? chapter.title
    chapter.content = data.content ?? chapter.content
    chapter.wordCount = data.wordCount ?? data.word_count ?? words(chapter.content)
    chapter.updatedAt = new Date().toISOString()
    if (story) {
      story.wordCount = state.chapters.filter((c) => c.storyId === story._id).reduce((sum, c) => sum + c.wordCount, 0)
      story.updatedAt = chapter.updatedAt
    }
    persist(state)
    return response(chapter)
  },
  publish: async (_storyId: string, chapterId: string) => {
    const state = readState()
    const chapter = state.chapters.find((c) => c._id === chapterId)
    if (chapter) {
      chapter.isPublished = true
      chapter.publishedAt = new Date().toISOString()
    }
    persist(state)
    return response(chapter ?? { ok: true })
  },
  schedule: async () => response({ ok: true }),
  versions: async () => response({ items: [] }),
  restoreVersion: async () => response({ ok: true })
}

export const progressApi = {
  get: async (storyId: string) => response(readState().progress[storyId] ?? null),
  update: async (storyId: string, data: Partial<ReadingProgress>) => {
    const state = readState()
    const existing = state.progress[storyId]
    state.progress[storyId] = {
      _id: existing?._id ?? `progress-${storyId}`,
      userId: existing?.userId ?? currentUser()._id,
      storyId,
      chapterId: data.chapterId ?? existing?.chapterId ?? '',
      chapterNumber: data.chapterNumber ?? existing?.chapterNumber ?? 0,
      pageNumber: data.pageNumber ?? existing?.pageNumber ?? 1,
      progress: data.progress ?? existing?.progress ?? 0,
      lastReadAt: new Date().toISOString(),
      // Saving a page position must never discard annotations already stored here.
      bookmarks: data.bookmarks ?? existing?.bookmarks ?? [],
      notes: data.notes ?? existing?.notes ?? [],
      highlights: data.highlights ?? existing?.highlights ?? []
    }
    persist(state)
    return response(state.progress[storyId])
  }
}

export const commentsApi = {
  list: async (storyId: string, chapterId?: string) => response({ items: readState().comments.filter((c) => c.storyId === storyId && (!chapterId || c.chapterId === chapterId)) }),
  create: async (storyId: string, data: { content?: string; chapterId?: string }) => {
    const state = readState()
    const comment = { _id: `comment-${crypto.randomUUID()}`, storyId, chapterId: data.chapterId, author: currentUser(), content: data.content ?? '', likeCount: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
    state.comments.push(comment)
    persist(state)
    return response(comment)
  },
  like: async () => response({ ok: true }),
  delete: async () => response({ ok: true })
}

export const aiApi = {
  analyze: async () => response({ readability: 'Warm, vivid, and serial-friendly.' }),
  generateTags: async (content: string) => {
    const bank = ['atmospheric', 'character-driven', 'mystery', 'tender', 'high stakes', 'local draft']
    return response({ tags: bank.filter((_, index) => index < Math.max(3, Math.min(6, Math.ceil(words(content) / 120)))) })
  },
  grammarCheck: async () => response({ suggestions: ['Demo mode: no grammar issues found.'] }),
  previouslySummary: async () => response({ summary: 'Previously, our characters crossed a threshold and found a question waiting.' }),
  generateCover: async () => response({ coverImage: null }),
  tts: async () => response(new Blob(['Demo audio is unavailable offline.'], { type: 'text/plain' }))
}

export const usersApi = {
  search: async (q: string) => {
    const lower = q.toLowerCase()
    const items = readState().users.filter((u) => [u.username, u.displayName, u.bio ?? ''].join(' ').toLowerCase().includes(lower)).slice(0, 5)
    return response({ items })
  },
  profile: async (username: string) => {
    const user = readState().users.find((u) => u.username === username || u._id === username) ?? currentUser()
    return response(user)
  },
  stories: async (username: string) => {
    const state = readState()
    const user = state.users.find((u) => u.username === username || u._id === username) ?? currentUser()
    return response({ items: state.stories.filter((s) => s.author._id === user._id).map(toListItem) })
  },
  follow: async (_username: string) => response({ following: true }),
  updateProfile: async (form: FormData) => {
    const state = readState()
    const me = currentUser()
    const avatarFile = form.get('avatar')
    const avatar =
      avatarFile instanceof File && avatarFile.size > 0
        ? await avatarDataUrl(avatarFile)
        : state.users.find((u) => u._id === me._id)?.avatar ?? me.avatar

    const current = state.users.find((u) => u._id === me._id) ?? me
    const updated: User = {
      ...current,
      displayName: String(form.get('displayName') ?? '').trim() || current.displayName,
      bio: form.has('bio') ? String(form.get('bio') ?? '').trim() : current.bio,
      avatar
    }

    // One record per user: the same object feeds the profile page and the story cards.
    const others = state.users.filter((u) => u._id !== updated._id)
    state.users = [updated, ...others]
    state.stories = state.stories.map((story) =>
      story.author._id === updated._id
        ? { ...story, author: { ...story.author, displayName: updated.displayName, avatar: updated.avatar, bio: updated.bio } }
        : story
    )
    persist(state)
    return response(updated)
  }
}
