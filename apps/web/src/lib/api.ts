import type { Chapter, ChapterListItem, Comment, ContinueReadingItem, LibraryItem, ReadingProgress, ReadingDefaults, Story, StoryAnalytics, User, UserSettings, Version } from '@/types'
import { toListItem } from '@/lib/mockData'
import { estimatePages } from '@/lib/utils'
import {
  GUEST_USER_ID,
  activeUserId,
  getSessionUserId,
  readState,
  writeState,
  type ClientState
} from '@/lib/storage'

// Frontend-only data layer. Every read/write goes through lib/storage.ts; this
// module only shapes the data and adds the small artificial delay that the
// screens expect. Writes throw when the browser refuses to persist them.

type Query = Record<string, unknown>

const LATENCY = 160
const SESSION_TTL = 1000 * 60 * 60 * 24 * 30
const PBKDF2_ITERATIONS = 120_000
const MIN_PUBLISH_WORDS = 20
const STATUSES = ['draft', 'ongoing', 'completed', 'hiatus'] as const
const RATINGS = ['everyone', 'teen', 'mature'] as const

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const response = <T>(data: T): Promise<{ data: T }> =>
  new Promise((resolve) => window.setTimeout(() => resolve({ data: clone(data) }), LATENCY))
const delay = (ms = LATENCY) => new Promise((resolve) => window.setTimeout(resolve, ms))

const slugify = (value: string) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
const words = (value: string) => value.trim().split(/\s+/).filter(Boolean).length

function commit(state: ClientState) {
  const result = writeState(state)
  if (!result.ok) throw new Error(result.message)
}

function findStory(state: ClientState, idOrSlug: string) {
  return state.stories.find((story) => story._id === idOrSlug || story.slug === idOrSlug)
}

/** The signed-in user as stored in the content state, or the guest identity. */
function currentAuthor(state: ClientState): User {
  const id = getSessionUserId()
  const stored = id ? state.users.find((user) => user._id === id) : undefined
  if (stored) return stored
  const guest = state.users.find((user) => user._id === GUEST_USER_ID)
  if (guest) return guest
  return {
    _id: GUEST_USER_ID,
    username: 'guest_reader',
    email: 'guest@crail.local',
    displayName: 'Guest Reader',
    bio: 'Reading Crail without an account.',
    followersCount: 0,
    followingCount: 0,
    storiesCount: 0,
    joinedAt: new Date().toISOString()
  }
}

function requireSessionAuth() {
  if (!getSessionUserId()) throw new Error('Sign in to do that.')
}

// ─── Password hashing (demo mode, local only) ────────────────────────────────

const randomSalt = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')

