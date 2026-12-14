# BUILD_ORDER.md

Working build order for finishing **Crail** (frontend-only story studio).
Everything below was found by reading the code in this repo, not from guesswork.
Work top-down: each phase assumes the previous one is done.

## Progress log

Done and checked in the browser:

- **Phase 0, all of it** — `lib/storage.ts` is the one versioned store with migration from `crail_frontend_state_v2`, hardened writes (quota error is reported, in-memory fallback keeps the tab working), one session accessor, per-user `progress`/`liked`/`bookmarked`; `hooks/useAutosave.ts` (stable debounce, flush on unmount and `beforeunload`) used by the writer and the explore search; seed counts derived from chapter text (192-word chapters, 3 live chapters of 4); `.env.example`, `packages/shared` and the fake `Authorization` header removed; Dockerfile moved to npm + committed lockfile.
- **B1.1, B1.2, B2.1** — were already in from commit `4411caf`.
- **B1.3** — profile name/bio/avatar persist (avatar stored as a data URL, 2 MB limit), story and comment author copies update.
- **B1.4** — `reading` (progress exists, `< 1`), `completed` (`>= 1`), unknown `type` returns an empty list; library `bookmarks` tab mapped to the `bookmarked` filter.
- **B1.5** — like/bookmark hydrate from state and toggle off with counts clamped at 0.
- **B1.6 (local credentials)** — PBKDF2-SHA256 salted hash, unknown identifier and wrong password rejected, duplicate username/email rejected, session in `localStorage` with a 30-day expiry and boot-time check. Seeded accounts claim a password on first sign-in.
- **B1.7** — reader builds paragraphs as React nodes; `dangerouslySetInnerHTML` is gone. Zoom is a font-size change, not `transform: scale`.
- **B1.8** — unknown username is a "User not found" state, drafts are hidden from other readers.
- **B1.9** — one view per story per session, so trending moves.

- **B2.2 (rest)** — the page budget now follows font size, zoom and line spacing, so a page is a page at every zoom; a font or zoom change re-flows the text and stays on the page that holds the paragraph you were reading. Progress records the real page count at that text size, and a page position is only written after the chapter is measured, so a reload no longer overwrites it. Arrow keys turn pages and move to the next/previous chapter at the ends; a horizontal swipe turns pages on touch screens.
- **B2.10** — protected routes send `/login?next=<path>`; sign-in and register return to that path, `next` is limited to local paths, and signed-in readers are bounced from `/login` and `/register`.
- **B2.4** — publish needs a title and at least 20 words; unpublish, delete with confirm and renumbering, move up/down, and scheduled publishing that the reader honours are in (a future chapter is hidden from the story page and the reader refuses it until its time). Each publish stores a snapshot; the chapter panel lists them and can restore one.
- **B2.5** — a Story settings panel edits title, description, genres, tags, language, rating, status and cover through `storiesApi.update`; only the fields it sends change.
- **B2.6** — the sparkle button is a real Assist panel: suggested tags are saved to the story, and the recap is saved as the chapter author note (shown to readers on page 1). The panel says the text is generated locally.
- **B2.7** — a sprint records the word count at its start and counts only new words, has pause/resume, a 250/500/1000 goal, and survives navigation through `crail_sprint`.
- **B2.13** — the signed-in home has a real continue-reading shelf (cover, chapter, story and chapter percent, resume link); the line only shows when there is something to continue.
- **B2.8** — checked: every advertised sort (`trending`, `featured`, `popular`, `newest`, `completed`) is wired in `listStories`, and the explore debounce lives in a ref.
- **B2.6 follow-up** — the assist panel now adds suggested tags to the story's tags instead of replacing them. It shows the tags already on the story, marks a suggestion that is already there, and a chip can be removed before saving. Verified: 3 existing tags + 3 suggestions saved as 6 tags and stayed after reload.
- **B2.3** — comments are live. `commentsApi` lists top-level comments newest first with one level of replies and a per-reader like flag, creates (signed-in only, non-empty, 2000 character limit), toggles a like, and deletes a comment with its replies. A new `components/Comments.tsx` thread does list, post, reply, like and delete-own with optimistic updates, an empty state, a load error with retry and a sign-in prompt. It is on the story page and at the end of every chapter in the reader. `commentCount` is updated on create and delete, and both pages show the same number. Seed comment counts now match the seeded comments. Verified in the browser: post, reply, like, delete (also removed the reply), count moved 4 → 5 → 6 → 4, and a reload kept every comment. `STATE_VERSION` is 5, with a v4 migration branch that adds the per-user comment likes.

