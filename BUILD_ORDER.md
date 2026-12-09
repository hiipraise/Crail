# BUILD_ORDER.md

Working build order for finishing **Crail** (frontend-only story studio).
Everything below was found by reading the code in this repo, not from guesswork.
Work top-down: each phase assumes the previous one is done.

> **Audit — 9 Dec 2026.** Re-read every file against the first version of this document.
> Four items are now done (commit `4411caf Fix reader navigation, pagination and annotation
> persistence`), one is half done, the rest still reproduce. Stale line numbers were replaced
> with function names. See §0 for the status table.

---

## 0. Baseline — what is actually true today

Verified on this checkout on 9 Dec 2026:

| Check | Result |
|---|---|
| `npm install` (workspace root) | OK — exit 0 |
| `cd apps/web && npx tsc --noEmit` | **passes** (exit 0) |
| Test files | **0** (no `*.test.*`, `*.spec.*`, Vitest or Playwright config) |
| ESLint config | **none** (`npm run lint` is just `tsc --noEmit`) |
| Lockfile committed | **no** — `package-lock.json` exists on disk but `.gitignore:108` ignores it |
| `git status` | clean |
| Last commit | `4411caf Fix reader navigation, pagination and annotation persistence` |

So the app compiles. The problems are **behavioural**: data that silently reverts, controls that
do nothing, and features whose types/APIs exist but whose UI was never built.

### Status after the audit

| Status | Items |
|---|---|
| ✅ Done | **B1.1**, **B1.2**, **B2.1** — fixed in `4411caf`; small residues noted per item |
| ✅ Done (sprint 1) | **B0.2**, **B0.3** — hardened writes, versioned blob, real autosave in the writer and Explore |
| ✅ Done (sprint 1, part 2) | **B1.3**, **B1.4**, **B1.5**, **B1.7** — profile saved to the user record, real Reading tab, likes/bookmarks hydrate and toggle, reader renders text only |
| 🟡 Partial | **B2.2** — paragraph-aware pages ship; zoom, re-pagination and key/swipe input do not |
| ⬜ Open | everything else |

### New findings from this audit (not in the first pass)

1. ~~**`WriterPage.saveChapter` has `try/finally` with no `catch`.**~~ Fixed with B0.2/B0.3: the
   save now reports a real failure through `useAutosave`.
2. **`apiClient.post` answers any unknown path with `refreshToken`** (`api.ts`, the final
   `return authApi.refreshToken(...)`). A typo in a path silently signs the caller in as
   `currentUser()` instead of failing. This is part of B0.5.
3. **Annotations have two homes.** `readerStore` (`localStorage` key `crail-reader`) owns
   bookmarks/highlights/notes, and `progress.bookmarks/notes/highlights` still exist and are
   merged by `progressApi.update`. B1.1 stopped the wipe, but the two lists can now drift.
   Pick one owner in B0.1.
4. **Home page still advertises AI** ("write with AI assistance") while `aiApi` is simulated and
   its tags are thrown away (B2.6). Either label the simulation or change the copy.
5. **`demoStories` has no `draft` story**, so the draft-leak bug in B1.8 cannot be seen with seed
   data alone — it shows only on a story created through the writer. Add a draft to the seed when
   fixing B1.8 so the check is visible.
6. **`chaptersApi.list` exposes unpublished chapters to everyone.** `StoryPage` filters them for
   non-authors, but the API does not. Move the filter into the data layer (B1.8).

### Architecture you must respect while fixing this

Everything is local. There is no server, no database, no auth provider.

- `apps/web/src/lib/mockData.ts` — seeded users/stories/chapters/comments.
- `apps/web/src/lib/api.ts` — the whole "backend". Reads/writes one `localStorage` blob:
  `crail_frontend_state_v2` (`STATE_KEY`), faking 160 ms latency.
- `apps/web/src/store/authStore.ts` — zustand + `persist`, **`sessionStorage`**, key `crail-auth`.
- `apps/web/src/store/readerStore.ts` — zustand + `persist`, **`localStorage`**, key `crail-reader`
  (annotations and reader settings only).