async function digestPassword(password: string, salt: string): Promise<string> {
  const subtle = window.crypto?.subtle
  if (!subtle) throw new Error('This browser cannot secure a password. Open the app over HTTPS.')
  const encoder = new TextEncoder()
  const key = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt: encoder.encode(salt), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  )
  return Array.from(new Uint8Array(bits)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

type AuthPayload = { user: User; token: string; expiresAt: number }

export const authApi = {
  login: async (identifier: string, password: string): Promise<{ data: AuthPayload }> => {
    const state = readState()
    const needle = identifier.trim().toLowerCase()
    const user = state.users.find(
      (candidate) => candidate.username.toLowerCase() === needle || candidate.email.toLowerCase() === needle
    )
    if (!user) throw new Error('No account matches that username or email.')

    const stored = state.credentials[user._id]
    if (stored) {
      const hash = await digestPassword(password, stored.salt)
      if (hash !== stored.hash) throw new Error('Incorrect password.')
    } else {
      // Seeded and pre-password accounts: the first successful sign-in claims
      // the password and stores only its hash.
      const salt = randomSalt()
      state.credentials[user._id] = { userId: user._id, salt, hash: await digestPassword(password, salt) }
      commit(state)
    }

    await delay()
    return { data: { user, token: `local-${user._id}`, expiresAt: Date.now() + SESSION_TTL } }
  },

  register: async (data: { username: string; email: string; password: string; displayName: string }): Promise<{ data: AuthPayload }> => {
    const state = readState()
    const username = data.username.trim()
    const email = data.email.trim()

    if (state.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
      throw new Error('That username is already taken.')
    }
    if (state.users.some((user) => user.email.toLowerCase() === email.toLowerCase())) {
      throw new Error('That email already has an account.')
    }

    const salt = randomSalt()
    const user: User = {
      _id: `user-${crypto.randomUUID()}`,
      username,
      email,
      displayName: data.displayName.trim() || username,
      bio: 'New Crail author in frontend-only demo mode.',
      followersCount: 0,
      followingCount: 0,
      storiesCount: 0,
      joinedAt: new Date().toISOString()
    }
    state.users = [user, ...state.users]
    state.credentials[user._id] = { userId: user._id, salt, hash: await digestPassword(data.password, salt) }
    commit(state)

    await delay()
    return { data: { user, token: `local-${user._id}`, expiresAt: Date.now() + SESSION_TTL } }
  },

  forgotPassword: async (_email: string) => response({ message: 'Password reset is not available in local demo mode.' }),
  resetPassword: async () => response({ ok: true })
}

// ─── Stories ─────────────────────────────────────────────────────────────────

const trendScore = (story: Story) => story.viewCount + story.likeCount * 8
const popularityScore = (story: Story) => story.likeCount + story.viewCount * 0.1

function listStories(params: Query | undefined) {
  const state = readState()
  const userId = activeUserId()
  const sessionId = getSessionUserId()
  let items = state.stories.filter((story) => story.status !== 'draft' || story.author._id === sessionId)

  const q = String(params?.q ?? '').toLowerCase().trim()
  const genre = String(params?.genre ?? '').trim()
  const sort = String(params?.sort ?? 'trending')
  const type = String(params?.type ?? '')

  if (q) {
    items = items.filter((story) =>
      [story.title, story.description, story.summary, story.author.displayName, ...story.genre, ...story.tags]
        .join(' ')
        .toLowerCase()
        .includes(q)
    )
  }
  if (genre) items = items.filter((story) => story.genre.includes(genre))
  if (params?.mine) items = items.filter((story) => story.author._id === sessionId)

  if (type) {
    const progress = state.progress[userId] ?? {}
    const liked = state.liked[userId] ?? []
    const bookmarked = state.bookmarked[userId] ?? []
    if (type === 'bookmarked') items = items.filter((story) => bookmarked.includes(story._id))
    else if (type === 'liked') items = items.filter((story) => liked.includes(story._id))
    else if (type === 'reading' || type === 'history') {
      items = items.filter((story) => {
        const record = progress[story._id]
        return Boolean(record) && record.progress < 1
      })
    } else if (type === 'completed') {
      items = items.filter((story) => (progress[story._id]?.progress ?? 0) >= 1)
    } else {
      // Unknown filter: show nothing rather than everything.
      items = []
    }
  }

  if (sort === 'completed') items = items.filter((story) => story.status === 'completed')

  items.sort((a, b) => {
    if (sort === 'newest') return Date.parse(b.createdAt) - Date.parse(a.createdAt)
    if (sort === 'updated') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    if (sort === 'likes') return b.likeCount - a.likeCount
    if (sort === 'popular') return popularityScore(b) - popularityScore(a)
    if (sort === 'featured') {
      return Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || trendScore(b) - trendScore(a)
    }
    return trendScore(b) - trendScore(a)
  })

  const page = Number(params?.page ?? 1)
  const pageSize = Number(params?.pageSize ?? (items.length || 12))
  const start = (page - 1) * pageSize
  const paged = items.slice(start, start + pageSize).map(toListItem)

  return { items: paged, total: items.length, page, pageSize, hasMore: start + pageSize < items.length }
}

function toggleMembership(list: string[], id: string) {
  return list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]
}