- **B2.9** — the library is real. `storiesApi.library({ tab, sort })` returns each story with its resume chapter, story percent, add time and like/bookmark state. `Reading` shows stories with progress under 100%, `Bookmarks` the bookmark list, `My Stories` your own stories. Every row has a progress bar, `Resume · 33% read` (or `Read again · finished`), and like/bookmark buttons that write through `toggleLike`/`toggleBookmark`; removing a bookmark on that tab drops the row. Sort is `Recently read` (last read time) or `Recently added` (bookmark add time, `startedAt` for reading, creation time for your stories). The tab and the sort live only in the URL, so a click, the back button and a reload agree, and a bad value falls back to `reading`. A load failure shows a message and a retry, not an empty list. `STATE_VERSION` is 6: `bookmarkAdded` records the add time, `ReadingProgress.startedAt` holds the first read time, and a v5 branch migrates old bookmarks. Verified in the browser: bookmark a story, `Saved Today`, like toggle, add/recent orders differ, tab and sort survive a reload, remove empties the row, and Resume opens the saved chapter.

- **B2.11** — Settings now has three sections and every control works. **Profile:** Change photo opens a file picker, checks the 2 MB limit and saves the picture as a data URL; display name and bio save as before. **Reading:** default font, text size, `Save my place` and haptics are stored per user through a new `settingsApi`, and the reader reads them: it opens with the saved font and size, and with `Save my place` off it writes no progress at all. **Account:** Delete account asks first, then removes the user, their stories, chapters, versions, comments, progress, likes, bookmarks and settings, signs out and returns to the login page. Notifications and Appearance are gone: no local feature could honour them and dark mode is still unbuilt (D3). `STATE_VERSION` is 7 with a v6 migration, and `settings` lives in the one store. Verified in the browser: saved `sans / 18px / save my place off` survived a reload, a chapter opened in DM Sans 18px, no progress was written with the setting off and it was written again once turned on, the photo replaced the seeded avatar, and deleting the account removed 1 story, 4 chapters and the related data, then signed out.

Next: Sprint 4 — B2.12 (follow), then B3.1 tests.

---

## 0. Baseline — what is actually true today

Verified on this checkout:

| Check | Result |
|---|---|
| `npm install` (workspace root) | OK — 476 packages |
| `cd apps/web && npx tsc --noEmit` | **passes** (exit 0) |
| Test files | **0** |
| ESLint config | **none** (`npm run lint` is just `tsc --noEmit`) |
| Lockfile committed | **no** — `package-lock.json` is git-ignored (`.gitignore:108`) |
| `git status` | clean |

So the app compiles. The problems are **behavioural**: data that silently reverts, controls that do nothing,
and features whose types/APIs exist but whose UI was never built.

### Architecture you must respect while fixing this

Everything is local. There is no server, no database, no auth provider.

- `apps/web/src/lib/mockData.ts` — seeded users/stories/chapters/comments.
- `apps/web/src/lib/api.ts` — the whole "backend". Reads/writes one `localStorage` blob:
  `crail_frontend_state_v2` (api.ts:35), faking 160 ms latency.
- `apps/web/src/store/authStore.ts` — zustand + `persist`, **`sessionStorage`** (authStore.ts:87).
- `apps/web/src/store/readerStore.ts` — zustand, **not persisted**.
- Two writers, two storages, no shared model → that is the root cause of most Phase 1 bugs.

