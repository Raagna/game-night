// Anime Clue Drop's Food pictures: screenshots of anime food from the Tumblr blog anime-food-daily-postings, read
// through the Tumblr API (never by scraping its pages, which Tumblr's terms forbid).
//
// Each post captions its pictures "anime: Toriko, Episode 3" and often "food: Backflip Tempura". The server reads the
// blog's posts when it starts and every REFRESH_MS after, keeps them in memory only, and drops them if they get older
// than MAX_AGE_MS (Tumblr's API agreement allows caching for three days at most). A game takes the pictures for its
// shows when it's made (anime.js), matched on the caption's anime name.
//
// Needs TUMBLR_API_KEY: the OAuth consumer key of a Tumblr app (tumblr.com/oauth/apps). Without it there are no Food
// rounds and nothing is fetched. The TV credits the blog on every Food clue and links each post with the answer.
import { FOOD_BLOG, foodKey } from './anime.js'

const API = `https://api.tumblr.com/v2/blog/${FOOD_BLOG.name}.tumblr.com/posts`
const REFRESH_MS = 12 * 60 * 60 * 1000
const MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000
const PAGE = 20
const MAX_PAGES = 100
const IMAGE = /^https:\/\/\d+\.media\.tumblr\.com\/[\w./-]+$/
const POST = /^https:\/\/anime-food-daily-postings\.tumblr\.com\/post\/\d+(\/[\w-]*)?$/

const line = (text, label) => text.match(new RegExp(`(?:^|\\n)\\s*${label}:\\s*([^\\n]+)`, 'i'))?.[1].trim() || ''
// "Toriko, Episode 3", "Yumeiro Patissiere E33 \"Strawberry Panic\"", "Fruits Basket Season 2" → the show's name.
export function animeName(caption) {
  return line(caption, 'anime')
    .replace(/[,\s]+(episode|ep\.?|e)\s*\d+.*$/i, '')
    .replace(/[,\s]+(movie|ova|special)\b.*$/i, '')
    .replace(/[,\s]+(season\s*\d+|\d+(st|nd|rd|th)\s+season)$/i, '')
    .trim()
}
// One post in Tumblr's block format: its pictures (1280 wide where there is one), what it names, and its link.
export function readPost(post) {
  const blocks = Array.isArray(post?.content) ? post.content : []
  const caption = blocks.filter((b) => b?.type === 'text').map((b) => String(b.text || '')).join('\n')
  const anime = animeName(caption)
  const images = blocks.filter((b) => b?.type === 'image' && Array.isArray(b.media)).map((b) => {
    const sizes = b.media.filter((m) => IMAGE.test(String(m?.url || ''))).sort((x, y) => y.width - x.width)
    return (sizes.find((m) => m.width <= 1280) || sizes.at(-1))?.url
  }).filter(Boolean).slice(0, 6)
  const link = String(post?.post_url || '')
  if (!anime || !images.length) return null
  return { anime, dish: line(caption, 'food').slice(0, 60), images, link: POST.test(link) ? link : FOOD_BLOG.url }
}

export function createFoodSource({ apiKey, fetch = globalThis.fetch, now = Date.now, log = console } = {}) {
  let byName = new Map(), fetchedAt = 0, timer = null
  const fresh = () => fetchedAt && now() - fetchedAt < MAX_AGE_MS

  async function refresh() {
    if (!apiKey) return false
    try {
      const posts = []
      for (let page = 0, total = Infinity; page < MAX_PAGES && page * PAGE < total; page++) {
        const response = await fetch(`${API}?npf=true&limit=${PAGE}&offset=${page * PAGE}&api_key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(15000) })
        if (!response.ok) throw new Error(`Tumblr answered ${response.status}`)
        const body = await response.json()
        total = Number(body?.response?.total_posts) || 0
        const got = body?.response?.posts || []
        if (!got.length) break
        posts.push(...got.map(readPost).filter(Boolean))
      }
      const next = new Map()
      for (const post of posts) { const key = foodKey(post.anime); if (key) next.set(key, [...(next.get(key) || []), post]) }
      byName = next
      fetchedAt = now()
      log.log?.(`Food pictures: ${posts.length} posts from ${FOOD_BLOG.name} on Tumblr, ${next.size} anime`)
      return true
    } catch (error) {
      log.warn?.(`Food pictures: couldn't read ${FOOD_BLOG.name} on Tumblr (${error.message})`)
      return false
    }
  }
  // Every post about one of the show's names, freshest first.
  function postsFor(show) {
    if (!fresh()) return []
    const seen = new Set(), out = []
    for (const name of show?.names || []) for (const post of byName.get(foodKey(name)) || []) if (!seen.has(post.link + post.images[0])) { seen.add(post.link + post.images[0]); out.push(post) }
    return out
  }
  // The anime names that have pictures, for the setup to deal shows with Food rounds (no pictures, no links).
  const names = () => (fresh() ? [...byName.keys()] : [])
  function start() {
    if (!apiKey || timer) return
    refresh()
    timer = setInterval(refresh, REFRESH_MS)
    timer.unref?.()
  }
  return { refresh, postsFor, names, start, enabled: !!apiKey }
}
