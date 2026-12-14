import { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ChevronLeft, ChevronRight, Settings2, Bookmark,
  ZoomIn, ZoomOut, Maximize2, Minimize2, ArrowLeft
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Comments } from '@/components/Comments'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { chaptersApi, progressApi, settingsApi } from '@/lib/api'
import type { ReadingDefaults } from '@/types'
import { useReaderStore } from '@/store/readerStore'
import {
  charsPerPage, pageForIndex, pageStartIndexes, paginateParagraphs, splitParagraphs
} from '@/lib/utils'
import type { Chapter } from '@/types'

/** Builds text as React nodes, so chapter prose can never execute as HTML. */
function BionicText({ text }: { text: string }) {
  const tokens = text.split(/(\s+)/)
  return (
    <>
      {tokens.map((token, index) => {
        if (!token) return null
        if (/^\s+$/.test(token)) return token
        const half = Math.ceil(token.length / 2)
        return (
          <span key={index}>
            <strong className="font-semibold">{token.slice(0, half)}</strong>
            {token.slice(half)}
          </span>
        )
      })}
    </>
  )
}

export default function ReaderPage() {
  const { storyId, chapterId } = useParams<{ storyId: string; chapterId: string }>()
  const navigate = useNavigate()
  const [chapter, setChapter] = useState<Chapter | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showBookmarkToast, setShowBookmarkToast] = useState(false)
  const pageRef = useRef<HTMLDivElement>(null)

  const {
    currentPage, totalPages, settings,
    setPage, setTotalPages, setChapter: setStoreChapter,
    updateSettings, toggleFocusMode, toggleBionicMode,
    addBookmark, removeBookmark, bookmarks
  } = useReaderStore()

  // The paragraph the reader is on. Text re-flow (font size, zoom, spacing)
  // moves to the page that still holds this paragraph.
  const anchorParagraph = useRef(0)
  const restorePosition = useRef<{ chapterId: string; page: number } | null>(null)
  const chapterMeasured = useRef(false)
  const [restoreTick, setRestoreTick] = useState(0)
  // Saved reading defaults, applied when the reader opens. Progress is only
  // written once they are known, so the default cannot override the choice.
  const readingPrefs = useRef<ReadingDefaults>({
    fontFamily: 'serif', fontSize: 16, autoBookmark: true, hapticFeedback: true
  })
  const [prefsLoaded, setPrefsLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    const loadSettings = async () => {
      try {
        const { data } = await settingsApi.get()
        if (cancelled) return
        readingPrefs.current = data.reading
        // The saved defaults seed the reader; the panel can still change them.
        updateSettings({ fontFamily: data.reading.fontFamily, fontSize: data.reading.fontSize })
      } catch {
        // Defaults are already in place; reading must not stop for this.
      } finally {
        if (!cancelled) setPrefsLoaded(true)
      }
    }
    void loadSettings()
    return () => { cancelled = true }
  }, [updateSettings])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!storyId || !chapterId) return
      setLoading(true)
      setLoadError(null)
      chapterMeasured.current = false
      try {
        const { data } = await chaptersApi.get(storyId, chapterId)
        if (cancelled) return
        anchorParagraph.current = 0
        setChapter(data)
        setStoreChapter(data._id)

        // Saved progress restores the page once the pages are measured.
        try {
          const prog = await progressApi.get(storyId)
          if (!cancelled && prog.data?.chapterId === data._id && prog.data.pageNumber > 0) {
            restorePosition.current = { chapterId: data._id, page: prog.data.pageNumber }
            // Saved progress arrives after the chapter, so ask for one more run.
            setRestoreTick((value) => value + 1)
          }
        } catch { /* no saved progress for this story yet */ }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'This chapter could not be loaded.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [storyId, chapterId, setStoreChapter])

  const paragraphs = useMemo(() => splitParagraphs(chapter?.content ?? ''), [chapter?.content])

  // The page budget follows the text size, so a page is a page at every zoom.
  const charactersPerPage = charsPerPage(settings.fontSize, settings.zoom, settings.lineSpacing)
  const pages = useMemo(
    () => paginateParagraphs(paragraphs, charactersPerPage),
    [paragraphs, charactersPerPage]
  )

  // Re-flow: keep the anchor paragraph on the page, so zoom never loses it.
  useEffect(() => {
    setTotalPages(pages.length)
    const starts = pageStartIndexes(pages)
    const saved = restorePosition.current
    // Progress may only be written once these pages belong to a real chapter.
    if (chapter) chapterMeasured.current = true
    if (saved && saved.chapterId === chapterId) {
      restorePosition.current = null
      const page = Math.min(Math.max(1, saved.page), pages.length)
      anchorParagraph.current = starts[page - 1] ?? 0
      setPage(page)
      return
    }
    setPage(Math.min(pages.length, pageForIndex(pages, anchorParagraph.current)))
  }, [pages, chapter, chapterId, restoreTick, setPage, setTotalPages])

  // Page turns move the anchor to that page's first paragraph.
  const goToPage = useCallback((page: number) => {
    const target = Math.min(Math.max(1, page), pages.length)
    anchorParagraph.current = pageStartIndexes(pages)[target - 1] ?? 0
    setPage(target)
  }, [pages, setPage])

  // Latest reading position, readable from timers and unload handlers.
  const positionRef = useRef({
    storyId,
    chapterId,
    chapterNumber: 0,
    page: 1,
    total: 0
  })
  positionRef.current = {
    storyId,
    chapterId,
    chapterNumber: chapter?.number ?? 0,
    page: currentPage,
    total: totalPages
  }

  // The write itself is synchronous, so it also lands during page unload.
  const persistProgress = useCallback(() => {
    const position = positionRef.current
    if (!position.storyId || !position.chapterId || position.total < 1) return
    if (!chapterMeasured.current) return
    void progressApi.update(position.storyId, {
      chapterId: position.chapterId,
      chapterNumber: position.chapterNumber,
      pageNumber: position.page,
      chapterPages: position.total,
      progress: position.page / position.total
    }).catch(() => { /* next page turn tries again */ })
  }, [])

  // Save progress on page change, unless the reader turned that off.
  useEffect(() => {
    if (!prefsLoaded || !readingPrefs.current.autoBookmark) return
    if (!storyId || !chapterId || totalPages < 1) return
    const timeout = setTimeout(persistProgress, 2000)
    return () => clearTimeout(timeout)
  }, [currentPage, totalPages, chapterId, storyId, prefsLoaded, persistProgress])

  useEffect(() => {
    const handleUnload = () => persistProgress()
    window.addEventListener('beforeunload', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
      // Leaving the chapter mid-page records where you stopped, unless the
      // reader turned that off in Settings.
      if (readingPrefs.current.autoBookmark) persistProgress()
    }
  }, [persistProgress])

  // Arrow keys turn pages, then chapters at the ends.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return

      if (event.key === 'ArrowRight') {
        if (currentPage < totalPages) goToPage(currentPage + 1)
        else if (chapter?.nextChapter && storyId) navigate(`/read/${storyId}/${chapter.nextChapter}`)
        else return
        event.preventDefault()
      } else if (event.key === 'ArrowLeft') {
        if (currentPage > 1) goToPage(currentPage - 1)
        else if (chapter?.previousChapter && storyId) navigate(`/read/${storyId}/${chapter.previousChapter}`)
        else return
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [currentPage, totalPages, chapter, storyId, goToPage, navigate])

  // Swipe left and right to change page.
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const handleTouchStart = (event: React.TouchEvent) => {
    const touch = event.touches[0]
    touchStart.current = { x: touch.clientX, y: touch.clientY }
  }
  const handleTouchEnd = (event: React.TouchEvent) => {
    const start = touchStart.current
    touchStart.current = null
    if (!start) return
    const touch = event.changedTouches[0]
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy)) return
    if (dx < 0 && currentPage < totalPages) goToPage(currentPage + 1)
    if (dx > 0 && currentPage > 1) goToPage(currentPage - 1)
  }

  const handleBookmarkPage = useCallback(() => {
    if (!chapterId) return
    const existing = bookmarks.find(
      (b) => b.chapterId === chapterId && b.pageNumber === currentPage
    )
    if (existing) {
      removeBookmark(existing._id)
      setShowBookmarkToast(false)
      return
    }
    addBookmark({
      _id: `${chapterId}-${currentPage}`,
      chapterId,
      pageNumber: currentPage,
      createdAt: new Date().toISOString()
    })
    setShowBookmarkToast(true)
    if (readingPrefs.current.hapticFeedback && 'vibrate' in navigator) navigator.vibrate(50)
    setTimeout(() => setShowBookmarkToast(false), 2000)
  }, [chapterId, currentPage, addBookmark, removeBookmark, bookmarks])

  const pageParagraphs = pages[Math.min(currentPage, pages.length) - 1] ?? []

  const isBookmarked = bookmarks.some(
    (b) => b.chapterId === chapterId && b.pageNumber === currentPage
  )

  const fontClass = settings.fontFamily === 'serif' ? 'font-serif' : 'font-sans'
  const lineSpacingStyle = { lineHeight: settings.lineSpacing }

  return (
    <div className={`min-h-screen bg-pampas flex flex-col ${settings.isFocusMode ? 'focus-mode' : ''}`}>
      {/* Top bar */}
      <div className="reader-controls site-header sticky top-0 z-40 flex items-center justify-between px-4 h-12 bg-pampas/90 backdrop-blur-md border-b border-cloudy-200 transition-opacity">
        <Link to={`/story/${storyId}`}>
          <Button size="sm" variant="ghost" className="gap-2 -ml-2">
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">{chapter?.title ?? 'Back'}</span>
          </Button>
        </Link>

        <div className="flex items-center gap-1">
          {/* Zoom */}
          <Button size="icon" variant="ghost" className="h-8 w-8"
            aria-label="Zoom out"
            onClick={() => updateSettings({ zoom: Math.max(0.6, settings.zoom - 0.1) })}>
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="text-xs font-mono text-cloudy-500 w-10 text-center">
            {Math.round(settings.zoom * 100)}%
          </span>
          <Button size="icon" variant="ghost" className="h-8 w-8"
            aria-label="Zoom in"
            onClick={() => updateSettings({ zoom: Math.min(1.6, settings.zoom + 0.1) })}>
            <ZoomIn className="h-4 w-4" />
          </Button>

          {/* Bookmark current page */}
          <Button size="icon" variant="ghost" className="h-8 w-8"
            aria-label={isBookmarked ? 'Remove page bookmark' : 'Bookmark this page'}
            onClick={handleBookmarkPage}>
            <Bookmark className={`h-4 w-4 ${isBookmarked ? 'fill-crail text-crail' : ''}`} />
          </Button>

          {/* Focus mode */}
          <Button size="icon" variant="ghost" className="h-8 w-8"
            aria-label={settings.isFocusMode ? 'Leave focus mode' : 'Enter focus mode'}
            onClick={toggleFocusMode}>
            {settings.isFocusMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>

          {/* Settings */}
          <Button size="icon" variant="ghost" className="h-8 w-8"
            aria-label="Reading settings"
            onClick={() => setShowSettings(!showSettings)}>
            <Settings2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Settings panel */}
      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="reader-controls border-b border-cloudy-200 bg-white overflow-hidden z-30"
          >
            <div className="px-4 py-4 grid grid-cols-2 md:grid-cols-4 gap-4">
              {/* Font family */}
              <div>
                <Label className="text-xs text-cloudy-500 mb-2 block">Font</Label>
                <div className="flex gap-2">
                  {(['serif', 'sans'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => updateSettings({ fontFamily: f })}
                      className={`flex-1 py-1.5 text-sm rounded-lg border transition-colors ${
                        settings.fontFamily === f
                          ? 'border-crail text-crail bg-crail-50'
                          : 'border-cloudy-200'
                      } ${f === 'serif' ? 'font-serif' : 'font-sans'}`}
                    >
                      Aa
                    </button>
                  ))}
                </div>
              </div>

              {/* Font size */}
              <div>
                <Label className="text-xs text-cloudy-500 mb-2 block">
                  Size: {settings.fontSize}px
                </Label>
                <Slider
                  min={12} max={24} step={1}
                  value={[settings.fontSize]}
                  onValueChange={([v]) => updateSettings({ fontSize: v })}
                />
              </div>

              {/* Line spacing */}
              <div>
                <Label className="text-xs text-cloudy-500 mb-2 block">
                  Spacing: {settings.lineSpacing}
                </Label>
                <Slider
                  min={1.2} max={2.4} step={0.1}
                  value={[settings.lineSpacing]}
                  onValueChange={([v]) => updateSettings({ lineSpacing: v })}
                />
              </div>

              {/* Toggles */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-cloudy-500">Bionic</Label>
                  <Switch
                    checked={settings.isBionicMode}
                    onCheckedChange={toggleBionicMode}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-cloudy-500">Horizontal</Label>
                  <Switch
                    checked={settings.pageTransition === 'horizontal'}
                    onCheckedChange={(v) =>
                      updateSettings({ pageTransition: v ? 'horizontal' : 'vertical' })
                    }
                  />
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Paper area */}
      <div
        className="flex-1 flex flex-col items-center py-6 px-4 overflow-auto"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {loading ? (
          <div className="paper-page animate-pulse">
            <div className="space-y-3">
              {Array.from({ length: 20 }).map((_, i) => (
                <div key={i} className={`h-4 bg-cloudy-100 rounded ${i % 7 === 6 ? 'w-2/3' : 'w-full'}`} />
              ))}
            </div>
          </div>
        ) : loadError ? (
          <div className="paper-page text-center py-16">
            <p className="font-serif text-lg text-foreground mb-2">Chapter not available</p>
            <p className="text-sm text-cloudy-500 mb-6">{loadError}</p>
            <Link to={`/story/${storyId}`}>
              <Button variant="outline">Back to the story</Button>
            </Link>
          </div>
        ) : (
          <>
            <AnimatePresence mode="wait">
            <motion.div
              key={currentPage}
              ref={pageRef}
              initial={settings.pageTransition === 'horizontal'
                ? { x: 60, opacity: 0 }
                : { y: 20, opacity: 0 }
              }
              animate={{ x: 0, y: 0, opacity: 1 }}
              exit={settings.pageTransition === 'horizontal'
                ? { x: -60, opacity: 0 }
                : { y: -20, opacity: 0 }
              }
              transition={{ duration: 0.25, ease: 'easeInOut' }}
              className="paper-page relative max-w-full"
            >
              {/* Dog-ear bookmark */}
              {isBookmarked && <div className="dog-ear" />}

              {/* Chapter heading on first page */}
              {currentPage === 1 && chapter && (
                <div className="mb-8 text-center">
                  <p className="text-xs font-medium text-cloudy-400 uppercase tracking-widest mb-2">
                    Chapter {chapter.number}
                  </p>
                  <h2 className={`font-serif text-2xl font-bold ${fontClass}`}>
                    {chapter.title}
                  </h2>
                  {chapter.authorNote && (
                    <p className="mt-3 text-sm text-cloudy-500 italic border-l-2 border-crail-100 pl-3 text-left">
                      Author's note: {chapter.authorNote}
                    </p>
                  )}
                  <div className="mt-6 border-t border-cloudy-200" />
                </div>
              )}

              {/* Page content. Zoom changes the text size, not a CSS scale, so
                  selection and sticky bars keep working. */}
              <div
                className={`${fontClass} text-foreground leading-relaxed`}
                style={{ fontSize: settings.fontSize * settings.zoom, ...lineSpacingStyle }}
              >
                {pageParagraphs.map((paragraph, index) => (
                  <p key={index} className="mt-0 mb-4 last:mb-0">
                    {settings.isBionicMode ? <BionicText text={paragraph} /> : paragraph}
                  </p>
                ))}
              </div>

              {/* Page number */}
              <div className="absolute bottom-6 left-0 right-0 flex justify-center">
                <span className="text-xs text-cloudy-300 font-serif">
                  {currentPage} / {totalPages}
                </span>
              </div>
            </motion.div>
            </AnimatePresence>

            {/* Chapter comments live at the end of the chapter. */}
            {chapter && currentPage === totalPages && (
              <div className="w-full max-w-2xl mt-6 pb-4">
                <div className="paper-page pt-6">
                  <Comments
                    storyId={storyId ?? ''}
                    chapterId={chapter._id}
                    title="Chapter comments"
                    className="px-0"
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom navigation */}
      <div className="reader-controls sticky bottom-0 bg-pampas/90 backdrop-blur-md border-t border-cloudy-200 px-4 py-3 flex items-center gap-4 transition-opacity">
        {/* Prev chapter */}
        {chapter?.previousChapter && (
          <Link to={`/read/${storyId}/${chapter.previousChapter}`}>
            <Button size="sm" variant="outline" className="gap-1">
              <ChevronLeft className="h-4 w-4" /> Prev ch
            </Button>
          </Link>
        )}

        {/* Page navigation */}
        <div className="flex-1 flex items-center gap-3">
          <Button
            size="icon"
            variant="outline"
            className="h-8 w-8 shrink-0"
            aria-label="Previous page"
            disabled={currentPage <= 1}
            onClick={() => goToPage(currentPage - 1)}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>

          {/* Mini-map scrollbar */}
          <div className="flex-1 h-2 bg-cloudy-200 rounded-full overflow-hidden cursor-pointer"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const pct = (e.clientX - rect.left) / rect.width
              goToPage(Math.round(pct * totalPages))
            }}
          >
            <motion.div
              className="h-full bg-crail rounded-full"
              animate={{ width: `${(currentPage / totalPages) * 100}%` }}
              transition={{ duration: 0.2 }}
            />
          </div>

          <Button
            size="icon"
            variant="outline"
            className="h-8 w-8 shrink-0"
            aria-label="Next page"
            disabled={currentPage >= totalPages}
            onClick={() => goToPage(currentPage + 1)}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        {/* Next chapter */}
        {chapter?.nextChapter && (
          <Link to={`/read/${storyId}/${chapter.nextChapter}`}>
            <Button size="sm" variant="outline" className="gap-1">
              Next ch <ChevronRight className="h-4 w-4" />
            </Button>
          </Link>
        )}
      </div>

      {/* Bookmark toast */}
      <AnimatePresence>
        {showBookmarkToast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="fixed bottom-20 left-1/2 -translate-x-1/2 bg-crail text-white text-sm px-4 py-2 rounded-full shadow-paper-lg"
          >
            Page {currentPage} bookmarked
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