**Rule for this build:** fix the local-first data layer first. Do not add a backend to patch around it
(see Decision D1 if you want to revisit that later).

---

## 1. Phase 0 — Foundations (do first, everything depends on it)

### B0.1 — One storage layer, one source of truth · L
**Problem:** identity is duplicated. `api.ts` guesses the current user by parsing zustand's persisted blob
(`sessionStorage.getItem('crail-auth')`, api.ts:55-57) *and* keeps a separate user list in `localStorage`.
Two stores drift apart on every profile edit.
**Do:** create `src/lib/storage.ts` owning `read/write/migrate`; make `authStore` the only place that writes
the user record; `api.ts` takes the user id from a single accessor; namespace per-user data
(`progress`, `likes`, `bookmarks`) by user id.
**Done when:** signing out and back in shows the same profile/data, and no module reads `crail-auth` directly
except the auth store.

### B0.2 — Harden writes · S
**Problem:** `writeState` (api.ts:47) is a bare `localStorage.setItem`. When quota is exceeded (long chapters
in a small browser quota) it throws inside a save that is wrapped in `try/finally` with no `catch`, so the
author is told "Auto-saved" (WriterPage toolbar) while nothing was written.
**Do:** wrap writes, return a result, surface a real "couldn't save — storage full" toast, keep an in-memory
fallback, and add a `crail_frontend_state` version field + migration function.
**Done when:** forcing a quota error shows an error toast and no false "Saved" state.

### B0.3 — Real autosave · M
**Problem:** `const saveChapter = debounce(...)` is created **inside the component body** (WriterPage.tsx:277),
so every render makes a fresh debouncer with a fresh timer. Debouncing therefore never works, timers stack,
and closing the tab within 1.5 s loses the last edits. ExplorePage has the same bug (ExplorePage.tsx:54),
where it fires one URL update per keystroke.
**Do:** one `useAutosave` hook — stable debounced callback via ref, flush on unmount / route change /
`beforeunload`, save status derived from real promise state, and dirty-chapter tracking in the store.
**Done when:** typing then immediately navigating away never loses text; "Saving…" only resolves to "Saved"
after the write succeeded.

### B0.4 — Seed data consistency · S
**Problem:** seeded chapters claim `wordCount: 4200 + index * 130` (mockData.ts:98) but the chapter body is a
few hundred words. Stories advertise `chapterCount: 4` and `wordCount: 18400` while the reader computes
1 page. Every stat on the site is therefore wrong.
**Do:** derive `wordCount`/`chapterCount`/`pageCount` from content at seed time, and make all display
helpers read the derived values.
**Done when:** story "18.4K words / 4 chapters" matches what the reader actually shows.

### B0.5 — Remove dead scaffolding · S
- `apps/web/.env.example` advertises `VITE_API_URL` — no network code exists.
- `apps/web/Dockerfile` runs `yarn install --frozen-lockfile` with **no yarn.lock** → image build fails.
- `packages/shared` (`@crail/shared`) is imported by nothing.
- `normalizeStory/normalizeUser/normalizeChapter` exist three times (utils.ts and again locally in StoryPage.tsx).
- `apiClient.defaults.headers.common['Authorization']` is set for a server that does not exist.

**Do:** delete what is unused, keep one normalizer (or none after B0.1), fix or delete the Dockerfile,
commit a lockfile. Nothing here should ship as decoration.

---

## 2. Phase 1 — P0: data loss, lies, and security

These lose user work or show false information. Fix all of them before any Phase 3/4 work.

### B1.1 — Reading progress wipes bookmarks, notes and highlights · M
`api.ts:322` rebuilds the progress object with `bookmarks: [], notes: [], highlights: []` on **every** save,
and `ReaderPage` saves every 2 seconds. So the annotation arrays are erased continuously.
**Do:** merge, never overwrite: `{...prev, ...data, bookmarks: data.bookmarks ?? prev.bookmarks ?? []}` (same
for notes/highlights), then move per-chapter progress into its own record.
**Done when:** a bookmark survives 10 s of reading, a reload, and the next chapter.

