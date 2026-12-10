import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { encodeRoom } from './snapshot.js'
import { createDeepCutGames, cleanCategory, matchEntry, pointsFor, POINTS, FLOOR_VIEWS, CAP_VIEWS } from './deepcut.js'
import { registerTutorial, inTutorial } from './tutorial.js'

function harness() {
  const games = new Map(), timers = {}
  const api = createDeepCutGames({
    io: { sockets: { sockets: new Map() } }, games, emitGame: () => {}, cancelLeave: () => {},
    schedule: (game, name, ms, fn, kind = name) => { assert.ok(api.TIMERS?.[kind], `the ${name} clock has no TIMERS.${kind}`); encodeRoom(game); timers[name] = { ms, fn, kind } },
    clearGameTimers: () => { for (const name in timers) delete timers[name] },
  })
  const socketFor = (game, id) => {
    const handlers = new Map(), socket = { id: game.players.get(id)?.socketId || 'tv', data: {}, on: (event, fn) => handlers.set(event, fn) }
    api.register(socket)
    registerTutorial(socket, { games, emitGame: () => {}, end: (g) => api.endTutorial(g) })
    return (event, payload = {}) => { let reply; handlers.get(event)({ code: game.code, playerId: id, ...payload }, (r) => { reply = r }); return reply }
  }
  return { api, games, timers, socketFor, fire: (name = 'deepcut') => { const t = timers[name]; assert.ok(t, `no ${name} clock`); delete timers[name]; t.fn() } }
}
const PIXAR = { id: 'pixar', prompt: 'A Pixar film', entries: [['Toy Story', 4100000, []], ['Toy Story 2', 900000, []], ['Up', 2000000, []], ['Luxo Jr.', 38000, ['Luxo Junior']], ['Tokyo Mater', 300, []]] }
const FRUIT = { id: 'fruit', prompt: 'A fruit', entries: [['Banana', 3000000, []], ['Kiwifruit', 200000, ['Kiwi']], ['Durian', 90000, []]] }
function newGame(h, { players = 3, start = true, ...config } = {}) {
  const game = h.api.makeGame('ABCDEF', { rounds: [PIXAR, FRUIT], practice: FRUIT, ...config })
  h.games.set(game.code, game)
  for (let i = 0; i < players; i++) game.players.set(`p${i}`, { id: `p${i}`, name: `Player ${i}`, score: 0, socketId: `s${i}` })
  if (start) h.api.hostAction(game, 'start', {})
  return game
}
const say = (h, game, id, text) => h.socketFor(game, id)('deepcut:answer', { text })
const score = (game, id) => game.players.get(id).score

describe('scoring and matching', () => {
  test('fewer views score more, on a log scale, with a floor', () => {
    assert.equal(pointsFor(FLOOR_VIEWS), POINTS.max)
    assert.equal(pointsFor(10), POINTS.max, 'under the floor scores the same as the floor')
    assert.equal(pointsFor(CAP_VIEWS * 3), POINTS.min)
    assert.equal(pointsFor(10000), 75)
    assert.ok(pointsFor(40000) - pointsFor(4e6) > 30 && pointsFor(4e6) - pointsFor(5e6) <= 3)
  })
  test('exact names first, other names count, near misses keep their numbers', () => {
    const entries = cleanCategory(PIXAR).entries
    const name = (text) => entries[matchEntry(entries, text)]?.name
    assert.equal(name('toy story'), 'Toy Story')
    assert.equal(name('Toy Story 2'), 'Toy Story 2')
    assert.equal(name('Toy Stroy 2'), 'Toy Story 2')
    assert.equal(matchEntry(entries, 'Toy Story 5'), -1)
    assert.equal(name('luxo junior'), 'Luxo Jr.')
    assert.equal(matchEntry(entries, 'Shrek'), -1)
    assert.equal(name('the up'), 'Up')
  })
  test('a near miss goes to the nearest name, not the best-known one that’s close', () => {
    const { entries } = cleanCategory({ prompt: 'A US state', entries: [['North Carolina', 9, []], ['South Carolina', 5, []], ['Texas', 3, []]] })
    const name = (text) => entries[matchEntry(entries, text)]?.name
    assert.equal(name('Soth Carolina'), 'South Carolina')
    assert.equal(name('Norht Carolina'), 'North Carolina')
  })
  test('an entry’s own name comes before another’s other names, and + and # count', () => {
    const { entries } = cleanCategory({ prompt: 'A programming language', entries: [['C', 9, []], ['C++', 8, []], ['C Sharp', 7, ['C#']], ['Oriental', 6, ['Javanese']], ['Javanese', 2, []]] })
    const name = (text) => entries[matchEntry(entries, text)]?.name
    assert.deepEqual(['c', 'C++', 'c plus plus', 'C#', 'Javanese'].map(name), ['C', 'C++', 'C++', 'C Sharp', 'Javanese'])
  })
  test('a category needs a prompt and a few answers', () => {
    assert.equal(cleanCategory({ prompt: 'X', entries: [['a', 1]] }), null)
    assert.equal(cleanCategory(PIXAR).entries[0].name, 'Toy Story', 'sorted from most viewed')
  })
})

