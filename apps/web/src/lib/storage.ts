import type { Chapter, Comment, ReadingProgress, Story, User, UserSettings, Version } from '@/types'
import { demoChapters, demoComments, demoStories, demoUsers } from '@/lib/mockData'

// ─── The one local data store ────────────────────────────────────────────────
// Everything the app persists as content lives in one localStorage key with a
// `version` field. Nothing else may read `crail-auth`; use the accessors below.

export const STATE_KEY = 'crail_frontend_state'
export const STATE_VERSION = 7
export const GUEST_USER_ID = 'guest'
const AUTH_KEY = 'crail-auth'
const LEGACY_STATE_KEYS = ['crail_frontend_state_v2']

export interface Credential {
  userId: string
  salt: string
  hash: string
}

export interface ClientState {
  version: number
  users: User[]
  stories: Story[]
  chapters: Chapter[]
  comments: Comment[]
  /** userId -> storyId -> progress. Annotations live inside the record. */
  progress: Record<string, Record<string, ReadingProgress>>
  /** userId -> story ids */
  liked: Record<string, string[]>
  /** userId -> story ids */
  bookmarked: Record<string, string[]>
  /** userId -> storyId -> ISO time the bookmark was added. */
  bookmarkAdded: Record<string, Record<string, string>>
  /** userId -> comment ids this reader liked */
  commentLikes: Record<string, string[]>
  /** userId -> preferences the app honours. Missing entries use the defaults. */
  settings: Record<string, UserSettings>
  /** userId -> salted password hash. Demo mode only, never sent anywhere. */
  credentials: Record<string, Credential>
  /** chapterId -> snapshots taken at publish time, oldest first. */
  versions: Record<string, Version[]>
}

export type WriteResult =
  | { ok: true }
  | { ok: false; reason: 'quota' | 'unavailable'; message: string }

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

let memoryState: ClientState | null = null
let storageBroken = false

function seedState(): ClientState {
  return {
    version: STATE_VERSION,
    users: clone(demoUsers),
    stories: clone(demoStories),
    chapters: clone(demoChapters),
    comments: clone(demoComments),
    progress: {},
    liked: {},
    bookmarked: {},
    bookmarkAdded: {},
    commentLikes: {},
    settings: {},
    credentials: {},
    versions: {}
  }
}

// ─── Session accessor ────────────────────────────────────────────────────────

interface PersistedSession {
  user?: User
  expiresAt?: number
}

function readPersistedSession(): PersistedSession | null {
  const stores: Storage[] = []
  try { stores.push(window.localStorage) } catch { /* blocked */ }
  try { stores.push(window.sessionStorage) } catch { /* blocked */ }

  for (const store of stores) {
    try {
      const raw = store.getItem(AUTH_KEY)
      if (!raw) continue
      const parsed = JSON.parse(raw) as { state?: PersistedSession } & PersistedSession
      const session = parsed.state ?? parsed
      if (!session?.user?._id) continue
      if (session.expiresAt && Date.now() > Number(session.expiresAt)) return null
      return session
    } catch {
      continue
    }
  }
  return null
}

/** Signed-in user id, or null. The only reader of the auth blob. */
export function getSessionUserId(): string | null {
  return readPersistedSession()?.user?._id ?? null
}

/** Id used to namespace likes, bookmarks and progress. Guests get their own. */
export function activeUserId(): string {
  return getSessionUserId() ?? GUEST_USER_ID
}

export function getSessionUser(): User | null {
  const id = getSessionUserId()
  if (!id) return null
  return readState().users.find((user) => user._id === id) ?? null
}

// ─── Migration ───────────────────────────────────────────────────────────────