### B1.2 — Reader bookmarks are memory-only · M
`addBookmark` writes to `readerStore`, which has no `persist` (readerStore.ts:74). `ReaderPage.tsx:76` also
creates the id `${chapterId}-${currentPage}`, so duplicates pile up, `removeBookmark` has no UI, and the
dog-ear/bookmark toast claims success for state that disappears on refresh.
**Do:** persist reader annotations through the storage layer (B0.1), toggle bookmark on/off, and show a
bookmarks list per chapter.

### B1.3 — Profile edits revert on reload · M
`usersApi.updateProfile` (api.ts:369) returns a merged user and **never writes state**. Settings and Profile
both trust it. The avatar path is worse: `URL.createObjectURL(file)` (ProfilePage.tsx:100) is a blob URL,
never stored, dead after reload, and the avatar field is ignored by the API entirely.
**Do:** persist display name/bio/avatar to the user record (data URL or IndexedDB for images), validate size,
and update `state.users` so `/profile/:username` shows the change.
**Done when:** change name + photo → hard refresh → still there.

### B1.4 — Library "Reading" tab shows every story · S
`LibraryPage.tsx:31` sends `type: 'reading'`, but `listStories` only implements `bookmarked`, `liked`,
`history` (api.ts:95-97). Unknown type falls through → all stories returned. "Continue reading" is a lie.
**Do:** implement `reading`/`in-progress` (progress exists and `progress < 1`), add `completed`, and make
unknown types fall back to an empty list instead of everything.

### B1.5 — Likes and bookmarks can't be undone and start wrong · M
`StoryPage.tsx:85-86` initialises `liked`/`bookmarked` to `false` without reading state, so after reload the
story looks un-liked while the count includes you. `storiesApi.like/bookmark` only ever add.
**Do:** hydrate both from state on load, add unlike/unbookmark (decrement, clamp at 0), and derive counts
from the state arrays rather than mutating counters ad hoc.

### B1.6 — Sign-in accepts anything · L
`authApi.login` looks up a user by username/email and, on miss, **logs you in anyway** as `currentUser()`,
with any password (api.ts:143-147). Nothing stores or checks a password. `register` allows duplicate emails.
Sessions live in `sessionStorage`, so a new tab is signed out, and `refreshToken` exists but is never called.
**Do:** store a salted hash (PBKDF2 via `crypto.subtle`) or — cleaner — declare explicit demo mode
(Decision D4) and remove the password field; reject unknown credentials; validate duplicate email/username;
persist to `localStorage` with an expiry, and hydrate auth once at boot.
**Done when:** wrong password fails visibly, duplicate email is rejected, and a new tab stays signed in.

### B1.7 — Reader renders author text as HTML · M 🔴 security
`ReaderPage.tsx:277` uses `dangerouslySetInnerHTML` with the chapter body. A writer typing `<img onerror=…>`
executes in every reader's browser; `<` and `&` also corrupt prose.
**Do:** build paragraphs as React nodes (`content.split(/\n{2,}/).map(...)`), escape by construction, and keep
bionic emphasis as `<strong>` elements, not string concatenation.

### B1.8 — Public profile leaks drafts and fakes 404s · M
`usersApi.stories` returns **all** stories by the author, including `draft`. And `usersApi.profile` falls back
to `currentUser()` for unknown usernames, so `/profile/nobody` renders *your* profile as if it existed.
**Do:** filter non-published stories for non-authors; return `null`/404 for unknown users and show a proper
"user not found" state.
**Done when:** a draft never appears on a reader's view of your profile, and a bad username is a 404 page.

### B1.9 — View counts never move · S
Opening a chapter does not touch `viewCount`, so trending order is frozen seed data.
**Do:** increment once per story/chapter per reader per session, then let `trending` sort on it.

