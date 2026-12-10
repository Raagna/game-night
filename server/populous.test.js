import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { encodeRoom } from './snapshot.js'
import { truthOf, callIsRight, newRun, castVote, settle, runOver, runWinners } from './streak.js'
import { createPopulousGames, cleanPlace, POINTS } from './populous.js'
import { registerTutorial, inTutorial } from './tutorial.js'

function harness() {
  const games = new Map(), timers = {}
  const api = createPopulousGames({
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
  return { api, games, timers, socketFor, fire: (name = 'populous') => { const t = timers[name]; assert.ok(t, `no ${name} clock`); delete timers[name]; t.fn() } }
}
const place = (name, population, kind = 'city') => ({ id: name, name, kind, country: 'Somewhere', code: 'XX', population })
// Each step's truth: up, down, up, up.
const DECK = [place('A', 1000), place('B', 5000), place('C', 2000), place('D', 9000), place('E', 20000)]
function newGame(h, { players = 3, start = true, ...config } = {}) {
  const game = h.api.makeGame('ABCDEF', { rounds: [DECK, DECK], practice: DECK.slice(0, 4), ...config })
  h.games.set(game.code, game)
  for (let i = 0; i < players; i++) game.players.set(`p${i}`, { id: `p${i}`, name: `Player ${i}`, score: 0, socketId: `s${i}` })
  if (start) h.api.hostAction(game, 'start', {})
  return game
}
const call = (h, game, id, c) => h.socketFor(game, id)('populous:vote', { call: c })
const score = (game, id) => game.players.get(id).score

describe('streak rules', () => {
  test('higher, lower, and a tie that counts either way', () => {
    assert.equal(truthOf(10, 20), 'higher')
    assert.equal(truthOf(20, 10), 'lower')
    assert.ok(callIsRight('lower', truthOf(5, 5)))
  })
  test('wrong calls drop out, unless everyone was wrong', () => {
    const run = newRun(['a', 'b', 'c'])
    castVote(run, 'a', 'higher'); castVote(run, 'b', 'lower')
    const step = settle(run, 1, 2)
    assert.deepEqual(step.right, ['a'])
    assert.deepEqual(run.alive, ['a'], 'b was wrong and c never called')
    assert.ok(runOver(run, 3))
    assert.deepEqual(runWinners(run), ['a'])
    const all = newRun(['a', 'b'])
    castVote(all, 'a', 'lower'); castVote(all, 'b', 'lower')
    assert.equal(settle(all, 1, 2).spared, true)
    assert.deepEqual(all.alive, ['a', 'b'])
  })
  test('solo, a wrong call ends the run', () => {
    const run = newRun(['a'])
    castVote(run, 'a', 'lower')
    settle(run, 1, 2)
    assert.ok(runOver(run, 5))
  })
  test('a player who is out can’t call', () => {
    const run = newRun(['a'])
    run.alive = []
    assert.equal(castVote(run, 'a', 'higher'), false)
  })
})

describe('places', () => {
  test('a place needs a name and a population', () => {
    assert.equal(cleanPlace({ name: 'X' }), null)
    assert.equal(cleanPlace({ name: 'Tokyo', population: '9733276', kind: 'city', code: 'jp' }).code, 'JP')
  })
})

describe('a game', () => {
  test('the hidden population stays hidden until the reveal', () => {
    const h = harness(), game = newGame(h)
    const round = h.api.publicGame(game).round
    assert.equal(round.shown.population, 1000)
    assert.equal(round.next.population, null)
    call(h, game, 'p0', 'higher'); call(h, game, 'p1', 'higher'); call(h, game, 'p2', 'lower')
    const after = h.api.publicGame(game).round
    assert.equal(after.phase, 'reveal', 'everyone called, so it reveals at once')
    assert.equal(after.next.population, 5000)
    assert.deepEqual(after.alive, ['p0', 'p1'])
    assert.equal(score(game, 'p0'), POINTS.call)
  })
  test('the last one standing wins the round', () => {
    const h = harness(), game = newGame(h)
    call(h, game, 'p0', 'higher'); call(h, game, 'p1', 'higher'); call(h, game, 'p2', 'higher')
    h.api.hostAction(game, 'next', {})
    assert.equal(game.round.phase, 'vote')
    assert.equal(h.api.publicGame(game).round.shown.name, 'B', 'the new place is the one to beat')
    call(h, game, 'p0', 'lower'); call(h, game, 'p1', 'higher'); call(h, game, 'p2', 'higher')
    h.api.hostAction(game, 'next', {})
    assert.equal(game.round.phase, 'end')
    assert.deepEqual(game.round.winners, ['p0'])
    assert.equal(score(game, 'p0'), 2 * POINTS.call + POINTS.win)
    assert.equal(score(game, 'p1'), POINTS.call)
  })
  test('after the round the TV still shows the last pair, and a stale Next does nothing', () => {
    const h = harness(), game = newGame(h)
    const at = h.api.publicGame(game).round.at
    call(h, game, 'p0', 'higher'); call(h, game, 'p1', 'lower'); call(h, game, 'p2', 'lower')
    h.api.hostAction(game, 'next', { at: h.api.publicGame(game).round.at }) // reveal → end: only p0 is left
    const round = h.api.publicGame(game).round
    assert.equal(round.phase, 'end')
    assert.deepEqual([round.shown.name, round.next.name, round.next.population], ['A', 'B', 5000])
    h.api.hostAction(game, 'next', { at })
    assert.equal(game.index, 0, 'the tag from the vote is stale now')
    h.api.hostAction(game, 'next', { at: round.at })
    assert.equal(game.index, 1)
  })
  test('out players can’t call; a late joiner waits for the next round', () => {
    const h = harness(), game = newGame(h)
    call(h, game, 'p0', 'higher'); call(h, game, 'p1', 'lower'); call(h, game, 'p2', 'higher')
    h.api.hostAction(game, 'next', {})
    assert.equal(call(h, game, 'p1', 'lower').ok, false)
    game.players.set('p9', { id: 'p9', name: 'Late', score: 0, socketId: 's9' })
    assert.match(call(h, game, 'p9', 'lower').error, /next round/)
  })
  test('without a host it runs itself, round after round', () => {
    const h = harness(), game = newGame(h, { hostless: true, players: 2 })
    h.fire() // nobody calls: both "wrong", so both are spared
    assert.equal(game.round.phase, 'reveal')
    assert.deepEqual(game.round.run.alive, ['p0', 'p1'])
    h.fire()
    call(h, game, 'p0', 'lower'); call(h, game, 'p1', 'higher')
    h.fire()
    assert.equal(game.round.phase, 'end')
    h.fire()
    assert.equal(game.index, 1)
    h.api.hostAction(game, 'endGame', {})
    assert.equal(game.status, 'complete')
    assert.equal(game.history.length, 1)
  })
  test('a phone dropping out doesn’t hold up the reveal', () => {
    const h = harness(), game = newGame(h)
    call(h, game, 'p0', 'higher'); call(h, game, 'p1', 'higher')
    game.players.get('p2').socketId = null
    h.api.playerLeft(game, 'p2')
    assert.equal(game.round.phase, 'reveal')
  })
  test('when everyone still in has gone, the round ends for the players left watching', () => {
    const h = harness(), game = newGame(h, { hostless: true })
    call(h, game, 'p0', 'higher'); call(h, game, 'p1', 'higher'); call(h, game, 'p2', 'lower')
    for (const id of ['p0', 'p1']) { game.players.get(id).socketId = null; h.api.playerLeft(game, id) }
    h.fire()
    assert.equal(game.round.phase, 'vote', 'they get the whole clock to come back')
    h.fire(); h.fire()
    assert.equal(game.round.phase, 'end')
    assert.deepEqual(game.round.winners, ['p0', 'p1'])
    h.fire()
    assert.deepEqual(game.round.playing, ['p2'])
  })
  test('a phone asleep when the round starts plays it if it’s back before the first reveal', () => {
    const h = harness(), game = newGame(h, { hostless: true, start: false }), [asleep, late] = ['p1', 'p2'].map((id) => game.players.get(id))
    asleep.socketId = late.socketId = null
    h.api.hostAction(game, 'start', {})
    assert.deepEqual(h.api.publicGame(game).round.playing, ['p0'])
    asleep.socketId = 's1'
    assert.deepEqual(h.api.publicGame(game).round.alive, ['p0', 'p1'])
    assert.equal(call(h, game, 'p0', 'higher').ok, true)
    assert.equal(game.round.phase, 'vote', 'it waits for the player who’s back')
    call(h, game, 'p1', 'lower')
    late.socketId = 's2'
    assert.deepEqual(h.api.publicGame(game).round.playing, ['p0', 'p1'], 'too late once the number’s out')
    h.fire()
    assert.deepEqual(game.round.winners, ['p0'], 'no longer a solo run, so it has a winner')
  })
})

describe('practice round', () => {
  test('nothing scores and nobody drops out, then round one', () => {
    const h = harness(), game = newGame(h, { tutorial: true, hostless: true })
    assert.ok(inTutorial(game))
    call(h, game, 'p0', 'lower'); call(h, game, 'p1', 'higher'); call(h, game, 'p2', 'higher')
    assert.equal(score(game, 'p1'), 0)
    assert.equal(game.round.run.alive.length, 3)
    h.fire(); // reveal → vote
    for (let i = 0; i < 2; i++) { h.fire(); h.fire() } // two more calls nobody makes
    h.api.publicGame(game)
    assert.equal(game.tutorial.step, 'done')
    h.fire('populous')
    assert.ok(!inTutorial(game))
    assert.equal(game.round.deck, game.rounds[0])
  })
})