- Two writers, two storages, no shared model → that is the root cause of most Phase 1 bugs.

**Rule for this build:** fix the local-first data layer first. Do not add a backend to patch around
it (see Decision D1 if you want to revisit that later).

---

## 1. Phase 0 — Foundations (do first, everything depends on it)

### B0.1 — One storage layer, one source of truth · L ⬜
**Problem:** identity is duplicated. `currentUser()` in `api.ts` parses zustand's persisted blob
(`sessionStorage.getItem('crail-auth')`) *and* keeps a separate user list in `localStorage`.
Two stores drift apart on every profile edit. Annotations are also stored twice (see finding 3).
**Do:** create `src/lib/storage.ts` owning `read/write/migrate`; make `authStore` the only place
that writes the user record; `api.ts` takes the user id from a single accessor; namespace per-user
data (`progress`, `likes`, `bookmarks`) by user id; give annotations one owner.
**Done when:** signing out and back in shows the same profile/data, and no module reads `crail-auth`
directly except the auth store.

### B0.2 — Harden writes · S ✅ DONE
**Was:** `writeState` was a bare `localStorage.setItem`. A quota error threw inside a save that ended
in `try/finally` with no `catch`, so the author was told "Auto-saved" while nothing was written.
**Now:** `lib/storage.ts` owns browser storage. `writeJson` catches quota and blocked-storage errors
and returns a result; `StorageError` carries the message. `api.ts` wraps every write in `persist()`,
which throws on failure, keeps the newest state in memory (`fallbackState`) so the tab stays usable,
and stamps the blob with `version: 2`. `migrateState` lifts the old unversioned blob.
**Verified in the browser:** with `localStorage.setItem` patched to throw `QuotaExceededError`,
typing shows "Not saved", a "Could not save" toast appears, and the text stays in the editor.
**Residue:** reader progress saves still swallow the error (`ReaderPage` uses `.catch(() => {})`);
surface that in B3.5.

### B0.3 — Real autosave · M ✅ DONE
**Was:** `const saveChapter = debounce(...)` was created **inside the component body**
(`WriterPage`), so every render made a fresh debouncer with a fresh timer. Debouncing never worked,
timers stacked, and closing the tab within 1.5 s lost the last edits. The toolbar also showed a
hard-coded "Auto-saved" whenever a save was not running. `ExplorePage` had the same bug for search.
**Now:** `hooks/useAutosave.ts` keeps one debounced save in refs across renders, sets `pending` on
every edit, and resolves to `saved` or `error` from the real promise. It flushes on unmount, on
`beforeunload` and on `pagehide`. `WriterPage` flushes before switching chapters and before publish,
shows "Unsaved changes / Saving… / Saved / Not saved", and toasts a real failure. `ExplorePage`
builds its debouncer with `useMemo` and cancels it on unmount; `debounce()` now returns a
`cancel` method.
**Verified in the browser:** typing shows "Unsaved changes" → 1.5 s later the text is in
`crail_frontend_state_v2` and the label reads "Saved"; typing then leaving the route at once still
persists the new sentence.
**Residue:** the `beforeunload` flush only works while a save reaches storage before its first
`await`. Keep that rule for any future save path.

### B0.4 — Seed data consistency · S ⬜
**Problem:** seeded chapters claim `wordCount: 4200 + index * 130` in `mockData.ts` but the chapter
body is a few hundred words. Stories advertise `chapterCount: 4` and `wordCount: 18400` while the
reader computes 1–2 pages from the body. Every stat on the site is therefore wrong.
**Do:** derive `wordCount`/`chapterCount`/`pageCount` from content at seed time, and make all display
helpers read the derived values.
**Done when:** story "18.4K words / 4 chapters" matches what the reader actually shows.

### B0.5 — Remove dead scaffolding · S ⬜
Still present on this checkout:
- `apps/web/.env.example` advertises `VITE_API_URL` — no network code exists.
- `apps/web/Dockerfile` copies `yarn.lock*` and runs `yarn install --frozen-lockfile` with **no
  yarn.lock** → image build fails.
