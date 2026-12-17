import { test, describe, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { encodeRoom } from './snapshot.js'
import { createHitsGames, songsFromPack, answerIsRight, pointsForBid, deezerLookup, HITS_TIMES, POINTS, ALL_GENRES, DEFAULT_VOLUME, REPLAY_TAIL_MS, SOLO_REPLAY_TYPE_MS, missPoints, heardSeconds, stealPoints } from './hits.js'

// Shortest Clip without sockets or real timers: scheduled clocks run when a test calls fire(), the clock is a number the
// test moves on, and Deezer is a stub that answers at once.
let now = 1_000_000
const realNow = Date.now
Date.now = () => now
afterEach(() => { now += 1 })
process.on('exit', () => { Date.now = realNow })

const PACK = {
  songs: [
    [1985, 1, 'Careless Whisper', 'George Michael', 101, 'Pop', []],
    [1985, 4, 'I Want to Know What Love Is', 'Foreigner', 102, 'Rock', []],
    [1985, 57, "We Don't Need Another Hero (Thunderdome)", 'Tina Turner', 103, 'Pop', ["We Don't Need Another Hero"]],
    [1999, 2, 'No Scrubs', 'TLC', 201, 'R&B & Soul', []],
    [2005, 1, "We Belong Together", 'Mariah Carey', 301, 'R&B & Soul', []],
  ],
}
const SONGS = songsFromPack(PACK)
const clipOf = (id) => ({ preview: `https://cdnt-preview.dzcdn.net/api/1/${id}.mp3`, cover: 'https://e-cdns-images.dzcdn.net/images/cover/abc/250x250.jpg', link: `https://www.deezer.com/track/${id}` })

function harness({ random = () => 0, lookup = async (id) => clipOf(id) } = {}) {
  const games = new Map(), timers = {}, emitted = []
  const api = createHitsGames({
    io: { sockets: { sockets: new Map() } }, games, emitGame: (g) => emitted.push(g.round?.phase), songs: SONGS, lookup, random,
    schedule: (game, name, ms, fn) => { timers[name] = { ms, fn } },
    clearGameTimers: () => { for (const name in timers) delete timers[name] },
    cancelLeave: () => {},
  })
  const socketFor = (game, id) => {
    const handlers = new Map(), socketId = game.players.get(id)?.socketId || 'tv'
    api.register({ id: socketId, data: {}, on: (event, fn) => handlers.set(event, fn) })
    return (event, payload = {}) => { let reply; handlers.get(event)({ code: game.code, playerId: id, ...payload }, (r) => { reply = r }); return reply }
  }
  return {
    api, games, timers, emitted, socketFor,
    fire: (name = 'hits') => { const timer = timers[name]; assert.ok(timer, `no ${name} clock running`); delete timers[name]; now += timer.ms; timer.fn() },
  }
}
function newGame(h, { players = 3, start = true, ...config } = {}) {
  const game = h.api.makeGame('ABCDEF', { rounds: 6, ...config })
  h.games.set(game.code, game)
  for (let i = 0; i < players; i++) game.players.set(`p${i}`, { id: `p${i}`, name: `Player ${i}`, score: 0, socketId: `s${i}` })
  if (start) h.api.hostAction(game, 'start', {})
  return game
}
const send = (h, game, id, event, payload) => h.socketFor(game, id)(event, payload)
const score = (game, id) => game.players.get(id).score
const settle = () => new Promise((resolve) => setImmediate(resolve))
// The picker picks; the preview loads; bidding opens.
async function toBidding(h, game, genre = 'Pop', year = 1985) {
  assert.equal(send(h, game, game.round.picker, 'hits:pick', { genre, year }).ok, true)
  assert.equal(game.round.phase, 'loading')
  await settle()
  assert.equal(game.round.phase, 'bidding')
}

describe('the pack and answers', () => {
  test('pack rows become songs; bad rows are dropped', () => {
    assert.equal(SONGS.length, 5)
    assert.deepEqual(songsFromPack({ songs: [[1985, 1, '', 'x', 1, 'Pop', []], [0, 1, 'y', 'x', 2, 'Pop', []], [1985, 1, 'z', 'x', 0, 'Pop', []]] }), [])
  })
  test('the title counts, with or without its parenthesis, typos, "the", or "by" and the artist', () => {
    const [whisper, , hero] = SONGS
    for (const typed of ['Careless Whisper', 'careless whisper', 'Careles Whisper', 'Careless Whisper by George Michael', 'George Michael - Careless Whisper']) assert.ok(answerIsRight(whisper, typed), typed)
    for (const typed of ["We Don't Need Another Hero", 'we dont need another hero', "We Don't Need Another Hero (Thunderdome)"]) assert.ok(answerIsRight(hero, typed), typed)
    for (const typed of ['George Michael', 'Whisper', 'Careless', '']) assert.ok(!answerIsRight(whisper, typed), typed)
  })
  test('points fall with the bid: 1500 for one second, 50 for thirty', () => {
    assert.equal(pointsForBid(1), 1500)
    assert.equal(pointsForBid(10), 1050)
    assert.equal(pointsForBid(30), 50)
  })
  test('a miss costs what the bid was worth, at least 100; a steal pays by what was heard', () => {
    assert.deepEqual([missPoints(1), missPoints(10), missPoints(29), missPoints(30)], [-1500, -1050, -100, -100])
    assert.deepEqual([heardSeconds(0, 0), heardSeconds(0, 4200), heardSeconds(6, 2000), heardSeconds(6, 9100), heardSeconds(0, Infinity)], [1, 5, 6, 10, 30])
    assert.deepEqual([stealPoints(5, false), stealPoints(5, true), stealPoints(30, true)], [1300, 650, 25])
  })
  test('Deezer lookups: only Deezer’s own preview and cover links', async () => {
    const reply = (body, ok = true) => async () => ({ ok, json: async () => body })
    assert.deepEqual(await deezerLookup(5, reply({ preview: 'https://cdnt-preview.dzcdn.net/a.mp3?x=1', album: { cover_medium: 'https://e-cdns-images.dzcdn.net/c.jpg' }, link: 'https://www.deezer.com/track/5' })), { preview: 'https://cdnt-preview.dzcdn.net/a.mp3?x=1', cover: 'https://e-cdns-images.dzcdn.net/c.jpg', link: 'https://www.deezer.com/track/5' })
    assert.equal(await deezerLookup(5, reply({ preview: 'https://evil.example/a.mp3' })), null)
    assert.equal(await deezerLookup(5, reply({ preview: '' })), null)
    assert.equal(await deezerLookup(5, reply({}, false)), null)
  })
})

describe('a round', () => {
  test('the setup’s years and rounds are kept in range', () => {
    const h = harness(), game = newGame(h, { start: false, yearFrom: 2010, yearTo: 1990, rounds: 99 })
    assert.deepEqual([game.config.yearFrom, game.config.yearTo, game.config.rounds], [1990, 2005, 10])
    assert.throws(() => h.api.makeGame('X', { yearFrom: 1990, yearTo: 1995 }), /no songs/)
  })
  test('the picker sees each genre’s years, and only the picker picks', () => {
    const h = harness(), game = newGame(h)
    const menu = h.api.publicGame(game).round.menu
    assert.deepEqual(menu[ALL_GENRES], [1985, 1999, 2005])
    assert.deepEqual(menu.Pop, [1985])
    assert.equal(menu.Country, undefined, 'no songs, no genre')
    assert.equal(send(h, game, 'p1', 'hits:pick', { genre: 'Pop', year: 1985 }).ok, false)
    assert.equal(send(h, game, 'p0', 'hits:pick', { genre: 'Pop', year: 1999 }).ok, false, 'a year the genre has no songs for')
  })
  test('nothing that names the song reaches the screens before the answer', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    const json = JSON.stringify(h.api.publicGame(game))
    for (const word of ['Careless', 'Whisper', 'George', 'dzcdn', 'deezer']) assert.ok(!json.includes(word), word)
    assert.equal(h.api.clipFor(game), null, 'the clip isn’t handed out until the countdown')
  })
  test('bids go lower, the last one wins, and a right answer scores by the bid', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    assert.equal(send(h, game, 'p1', 'hits:bid', { seconds: 31 }).ok, false, 'thirty is the most')
    assert.equal(send(h, game, 'p1', 'hits:bid', { seconds: 6 }).ok, true)
    assert.equal(send(h, game, 'p1', 'hits:bid', { seconds: 5 }).ok, false, 'no bidding against yourself')
    assert.equal(send(h, game, 'p2', 'hits:bid', { seconds: 6 }).ok, false, 'a bid has to be lower')
    assert.equal(send(h, game, 'p2', 'hits:bid', { seconds: 4 }).ok, true)
    assert.equal(h.timers.hits.ms, HITS_TIMES.goingMs, 'each bid restarts the going clock')
    h.fire()
    assert.equal(game.round.phase, 'countdown')
    assert.ok(h.api.clipFor(game).includes('dzcdn'), 'the TV can load the clip during the countdown')
    h.fire()
    assert.equal(game.round.phase, 'solo')
    assert.equal(game.round.solo, 'p2')
    assert.equal(game.round.playMs, 4000, 'the clip plays for the bid')
    assert.equal(send(h, game, 'p1', 'hits:answer', { text: 'Careless Whisper' }).ok, false, 'only the bidder answers')
    const result = send(h, game, 'p2', 'hits:answer', { text: 'careless whisper' })
    assert.deepEqual([result.right, result.points], [true, 1350])
    assert.equal(score(game, 'p2'), 1350)
    assert.equal(game.round.phase, 'answer')
    assert.equal(h.api.publicGame(game).round.answer.title, 'Careless Whisper')
  })
  test('Replay plays the clip from the top for the bid, and only once the song is out', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    send(h, game, 'p1', 'hits:bid', { seconds: 4 })
    h.api.hostAction(game, 'replayClip', {})
    assert.equal(h.api.publicGame(game).round.replays, 0, 'no replays while bidding')
    h.fire(); h.fire()
    send(h, game, 'p1', 'hits:answer', { text: 'careless whisper' })
    assert.equal(game.round.phase, 'answer')
    h.api.hostAction(game, 'replayClip', {})
    h.api.hostAction(game, 'replayClip', {})
    const round = h.api.publicGame(game).round
    assert.deepEqual([round.replays, round.replayMs], [1, 4000], 'one replay a turn: the second press does nothing')
    assert.equal(h.timers.hits.ms, 4000 + REPLAY_TAIL_MS, 'the answer stays up for the replay')
  })
  test('the answer moves on to the next round by itself after 5 seconds, with a host too', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    send(h, game, 'p1', 'hits:bid', { seconds: 4 })
    h.fire(); h.fire()
    send(h, game, 'p1', 'hits:answer', { text: 'careless whisper' })
    assert.equal(game.round.phase, 'answer')
    assert.equal(HITS_TIMES.answerMs, 5000)
    assert.equal(h.timers.hits.ms, 5000)
    h.fire()
    assert.deepEqual([game.index, game.round.phase], [1, 'pick'])
  })
  test('Replay while the bidder is guessing: the seconds again, and time to type after', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    send(h, game, 'p1', 'hits:bid', { seconds: 4 })
    h.fire(); h.fire()
    assert.equal(game.round.phase, 'solo')
    now += 4000 + HITS_TIMES.typeMs - 2000
    h.api.hostAction(game, 'replayClip', {})
    const round = h.api.publicGame(game).round
    assert.deepEqual([round.replays, round.replayMs], [1, 4000])
    assert.equal(round.players.p1.until, now + 4000 + SOLO_REPLAY_TYPE_MS, 'the clip, then time to type')
    assert.equal(h.timers.hits.ms, 4000 + SOLO_REPLAY_TYPE_MS)
    assert.equal(h.timers.hitsTyping.ms, 4000 + SOLO_REPLAY_TYPE_MS)
    now += 3000
    h.api.hostAction(game, 'replayClip', {})
    assert.equal(game.round.players.p1.until, now - 3000 + 4000 + SOLO_REPLAY_TYPE_MS, 'a second replay is ignored, and buys no time')
    assert.equal(h.api.publicGame(game).round.replays, 1)
    send(h, game, 'p1', 'hits:answer', { text: 'careless whisper' })
    assert.equal(game.round.phase, 'answer')
    assert.equal(h.api.publicGame(game).round.replays, 0, 'the answer starts its own count, so the song plays on')
  })
  test('without a host, a replay holds the answer up long enough to hear it', async () => {
    const h = harness(), game = newGame(h, { hostless: true })
    await toBidding(h, game)
    send(h, game, 'p1', 'hits:bid', { seconds: 10 })
    h.fire(); h.fire()
    send(h, game, 'p1', 'hits:answer', { text: 'careless whisper' })
    assert.equal(h.timers.hits.ms, HITS_TIMES.answerMs)
    h.api.hostAction(game, 'replayClip', {})
    assert.equal(h.timers.hits.ms, 10000 + REPLAY_TAIL_MS, 'the clip plus a moment')
    assert.equal(game.round.phase, 'answer')
  })
  test('the clip volume is the game’s, 0 to 100', () => {
    const h = harness(), game = newGame(h)
    assert.equal(h.api.publicGame(game).volume, DEFAULT_VOLUME)
    for (const [level, expected] of [[40, 40], [150, 100], [-5, 0], ['loud', 0], [62.4, 62]]) {
      h.api.hostAction(game, 'volume', { level })
      assert.equal(h.api.publicGame(game).volume, expected, String(level))
    }
  })
  test('a one-second bid sells at once', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    send(h, game, 'p1', 'hits:bid', { seconds: 1 })
    assert.equal(game.round.phase, 'countdown')
  })
  test('a miss costs the bidder, then the others can steal with the song from the top', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    send(h, game, 'p1', 'hits:bid', { seconds: 3 })
    h.fire(); h.fire()
    assert.equal(send(h, game, 'p1', 'hits:answer', { text: 'Last Christmas' }).right, false)
    assert.equal(score(game, 'p1'), -1400, 'the bidder loses what 3 seconds was worth')
    assert.equal(game.round.phase, 'steal')
    assert.equal(send(h, game, 'p1', 'hits:buzz').ok, false, 'the bidder sits the steal out')
    assert.equal(send(h, game, 'p0', 'hits:buzz').ok, true)
    assert.equal(h.api.publicGame(game).round.players.p0.worth, 700, 'a buzz straight away: the 3 seconds already heard, halved')
    assert.ok(game.round.pausedAt != null, 'a buzz stops the song and the clock')
    assert.equal(send(h, game, 'p2', 'hits:buzz').ok, false, 'one at a time')
    assert.equal(send(h, game, 'p0', 'hits:answer', { text: 'Wham' }).right, false)
    assert.equal(game.round.pausedAt, null, 'the song carries on after a wrong steal')
    now += 7500
    send(h, game, 'p2', 'hits:buzz')
    assert.equal(send(h, game, 'p2', 'hits:answer', { text: 'Careless Whisper' }).points, 575, '8 seconds in: half of 1150')
    assert.deepEqual([score(game, 'p0'), score(game, 'p2')], [POINTS.wrong, 575])
    assert.equal(game.round.phase, 'answer')
    assert.equal(h.api.publicGame(game).round.players.p2.heard, 8, 'the answer shows when they buzzed')
  })
  test('the bidder running out of time counts as a miss', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    send(h, game, 'p1', 'hits:bid', { seconds: 2 })
    h.fire(); h.fire()
    assert.equal(h.timers.hitsTyping.ms, 2000 + HITS_TIMES.typeMs, 'the clip, then time to type')
    h.fire('hitsTyping')
    assert.equal(score(game, 'p1'), missPoints(2))
    assert.equal(game.round.phase, 'steal')
  })
  test('no bids: a right answer in the open round pays in full for the seconds heard', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    h.fire(); h.fire()
    assert.equal(game.round.phase, 'steal')
    now += 4200
    send(h, game, 'p1', 'hits:buzz')
    assert.equal(send(h, game, 'p1', 'hits:answer', { text: 'Careless Whisper' }).points, pointsForBid(5))
  })
  test('no bids: the song plays for everyone, and skipping ends it', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    h.fire()
    assert.equal(game.round.phase, 'countdown')
    h.fire()
    assert.equal(game.round.phase, 'steal')
    assert.equal(game.round.solo, null)
    for (const id of ['p0', 'p1']) send(h, game, id, 'hits:skip')
    assert.equal(game.round.phase, 'steal')
    send(h, game, 'p2', 'hits:skip')
    assert.equal(game.round.phase, 'answer')
    assert.equal(h.api.publicGame(game).round.answer.skipped, true)
  })
  test('the pick goes to chance when its clock runs out, and pickers take turns', async () => {
    const h = harness(), game = newGame(h, { hostless: true })
    assert.equal(game.round.picker, 'p0')
    h.fire()
    assert.equal(game.round.phase, 'loading')
    await settle()
    h.fire(); h.fire(); h.fire() // bidding (no bids), countdown, steal ran out
    assert.equal(game.round.phase, 'answer')
    h.fire()
    assert.equal(game.index, 1)
    assert.equal(game.round.picker, 'p1')
  })
  test('a song with no preview is swapped; a pick with none goes back to the picker', async () => {
    const h = harness({ lookup: async (id) => (id === 103 ? null : clipOf(id)) }), game = newGame(h)
    await toBidding(h, game)
    assert.equal(game.round.song.id, 101, 'random 0 tries 101 first')
    const h2 = harness({ lookup: async () => null }), other = newGame(h2)
    send(h2, other, 'p0', 'hits:pick', { genre: 'Pop', year: 1985 })
    await settle(); await settle()
    assert.equal(other.round.phase, 'pick')
    assert.match(h2.api.publicGame(other).round.notice, /Pick again/)
    assert.equal(h2.api.publicGame(other).round.menu.Pop, undefined, 'those songs aren’t dealt again')
  })
  test('songs aren’t dealt twice, and the game ends when the picks run out', async () => {
    const h = harness(), game = newGame(h, { players: 1, rounds: 15, yearFrom: 1999, yearTo: 2005 })
    for (let i = 0; i < 2; i++) {
      const menu = h.api.publicGame(game).round.menu, year = menu[ALL_GENRES][0]
      await toBidding(h, game, ALL_GENRES, year)
      h.api.hostAction(game, 'skip', {})
    }
    assert.equal(game.status, 'complete')
    assert.equal(game.history.length, 2)
  })
  test('a restored game keeps going: every clock has a kind its module can re-arm', async () => {
    const h = harness(), game = newGame(h)
    await toBidding(h, game)
    send(h, game, 'p1', 'hits:bid', { seconds: 5 })
    assert.ok(encodeRoom(game))
    assert.ok(h.api.TIMERS.phase && h.api.TIMERS.typing)
  })
})

describe('the built pack', () => {
  test('every year from 1960 to 2025 has most of its 100, in the game’s genres, with hits everyone knows', async () => {
    const { readFileSync } = await import('node:fs')
    const pack = JSON.parse(readFileSync(new URL('../public/data/hits-pack.json', import.meta.url), 'utf8')), songs = songsFromPack(pack)
    assert.equal(songs.length, pack.songs.length, 'every row is a song')
    for (let year = 1960; year <= 2025; year++) assert.ok(songs.filter((s) => s.year === year).length >= 80, `${year} has at least 80 songs`)
    const genres = new Set([...pack.genres, 'Other'])
    assert.ok(songs.every((s) => genres.has(s.genre)), 'only the game’s genres')
    for (const [year, title] of [[1964, 'I Want to Hold Your Hand'], [1985, 'Careless Whisper'], [1999, 'Believe'], [2019, 'Old Town Road'], [2023, 'Last Night']]) {
      assert.ok(songs.some((s) => s.year === year && s.title === title), `${title} (${year})`)
    }
  })
})
