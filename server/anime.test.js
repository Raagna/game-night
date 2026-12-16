import { test, describe, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { encodeRoom } from './snapshot.js'
import { createAnimeGames, cleanShow, formatsFor, pointsAt, answerIsRight, pickFood, foodKey, ANIME_TIMES, POINTS, FORMATS } from './anime.js'
import { registerTutorial, inTutorial } from './tutorial.js'

// Anime Clue Drop without sockets or real timers: scheduled clocks run when a test calls fire(), and the clock is
// a number the test moves on.
let now = 1_000_000
const realNow = Date.now
Date.now = () => now
afterEach(() => { now += 1 })
process.on('exit', () => { Date.now = realNow })

function harness({ random = () => 0, foodFor } = {}) {
  const games = new Map(), timers = {}
  const api = createAnimeGames({
    io: { sockets: { sockets: new Map() } }, games, emitGame: () => {}, cancelLeave: () => {}, random, foodFor,
    schedule: (game, name, ms, fn, kind = name) => { assert.ok(api.TIMERS?.[kind], `the ${name} clock has no TIMERS.${kind}`); encodeRoom(game); timers[name] = { ms, fn, kind } },
    clearGameTimers: () => { for (const name in timers) delete timers[name] },
  })
  const socketFor = (game, id) => {
    const handlers = new Map(), socketId = game.players.get(id)?.socketId || 'tv'
    const socket = { id: socketId, data: {}, on: (event, fn) => handlers.set(event, fn) }
    api.register(socket)
    registerTutorial(socket, { games, emitGame: () => {}, end: (g) => api.endTutorial(g) })
    return (event, payload = {}) => { let reply; handlers.get(event)({ code: game.code, playerId: id, ...payload }, (r) => { reply = r }); return reply }
  }
  return {
    api, games, timers, socketFor,
    fire: (name = 'anime') => { const timer = timers[name]; assert.ok(timer, `no ${name} clock running`); delete timers[name]; now += timer.ms; timer.fn() },
  }
}

const face = (name, i) => ({ name, names: [name, name.split(' ')[0]], image: `https://s4.anilist.co/file/anilistcdn/character/large/b${i}.png` })
const SHOW = {
  id: '20', title: 'Naruto', names: ['Naruto'], year: 2002, studio: 'Studio Pierrot',
  characters: ['Iruka Umino', 'Rock Lee', 'Kakashi Hatake', 'Sakura Haruno', 'Sasuke Uchiha', 'Naruto Uzumaki'].map(face),
  description: 'A loud orphan with a fox inside him wants everyone to look up to him.',
  songs: { op: { title: 'R★O★C★K★S', artist: 'Hound Dog' }, ed: { title: 'Wind', artist: 'Akeboshi' } },
}
const OTHER = { ...SHOW, id: '1535', title: 'Death Note', names: ['Death Note'], characters: ['Light Yagami', 'L Lawliet', 'Ryuk', 'Misa Amane'].map(face), description: '' }
const clip = (name, song) => ({ url: `https://a.animethemes.moe/${name}.ogg`, song })
const CLIPS = { ...SHOW, audio: { op: clip('Naruto-OP1', 'R★O★C★K★S'), ed: clip('Naruto-ED1', 'Wind') } }
const img = (name) => `https://64.media.tumblr.com/abc123/${name}.jpg`
const FOOD_POSTS = [
  { images: [img('ramen1'), img('ramen2')], dish: 'Ichiraku Ramen', link: 'https://anime-food-daily-postings.tumblr.com/post/1/anime-naruto-food-ramen' },
  { images: [img('onigiri')], dish: '', link: 'https://anime-food-daily-postings.tumblr.com/post/2/anime-naruto' },
]
const choices = (show = SHOW) => ({ choices: [{ category: 'Shounen', show }, { category: '2000s', show: OTHER }, { category: 'Action', show }] })
function newGame(h, { players = 3, start = true, rounds = 2, ...config } = {}) {
  const game = h.api.makeGame('ABCDEF', { rounds: Array.from({ length: rounds }, () => choices()), practice: choices(), ...config })
  h.games.set(game.code, game)
  for (let i = 0; i < players; i++) game.players.set(`p${i}`, { id: `p${i}`, name: `Player ${i}`, score: 0, socketId: `s${i}` })
  if (start) h.api.hostAction(game, 'start', {})
  return game
}
const send = (h, game, id, event, payload) => h.socketFor(game, id)(event, payload)
const score = (game, id) => game.players.get(id).score
// From the pick to the clue: the picker chooses, the wheel spins, the countdown runs.
function toClue(h, game, index = 0) {
  assert.equal(game.round.phase, 'pick')
  assert.equal(send(h, game, game.round.picker, 'anime:pick', { index }).ok, true)
  h.fire(); h.fire()
  assert.equal(game.round.phase, 'clue')
}

describe('shows and formats', () => {
  test('a show has the formats it has clues for', () => {
    assert.deepEqual(formatsFor(cleanShow(SHOW)), ['faces', 'description', 'rollcall', 'letters'])
    assert.deepEqual(formatsFor(cleanShow(OTHER)), ['faces', 'rollcall', 'letters'])
    assert.deepEqual(formatsFor(cleanShow({ ...SHOW, title: 'K', names: ['K'], characters: SHOW.characters.slice(0, 3), description: '', songs: {} })), [])
  })
  test('song clips: only AnimeThemes audio links, and the setup can turn them off', () => {
    assert.deepEqual(formatsFor(cleanShow(CLIPS)), ['faces', 'description', 'rollcall', 'intro', 'outro', 'letters'])
    assert.deepEqual(formatsFor(cleanShow(CLIPS, { clips: false })), ['faces', 'description', 'rollcall', 'letters'])
    const elsewhere = { ...SHOW, audio: { op: { url: 'https://evil.example/Naruto-OP1.ogg' }, ed: clip('../x', '') } }
    assert.deepEqual(formatsFor(cleanShow(elsewhere)), ['faces', 'description', 'rollcall', 'letters'])
  })
  test('pictures only from AniList’s image server', () => {
    const show = cleanShow({ ...SHOW, characters: [{ name: 'Bad', image: 'https://evil.example/x.png' }] })
    assert.equal(show.characters[0].image, '')
  })
  test('a game needs a round with a show that has a clue', () => {
    const h = harness()
    assert.throws(() => h.api.makeGame('ABCDEF', { rounds: [] }))
    assert.throws(() => h.api.makeGame('ABCDEF', { rounds: [{ choices: [{ category: 'x', show: { title: 'K' } }] }] }), 'a title too short for Missing Letters, and nothing else')
  })
})

describe('answers and points', () => {
  test('the title, any other title and any character’s name count', () => {
    const show = cleanShow({ ...SHOW, names: ['Naruto', 'NARUTO -ナルト-'] })
    assert.ok(answerIsRight(show, 'naruto'))
    assert.ok(answerIsRight(show, 'Sasuke'))
    assert.ok(answerIsRight(show, 'kakashi hatake'))
    assert.ok(answerIsRight(show, 'Iruka'))
    assert.ok(answerIsRight(show, 'Narutoo'))
    assert.ok(!answerIsRight(show, 'Bleach'))
    assert.ok(!answerIsRight(show, ''))
  })
  test('name variations: honorifics, long vowels, either name order, season tags, the start of a long title', () => {
    const show = cleanShow({
      ...SHOW, names: ['Naruto'],
      characters: [face('Kakashi Hatake', 1), face('Satoru Gojou', 2), face('Tanjirou Kamado', 3), face('Naruto Uzumaki', 4)],
    })
    for (const ok of ['Kakashi-sensei', 'Hatake Kakashi', 'gojo satoru', 'Satoru Gojo', 'Tanjiro', 'Uzumaki Naruto', 'Naruto season 2', 'Naruto: The Movie', 'naruto-kun'])
      assert.equal(answerIsRight(show, ok), true, ok)
    for (const no of ['Hatake Satoru', 'Sasuke', 'sensei', '-san'])
      assert.equal(answerIsRight(show, no), false, no)
    const long = cleanShow({ ...SHOW, names: ['Campfire Cooking in Another World with my Absurd Skill'] })
    for (const ok of ['Campfire Cooking', 'campfire cooking in another world'])
      assert.equal(answerIsRight(long, ok), true, ok)
    for (const no of ['Campfire', 'in Another World', 'Campfire Cooking in Another World with my Absurd Skill and more'])
      assert.equal(answerIsRight(long, no), false, no)
  })
  test('points fall from 1000 to 100 over the clue, then stay at 100', () => {
    assert.equal(pointsAt(0), 1000)
    assert.equal(pointsAt(ANIME_TIMES.fallMs / 2), 550)
    assert.equal(pointsAt(ANIME_TIMES.fallMs), 100)
    assert.equal(pointsAt(ANIME_TIMES.fallMs * 3), 100)
  })
})

describe('a round', () => {
  test('the game can end while a category is being picked, before there is a show', () => {
    for (const action of ['endGame', 'skip']) {
      const h = harness(), game = newGame(h, { rounds: 1 })
      assert.equal(game.round.phase, 'pick')
      h.api.hostAction(game, action, {})
      assert.equal(game.status, 'complete')
      assert.equal(h.api.publicGame(game).round.answer, null, action)
    }
  })
  test('kicking a player doesn’t skip the next picker', () => {
    const h = harness(), game = newGame(h, { players: 4, rounds: 6 }), pickers = [game.round.picker]
    const next = () => { h.api.hostAction(game, 'skip', {}); pickers.push(game.round.picker) }
    next()
    h.api.hostAction(game, 'kickPlayer', { playerId: 'p0' })
    next(); next(); next()
    assert.deepEqual(pickers, ['p0', 'p1', 'p2', 'p3', 'p1'])
  })
  test('the pickers take turns, and a pick that runs out goes to chance', () => {
    const h = harness(), game = newGame(h)
    assert.equal(game.round.picker, 'p0')
    assert.deepEqual(h.api.publicGame(game).round.choices, ['Shounen', '2000s', 'Action'])
    assert.equal(send(h, game, 'p1', 'anime:pick', { index: 0 }).ok, false, 'only the picker picks')
    h.fire()
    assert.equal(game.round.phase, 'spin')
    assert.equal(game.round.category, 'Shounen')
    assert.ok(formatsFor(game.round.show).includes(game.round.format))
  })
  test('the wheel only holds formats the show has', () => {
    const h = harness({ random: () => 0.99 }), game = newGame(h)
    send(h, game, 'p0', 'anime:pick', { index: 1 })
    assert.deepEqual([...new Set(game.round.wheel)].sort(), ['faces', 'letters', 'rollcall'])
  })
  test('Faces show up once on the wheel when a show has six formats, and the wheel grows past six', () => {
    const h = harness({ random: () => 0.55 }), game = newGame(h, { rounds: 1 })
    game.round.choices = [{ category: 'Shounen', show: cleanShow(CLIPS) }]
    send(h, game, game.round.picker, 'anime:pick', { index: 0 })
    assert.deepEqual(game.round.wheel, ['faces', 'description', 'rollcall', 'intro', 'outro', 'letters'])
    const fh = harness({ foodFor: () => FOOD_POSTS }), fed = newGame(fh, { rounds: 1 })
    fed.round.choices = fh.api.makeGame('ABCDEG', { rounds: [{ choices: [{ category: 'Shounen', show: CLIPS }] }] }).rounds[0]
    send(fh, fed, fed.round.picker, 'anime:pick', { index: 0 })
    assert.deepEqual(fed.round.wheel, ['faces', 'description', 'rollcall', 'intro', 'outro', 'food', 'letters'], 'seven formats, seven wedges')
  })
  test('Roll Call: one more name every few seconds, the star last, and the names on it don’t count as answers', () => {
    // Faces, description, rollcall, letters repeat to six wedges; 0.4 lands on the third (rollcall).
    const h = harness({ random: () => 0.4 }), game = newGame(h)
    toClue(h, game)
    assert.equal(game.round.format, 'rollcall')
    assert.deepEqual(h.api.publicGame(game).round.clue, { names: ['Iruka Umino'], total: 6 })
    for (let i = 1; i < FORMATS.rollcall.steps.length; i++) h.fire('animeStep')
    assert.equal(h.api.publicGame(game).round.clue.names.at(-1), 'Naruto Uzumaki', 'the star comes up last')
    send(h, game, 'p1', 'anime:buzz')
    assert.equal(send(h, game, 'p1', 'anime:answer', { text: 'Kakashi' }).right, false, 'a name on the list is no answer')
    send(h, game, 'p2', 'anime:buzz')
    assert.equal(send(h, game, 'p2', 'anime:answer', { text: 'naruto' }).right, true, 'the title is')
  })
  test('Missing Letters: the title as blanks, filling in a little at a time, never all of it', () => {
    // Faces, description, rollcall, letters repeat to six wedges; 0.55 lands on the fourth (letters).
    const h = harness({ random: () => 0.55 }), game = newGame(h)
    game.round.choices = [{ category: 'Shounen', show: cleanShow({ ...SHOW, title: 'Naruto: Shippuden (TV)' }) }]
    send(h, game, game.round.picker, 'anime:pick', { index: 0 })
    h.fire(); h.fire()
    assert.equal(game.round.format, 'letters')
    const blanks = () => h.api.publicGame(game).round.clue.board.flat().filter((ch) => ch == null).length
    assert.deepEqual(h.api.publicGame(game).round.clue.board, [[null, null, null, null, null, null, ':'], Array(9).fill(null)], 'punctuation shows; the "(TV)" tag doesn’t')
    let last = blanks()
    for (let i = 1; i < FORMATS.letters.steps.length; i++) {
      h.fire('animeStep')
      assert.ok(blanks() < last, `more letters at step ${i}`)
      last = blanks()
    }
    assert.equal(last, 15 - Math.round(15 * 0.6), 'about 60% show at the end')
    assert.ok(!JSON.stringify(h.api.publicGame(game)).includes('Shippuden'))
  })
  test('nothing that names the show reaches the screens before the answer', () => {
    const h = harness(), game = newGame(h)
    toClue(h, game)
    const json = JSON.stringify(h.api.publicGame(game))
    for (const word of ['Naruto', 'Sasuke', 'Uzumaki']) assert.ok(!json.includes(word), word)
    assert.equal(game.round.format, 'faces')
    assert.equal(h.api.publicGame(game).round.clue.faces.length, 1)
    h.fire('animeStep'); h.fire('animeStep')
    assert.equal(h.api.publicGame(game).round.clue.faces.length, 3, 'a face comes up every few seconds')
  })
  test('buzz, answer right: points by buzz time; the picker gets a bonus', () => {
    const h = harness(), game = newGame(h)
    toClue(h, game)
    now += ANIME_TIMES.fallMs / 2
    assert.equal(send(h, game, 'p1', 'anime:buzz').ok, true)
    now += 5000 // typing doesn't cost points: the buzz stopped the clock
    assert.deepEqual(send(h, game, 'p1', 'anime:answer', { text: 'Sasuke' }), { ok: true, right: true, points: 550 })
    assert.equal(score(game, 'p1'), 550)
    assert.equal(send(h, game, 'p2', 'anime:buzz').ok, true)
    assert.equal(send(h, game, 'p2', 'anime:answer', { text: 'Bleach' }).right, false)
    assert.equal(score(game, 'p2'), POINTS.wrong)
    assert.equal(send(h, game, 'p2', 'anime:buzz').ok, false, 'a wrong answer locks you out')
    send(h, game, 'p0', 'anime:buzz'); send(h, game, 'p0', 'anime:answer', { text: 'naruto' })
    assert.equal(game.round.phase, 'answer', 'everyone is done')
    assert.equal(score(game, 'p0'), pointsAt(ANIME_TIMES.fallMs / 2 + 5000) + POINTS.picker, 'the picker scores and gets the bonus')
    const round = h.api.publicGame(game).round
    assert.equal(round.answer.title, 'Naruto')
    assert.equal(round.players.p2.guess, 'Bleach')
  })
  test('running out of time to type counts as wrong', () => {
    const h = harness(), game = newGame(h)
    toClue(h, game)
    send(h, game, 'p1', 'anime:buzz')
    h.fire('animeTyping')
    assert.equal(game.round.players.p1.state, 'wrong')
    assert.equal(score(game, 'p1'), POINTS.wrong)
  })
  test('the clock running out lets a player mid-answer finish', () => {
    const h = harness(), game = newGame(h)
    toClue(h, game)
    now += ANIME_TIMES.fallMs + ANIME_TIMES.tailMs - 1000
    send(h, game, 'p1', 'anime:buzz')
    h.fire()
    assert.equal(game.round.phase, 'clue')
    assert.equal(send(h, game, 'p2', 'anime:buzz').ok, false, 'no new buzzes once time is up')
    send(h, game, 'p1', 'anime:answer', { text: 'Rock Lee' })
    assert.equal(game.round.phase, 'answer')
    assert.equal(score(game, 'p1'), 100)
  })
  test('skip ends the round once everyone still in has pressed it; buzzing cancels a skip', () => {
    const h = harness(), game = newGame(h)
    toClue(h, game)
    send(h, game, 'p0', 'anime:buzz'); send(h, game, 'p0', 'anime:answer', { text: 'Kakashi' })
    send(h, game, 'p2', 'anime:skip')
    send(h, game, 'p2', 'anime:skip') // takes it back
    send(h, game, 'p1', 'anime:skip')
    assert.equal(game.round.phase, 'clue')
    assert.equal(h.api.publicGame(game).round.skips.length, 1)
    send(h, game, 'p2', 'anime:skip')
    assert.equal(game.round.phase, 'answer')
    assert.equal(game.round.skipped, true)
    assert.equal(score(game, 'p0'), 1000, 'points already won stay')
  })
  test('a skip and then a buzz: the skip is gone', () => {
    const h = harness(), game = newGame(h, { players: 2 })
    toClue(h, game)
    send(h, game, 'p0', 'anime:skip')
    send(h, game, 'p0', 'anime:buzz')
    assert.deepEqual(game.round.skips, [])
    send(h, game, 'p1', 'anime:skip')
    assert.equal(game.round.phase, 'clue', 'p0 is typing')
  })
  test('a player who drops out stops holding up a skip', () => {
    const h = harness(), game = newGame(h)
    toClue(h, game)
    send(h, game, 'p0', 'anime:skip'); send(h, game, 'p1', 'anime:skip')
    game.players.get('p2').socketId = null
    h.api.playerLeft(game, 'p2')
    assert.equal(game.round.phase, 'answer')
  })
  test('without a host the game runs itself to the end', () => {
    const h = harness(), game = newGame(h, { hostless: true, rounds: 2 })
    for (let r = 0; r < 2; r++) {
      h.fire() // pick by chance
      h.fire(); h.fire() // spin, countdown
      h.fire() // the clue runs out
      assert.equal(game.round.phase, 'answer')
      h.fire()
    }
    assert.equal(game.status, 'complete')
    assert.equal(game.history.length, 2)
    assert.equal(game.round.picker, 'p1', 'the second round went to the next player')
  })
})

describe('practice round', () => {
  test('a faces round where nothing scores, then round one with scores at 0', () => {
    const h = harness({ random: () => 0.99 }), game = newGame(h, { tutorial: true, hostless: true })
    assert.ok(inTutorial(game))
    assert.equal(game.tutorial.step, 'pick')
    toClue(h, game, 2)
    assert.equal(game.round.format, 'faces')
    send(h, game, 'p0', 'anime:buzz'); send(h, game, 'p0', 'anime:answer', { text: 'Naruto' })
    assert.equal(score(game, 'p0'), 0)
    h.fire() // the clue runs out
    h.api.publicGame(game)
    assert.equal(game.tutorial.step, 'answer')
    h.fire() // the answer
    h.api.publicGame(game)
    assert.equal(game.tutorial.step, 'done')
    h.fire()
    assert.ok(!inTutorial(game))
    assert.equal(game.index, 0)
    assert.equal(game.round.phase, 'pick')
    assert.equal(game.round.picker, 'p0')
  })
  test('the host can skip it', () => {
    const h = harness(), game = newGame(h, { tutorial: true })
    h.api.hostAction(game, 'skip', {})
    assert.ok(!inTutorial(game))
    assert.equal(game.round.phase, 'pick')
  })
})

describe('the host', () => {
  test('Next moves on from the answer; a stale Next is ignored', () => {
    const h = harness(), game = newGame(h)
    toClue(h, game)
    h.api.hostAction(game, 'next', { at: '0:clue' })
    assert.equal(game.round.phase, 'answer')
    h.api.hostAction(game, 'next', { at: '0:clue' })
    assert.equal(game.round.phase, 'answer')
    h.api.hostAction(game, 'next', { at: '0:answer' })
    assert.equal(game.index, 1)
  })
  test('replay goes back to the lobby with new rounds', () => {
    const h = harness(), game = newGame(h, { rounds: 1 })
    h.api.hostAction(game, 'endGame', {})
    assert.equal(game.status, 'complete')
    h.api.hostAction(game, 'replay', { rounds: [choices(), choices(), choices()] })
    assert.equal(game.status, 'lobby')
    assert.equal(game.rounds.length, 3)
  })
  test('an Intros round plays the song on from the top, and its link never reaches the screens', () => {
    // Six formats, one wedge each: faces, description, rollcall, intro, outro, letters. 0.55 lands on the fourth.
    const h = harness({ random: () => 0.55 }), game = newGame(h, { rounds: 1 })
    game.round.choices = [{ category: 'Shounen', show: cleanShow(CLIPS) }]
    send(h, game, game.round.picker, 'anime:pick', { index: 0 })
    assert.equal(game.round.format, 'intro')
    h.fire()
    assert.equal(game.round.phase, 'countdown')
    const seq = game.round.spinSeq
    assert.equal(h.api.publicGame(game).round.clipSeq, seq, 'the TV can start loading during the countdown')
    assert.equal(h.api.clipFor(game), 'https://a.animethemes.moe/Naruto-OP1.ogg')
    h.fire()
    for (let i = 0; i < FORMATS.intro.steps.length; i++) {
      const json = JSON.stringify(h.api.publicGame(game))
      for (const word of ['Naruto', 'animethemes', 'ROCK']) assert.ok(!json.includes(word), word)
      assert.equal(h.api.publicGame(game).round.pausedAt, null, 'nothing stops the song until somebody buzzes')
      if (i < FORMATS.intro.steps.length - 1) { assert.equal(h.api.publicGame(game).round.clue.extra, null); h.fire('animeStep') }
    }
    assert.equal(h.api.publicGame(game).round.clue.extra.year, 2002, 'the year and studio come up at the last step')
    h.api.hostAction(game, 'next', {})
    assert.equal(game.round.phase, 'answer')
    assert.deepEqual(h.api.publicGame(game).round.answer.clip, { kind: 'op', song: 'R★O★C★K★S' })
    assert.equal(h.api.clipFor(game), 'https://a.animethemes.moe/Naruto-OP1.ogg', 'the song plays on under the answer')
  })
  test('a buzz on an Intros clue stops the song and the clock, one player answers at a time, and it carries on after', () => {
    const h = harness({ random: () => 0.55 }), game = newGame(h, { rounds: 1 })
    game.round.choices = [{ category: 'Shounen', show: cleanShow(CLIPS) }]
    send(h, game, game.round.picker, 'anime:pick', { index: 0 })
    h.fire(); h.fire()
    assert.equal(game.round.format, 'intro')
    const clueAt = game.round.clueAt, deadline = game.round.deadline
    now += 5000
    assert.equal(send(h, game, 'p0', 'anime:buzz').ok, true)
    let round = h.api.publicGame(game).round
    assert.equal(round.pausedAt, now, 'the TV pauses the song')
    assert.equal(round.deadline, null, 'the clock stands still')
    assert.equal(round.pausedLeft, deadline - now)
    assert.deepEqual(Object.keys(h.timers), ['animeTyping'], 'only the answer’s own clock runs')
    const busy = send(h, game, 'p1', 'anime:buzz')
    assert.equal(busy.ok, false, 'one at a time')
    assert.match(busy.error, /Player 0 is answering/)
    now += 4000
    assert.equal(send(h, game, 'p0', 'anime:answer', { text: 'Bleach' }).right, false)
    round = h.api.publicGame(game).round
    assert.equal(round.pausedAt, null, 'the song carries on')
    assert.equal(game.round.clueAt, clueAt + 4000, 'the time it stood still doesn’t count')
    assert.equal(round.deadline, deadline + 4000)
    assert.equal(h.timers.anime.ms, deadline - (now - 4000), 'the phase clock has what it had left')
    assert.equal(h.timers.animeStep.ms, clueAt + 4000 + FORMATS.intro.steps[1] - now, 'and so do the steps')
    now += 1000
    assert.equal(send(h, game, 'p1', 'anime:buzz').ok, true)
    assert.equal(game.round.players.p1.ms, 6000, 'buzz times count the song’s time, not the pause')
    assert.equal(send(h, game, 'p1', 'anime:answer', { text: 'Naruto' }).right, true)
    assert.equal(score(game, 'p1'), pointsAt(6000))
    assert.equal(game.round.pausedAt, null)
  })
  test('running out of time to answer an Intros clue carries the song on too', () => {
    const h = harness({ random: () => 0.55 }), game = newGame(h, { rounds: 1 })
    game.round.choices = [{ category: 'Shounen', show: cleanShow(CLIPS) }]
    send(h, game, game.round.picker, 'anime:pick', { index: 0 })
    h.fire(); h.fire()
    send(h, game, 'p0', 'anime:buzz')
    h.fire('animeTyping')
    assert.equal(game.round.players.p0.state, 'wrong')
    assert.equal(game.round.pausedAt, null)
    assert.ok(h.timers.anime && h.timers.animeStep)
    h.api.hostAction(game, 'next', {})
    assert.equal(game.round.phase, 'answer')
  })
  test('other formats still take buzzes from everyone at once, with the clock running', () => {
    const h = harness(), game = newGame(h, { rounds: 1 })
    toClue(h, game)
    assert.equal(game.round.format, 'faces')
    assert.equal(send(h, game, 'p0', 'anime:buzz').ok, true)
    assert.equal(send(h, game, 'p1', 'anime:buzz').ok, true)
    assert.equal(game.round.pausedAt, null)
    assert.ok(game.round.deadline)
  })
  test('with song clips off, the wheel has no Intros or Outros', () => {
    const h = harness({ random: () => 0.55 }), game = newGame(h, { rounds: 1, clips: false })
    game.round.choices = [{ category: 'Shounen', show: cleanShow(CLIPS, { clips: false }) }]
    send(h, game, game.round.picker, 'anime:pick', { index: 0 })
    assert.ok(!game.round.wheel.includes('intro') && !game.round.wheel.includes('outro'))
    assert.equal(h.api.publicGame(game).clips, false)
    assert.equal(h.api.clipFor(game), null)
  })
  test('a Food round: pictures one by one, the dish last, the blog credited, and no post links before the answer', () => {
    // Faces, description, rollcall, food, letters repeat to six wedges; 0.55 lands on the fourth (food).
    const h = harness({ random: () => 0.55, foodFor: (show) => (show.names.some((n) => foodKey(n) === 'naruto') ? FOOD_POSTS : []) })
    const game = newGame(h, { rounds: 1 })
    assert.equal(game.rounds[0][0].show.food.length, 3, 'the server added the pictures when the game was made')
    assert.equal(game.rounds[0][1].show.food.length, 0, 'Death Note has none')
    send(h, game, game.round.picker, 'anime:pick', { index: 0 })
    assert.equal(game.round.format, 'food')
    h.fire(); h.fire()
    const seen = []
    for (let i = 0; i < FORMATS.food.steps.length; i++) {
      const clue = h.api.publicGame(game).round.clue, json = JSON.stringify(h.api.publicGame(game))
      for (const word of ['Naruto', 'naruto', '/post/']) assert.ok(!json.includes(word), word)
      seen.push([clue.pictures.length, clue.dish])
      assert.equal(clue.credit, 'anime-food-daily-postings')
      if (i < FORMATS.food.steps.length - 1) h.fire('animeStep')
    }
    assert.deepEqual(seen, [[1, null], [2, null], [3, null], [3, 'Ichiraku Ramen']])
    assert.equal(h.api.publicGame(game).round.clue.extra.year, 2002)
    h.api.hostAction(game, 'next', {})
    const food = h.api.publicGame(game).round.answer.food
    assert.equal(food.length, 3)
    assert.ok(food.every((p) => p.link.startsWith('https://anime-food-daily-postings.tumblr.com/post/')))
  })
  test('Food pictures come from the server only, and the setup can turn them off', () => {
    const forged = { ...SHOW, food: [{ image: 'https://64.media.tumblr.com/forged.jpg', dish: 'x', link: 'x' }] }
    const h = harness({ foodFor: () => [] }), game = newGame(h, { rounds: 1, start: false })
    game.config.rounds[0][0].show.food.length === 0 || assert.fail('a forged picture got in')
    assert.ok(!formatsFor(h.api.makeGame('ABCDEG', { rounds: [{ choices: [{ category: 'x', show: forged }] }] }).rounds[0][0].show).includes('food'))
    const off = harness({ foodFor: () => FOOD_POSTS }).api.makeGame('ABCDEH', { rounds: [choices()], food: false })
    assert.equal(off.rounds[0][0].show.food.length, 0)
    assert.equal(off.config.food, false)
  })
  test('pickFood: one picture from each post before any second ones, Tumblr images only', () => {
    const posts = [{ images: [img('a1'), img('a2'), img('a3')], dish: 'A', link: 'https://anime-food-daily-postings.tumblr.com/post/1' }, { images: [img('b1')], dish: '', link: '' }, { images: ['https://evil.example/c.jpg'], dish: 'C' }]
    const out = pickFood(posts, () => 0)
    assert.deepEqual(out.map((p) => p.image.match(/(\w+)\.jpg$/)[1]), ['a1', 'b1', 'a2'])
    assert.equal(out[1].link, 'https://anime-food-daily-postings.tumblr.com/', 'a post without a link credits the blog')
    assert.deepEqual(pickFood([], () => 0), [])
  })
  test('every format has steps', () => {
    for (const format of Object.values(FORMATS)) assert.equal(format.steps[0], 0)
  })
})

test('a phone event with a null or missing payload is ignored, not thrown', () => {
  const h = harness(), game = newGame(h), handlers = new Map()
  h.api.register({ id: 's0', data: {}, emit() {}, on: (event, fn) => handlers.set(event, fn) })
  assert.ok(handlers.size > 0)
  for (const [event, fn] of handlers) for (const payload of [null, undefined, 'text']) assert.doesNotThrow(() => fn(payload, () => {}), `${event} ${payload}`)
})