- `packages/shared` (`@crail/shared`) is imported by nothing (checked: only its own `package.json`).
- `normalizeStory/normalizeUser/normalizeChapter` exist in `lib/utils.ts` and again locally in
  `StoryPage.tsx`.
- `apiClient.defaults.headers.common['Authorization']` is set for a server that does not exist.
- `apiClient.post` returns a refresh response for **any** unhandled path (see finding 2).
- `package-lock.json` is generated but git-ignored, so installs are not reproducible.

**Do:** delete what is unused, keep one normalizer (or none after B0.1), fix or delete the
Dockerfile, remove the lockfile ignore and commit it, make unknown API paths throw.
**Done when:** `git ls-files package-lock.json` prints the file and nothing imports a dead module.

---

## 2. Phase 1 — P0: data loss, lies, and security

These lose user work or show false information. Fix all of them before any Phase 3/4 work.

### B1.1 — Reading progress wipes bookmarks, notes and highlights · M ✅ DONE
**Was:** `progressApi.update` rebuilt the progress object with `bookmarks: [], notes: [], highlights: []`
on **every** save, and `ReaderPage` saves every 2 seconds.
**Now:** `progressApi.update` merges — `data.bookmarks ?? existing?.bookmarks ?? []` (same for notes
and highlights). A bookmark survives the 2 s save, a reload, and the next chapter.
**Residue:** annotations are still duplicated with `readerStore` (finding 3), and progress is still
keyed by `storyId` only (B1.10), so two accounts in one browser still share a progress record.

### B1.2 — Reader bookmarks are memory-only · M ✅ DONE
**Was:** `readerStore` had no `persist`, so bookmarks died on refresh; `addBookmark` piled up
duplicates and there was no way to remove one.
**Now:** `readerStore` persists to `localStorage` (`crail-reader`), bookmarks are stored per
chapter/page, re-adding the same page replaces the record, and `ReaderPage.handleBookmarkPage`
toggles off when the page is already bookmarked (dog-ear and fill state follow).
**Residue:** no bookmarks list per chapter, and `addHighlight`/`addNote` still append without
de-duplication (B4.1 will need this).

### B1.3 — Profile edits revert on reload · M ✅ DONE
**Was:** `usersApi.updateProfile` returned a merged user and **never wrote state**. Settings and
Profile both trusted it, so the name/bio you saved lived only in the auth store until reload. The
avatar path was worse: `URL.createObjectURL(file)` was a blob URL, never stored, dead after reload,
and the API ignored the avatar field.
**Now:** `updateProfile` upserts the current user in `state.users`, writes display name, bio and
avatar, and copies the new name/avatar/bio onto that author's stories, then persists once. Photo
input is checked against 5 MB, cropped to a 256 px square JPEG data URL on a canvas, and stored in
the blob, so a hard refresh keeps it. Profile and Settings both use the returned user, not a local
object URL; Settings' "Change photo" button now opens a real file picker.
**Verified in the browser:** saved display name "Audit Name 9 Dec", reloaded the page, and the
Settings field still held it; a story card by that author showed the new name too. A 2×2 PNG upload
was stored as a 1547-byte `data:image/jpeg` URL and was still there after a reload.
**Residue:** a photo still costs localStorage quota; the 256 px crop keeps it near 20 KB.

### B1.4 — Library "Reading" tab shows every story · S ✅ DONE
**Was:** `LibraryPage` sent `type: 'reading'`, but `listStories` only implemented `bookmarked`,
`liked` and `history`. An unknown type fell through and returned every story, so "Continue reading"
was a lie.
**Now:** `listStories` implements `reading` (and `in-progress`) as "a progress record exists and
`progress < 1`", and `completed` as "progress ≥ 1". It also keeps a list of known types; any other
type returns an empty list, never everything. `LibraryPage` also maps the tab name `bookmarks` to
the API type `bookmarked`; it used to send `bookmarks`, which only "worked" while unknown types
returned everything.
**Verified in the browser:** the Bookmarks tab listed the bookmarked story, and the Reading tab
listed the same story once its saved progress was 0.4.
**Residue:** completion is still `page / totalPages` from the reader, so a one-page chapter counts as
completed at once. A "continue reading" button with position is still B2.9.