### B1.10 — Progress is shared between accounts · S
`progress` is keyed by `storyId` only and overwrites `userId` on each save; likes/bookmarks are single global
arrays. Two accounts in one browser contaminate each other.
**Do:** key everything by `userId` (falls out of B0.1).

---

## 3. Phase 2 — P1: unfinished core flows

### B2.1 — Chapter navigation is dead code · M
`previousChapter` / `nextChapter` are declared (types/index.ts:88-89) and rendered (ReaderPage.tsx:325, 372)
but **never assigned anywhere** — `chaptersApi.get` returns the bare chapter. The Prev/Next chapter buttons
can never appear.
**Do:** compute neighbours from the published chapter list in `chaptersApi.get`, and add an end-of-chapter
card ("Next chapter" / "Back to story" / "Finished").
**Done when:** reading chapter 1 of a 4-chapter story offers "Next chapter" and it works.

### B2.2 — Reader pagination and zoom are fake · L
`estimatePages` / `getPageContent` (utils.ts) slice the raw string every 2800 chars, so pages begin and end
mid-word and mid-paragraph, the count disagrees with the seeded word count, and page 1 additionally renders
the chapter heading on top of that slice. Zoom is `transform: scale()` on the scrolling column
(ReaderPage.tsx:225) → clipping, blank space, broken text selection, sticky bars unaffected.
**Do:** paragraph-aware pagination (measure with a hidden mirror element or paginate by paragraph/character
budget at the current font size), re-paginate on font/size/zoom change preserving the reading position,
apply zoom as real `font-size`/measure changes, and add keyboard (←/→) + swipe navigation.

### B2.3 — Comments: API and types exist, no UI · L
`commentsApi` (list/create/like/delete) and `Comment` are complete and used **nowhere**. `StoryPage` displays
`commentCount` from the seed.
**Do:** thread on StoryPage (story-level) and at the end of each chapter: list, post, like, delete own,
one-level replies, empty state, optimistic updates. Keep `commentCount` in sync.

### B2.4 — Publishing is one-way and unvalidated · L
`publishChapter` (WriterPage.tsx:343) publishes empty chapters, offers no unpublish, no delete chapter, no
reorder/renumber, no scheduling (`chaptersApi.schedule` is a stub), no version history
(`chaptersApi.versions` returns `[]`, `restoreVersion` is a no-op). Story `status` never leaves `draft`.
**Do:** publish guard (min words / non-empty title), unpublish, delete with confirm, drag-reorder +
renumber, scheduled publish honoured by the reader, and version snapshots on publish (that also powers
"restore").

### B2.5 — Story metadata is write-once · M
`storiesApi.update` exists and is never called. There is no way to change title, description, genre, tags,
cover, content rating, language, or status after the creation modal.
**Do:** a Story Settings panel in the writer (title, description, genre multi-select from `GENRES`, tags,
cover upload/paste, rating, status, complete toggle) writing through `storiesApi.update`.

### B2.6 — The "AI" surface is a toast · L (Decision D2)
`generateAiTags` shows the tags in a toast and **discards them** — they are never saved to the story.
`analyze`, `grammarCheck`, `previouslySummary`, `generateCover`, `tts` have no UI at all.
**Do:** pick a direction (D2) and finish it: an Assist drawer that saves generated tags to the story, writes
"previously on" summaries into `authorNote`, and either implements or deletes the remaining stubs. Never ship
a sparkle button that only toasts.

### B2.7 — Sprint timer measures the wrong number · S
WriterPage.tsx:299 sets `sprintWords` to the chapter's **total** word count, the goal is hardcoded 500, and
nothing persists across navigation.
**Do:** record the baseline word count when the sprint starts, count the delta, add pause/resume and a
selectable goal, persist the active sprint.