describe('a game', () => {
  test('answers stay hidden, then the nichest scores most and shared answers split', () => {
    const h = harness(), game = newGame(h)
    say(h, game, 'p0', 'Toy Story'); say(h, game, 'p1', 'Luxo Jr')
    const round = h.api.publicGame(game).round
    assert.deepEqual(round.answered, ['p0', 'p1'])
    assert.equal(JSON.stringify(round).includes('Luxo'), false, 'no answers leak before the reveal')
    say(h, game, 'p2', 'Luxo Junior')
    const result = h.api.publicGame(game).round.result
    assert.equal(game.round.phase, 'reveal')
    assert.deepEqual(result.rows.map((r) => r.name), ['Toy Story', 'Luxo Jr.'])
    assert.equal(score(game, 'p1'), Math.round(pointsFor(38000) / 2))
    assert.equal(score(game, 'p0'), pointsFor(4100000))
    assert.equal(result.famous.name, 'Up')
    assert.equal(result.deeper.name, 'Toy Story 2', 'the least-read unsaid answer over the floor (Tokyo Mater is under it)')
  })
  test('the host rules on an off-list answer; accepted counts as the least-read answer', () => {
    const h = harness(), game = newGame(h)
    say(h, game, 'p0', 'Shrek'); say(h, game, 'p1', 'Lava'); say(h, game, 'p2', 'Up')
    assert.equal(game.round.phase, 'judge')
    const keys = h.api.publicGame(game).round.judging.map((i) => i.key)
    assert.deepEqual(keys, ['shrek', 'lava'])
    h.api.hostAction(game, 'judge', { key: 'shrek', ok: false })
    assert.equal(game.round.phase, 'judge')
    h.api.hostAction(game, 'judge', { key: 'lava', ok: true })
    assert.equal(game.round.phase, 'reveal')
    assert.equal(score(game, 'p0'), POINTS.wrong)
    assert.equal(score(game, 'p1'), pointsFor(300))
    assert.equal(h.api.publicGame(game).round.result.rows.at(-1).offList, true)
    h.api.hostAction(game, 'endGame', {})
    assert.equal(h.api.publicGame(game).history[0].best.offList, true, 'the end screen doesn’t show a view count nobody looked up')
  })
  test('without a host the other players vote; one tap takes a vote back', () => {
    const h = harness(), game = newGame(h, { hostless: true })
    say(h, game, 'p0', 'Lava'); say(h, game, 'p1', 'Up'); say(h, game, 'p2', 'Up')
    assert.equal(game.round.phase, 'judge')
    const vote = (id, up) => h.socketFor(game, id)('deepcut:vote', { key: 'lava', up })
    assert.equal(vote('p0', true).ok, false, 'not on your own answer')
    vote('p1', true); vote('p1', true)
    assert.equal(game.round.judging[0].up.length, 0)
    assert.deepEqual(h.api.publicGame(game).round.judging[0].votes, {})
    vote('p1', true)
    assert.deepEqual(h.api.publicGame(game).round.judging[0].votes, { p1: true }, 'a phone that reloads can show its vote')
    vote('p2', false)
    assert.equal(game.round.phase, 'reveal')
    assert.equal(score(game, 'p0'), POINTS.wrong, 'a tie turns it down')
  })
  test('blank answers score 0, and the rounds run themselves without a host', () => {
    const h = harness(), game = newGame(h, { hostless: true })
    say(h, game, 'p0', 'Up')
    h.fire()
    assert.equal(game.round.phase, 'reveal')
    assert.deepEqual(game.round.result.blank, ['p1', 'p2'])
    assert.equal(score(game, 'p1'), 0)
    h.fire()
    assert.equal(game.index, 1)
    h.api.hostAction(game, 'endGame', {})
    assert.equal(game.status, 'complete')
    assert.equal(h.api.publicGame(game).history[0].best.name, 'Up')
  })
  test('alone without a host, an off-list answer just doesn’t count', () => {
    const h = harness(), game = newGame(h, { hostless: true, players: 1 })
    say(h, game, 'p0', 'Lava')
    assert.equal(game.round.phase, 'reveal')
    assert.equal(score(game, 'p0'), POINTS.wrong)
  })
  test('a stale Next does nothing; a phone dropping out doesn’t hold up the answers', () => {
    const h = harness(), game = newGame(h)
    const at = h.api.publicGame(game).round.at
    say(h, game, 'p0', 'Up'); say(h, game, 'p1', 'Up')
    game.players.get('p2').socketId = null
    h.api.playerLeft(game, 'p2')
    assert.equal(game.round.phase, 'reveal')
    h.api.hostAction(game, 'next', { at })
    assert.equal(game.index, 0)
    h.api.hostAction(game, 'next', { at: h.api.publicGame(game).round.at })
    assert.equal(game.index, 1)
  })
})

describe('practice round', () => {
  test('nothing scores, then round one', () => {
    const h = harness(), game = newGame(h, { tutorial: true, hostless: true })
    assert.ok(inTutorial(game))
    assert.equal(game.round.category.prompt, 'A fruit')
    say(h, game, 'p0', 'kiwi'); say(h, game, 'p1', 'Durian'); say(h, game, 'p2', 'Mango')
    h.api.hostAction(game, 'judge', { key: 'mango', ok: true }) // hostless: the host can't rule
    h.socketFor(game, 'p0')('deepcut:vote', { key: 'mango', up: true }); h.socketFor(game, 'p1')('deepcut:vote', { key: 'mango', up: true })
    assert.equal(game.round.phase, 'reveal')
    assert.equal(score(game, 'p0'), 0)
    h.api.publicGame(game)
    assert.equal(game.tutorial.step, 'reveal', 'the chart gets its own coach step')
    h.fire('deepcut')
    h.api.publicGame(game)
    assert.equal(game.tutorial.step, 'done')
    h.fire('deepcut')
    assert.ok(!inTutorial(game))
    assert.equal(game.round.category.prompt, 'A Pixar film')
  })
})