### B1.5 — Likes and bookmarks can't be undone and start wrong · M ✅ DONE
**Was:** `StoryPage` started `liked`/`bookmarked` at `false` without reading state, so after a reload
the story looked un-liked while the count included you. `storiesApi.like/bookmark` only ever added,
so there was no unlike/unbookmark.
**Now:** `storiesApi.engagement(id)` returns the saved `liked`/`bookmarked` flags, and `StoryPage`
calls it after load. `like` and `bookmark` are true toggles: a second call removes the id from the
state array and lowers the count, clamped at 0. Each answer carries the new count, and the page sets
its count from that answer, so a failed write restores the old state and shows a toast.
**Verified in the browser:** the like button was filled after a reload, a second click removed the
like and the count went 18301 → 18300. The bookmark button was filled after a reload and a second
click removed it, 7201 → 7200, and the story left the Bookmarks tab.
**Residue:** counts are still stored numbers, not derived, because the seed counts include other
readers. `likeCount` can still be edited out of step by other code that writes it directly.

### B1.6 — Sign-in accepts anything · L ⬜
`authApi.login` looks up a user by username/email and, on miss, **logs you in anyway** as
`currentUser()`, with any password. Nothing stores or checks a password. `register` replaces a user
with the same **username** but allows duplicate emails. Sessions live in `sessionStorage`, so a new
tab is signed out, and `refreshToken` exists in the store but nothing calls it.
**Do:** store a salted hash (PBKDF2 via `crypto.subtle`) or — cleaner — declare explicit demo mode
(Decision D4) and remove the password field; reject unknown credentials; validate duplicate
email/username; persist to `localStorage` with an expiry, and hydrate auth once at boot.
**Done when:** wrong password fails visibly, duplicate email is rejected, and a new tab stays signed in.

### B1.7 — Reader renders author text as HTML · M 🔴 security ✅ DONE
**Was:** `ReaderPage` built the chapter body into a string and passed it to
`dangerouslySetInnerHTML`. A writer typing `<img onerror=…>` ran in every reader's browser, and `<`
and `&` also corrupted prose. Bionic mode made it worse by joining `<strong>` tags into the string.
**Now:** `ChapterBody` in `ReaderPage` maps `splitParagraphs(content)` to React `<p>` nodes, so text
is escaped by React. `BionicText` splits each paragraph on whitespace and wraps the first half of
each word in a real `<strong>` element. `dangerouslySetInnerHTML` is gone from the file.
**Verified in the browser:** a chapter body set to `<img src=x onerror="window.__xss=1">XSS <b>bold</b>
& done` rendered as visible text, added no `img` or `b` element to the page, ran no script, and kept
the `&` character. Add this as a Playwright check in B3.1.
**Residue:** reader progress saves still swallow failures (B3.5).

### B1.8 — Public profile leaks drafts and fakes 404s · M ⬜
`usersApi.stories` returns **all** stories by the author, including `draft`, and `usersApi.profile`
falls back to `currentUser()` for unknown usernames, so `/profile/nobody` renders *your* profile as
if it existed. `chaptersApi.list` also returns unpublished chapters to everyone (finding 6).
**Do:** filter non-published stories for non-authors, filter unpublished chapters in the data layer,
return `null`/404 for unknown users and show a proper "user not found" state. Add a draft story to
the seed so the check is real.
**Done when:** a draft never appears on a reader's view of your profile, and a bad username is a 404 page.

### B1.9 — View counts never move · S ⬜
Opening a chapter does not touch `viewCount` (no increment exists anywhere in `api.ts`), so trending
order is frozen seed data.
**Do:** increment once per story/chapter per reader per session, then let `trending` sort on it.

### B1.10 — Progress is shared between accounts · S ⬜
`progress` is keyed by `storyId` only and overwrites `userId` on each save; likes/bookmarks are single
global arrays. Two accounts in one browser contaminate each other.
**Do:** key everything by `userId` (falls out of B0.1).

---

## 3. Phase 2 — P1: unfinished core flows