### B2.8 — Sort options are no-ops · M
`ExplorePage` offers `featured`, `popular`, `completed`; `listStories` only understands `newest`, `updated`,
`likes`, and everything else silently falls back to trending (api.ts:83, 100-103). Home links to
`/explore?sort=featured`. The Explore search box also re-creates its debounce every render (ExplorePage.tsx:54).
**Do:** implement every advertised sort (featured = curated flag, popular = likes+views, completed = status
filter), fix the debounce with a ref, and never advertise an option that isn't wired.

### B2.9 — Library needs real actions · M
No "continue reading" CTA with position, no remove-from-library, no sort, no filtering, `history` type unused,
and the tab ↔ `searchParams` sync effect (LibraryPage) can fight the user's clicks.
**Do:** resume buttons with "% read", remove bookmark/like, sort by recently read / added, and single-source
the tab state from the URL.

### B2.10 — Auth UX dead ends · S
`LoginPage` always navigates to `/` and `ProtectedRoute` (App.tsx:18-20) drops the intended destination, so
"Write" → sign in → home instead of the writer. `/login` doesn't redirect already-authenticated users.
**Do:** `?next=` redirect through protected routes, redirect-back after login/register, and bounce signed-in
users away from `/login` and `/register`.

### B2.11 — Settings is a mockup · M
Every one of these is inert: **Change photo** (SettingsPage.tsx:132), all three **Save preferences** buttons
(191, 215, 284), theme selection (239, with "Dark mode coming soon"), **Delete account** (319). Reading
preferences never reach `readerStore`, so changing them changes nothing.
**Do:** either persist each control to a settings slice and honour it, or remove the section. No enabled
button may do nothing. Reading defaults must seed the reader.

### B2.12 — Follow is cosmetic · M
`usersApi.follow` returns `{following:true}` and never changes counts or state; the button resets on reload.
**Do:** persist following/follower ids, update both counts, hydrate button state, and add followers/following
lists on the profile.

### B2.13 — Home says "Continue where you left off" and shows nothing · S
The signed-in hero prints that line with no content under it, and "Featured" is just a likes sort, identical
to trending in practice.
**Do:** a real continue-reading shelf (cover, chapter, % read, resume), and a featured flag in the data model.

---

## 4. Phase 3 — P2: quality gates

- **B3.1 Tests — none exist.** Add Vitest + Testing Library for `api.ts` (like/unlike, bookmark toggling,
  progress merge, pagination), and Playwright for 6 smoke flows: browse → read → bookmark → reload; register →
  write → publish → read own chapter; library tabs; search; settings save; 404s. Exit criteria for Phase 1/2.
- **B3.2 Accessibility.** Icon-only buttons have no accessible name (SiteHeader toggle, ReaderPage zoom/
  bookmark/focus/settings, StoryPage share/like/bookmark). Custom modals in WriterPage lack `role="dialog"`,
  focus trap and initial focus. Add a skip link, visible focus rings, and keyboard support in the reader.
- **B3.3 Service worker + localStorage.** `vite-plugin-pwa` (`autoUpdate`) plus a versioned local blob can
  serve stale UI against new data shapes. Define the upgrade path (SW update prompt + state migration from B0.2).
- **B3.4 Build/deploy truth.** Commit a lockfile, drop the yarn-based Dockerfile or convert it to npm, delete
  `.env.example`, and keep `vercel.json`/`nginx.conf` (both fine) as the static-hosting contract.
- **B3.5 Error and empty states.** `catch {}` is everywhere (ReaderPage.tsx:50, LibraryPage, ProfilePage,
  HomePage) so failures look like empty content. Add a global error boundary, per-page error states, and
  retry; ban empty catch blocks.
- **B3.6 Type hygiene.** Remove the snake_case fallbacks (`as any` in StoryCard, StoryRow, SearchModal,
  StoryPage) once the data layer is single-source; they hide real shape bugs.

---

## 5. Phase 4 — New features (only after Phase 1 + 2 are green)

Types, stores and API stubs for most of these already exist — finish them instead of inventing new models.

