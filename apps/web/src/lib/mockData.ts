import type { Chapter, Comment, Story, StoryListItem, User } from '@/types'


const avatar = (seed: string, color: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="28" fill="${color}"/><circle cx="48" cy="38" r="18" fill="rgba(255,255,255,.82)"/><path d="M18 88c5-20 18-31 30-31s25 11 30 31" fill="rgba(255,255,255,.82)"/><text x="48" y="48" text-anchor="middle" font-size="22" font-family="Arial" font-weight="700" fill="${color}">${seed.slice(0,1)}</text></svg>`)}`

const demoUsersSeed: User[] = [
  {
    _id: 'user-mara',
    username: 'maravoss',
    email: 'mara@example.com',
    displayName: 'Mara Voss',
    avatar: avatar('Mara', '#C15F3C'),
    bio: 'Writes intimate fantasy about impossible cities, found families, and quiet rebellions.',
    followersCount: 12800,
    followingCount: 132,
    storiesCount: 0,
    joinedAt: '2023-04-12T10:00:00.000Z'
  },
  {
    _id: 'user-eli',
    username: 'elirose',
    email: 'eli@example.com',
    displayName: 'Eli Rose',
    avatar: avatar('Eli', '#315C72'),
    bio: 'Speculative fiction, cozy mysteries, tea-fueled serials.',
    followersCount: 8400,
    followingCount: 88,
    storiesCount: 0,
    joinedAt: '2022-11-02T10:00:00.000Z'
  },
  {
    _id: 'user-nia',
    username: 'niarivers',
    email: 'nia@example.com',
    displayName: 'Nia Rivers',
    avatar: avatar('Nia', '#D7774F'),
    bio: 'Romance author building tender worlds one chapter at a time.',
    followersCount: 5400,
    followingCount: 214,
    storiesCount: 0,
    joinedAt: '2024-01-20T10:00:00.000Z'
  }
]

const cover = (a: string, b: string, title: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><filter id="noise"><feTurbulence baseFrequency=".9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="table" tableValues="0 .16"/></feComponentTransfer></filter></defs><rect width="600" height="800" fill="url(#g)"/><rect width="600" height="800" filter="url(#noise)"/><circle cx="120" cy="160" r="90" fill="rgba(255,255,255,.16)"/><circle cx="500" cy="690" r="150" fill="rgba(0,0,0,.14)"/><text x="300" y="382" text-anchor="middle" fill="white" font-size="54" font-family="Georgia" font-weight="700"><tspan x="300">${title.split(' ').slice(0, 2).join(' ')}</tspan><tspan x="300" dy="64">${title.split(' ').slice(2).join(' ')}</tspan></text><text x="300" y="700" text-anchor="middle" fill="rgba(255,255,255,.78)" font-size="24" font-family="Arial">A Crail Original</text></svg>`)}`

// The chapter heading is drawn by the reader, so the body starts with prose.
const chapterText = (_title: string) => `The city woke before the sun did. Lanterns clicked on one by one along the canal, each flame mirrored in black water until the whole district looked like a constellation that had fallen and decided to stay.\n\nA bell rang from the old archive. It rang only for three reasons: fire, flood, or a secret too heavy for one person to carry. I was halfway through mending my coat when the third note shook dust from the windowsill.\n\nBy the time I reached the bridge, everyone else was there too: bakers with flour on their sleeves, students clutching notebooks, runners from the harbor still smelling of salt. Above us, the archive doors stood open. No one had seen them open in nine years.\n\nInside, a woman in a silver mask held out a book with my name written on the spine. “You are late,” she said, as if we had arranged this meeting long ago.\n\n“I have never been here before.”\n\n“That is what everyone says the first time.”\n\nThe book was warm when I touched it. Somewhere deep in its pages, something turned over in its sleep.`

const countWords = (value: string) => value.trim().split(/\s+/).filter(Boolean).length

const storySeeds: Story[] = [
  {
    _id: 'story-ember-archive', title: 'The Ember Archive', slug: 'the-ember-archive',
    description: 'An apprentice cartographer discovers that maps can remember futures their makers tried to erase.',
    summary: 'In a canal city powered by living embers, Ilya is pulled into an archive where books write back.',
    coverImage: cover('#9A4B2F', '#261209', 'The Ember Archive'), author: demoUsersSeed[0], genre: ['Fantasy', 'Mystery'],
    tags: ['magic archives', 'slow burn', 'found family'], status: 'ongoing', contentRating: 'teen', language: 'English',
    viewCount: 154200, likeCount: 18300, commentCount: 942, bookmarkCount: 7200, chapterCount: 4, wordCount: 0,
    isComplete: false, createdAt: '2025-03-08T10:00:00.000Z', updatedAt: '2026-05-20T10:00:00.000Z', lastChapterAt: '2026-05-20T10:00:00.000Z',
    featured: true,
    aiTags: ['Atmospheric', 'Secret history', 'Book magic'], characters: [], locations: []
  },
  {
    _id: 'story-orbit-garden', title: 'The Orbit Garden', slug: 'the-orbit-garden',
    description: 'A botanist tends impossible flowers on a failing orbital station while decoding messages from Earth.',
    summary: 'Cozy science fiction about grief, repair, and plants that bloom in vacuum.',
    coverImage: cover('#315C72', '#0F172A', 'The Orbit Garden'), author: demoUsersSeed[1], genre: ['Sci-Fi', 'Drama'],
    tags: ['space station', 'botany', 'hopepunk'], status: 'completed', contentRating: 'everyone', language: 'English',
    viewCount: 98100, likeCount: 12100, commentCount: 512, bookmarkCount: 4300, chapterCount: 3, wordCount: 0,
    isComplete: true, createdAt: '2024-08-18T10:00:00.000Z', updatedAt: '2026-04-14T10:00:00.000Z', lastChapterAt: '2026-04-14T10:00:00.000Z',
    featured: true
  },
  {
    _id: 'story-paper-moon', title: 'Paper Moon Summer', slug: 'paper-moon-summer',
    description: 'Two rival festival designers fake a truce and accidentally build the town’s most romantic summer.',
    summary: 'A bright contemporary romance with handmade lanterns, old grudges, and second chances.',
    coverImage: cover('#D7774F', '#733822', 'Paper Moon Summer'), author: demoUsersSeed[2], genre: ['Romance', 'Contemporary'],
    tags: ['rivals to lovers', 'small town', 'festival'], status: 'ongoing', contentRating: 'teen', language: 'English',
    viewCount: 74300, likeCount: 9900, commentCount: 384, bookmarkCount: 2900, chapterCount: 5, wordCount: 0,
    isComplete: false, createdAt: '2025-06-01T10:00:00.000Z', updatedAt: '2026-05-24T10:00:00.000Z', lastChapterAt: '2026-05-24T10:00:00.000Z',
    featured: false
  },
  {
    _id: 'story-blackthorn-case', title: 'The Blackthorn Case', slug: 'the-blackthorn-case',
    description: 'A retired detective and a haunted housekeeper investigate letters arriving from a locked room.',
    summary: 'Gothic mystery with candlelit clues and a mansion that keeps changing its floor plan.',
    coverImage: cover('#3F3C38', '#111827', 'The Blackthorn Case'), author: demoUsersSeed[1], genre: ['Mystery', 'Horror'],
    tags: ['gothic', 'detective', 'haunted house'], status: 'hiatus', contentRating: 'mature', language: 'English',
    viewCount: 58200, likeCount: 6400, commentCount: 229, bookmarkCount: 1800, chapterCount: 2, wordCount: 0,
    isComplete: false, createdAt: '2024-10-12T10:00:00.000Z', updatedAt: '2026-02-02T10:00:00.000Z', lastChapterAt: '2026-02-02T10:00:00.000Z',
    featured: false
  }
]

const CHAPTER_TITLES = ['A Bell Before Dawn', 'The Room That Remembers', 'Salt in the Margins', 'The Door Under Water', 'Lantern Weather']

export const demoChapters: Chapter[] = storySeeds.flatMap((story) =>
  Array.from({ length: story.chapterCount }).map((_, index) => {
    const title = CHAPTER_TITLES[index] ?? `Chapter ${index + 1}`
    const content = chapterText(title)
    return {
      _id: `${story._id}-ch-${index + 1}`,
      storyId: story._id,
      number: index + 1,
      title,
      content,
      wordCount: countWords(content),
      isPublished: index < Math.max(1, story.chapterCount - (story.status === 'ongoing' ? 1 : 0)),
      publishedAt: `2026-0${Math.min(5, index + 1)}-12T10:00:00.000Z`,
      createdAt: story.createdAt,
      updatedAt: story.updatedAt,
      authorNote: 'Thanks for reading this self-contained demo chapter.'
    }
  })
)

// Counts come from the text a reader actually sees, so the stats on the site
// and the reader can never disagree.
for (const story of storySeeds) {
  const chapters = demoChapters.filter((chapter) => chapter.storyId === story._id)
  story.chapterCount = chapters.length
  story.wordCount = chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0)
}
for (const user of demoUsersSeed) {
  user.storiesCount = storySeeds.filter((story) => story.author._id === user._id).length
}

export const demoUsers = demoUsersSeed
export const demoStories = storySeeds

export const demoComments: Comment[] = [
  {
    _id: 'comment-1', storyId: 'story-ember-archive', chapterId: 'story-ember-archive-ch-1',
    author: demoUsersSeed[1],
    content: 'The atmosphere in the archive scene is gorgeous. I could hear the bell.', likeCount: 42,
    createdAt: '2026-05-21T10:00:00.000Z', updatedAt: '2026-05-21T10:00:00.000Z'
  },
  {
    _id: 'comment-2', storyId: 'story-ember-archive', chapterId: 'story-ember-archive-ch-1',
    author: demoUsersSeed[2],
    content: 'The librarian knows more than she says. I am sure of it.', likeCount: 12,
    createdAt: '2026-05-22T09:15:00.000Z', updatedAt: '2026-05-22T09:15:00.000Z'
  },
  {
    _id: 'comment-3', storyId: 'story-ember-archive', chapterId: 'story-ember-archive-ch-1',
    parentId: 'comment-2', author: demoUsersSeed[1],
    content: 'Same. The line about the second key is doing a lot of work.', likeCount: 4,
    createdAt: '2026-05-22T11:40:00.000Z', updatedAt: '2026-05-22T11:40:00.000Z'
  },
  {
    _id: 'comment-4', storyId: 'story-ember-archive',
    author: demoUsersSeed[2],
    content: 'Story-level note: the cover fits the mood perfectly.', likeCount: 7,
    createdAt: '2026-05-23T08:00:00.000Z', updatedAt: '2026-05-23T08:00:00.000Z'
  }
]

// Counts must match the comments that actually exist, like the word counts.
for (const story of storySeeds) {
  story.commentCount = demoComments.filter((comment) => comment.storyId === story._id).length
}

export function toListItem(story: Story): StoryListItem {
  return {
    _id: story._id,
    title: story.title,
    slug: story.slug,
    coverImage: story.coverImage,
    author: story.author,
    genre: story.genre,
    tags: story.tags,
    status: story.status,
    viewCount: story.viewCount,
    likeCount: story.likeCount,
    chapterCount: story.chapterCount,
    wordCount: story.wordCount,
    updatedAt: story.updatedAt,
    featured: story.featured
  }
}