### B2.1 — Chapter navigation is dead code · M ✅ DONE
**Was:** `previousChapter` / `nextChapter` were declared on `Chapter` and rendered by `ReaderPage`
but **never assigned**, so the Prev/Next chapter buttons could not appear.
**Now:** `chaptersApi.get` resolves neighbours from the story's published chapters (falling back to
all chapters for unpublished ones) and returns `previousChapter`/`nextChapter`; the reader's
Prev ch / Next ch buttons work and follow publication order.
**Residue:** no end-of-chapter card ("Next chapter" / "Back to story" / "Finished"). Add it here.

### B2.2 — Reader pagination and zoom are fake · L 🟡 PARTIAL
**Was:** `estimatePages` / `getPageContent` sliced the raw string every 2800 chars, so pages began
and ended mid-word, and page 1 additionally rendered the heading on top of that slice.
**Now:** `splitParagraphs` + `paginateParagraphs` group whole paragraphs into pages of about 2800
characters; `getPageContent` joins complete paragraphs, and the chapter heading renders as a separate
block above page 1, not inside the slice.
**Still open:**
- Pages are a fixed character budget. Changing font size or zoom does **not** re-paginate, so a page
  can overflow or leave half the screen blank.
- Zoom is still `transform: scale()` on the scrolling column → clipping, blank space, broken text
  selection, sticky bars unaffected.
- No keyboard (←/→) or swipe navigation.
**Do:** paginate by paragraph against the current font size/measure (hidden mirror element or
measure-after-render), re-paginate on font/size/zoom change preserving the reading position, apply
zoom as real `font-size`/measure changes, and add keyboard + swipe navigation.
**Done when:** a page never cuts a paragraph, a font-size change repaginates in place, and ←/→ moves pages.

### B2.3 — Comments: API and types exist, no UI · L ⬜
`commentsApi` (list/create/like/delete) and `Comment` are complete and used **nowhere** (checked).
`StoryPage` displays `commentCount` from the seed. `commentsApi.like` and `.delete` are stubs that
return `{ ok: true }`.
**Do:** thread on StoryPage (story-level) and at the end of each chapter: list, post, like, delete
own, one-level replies, empty state, optimistic updates, and real like/delete in the API. Keep
`commentCount` in sync.

### B2.4 — Publishing is one-way and unvalidated · L ⬜
`WriterPage.publishChapter` publishes empty chapters, offers no unpublish, no delete chapter, no
reorder/renumber, no scheduling (`chaptersApi.schedule` is a stub), no version history
(`chaptersApi.versions` returns `[]`, `restoreVersion` is a no-op). Story `status` never leaves
`draft`.
**Do:** publish guard (min words / non-empty title), unpublish, delete with confirm, drag-reorder +
renumber, scheduled publish honoured by the reader, and version snapshots on publish (that also
powers "restore"). Move story status to `ongoing` on first publish.
**Done when:** an empty chapter cannot be published and a published chapter can be unpublished.

### B2.5 — Story metadata is write-once · M ⬜
`storiesApi.update` exists and is never called (checked). It also only writes title and description.
There is no way to change genre, tags, cover, content rating, language, or status after the creation
modal.
**Do:** a Story Settings panel in the writer (title, description, genre multi-select from `GENRES`,
tags, cover upload/paste, rating, status, complete toggle) writing through `storiesApi.update`, with
the API extended to accept the new fields.

### B2.6 — The "AI" surface is a toast · L (Decision D2) ⬜
`WriterPage.generateAiTags` shows the tags in a toast and **discards them** — they are never saved to
the story. `analyze`, `grammarCheck`, `previouslySummary`, `generateCover`, `tts` have no UI at all,
and the home page still advertises "write with AI assistance".
**Do:** pick a direction (D2) and finish it: an Assist drawer that saves generated tags to the story,
writes "previously on" summaries into `authorNote`, and either implements or deletes the remaining
stubs. Label simulated output as simulated, and fix the home-page copy. Never ship a sparkle button
that only toasts.