export const storiesApi = {
  list: (params?: Query) => response(listStories(params)),
  trending: () => response(listStories({ sort: 'trending', pageSize: 6 })),
  featured: () => response(listStories({ sort: 'featured', pageSize: 4 })),
  bySlug: async (slug: string) => {
    const story = findStory(readState(), slug)
    if (!story) throw new Error('Story not found')
    return response(story)
  },
  interactions: async (id: string) => {
    const state = readState()
    const userId = activeUserId()
    return response({
      liked: (state.liked[userId] ?? []).includes(id),
      bookmarked: (state.bookmarked[userId] ?? []).includes(id)
    })
  },
  view: async (id: string) => {
    const marker = `crail_viewed_${id}`
    try {
      if (sessionStorage.getItem(marker)) {
        const story = findStory(readState(), id)
        return response({ viewCount: story?.viewCount ?? 0 })
      }
      sessionStorage.setItem(marker, '1')
    } catch { /* storage blocked: count nothing twice */ }

    const state = readState()
    const story = findStory(state, id)
    if (!story) throw new Error('Story not found')
    story.viewCount += 1
    commit(state)
    return response({ viewCount: story.viewCount })
  },
  create: async (form: FormData) => {
    const state = readState()
    const author = currentAuthor(state)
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
    commit(state)
    return response(story)
  },
  update: async (id: string, form: FormData) => {
    const state = readState()
    const story = findStory(state, id)
    if (!story) throw new Error('Story not found')

    // Only fields the form sends change, so a settings panel can save one part
    // without wiping the rest.
    const text = (key: string) => {
      const value = form.get(key)
      return typeof value === 'string' ? value.trim() : null
    }
    const list = (key: string) =>
      (text(key) ?? '').split(',').map((entry) => entry.trim()).filter(Boolean)

    const title = text('title')
    if (title) story.title = title

    const description = text('description')
    if (description !== null) {
      story.description = description
      story.summary = description || story.summary
    }
    if (form.has('genre')) {
      const genres = list('genre')
      if (genres.length > 0) story.genre = genres
    }
    if (form.has('tags')) story.tags = list('tags')
    if (form.has('language')) {
      const language = text('language')
      if (language) story.language = language
    }
    if (form.has('contentRating')) {
      const rating = text('contentRating')
      if (rating && RATINGS.includes(rating as (typeof RATINGS)[number])) {
        story.contentRating = rating as Story['contentRating']
      }
    }
    if (form.has('status')) {
      const status = text('status')
      if (status && STATUSES.includes(status as (typeof STATUSES)[number])) {
        story.status = status as Story['status']
        story.isComplete = status === 'completed'
      }
    }
    if (form.has('coverImage')) {
      const coverImage = text('coverImage')
      if (coverImage) story.coverImage = coverImage
    }

    story.updatedAt = new Date().toISOString()
    commit(state)
    return response(story)
  },
  /** Stories this reader started but has not finished, newest first. */
  continueReading: async () => {
    const state = readState()
    const bucket = state.progress[activeUserId()] ?? {}
    const items: ContinueReadingItem[] = []

    for (const record of Object.values(bucket)) {
      if (!record.chapterId || record.progress >= 1) continue
      const story = state.stories.find((entry) => entry._id === record.storyId)
      if (!story) continue
      const chapter = state.chapters.find((entry) => entry._id === record.chapterId)
      const chapterPages = record.chapterPages ?? (chapter ? estimatePages(chapter.content) : 1)
      items.push({
        story: toListItem(story),
        chapterId: record.chapterId,
        chapterTitle: chapter?.title ?? `Chapter ${record.chapterNumber}`,
        chapterNumber: record.chapterNumber,
        pageNumber: record.pageNumber,
        pagePercent: Math.round(Math.min(1, record.pageNumber / Math.max(1, chapterPages)) * 100),
        percent: Math.round(Math.min(1, Math.max(0, record.progress)) * 100),
        lastReadAt: record.lastReadAt
      })
    }

    items.sort((a, b) => Date.parse(b.lastReadAt) - Date.parse(a.lastReadAt))
    return response({ items: items.slice(0, 6) })
  },
  delete: async (id: string) => {
    const state = readState()
    state.stories = state.stories.filter((story) => story._id !== id)
    state.chapters = state.chapters.filter((chapter) => chapter.storyId !== id)
    commit(state)
    return response({ ok: true })
  },
  toggleLike: async (id: string) => {
    requireSessionAuth()
    const state = readState()
    const story = findStory(state, id)
    if (!story) throw new Error('Story not found')

    const userId = activeUserId()
    const liked = state.liked[userId] ?? []
    const isLiked = liked.includes(story._id)
    state.liked[userId] = toggleMembership(liked, story._id)
    story.likeCount = Math.max(0, story.likeCount + (isLiked ? -1 : 1))
    commit(state)
    return response({ liked: !isLiked, likeCount: story.likeCount })
  },
  toggleBookmark: async (id: string) => {
    requireSessionAuth()
    const state = readState()
    const story = findStory(state, id)
    if (!story) throw new Error('Story not found')

    const userId = activeUserId()
    const bookmarked = state.bookmarked[userId] ?? []
    const isBookmarked = bookmarked.includes(story._id)
    state.bookmarked[userId] = toggleMembership(bookmarked, story._id)
    story.bookmarkCount = Math.max(0, story.bookmarkCount + (isBookmarked ? -1 : 1))

    // The add time powers the "recently added" library sort.
    const added = state.bookmarkAdded[userId] ?? {}
    if (isBookmarked) delete added[story._id]
    else added[story._id] = new Date().toISOString()
    state.bookmarkAdded[userId] = added

    commit(state)
    return response({ bookmarked: !isBookmarked, bookmarkCount: story.bookmarkCount })
  },
  /**
   * One tab of the library: stories in progress, bookmarks, or my own stories.
   * Each row carries its resume point and how far the reader got.
   */
  library: async (params?: { tab?: string; sort?: string }) => {
    const state = readState()
    const userId = activeUserId()
    const sessionId = getSessionUserId()
    const tab = params?.tab === 'bookmarks' || params?.tab === 'my-stories' ? params.tab : 'reading'
    const sort = params?.sort === 'added' ? 'added' : 'recent'

    const progress = state.progress[userId] ?? {}
    const liked = state.liked[userId] ?? []
    const bookmarked = state.bookmarked[userId] ?? []
    const bookmarkAdded = state.bookmarkAdded[userId] ?? {}

    const visible = state.stories.filter(
      (story) => story.status !== 'draft' || story.author._id === sessionId
    )

    let items: LibraryItem[] = []
    for (const story of visible) {
      if (tab === 'my-stories' && story.author._id !== sessionId) continue
      const record = progress[story._id]

      if (tab === 'reading' && !(record && record.progress < 1)) continue
      if (tab === 'bookmarks' && !bookmarked.includes(story._id)) continue

      const chapter = record?.chapterId
        ? state.chapters.find((entry) => entry._id === record.chapterId)
        : undefined
      const resume =
        record && record.chapterId && chapter
          ? {
              chapterId: record.chapterId,
              chapterNumber: record.chapterNumber,
              percent: Math.round(Math.min(1, Math.max(0, record.progress)) * 100)
            }
          : null

      const addedAt =
        tab === 'bookmarks'
          ? bookmarkAdded[story._id] ?? story.updatedAt
          : tab === 'reading'
            ? record?.startedAt ?? record?.lastReadAt ?? story.updatedAt
            : story.createdAt

      items.push({
        ...toListItem(story),
        resume,
        addedAt,
        liked: liked.includes(story._id),
        bookmarked: bookmarked.includes(story._id)
      })
    }

    items = items.sort((a, b) => {
      if (sort === 'added') return Date.parse(b.addedAt) - Date.parse(a.addedAt)
      if (tab === 'my-stories') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      // A story that was never opened has no read time, so it sorts last.
      const aRead = Date.parse(progress[a._id]?.lastReadAt ?? '') || 0
      const bRead = Date.parse(progress[b._id]?.lastReadAt ?? '') || 0
      return bRead - aRead || Date.parse(b.addedAt) - Date.parse(a.addedAt)
    })

    return response({ items })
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

// ─── Chapters ────────────────────────────────────────────────────────────────

/** A scheduled chapter only counts as live once its time has arrived. */
const isLive = (chapter: Chapter) =>
  chapter.isPublished && (!chapter.scheduledAt || Date.parse(chapter.scheduledAt) <= Date.now())

/** Publishing rules: a real title and enough text to be worth a reader's time. */
function assertPublishable(chapter: Chapter) {
  if (!chapter.title.trim()) throw new Error('Give the chapter a title before you publish it.')
  if (words(chapter.content) < MIN_PUBLISH_WORDS) {
    throw new Error(`Write at least ${MIN_PUBLISH_WORDS} words before you publish this chapter.`)
  }
}

/** Snapshots on publish are what the "restore" list shows. */
function recordVersion(state: ClientState, chapter: Chapter, story: Story | undefined) {
  const versions = state.versions[chapter._id] ?? []
  const snapshot: Version = {
    _id: `version-${crypto.randomUUID()}`,
    chapterId: chapter._id,
    versionNumber: versions.length + 1,
    title: chapter.title,
    content: chapter.content,
    wordCount: chapter.wordCount,
    createdAt: new Date().toISOString(),
    createdBy: story?.author._id ?? 'local'
  }
  state.versions[chapter._id] = [...versions, snapshot]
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

    // Drafts and future-scheduled chapters are for the author only.
    const isAuthor = Boolean(story && getSessionUserId() === story.author._id)
    if (!isAuthor && !isLive(chapter)) throw new Error('This chapter is not published yet.')

    // Neighbours come from the story's live chapters, so the reader can always
    // move on instead of trusting pre-baked ids.
    const siblings = state.chapters
      .filter((c) => c.storyId === chapter.storyId)
      .sort((a, b) => a.number - b.number)
    const live = siblings.filter(isLive)
    const pool = isLive(chapter) && live.length > 0 ? live : siblings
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
    story.chapterCount = state.chapters.filter((c) => c.storyId === story._id).length
    story.updatedAt = now
    commit(state)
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
    if (data.authorNote !== undefined) chapter.authorNote = data.authorNote
    chapter.updatedAt = new Date().toISOString()
    if (story) {
      const siblings = state.chapters.filter((c) => c.storyId === story._id)
      story.wordCount = siblings.reduce((sum, c) => sum + c.wordCount, 0)
      story.chapterCount = siblings.length
      story.updatedAt = chapter.updatedAt
    }
    commit(state)
    return response(chapter)
  },
  publish: async (storyId: string, chapterId: string) => {
    const state = readState()
    const story = findStory(state, storyId)
    const chapter = state.chapters.find((c) => c._id === chapterId)
    if (!chapter) throw new Error('Chapter not found')
    assertPublishable(chapter)

    const now = new Date().toISOString()
    chapter.isPublished = true
    chapter.publishedAt = now
    chapter.scheduledAt = undefined
    chapter.updatedAt = now
    recordVersion(state, chapter, story)

    if (story) {
      story.updatedAt = now
      story.lastChapterAt = now
      if (story.status === 'draft') story.status = 'ongoing'
    }
    commit(state)
    return response(chapter)
  },
  unpublish: async (storyId: string, chapterId: string) => {
    const state = readState()
    const story = findStory(state, storyId)
    const chapter = state.chapters.find((c) => c._id === chapterId)
    if (!chapter) throw new Error('Chapter not found')

    chapter.isPublished = false
    chapter.publishedAt = undefined
    chapter.scheduledAt = undefined
    chapter.updatedAt = new Date().toISOString()
    if (story) {
      story.updatedAt = chapter.updatedAt
      const anyLive = state.chapters.some((c) => c.storyId === story._id && isLive(c))
      if (!anyLive && story.status === 'ongoing') story.status = 'draft'
    }
    commit(state)
    return response(chapter)
  },
  remove: async (storyId: string, chapterId: string) => {
    const state = readState()
    const story = findStory(state, storyId)
    const chapter = state.chapters.find((c) => c._id === chapterId)
    if (!chapter) throw new Error('Chapter not found')

    state.chapters = state.chapters.filter((c) => c._id !== chapterId)
    delete state.versions[chapterId]

    // Keep numbering dense, so "Chapter 3" never follows "Chapter 1".
    const remaining = state.chapters
      .filter((c) => c.storyId === chapter.storyId)
      .sort((a, b) => a.number - b.number)
    remaining.forEach((entry, index) => { entry.number = index + 1 })

    if (story) {
      story.chapterCount = remaining.length
      story.wordCount = remaining.reduce((sum, c) => sum + c.wordCount, 0)
      story.updatedAt = new Date().toISOString()
    }
    commit(state)
    return response({ ok: true })
  },
  reorder: async (storyId: string, chapterId: string, direction: 'up' | 'down') => {
    const state = readState()
    const story = findStory(state, storyId)
    if (!story) throw new Error('Story not found')

    const ordered = state.chapters
      .filter((c) => c.storyId === story._id)
      .sort((a, b) => a.number - b.number)
    const index = ordered.findIndex((c) => c._id === chapterId)
    if (index < 0) throw new Error('Chapter not found')

    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= ordered.length) throw new Error('That chapter is already at the end of the list.')

    const current = ordered[index]
    const neighbour = ordered[target]
    const swap = current.number
    current.number = neighbour.number
    neighbour.number = swap
    current.updatedAt = new Date().toISOString()
    story.updatedAt = current.updatedAt
    commit(state)
    return response({ ok: true })
  },
  schedule: async (storyId: string, chapterId: string, at: string | null) => {
    const state = readState()
    const story = findStory(state, storyId)
    const chapter = state.chapters.find((c) => c._id === chapterId && (!story || c.storyId === story._id))
    if (!chapter) throw new Error('Chapter not found')

    if (at) {
      const when = Date.parse(at)
      if (Number.isNaN(when)) throw new Error('That date is not valid.')
      if (when <= Date.now()) throw new Error('Pick a time in the future.')
      assertPublishable(chapter)
      chapter.isPublished = true
      chapter.scheduledAt = new Date(when).toISOString()
      chapter.publishedAt = undefined
    } else {
      chapter.scheduledAt = undefined
    }

    chapter.updatedAt = new Date().toISOString()
    if (story) story.updatedAt = chapter.updatedAt
    commit(state)
    return response(chapter)
  },
  versions: async (storyId: string, chapterId: string) => {
    const state = readState()
    const items = [...(state.versions[chapterId] ?? [])].sort((a, b) => b.versionNumber - a.versionNumber)
    return response({ items, total: items.length })
  },
  restoreVersion: async (storyId: string, chapterId: string, versionId: string) => {
    const state = readState()
    const story = findStory(state, storyId)
    const chapter = state.chapters.find((c) => c._id === chapterId)
    if (!chapter) throw new Error('Chapter not found')

    const version = (state.versions[chapterId] ?? []).find((entry) => entry._id === versionId)
    if (!version) throw new Error('That version is not stored.')

    chapter.title = version.title
    chapter.content = version.content
    chapter.wordCount = version.wordCount
    chapter.updatedAt = new Date().toISOString()
    if (story) {
      const siblings = state.chapters.filter((c) => c.storyId === story._id)
      story.wordCount = siblings.reduce((sum, c) => sum + c.wordCount, 0)
      story.updatedAt = chapter.updatedAt
    }
    commit(state)
    return response(chapter)
  }
}