function migrate(raw: unknown): ClientState {
  const base = seedState()
  if (!raw || typeof raw !== 'object') return base
  const data = raw as Record<string, any>

  if (data.version === STATE_VERSION) {
    return {
      ...base,
      ...data,
      progress: data.progress ?? {},
      liked: data.liked ?? {},
      bookmarked: data.bookmarked ?? {},
      bookmarkAdded: data.bookmarkAdded ?? {},
      commentLikes: data.commentLikes ?? {},
      settings: data.settings ?? {},
      credentials: data.credentials ?? {},
      versions: data.versions ?? {}
    }
  }

  // v6 has the same shape as v7, without saved settings. Missing settings fall
  // back to the defaults the reader and the settings page show.
  if (data.version === 6) {
    return {
      ...base,
      ...data,
      progress: data.progress ?? {},
      liked: data.liked ?? {},
      bookmarked: data.bookmarked ?? {},
      bookmarkAdded: data.bookmarkAdded ?? {},
      commentLikes: data.commentLikes ?? {},
      settings: {},
      credentials: data.credentials ?? {},
      versions: data.versions ?? {}
    }
  }

  // v5 has the same shape as v6, without the bookmark add times. Existing
  // bookmarks sort by the story update time until they are toggled again.
  if (data.version === 5) {
    return {
      ...base,
      ...data,
      progress: data.progress ?? {},
      liked: data.liked ?? {},
      bookmarked: data.bookmarked ?? {},
      bookmarkAdded: {},
      commentLikes: data.commentLikes ?? {},
      settings: {},
      credentials: data.credentials ?? {},
      versions: data.versions ?? {}
    }
  }

  // v4 has the same shape as v5, without per-user comment likes.
  if (data.version === 4) {
    return {
      ...base,
      ...data,
      progress: data.progress ?? {},
      liked: data.liked ?? {},
      bookmarked: data.bookmarked ?? {},
      bookmarkAdded: {},
      commentLikes: {},
      settings: {},
      credentials: data.credentials ?? {},
      versions: data.versions ?? {}
    }
  }

  // v3 has the same shape as v4, without the per-chapter version snapshots.
  if (data.version === 3) {
    return {
      ...base,
      ...data,
      progress: data.progress ?? {},
      liked: data.liked ?? {},
      bookmarked: data.bookmarked ?? {},
      bookmarkAdded: {},
      commentLikes: {},
      settings: {},
      credentials: data.credentials ?? {},
      versions: {}
    }
  }

  // v2 stored one global progress map keyed by storyId, plus single global
  // like/bookmark arrays, and let accounts overwrite each other. Attribute all
  // of it to whoever is signed in now (or to the guest scope).
  const owner = getSessionUserId() ?? GUEST_USER_ID
  const state: ClientState = {
    ...base,
    users: Array.isArray(data.users) ? data.users : base.users,
    stories: Array.isArray(data.stories) ? data.stories : base.stories,
    chapters: Array.isArray(data.chapters) ? data.chapters : base.chapters,
    comments: Array.isArray(data.comments) ? data.comments : base.comments,
    progress: {},
    liked: {},
    bookmarked: {},
    bookmarkAdded: {},
    commentLikes: {},
    settings: {},
    credentials: {},
    versions: {}
  }

  const legacyProgress = data.progress as Record<string, ReadingProgress> | undefined
  if (legacyProgress && typeof legacyProgress === 'object') {
    const owned: Record<string, ReadingProgress> = {}
    for (const [key, value] of Object.entries(legacyProgress)) {
      if (!value || typeof value !== 'object') continue
      const record = value as ReadingProgress
      const storyId = typeof record.storyId === 'string' ? record.storyId : key
      owned[storyId] = {
        ...record,
        userId: owner,
        storyId,
        bookmarks: record.bookmarks ?? [],
        notes: record.notes ?? [],
        highlights: record.highlights ?? []
      }
    }
    if (Object.keys(owned).length > 0) state.progress[owner] = owned
  }

  if (Array.isArray(data.likedStoryIds) && data.likedStoryIds.length > 0) {
    state.liked[owner] = [...data.likedStoryIds]
  }
  if (Array.isArray(data.bookmarkedStoryIds) && data.bookmarkedStoryIds.length > 0) {
    state.bookmarked[owner] = [...data.bookmarkedStoryIds]
  }

  return state
}

// ─── Read / write ────────────────────────────────────────────────────────────

export function readState(): ClientState {
  if (storageBroken && memoryState) return clone(memoryState)

  try {
    for (const legacyKey of LEGACY_STATE_KEYS) {
      const legacyRaw = localStorage.getItem(legacyKey)
      if (legacyRaw && !localStorage.getItem(STATE_KEY)) {
        const migrated = migrate(JSON.parse(legacyRaw))
        localStorage.setItem(STATE_KEY, JSON.stringify(migrated))
        localStorage.removeItem(legacyKey)
        memoryState = migrated
        return clone(migrated)
      }
    }

    const raw = localStorage.getItem(STATE_KEY)
    if (!raw) {
      const seeded = seedState()
      localStorage.setItem(STATE_KEY, JSON.stringify(seeded))
      memoryState = seeded
      return clone(seeded)
    }

    const state = migrate(JSON.parse(raw))
    memoryState = state
    return clone(state)
  } catch {
    // Corrupt JSON or blocked storage: keep going on the in-memory copy.
    storageBroken = true
    memoryState = memoryState ?? seedState()
    return clone(memoryState)
  }
}

/**
 * Writes the whole state. On failure the change is kept in memory so the
 * session keeps working, and the caller gets a result it must report.
 */
export function writeState(state: ClientState): WriteResult {
  state.version = STATE_VERSION
  memoryState = clone(state)
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state))
    storageBroken = false
    return { ok: true }
  } catch (error) {
    storageBroken = true
    const quota = error instanceof DOMException && (
      error.name === 'QuotaExceededError' ||
      error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      error.code === 22
    )
    return {
      ok: false,
      reason: quota ? 'quota' : 'unavailable',
      message: quota
        ? 'Browser storage is full. Your latest change is kept in this tab only and is lost on reload.'
        : 'Browser storage is unavailable. Your latest change is kept in this tab only.'
    }
  }
}

export function saveUserRecord(user: User): WriteResult {
  const state = readState()
  const index = state.users.findIndex((existing) => existing._id === user._id)
  if (index >= 0) state.users[index] = { ...state.users[index], ...user }
  else state.users = [user, ...state.users]
  return writeState(state)
}

// ─── Writing sprint ──────────────────────────────────────────────────────────
// A sprint is timing, not content, so it has its own small key. It still lives
// here because this module is the only place that touches localStorage.

export const SPRINT_KEY = 'crail_sprint'

export interface SprintState {
  /** The chapter the sprint started on, so another chapter cannot skew it. */
  chapterId: string | null
  active: boolean
  paused: boolean
  /** Seconds counted before the current run started. */
  elapsedSeconds: number
  /** Epoch ms when the current run started, or null while paused. */
  runningSince: number | null
  /** Word count at the moment the sprint started. */
  baselineWords: number
  goal: number
}

export function readSprint(): SprintState | null {
  try {
    const raw = localStorage.getItem(SPRINT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SprintState
    if (!parsed || typeof parsed !== 'object' || !parsed.active) return null
    return parsed
  } catch {
    // A corrupt sprint record must not stop the editor from opening.
    return null
  }
}

export function writeSprint(sprint: SprintState | null): void {
  try {
    if (sprint) localStorage.setItem(SPRINT_KEY, JSON.stringify(sprint))
    else localStorage.removeItem(SPRINT_KEY)
  } catch {
    // Sprint timing is a convenience; blocked storage must not break writing.
  }
}