### B2.7 — Sprint timer measures the wrong number · S ⬜
`WriterPage` sets `sprintWords` to the chapter's **total** word count, the goal is hardcoded
(`useState(500)` with no setter), and nothing persists across navigation.
**Do:** record the baseline word count when the sprint starts, count the delta, add pause/resume and a
selectable goal, persist the active sprint.

### B2.8 — Sort options are no-ops · M ⬜
`ExplorePage` offers `trending`, `featured`, `newest`, `popular`, `completed`; `listStories` only
understands `newest`, `updated`, `likes`, and everything else silently falls back to trending. Home
links to `/explore?sort=featured`. The Explore search box also re-creates its debounce every render.
**Do:** implement every advertised sort (featured = curated flag, popular = likes+views, completed =
status filter), fix the debounce with a ref, and never advertise an option that isn't wired.

### B2.9 — Library needs real actions · M ⬜
No "continue reading" CTA with position, no remove-from-library, no sort, no filtering, `history` type
unused, and the tab ↔ `searchParams` sync effect in `LibraryPage` can fight the user's clicks.
**Do:** resume buttons with "% read", remove bookmark/like, sort by recently read / added, and
single-source the tab state from the URL.

### B2.10 — Auth UX dead ends · S ⬜
`LoginPage` always navigates to `/` after `login()`, and `ProtectedRoute` in `App.tsx` redirects to
`/login` and drops the intended destination, so "Write" → sign in → home instead of the writer.
`/login` doesn't redirect already-authenticated users.
**Do:** `?next=` redirect through protected routes, redirect-back after login/register, and bounce
signed-in users away from `/login` and `/register`.

### B2.11 — Settings is a mockup · M ⬜
Every one of these is inert: **Change photo** (no handler), all three **Save preferences** buttons
(notifications, privacy, reading), theme selection (static buttons plus "Dark mode coming soon"), and
**Delete account** (no handler). Reading preferences never reach `readerStore`, so changing them
changes nothing.
**Do:** either persist each control to a settings slice and honour it, or remove the section. No
enabled button may do nothing. Reading defaults must seed the reader.

### B2.12 — Follow is cosmetic · M ⬜
`usersApi.follow` returns `{following:true}` and never changes counts or state; the button resets on
reload.
**Do:** persist following/follower ids, update both counts, hydrate button state, and add
followers/following lists on the profile.

### B2.13 — Home says "Continue where you left off" and shows nothing · S ⬜
The signed-in hero prints that line with no content under it, and "Featured" is just a likes sort,
identical to trending in practice.
**Do:** a real continue-reading shelf (cover, chapter, % read, resume), and a featured flag in the
data model.

---

## 4. Phase 3 — P2: quality gates

- **B3.1 Tests — none exist (re-checked).** Add Vitest + Testing Library for `api.ts` (like/unlike,
  bookmark toggling, progress merge, pagination), and Playwright for 6 smoke flows: browse → read →
  bookmark → reload; register → write → publish → read own chapter; library tabs; search; settings
  save; 404s. Exit criteria for Phase 1/2.
- **B3.2 Accessibility.** Icon-only buttons have no accessible name (SiteHeader toggle, ReaderPage
  zoom/bookmark/focus/settings, StoryPage share/like/bookmark). Custom modals in WriterPage lack
  `role="dialog"`, focus trap and initial focus. Add a skip link, visible focus rings, and keyboard
  support in the reader.
- **B3.3 Service worker + localStorage.** `vite-plugin-pwa` is configured with `autoUpdate`, and the
  state blob is `crail_frontend_state_v2` with no version field, so a new UI can meet old data.
  Define the upgrade path (SW update prompt + state migration from B0.2).
- **B3.4 Build/deploy truth.** Commit the lockfile (it exists on disk and is ignored), drop the
  yarn-based Dockerfile or convert it to npm, delete `.env.example`, and keep `vercel.json` /
  `nginx.conf` (both correct) as the static-hosting contract.
- **B3.5 Error and empty states.** `catch {}` is everywhere (ReaderPage load, LibraryPage,
  ProfilePage, HomePage, WriterPage) so failures look like empty content. Add a global error boundary,
  per-page error states, and retry; ban empty catch blocks.
