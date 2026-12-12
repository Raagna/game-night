import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { animeName, readPost, createFoodSource } from './food.js'

// A post in Tumblr's block format, as the API sends it with npf=true.
const media = (name) => [2048, 1280, 640].map((width) => ({ url: `https://64.media.tumblr.com/abc/${name}-${width}.jpg`, width }))
const post = (id, caption, images = ['x']) => ({
  post_url: `https://anime-food-daily-postings.tumblr.com/post/${id}/slug`,
  content: [...images.map((name) => ({ type: 'image', media: media(name) })), { type: 'text', text: caption }],
})
const quiet = { log: () => {}, warn: () => {} }

describe('reading the blog', () => {
  test('the anime name, without the episode or season', () => {
    assert.equal(animeName('anime: Toriko, Episode 3\nfood: Backflip Tempura'), 'Toriko')
    assert.equal(animeName('anime: Piacevole Episode 2'), 'Piacevole')
    assert.equal(animeName('anime: Yumeiro Patissiere E33 "Strawberry Panic"'), 'Yumeiro Patissiere')
    assert.equal(animeName('anime: Fruits Basket Season 2'), 'Fruits Basket')
    assert.equal(animeName('anime: A Silent Voice'), 'A Silent Voice')
    assert.equal(animeName('just a picture'), '')
  })
  test('a post: its pictures at 1280 wide, the dish and the link', () => {
    const read = readPost(post(7, 'anime: Toriko, Episode 3\nfood: Backflip Tempura', ['a', 'b']))
    assert.deepEqual(read, { anime: 'Toriko', dish: 'Backflip Tempura', images: ['https://64.media.tumblr.com/abc/a-1280.jpg', 'https://64.media.tumblr.com/abc/b-1280.jpg'], link: 'https://anime-food-daily-postings.tumblr.com/post/7/slug' })
    assert.equal(readPost(post(8, 'no caption')), null)
    assert.equal(readPost({ content: [{ type: 'image', media: [{ url: 'https://evil.example/x.jpg', width: 1280 }] }, { type: 'text', text: 'anime: X' }] }), null)
  })
})

describe('the food source', () => {
  test('without a key it fetches nothing and has nothing', async () => {
    let calls = 0
    const food = createFoodSource({ fetch: async () => { calls++ }, log: quiet })
    assert.equal(await food.refresh(), false)
    food.start()
    assert.equal(calls, 0)
    assert.deepEqual(food.names(), [])
  })
  test('reads every page, matches any of a show’s names, and drops it all after two days', async () => {
    const pages = [[post(1, 'anime: Naruto, Episode 1\nfood: Ramen'), post(2, 'anime: Toriko')], [post(3, 'anime: naruto!')]]
    const urls = []
    let clock = 0
    const food = createFoodSource({
      apiKey: 'k', now: () => clock, log: quiet,
      fetch: async (url) => { urls.push(url); const page = Number(new URL(url).searchParams.get('offset')) / 20; return { ok: true, json: async () => ({ response: { total_posts: 21, posts: pages[page] || [] } }) } },
    })
    clock = 1000
    assert.equal(await food.refresh(), true)
    assert.equal(urls.length, 2)
    assert.ok(urls.every((url) => url.startsWith('https://api.tumblr.com/v2/blog/anime-food-daily-postings.tumblr.com/posts?npf=true')))
    assert.deepEqual(food.names().sort(), ['naruto', 'toriko'])
    assert.equal(food.postsFor({ names: ['Naruto Shippuden', 'NARUTO'] }).length, 2)
    assert.equal(food.postsFor({ names: ['Bleach'] }).length, 0)
    clock += 2 * 24 * 60 * 60 * 1000
    assert.deepEqual(food.names(), [], 'nothing older than two days')
    assert.equal(food.postsFor({ names: ['Naruto'] }).length, 0)
  })
  test('a failed read keeps what it had', async () => {
    let fail = false
    const food = createFoodSource({ apiKey: 'k', log: quiet, fetch: async () => (fail ? { ok: false, status: 503 } : { ok: true, json: async () => ({ response: { total_posts: 1, posts: [post(1, 'anime: Naruto')] } }) }) })
    await food.refresh()
    fail = true
    assert.equal(await food.refresh(), false)
    assert.deepEqual(food.names(), ['naruto'])
  })
})
