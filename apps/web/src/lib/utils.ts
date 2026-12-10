import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatNumber(n: number | undefined | null): string {
  if (n === undefined || n === null || isNaN(Number(n))) return '0'
  const num = Number(n)
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`
  return num.toString()
}

export function formatWordCount(words: number | undefined | null): string {
  const n = Number(words ?? 0)
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K words`
  return `${n} words`
}

export function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (isNaN(date.getTime())) return ''
  const now = new Date()
  const days = Math.floor((now.getTime() - date.getTime()) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days}d ago`
  if (days < 30) return `${Math.floor(days / 7)}w ago`
  if (days < 365) return `${Math.floor(days / 30)}mo ago`
  return `${Math.floor(days / 365)}y ago`
}

export function formatReadTime(words: number | undefined | null): string {
  const mins = Math.ceil(Number(words ?? 0) / 200)
  if (mins < 60) return `${mins} min read`
  const hrs = Math.floor(mins / 60)
  const rem = mins % 60
  return rem ? `${hrs}h ${rem}m read` : `${hrs}h read`
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Returns paragraphs as plain text. Rendering builds React nodes, never HTML. */
export function splitParagraphs(content: string): string[] {
  return (content ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
}

/**
 * Groups whole paragraphs into pages without cutting a paragraph in half.
 * A paragraph longer than the page budget still gets a page of its own.
 */
export function paginateParagraphs(paragraphs: string[], charsPerPage = 2800): string[][] {
  const pages: string[][] = []
  let current: string[] = []
  let size = 0

  for (const paragraph of paragraphs) {
    const length = paragraph.length + 2 // + paragraph separator
    if (current.length > 0 && size + length > charsPerPage) {
      pages.push(current)
      current = []
      size = 0
    }
    current.push(paragraph)
    size += length
  }
  if (current.length > 0) pages.push(current)

  return pages.length > 0 ? pages : [[]]
}

export function estimatePages(content: string, charsPerPage = 2800): number {
  return paginateParagraphs(splitParagraphs(content), charsPerPage).length
}

export function getPageContent(content: string, page: number, charsPerPage = 2800): string {
  const pages = paginateParagraphs(splitParagraphs(content), charsPerPage)
  const index = Math.min(Math.max(1, Math.floor(page) || 1), pages.length) - 1
  return pages[index].join('\n\n')
}

export function debounce<T extends (...args: any[]) => void>(fn: T, ms: number) {
  let timer: ReturnType<typeof setTimeout>
  return (...args: Parameters<T>) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...args), ms)
  }
}

export function getGenreColor(genre: string): string {
  const colors: Record<string, string> = {
    Fantasy: '#7C3AED',
    'Sci-Fi': '#2563EB',
    Romance: '#DB2777',
    Horror: '#DC2626',
    Mystery: '#D97706',
    Thriller: '#059669',
    Historical: '#92400E',
    Contemporary: '#0891B2',
    Adventure: '#65A30D',
    Drama: '#C15F3C'
  }
  return colors[genre] ?? '#B1ADA1'
}