- **B3.6 Type hygiene.** Remove the snake_case fallbacks (`as any` in StoryCard, StoryRow, SearchModal,
  StoryPage, WriterPage) once the data layer is single-source; they hide real shape bugs. WriterPage
  also writes `content` and `word_count` onto a `ChapterListItem` through `as any` when it syncs the
  sidebar — drop those fields or move them into the type.

---

## 5. Phase 4 — New features (only after Phase 1 + 2 are green)

Types, stores and API stubs for most of these already exist — finish them instead of inventing new
models.

1. **B4.1 Highlights & margin notes** — `Highlight`/`ReaderNote` types + store actions + progress
   fields are already there; needs text-selection UI, colour picker, notes panel, and an export.
   De-duplicate ids first (B1.2 residue).
2. **B4.2 Narration (TTS) & ambient audio** — `aiApi.tts` is a stub returning a text blob;
   `settings.ambientAudio` is unused. Wire the Web Speech API (works offline, no backend, no key)
   with play/pause/rate and per-page highlighting.
3. **B4.3 Story bible** — `Character`/`Location` types are declared on `Story` with empty arrays. Add
   per-story CRUD, roles, relationships, and mention highlighting in the editor.
4. **B4.4 Author analytics** — `StoryAnalytics` + `storiesApi.analytics` (fake numbers) with no
   screen. Compute real local metrics: reads per chapter, completion %, drop-off by chapter/page,
   daily trend sparklines.
5. **B4.5 Export / import** — JSON + Markdown export of drafts and library, and an import that
   restores. This is the only real protection against a user clearing `localStorage`.
6. **B4.6 Reading goals & streaks** — daily target, streak counter, "continue reading" shelf (pairs
   with B2.13).
7. **B4.7 Collections / series** — reading lists, series grouping, and tag/genre browse pages (genres
   currently only filter on Explore).
8. **B4.8 Search improvements** — author/genre/tag facets, sorted results, recent-search management,
   and keyboard navigation in the modal.

---

## 6. Decisions you need to make first

| ID | Decision | Recommendation |
|----|----------|----------------|
| **D1** | Local-first forever, or eventually a real backend? | Finish as local-first (Phases 1-2). A backend rewrites the whole data layer — decide before B0.1, not after. |
| **D2** | "AI" features: simulated or real? | Real requires a server + API key, which breaks the frontend-only constraint. Simulate honestly (label it), or cut the stubs. Home-page copy must match the choice. |
| **D3** | Dark mode: ship or remove the Appearance tab? | Remove the tab until it is built. A "coming soon" panel with live-looking buttons is a bug report. |
| **D4** | Password handling with no server | Either PBKDF2-hashed local credentials, or an explicit "Demo mode — no password" flow. Do not keep accepting any password behind a password field. |

---

## 7. Suggested sequence

Revised after the audit: B1.1, B1.2 and B2.1 are done, so sprint 1 is smaller and sprint 2 absorbs
the rest of B2.2.

| Sprint | Contents | Exit criteria |
|--------|----------|---------------|
| **1 — Stop the bleeding** | ✅ B0.2, ✅ B0.3, ✅ B1.3, ✅ B1.4, ✅ B1.5, ✅ B1.7 — **sprint 1 done** | No data loss on reload; no HTML injection; library/bookmark/like state honest |
| **2 — Finish identity & reading** | B1.6, B1.8, B1.9, B1.10, B0.1, B0.4, B0.5, B2.2 (remainder), B2.10 | Sign-in is real, per-user data is isolated, zoom is real, pagination repaginates |
| **3 — Finish writing** | B2.1 (end card), B2.4-B2.8, B2.13 | Publish/unpublish/delete/schedule, story settings, working sorts |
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

- The frontend-only architecture is intentional (it is the current commit's whole point), so every fix
  stays local-first and adds no server or dependency beyond dev tooling.
- "Finished" means the advertised product works end to end offline: browse, read, write, publish, sign
  in, manage settings — not that every stub becomes a real AI service.
- Feature work in Phase 4 is additive; nothing there is needed to call the current scope complete.