// ─── Reading progress ────────────────────────────────────────────────────────

export const progressApi = {
  get: async (storyId: string) => {
    const state = readState()
    return response(state.progress[activeUserId()]?.[storyId] ?? null)
  },
  update: async (storyId: string, data: Partial<ReadingProgress> & { chapterPages?: number }) => {
    const state = readState()
    const userId = activeUserId()
    const bucket = state.progress[userId] ?? {}
    const existing = bucket[storyId]

    // Story progress is measured across the live chapters, not just this page,
    // so a one-page chapter does not count as a finished story.
    const liveChapters = state.chapters
      .filter((chapter) => chapter.storyId === storyId && isLive(chapter))
      .sort((a, b) => a.number - b.number)
    const activeChapter = state.chapters.find((chapter) => chapter._id === (data.chapterId ?? existing?.chapterId))
    const chapterIndex = activeChapter ? liveChapters.findIndex((chapter) => chapter._id === activeChapter._id) : -1
    // The reader knows its real page count at the current text size; the
    // estimate is only the fallback.
    const chapterPages = Math.max(1, data.chapterPages ?? (activeChapter ? estimatePages(activeChapter.content) : 1))
    const pageRatio = Math.min(1, (data.pageNumber ?? existing?.pageNumber ?? 1) / Math.max(1, chapterPages))
    const storyProgress = chapterIndex >= 0
      ? Math.min(1, (chapterIndex + pageRatio) / liveChapters.length)
      : (data.progress ?? existing?.progress ?? 0)

    bucket[storyId] = {
      _id: existing?._id ?? `progress-${userId}-${storyId}`,
      userId,
      storyId,
      chapterId: data.chapterId ?? existing?.chapterId ?? '',
      chapterNumber: data.chapterNumber ?? existing?.chapterNumber ?? 0,
      pageNumber: data.pageNumber ?? existing?.pageNumber ?? 1,
      chapterPages,
      progress: storyProgress,
      // Kept from the first save, so "recently added" never moves as you read.
      startedAt: existing?.startedAt ?? new Date().toISOString(),
      lastReadAt: new Date().toISOString(),
      // Saving a page position must never discard stored annotations.
      bookmarks: data.bookmarks ?? existing?.bookmarks ?? [],
      notes: data.notes ?? existing?.notes ?? [],
      highlights: data.highlights ?? existing?.highlights ?? []
    }
    state.progress[userId] = bucket
    commit(state)
    return response(bucket[storyId])
  }
}