1. **B4.1 Highlights & margin notes** — `Highlight`/`ReaderNote` types + store actions + progress fields are
   already there; needs text-selection UI, colour picker, notes panel, and an export.
2. **B4.2 Narration (TTS) & ambient audio** — `aiApi.tts` is a stub returning a text blob; `settings.ambientAudio`
   is unused. Wire the Web Speech API (works offline, no backend, no key) with play/pause/rate and per-page
   highlighting.
3. **B4.3 Story bible** — `Character`/`Location` types are declared on `Story` with empty arrays. Add per-story
   CRUD, roles, relationships, and mention highlighting in the editor.
4. **B4.4 Author analytics** — `StoryAnalytics` + `storiesApi.analytics` (fake numbers) with no screen. Compute
   real local metrics: reads per chapter, completion %, drop-off by chapter/page, daily trend sparklines.
5. **B4.5 Export / import** — JSON + Markdown export of drafts and library, and an import that restores. This is
   the only real protection against a user clearing `localStorage`.
6. **B4.6 Reading goals & streaks** — daily target, streak counter, "continue reading" shelf (pairs with B2.13).
7. **B4.7 Collections / series** — reading lists, series grouping, and tag/genre browse pages (genres currently
   only filter on Explore).
8. **B4.8 Search improvements** — author/genre/tag facets, sorted results, recent-search management, and
   keyboard navigation in the modal.

---

## 6. Decisions you need to make first

| ID | Decision | Recommendation |
|----|----------|----------------|
| **D1** | Local-first forever, or eventually a real backend? | Finish as local-first (Phases 1-2). A backend rewrites the whole data layer — decide before B0.1, not after. |
| **D2** | "AI" features: simulated or real? | Real requires a server + API key, which breaks the frontend-only constraint. Simulate honestly (label it), or cut the stubs. |
| **D3** | Dark mode: ship or remove the Appearance tab? | Remove the tab until it is built. A "coming soon" panel with live-looking buttons is a bug report. |
| **D4** | Password handling with no server | Either PBKDF2-hashed local credentials, or an explicit "Demo mode — no password" flow. Do not keep accepting any password behind a password field. |

---

## 7. Suggested sequence

| Sprint | Contents | Exit criteria |
|--------|----------|---------------|
| **1 — Stop the bleeding** | B0.1, B0.2, B0.3, B1.1-B1.5, B1.7 | No data loss on reload; no HTML injection; library/bookmark/like state honest |
| **2 — Finish identity & reading** | B1.6, B1.8-B1.10, B0.4, B0.5, B2.1, B2.2, B2.10 | Sign-in is real, chapters chain, pagination is paragraph-aware |
| **3 — Finish writing** | B2.4-B2.8, B2.13 | Publish/unpublish/delete/schedule, story settings, working sorts |
| **4 — Finish the surface** | B2.3, B2.9, B2.11, B2.12, B3.1-B3.6 | Comments live, zero inert controls, tests green, a11y pass |
| **5 — Grow** | B4.1-B4.8, one at a time, each behind a green test suite | Each feature ships with tests and no regressions |

**Sizes:** S ≈ under half a day, M ≈ 1 day, L ≈ 2-3 days for one developer.

---

## 8. Definition of done (per item)

1. Matches the "Done when" line in its entry.
2. `cd apps/web && npx tsc --noEmit` passes.
3. The behaviour is exercised by a test (Vitest) or a Playwright smoke flow.
4. No `catch {}` swallowing the failure path it introduced.
5. No new button, tab or toggle that renders without doing anything.

---

## 9. Assumptions made while writing this

- The frontend-only architecture is intentional (it is the current commit's whole point), so every fix stays
  local-first and adds no server or dependency beyond dev tooling.
- "Finished" means the advertised product works end to end offline: browse, read, write, publish, sign in,
  manage settings — not that every stub becomes a real AI service.
- Feature work in Phase 4 is additive; nothing there is needed to call the current scope complete.