// ─── Comments ────────────────────────────────────────────────────────────────

export const commentsApi = {
  /** Top-level comments, newest first, with one level of replies (oldest first). */
  list: async (storyId: string, chapterId?: string) => {
    const state = readState()
    const userId = activeUserId()
    const liked = new Set(state.commentLikes[userId] ?? [])
    const mine = (comment: Comment): Comment => ({ ...comment, likedByMe: liked.has(comment._id) })

    const scoped = state.comments.filter(
      (comment) =>
        comment.storyId === storyId &&
        (chapterId ? comment.chapterId === chapterId : true)
    )
    const replies = new Map<string, Comment[]>()
    for (const comment of scoped) {
      if (!comment.parentId) continue
      const bucket = replies.get(comment.parentId) ?? []
      bucket.push(mine(comment))
      replies.set(comment.parentId, bucket)
    }

    const items = scoped
      .filter((comment) => !comment.parentId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((comment) => ({
        ...mine(comment),
        replies: (replies.get(comment._id) ?? []).sort(
          (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
        )
      }))

    return response({ items })
  },
  create: async (
    storyId: string,
    data: { content?: string; chapterId?: string; parentId?: string }
  ) => {
    requireSessionAuth()
    const content = (data.content ?? '').trim()
    if (!content) throw new Error('Write something before you post.')
    if (content.length > 2000) throw new Error('A comment can hold up to 2000 characters.')

    const state = readState()
    const story = findStory(state, storyId)
    if (!story) throw new Error('Story not found')

    // Replies stay one level deep: a reply is always attached to a root comment.
    let parentId: string | undefined
    if (data.parentId) {
      const parent = state.comments.find((comment) => comment._id === data.parentId)
      if (!parent || parent.storyId !== story._id) throw new Error('That comment is gone.')
      parentId = parent.parentId ?? parent._id
    }

    const now = new Date().toISOString()
    const author = currentAuthor(state)
    const comment: Comment = {
      _id: `comment-${crypto.randomUUID()}`,
      storyId: story._id,
      chapterId: data.chapterId,
      parentId,
      author: {
        _id: author._id,
        username: author.username,
        displayName: author.displayName,
        avatar: author.avatar
      },
      content,
      likeCount: 0,
      createdAt: now,
      updatedAt: now
    }
    state.comments.push(comment)
    story.commentCount = (story.commentCount ?? 0) + 1
    commit(state)
    return response(comment)
  },
  like: async (commentId: string) => {
    requireSessionAuth()
    const state = readState()
    const comment = state.comments.find((entry) => entry._id === commentId)
    if (!comment) throw new Error('That comment is gone.')

    const userId = activeUserId()
    const mine = state.commentLikes[userId] ?? []
    const liked = !mine.includes(commentId)
    state.commentLikes[userId] = liked
      ? [...mine, commentId]
      : mine.filter((id) => id !== commentId)
    comment.likeCount = Math.max(0, comment.likeCount + (liked ? 1 : -1))
    commit(state)
    return response({ liked, likeCount: comment.likeCount })
  },
  /** Removes the comment, its replies, and keeps the story count honest. */
  delete: async (commentId: string) => {
    requireSessionAuth()
    const state = readState()
    const comment = state.comments.find((entry) => entry._id === commentId)
    if (!comment) throw new Error('That comment is gone.')
    if (comment.author._id !== getSessionUserId()) {
      throw new Error('You can only delete your own comments.')
    }

    const removed = state.comments.filter(
      (entry) => entry._id === commentId || entry.parentId === commentId
    )
    const removedIds = new Set(removed.map((entry) => entry._id))
    state.comments = state.comments.filter((entry) => !removedIds.has(entry._id))

    const story = state.stories.find((entry) => entry._id === comment.storyId)
    if (story) story.commentCount = Math.max(0, (story.commentCount ?? 0) - removed.length)

    commit(state)
    return response({ removed: removed.length })
  }
}

// ─── Settings ────────────────────────────────────────────────────────────────

const DEFAULT_READING: ReadingDefaults = {
  fontFamily: 'serif',
  fontSize: 16,
  autoBookmark: true,
  hapticFeedback: true
}

const settingsFor = (state: ClientState, userId: string): UserSettings => ({
  reading: { ...DEFAULT_READING, ...(state.settings[userId]?.reading ?? {}) }
})

/** Per-user preferences. Every field is read by the reader or the profile. */
export const settingsApi = {
  get: async () => {
    const state = readState()
    return response(settingsFor(state, activeUserId()))
  },
  update: async (patch: Partial<ReadingDefaults>) => {
    requireSessionAuth()
    const state = readState()
    const userId = activeUserId()
    const current = settingsFor(state, userId)
    const next: ReadingDefaults = { ...current.reading }

    if (patch.fontFamily === 'serif' || patch.fontFamily === 'sans') next.fontFamily = patch.fontFamily
    if (typeof patch.fontSize === 'number' && Number.isFinite(patch.fontSize)) {
      next.fontSize = Math.min(24, Math.max(12, Math.round(patch.fontSize)))
    }
    if (typeof patch.autoBookmark === 'boolean') next.autoBookmark = patch.autoBookmark
    if (typeof patch.hapticFeedback === 'boolean') next.hapticFeedback = patch.hapticFeedback

    state.settings[userId] = { reading: next }
    commit(state)
    return response({ reading: next })
  }
}

// ─── Simulated writing assist (no network, no key) ───────────────────────────

export const aiApi = {
  analyze: async () => response({ readability: 'Warm, vivid, and serial-friendly.' }),
  generateTags: async (content: string) => {
    const bank = ['atmospheric', 'character-driven', 'mystery', 'tender', 'high stakes', 'local draft']
    return response({ tags: bank.filter((_, index) => index < Math.max(3, Math.min(6, Math.ceil(words(content) / 120)))) })
  },
  grammarCheck: async () => response({ suggestions: ['Demo mode: no grammar issues found.'] }),
  previouslySummary: async (content?: string) => {
    const opening = (content ?? '').trim().split(/\s+/).slice(0, 12).join(' ')
    return response({
      summary: opening
        ? `Previously: ${opening}… and the chapter opened a new question.`
        : 'Previously, our characters crossed a threshold and found a question waiting.'
    })
  },
  generateCover: async () => response({ coverImage: null }),
  tts: async () => response(new Blob(['Demo audio is unavailable offline.'], { type: 'text/plain' }))
}

// ─── Users ───────────────────────────────────────────────────────────────────

export const usersApi = {
  search: async (q: string) => {
    const lower = q.toLowerCase()
    const items = readState().users
      .filter((user) => [user.username, user.displayName, user.bio ?? ''].join(' ').toLowerCase().includes(lower))
      .slice(0, 5)
    return response({ items })
  },
  profile: async (username: string) => {
    const user = readState().users.find(
      (candidate) => candidate.username === username || candidate._id === username
    )
    if (!user) throw new Error('User not found')
    return response(user)
  },
  stories: async (username: string) => {
    const state = readState()
    const user = state.users.find((candidate) => candidate.username === username || candidate._id === username)
    if (!user) throw new Error('User not found')
    const sessionId = getSessionUserId()
    const items = state.stories
      .filter((story) => story.author._id === user._id)
      .filter((story) => story.status !== 'draft' || story.author._id === sessionId)
      .map(toListItem)
    return response({ items })
  },
  follow: async (_username: string) => response({ following: true }),
  /**
   * Removes the signed-in account and everything that belongs to it: stories,
   * chapters, versions, comments, progress, likes, bookmarks and settings.
   */
  deleteAccount: async () => {
    requireSessionAuth()
    const userId = getSessionUserId()
    const state = readState()
    if (!userId) throw new Error('Sign in to delete your account.')

    const storyIds = new Set(
      state.stories.filter((story) => story.author._id === userId).map((story) => story._id)
    )
    const chapterIds = new Set(
      state.chapters.filter((chapter) => storyIds.has(chapter.storyId)).map((chapter) => chapter._id)
    )

    state.users = state.users.filter((user) => user._id !== userId)
    state.stories = state.stories.filter((story) => !storyIds.has(story._id))
    state.chapters = state.chapters.filter((chapter) => !storyIds.has(chapter.storyId))
    // Own comments, and every comment on a removed story or chapter.
    state.comments = state.comments.filter(
      (comment) =>
        comment.author._id !== userId &&
        !storyIds.has(comment.storyId) &&
        !(comment.chapterId && chapterIds.has(comment.chapterId))
    )
    for (const versionKey of chapterIds) delete state.versions[versionKey]

    delete state.progress[userId]
    delete state.liked[userId]
    delete state.bookmarked[userId]
    delete state.bookmarkAdded[userId]
    delete state.commentLikes[userId]
    delete state.settings[userId]
    delete state.credentials[userId]

    commit(state)
    return response({ deleted: true })
  },
  updateProfile: async (form: FormData) => {
    const state = readState()
    const userId = getSessionUserId()
    if (!userId) throw new Error('Sign in to update your profile.')
    const user = state.users.find((candidate) => candidate._id === userId)
    if (!user) throw new Error('Your account record is missing.')

    const displayName = String(form.get('displayName') ?? '').trim()
    const avatar = form.get('avatar')

    if (displayName) user.displayName = displayName
    if (form.has('bio')) user.bio = String(form.get('bio') ?? '').trim()
    if (typeof avatar === 'string' && avatar) user.avatar = avatar

    // Stories and comments embed a copy of the author, so keep them in sync.
    state.stories = state.stories.map((story) =>
      story.author._id === user._id
        ? { ...story, author: { ...story.author, displayName: user.displayName, avatar: user.avatar, bio: user.bio } }
        : story
    )
    state.comments = state.comments.map((comment) =>
      comment.author._id === user._id
        ? { ...comment, author: { ...comment.author, displayName: user.displayName, avatar: user.avatar } }
        : comment
    )

    commit(state)
    return response(user)
  }
}
