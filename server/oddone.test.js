import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { encodeRoom } from './snapshot.js'
import {
  createOddOneGames, pairsFromPack, dealPair, turnOrder, roundQueue, clueProblem, givesAway, tallyVotes, outcomeOf, pointsFor,
  ODD_TIMES, ODD_TUTORIAL_STEPS, PRACTICE_PAIR, POINTS, SKIP,
} from './oddone.js'
import { registerTutorial } from './tutorial.js'

const PACK = JSON.parse(readFileSync(new URL('../src/oddone/pairs.json', import.meta.url), 'utf8'))
const SMALL = pairsFromPack({ categories: [{ name: 'Drinks', pairs: [['Coffee', 'Tea']] }, { name: 'Food', pairs: [['Ice cream', 'Frozen yogurt']] }] })

// A random() that plays back the given numbers (then 0.5s), so deals and seatings are predictable.
const seq = (...values) => { let i = 0; return () => (i < values.length ? values[i++] : 0.5) }

// Odd One Out without sockets or real timers: scheduled clocks run when a test calls fire().
function harness({ pairs = SMALL, random } = {}) {
  const games = new Map(), timers = {}
  const api = createOddOneGames({
    io: { sockets: { sockets: new Map() } }, games, emitGame: () => {}, cancelLeave: () => {}, pairs, random,
    // Every clock must have a TIMERS entry, and the game must be storable, or a restart (server/snapshot.js) would lose it.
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
    fire: (name = 'oddone') => { const timer = timers[name]; assert.ok(timer, `no ${name} clock running`); delete timers[name]; timer.fn() },
  }
}
function newGame(h, { players = 4, start = true, ...config } = {}) {
  const game = h.api.makeGame('ABCDEF', { rounds: 2, hostless: true, ...config })
  h.games.set(game.code, game)
  for (let i = 0; i < players; i++) game.players.set(`p${i}`, { id: `p${i}`, name: `Player ${i}`, score: 0, socketId: `s${i}` })
  if (start) h.api.hostAction(game, 'start', {})
  return game
}
const send = (h, game, id, event, payload) => h.socketFor(game, id)(event, payload)
const host = (h, game, action, payload = {}) => h.api.hostAction(game, action, payload)
const pub = (h, game) => h.api.publicGame(game)
// The practice's step, as the screens get it (publicGame reads it off the game).
const stepOf = (h, game) => { h.api.publicGame(game); return game.tutorial?.step }
const wordOf = (game, id) => (id === game.hand.impostorId ? game.hand.words.odd : game.hand.words.civilian)
const civilians = (game) => [...game.players.keys()].filter((id) => id !== game.hand.impostorId)
// Everyone taps Got it, and the clues start.
const allReady = (h, game) => { for (const id of game.players.keys()) send(h, game, id, 'oddone:ready') }
// Gives a clue for whoever's up, from a list of words that are nothing like each other or the test pairs.
const CLUES = ['apple', 'river', 'mountain', 'guitar', 'pencil', 'dragon', 'window', 'silver', 'orange', 'planet', 'garden', 'rocket', 'violet', 'bridge', 'castle', 'jungle', 'marble', 'pepper', 'saddle', 'thunder']
const clueUp = (h, game) => send(h, game, game.hand.queue[0], 'oddone:clue', { text: CLUES[game.hand.clues.length] })
const playClues = (h, game) => { while (game.hand.phase === 'clue') assert.equal(clueUp(h, game).ok, true) }
const voteAll = (h, game, target) => { for (const id of game.players.keys()) send(h, game, id, 'oddone:vote', { target: id === target ? SKIP : target }) }

describe('the word pack', () => {
  test('every pair is two different words, and no word is in two pairs', () => {
    const pairs = pairsFromPack(PACK), raw = PACK.categories.reduce((n, c) => n + c.pairs.length, 0)
    assert.equal(pairs.length, raw, 'a pair was dropped as broken')
    assert.ok(pairs.length >= 150)
    const words = pairs.flatMap((pair) => pair.words.map((w) => w.toLowerCase()))
    assert.equal(new Set(words).size, words.length)
  })
  test('deals from the chosen categories, unplayed pairs first, then starts over', () => {
    const pick = dealPair(SMALL, { categories: ['Food'], random: seq(0, 0.9) })
    assert.deepEqual([pick.category, pick.civilian, pick.odd, pick.reset], ['Food', 'Ice cream', 'Frozen yogurt', false])
    const other = dealPair(SMALL, { used: [SMALL[0].id], random: seq(0, 0.1) })
    assert.equal(other.id, SMALL[1].id)
    assert.equal(other.odd, 'Ice cream', 'either word can be the impostor’s')
    assert.equal(dealPair(SMALL, { used: SMALL.map((p) => p.id) }).reset, true)
    assert.equal(dealPair(SMALL, { categories: ['Nope'] }).id !== undefined, true, 'an unknown category deals from everything')
  })
})

describe('turns and clues', () => {
  test('the impostor never gives the first clue', () => {
    for (let i = 0; i < 50; i++) assert.notEqual(turnOrder(['a', 'b', 'c', 'd'], 'a')[0], 'a')
  })
  test('each round starts one seat further on', () => {
    assert.deepEqual(roundQueue(['a', 'b', 'c'], 1), ['a', 'b', 'c'])
    assert.deepEqual(roundQueue(['a', 'b', 'c'], 2), ['b', 'c', 'a'])
  })
  test('a clue can’t be the word, a giveaway part of it, a repeat, or more than one word', () => {
    assert.match(clueProblem('Coffees', { word: 'Coffee' }), /gives your word away/)
    assert.match(clueProblem('Spagetti', { word: 'Spaghetti' }), /gives your word away/, 'nor a typo of it')
    assert.match(clueProblem('Cream', { word: 'Ice cream' }), /gives your word away/)
    assert.match(clueProblem('Snowman', { word: 'Snow' }), /gives your word away/)
    assert.equal(givesAway('Category', 'Cat'), false, 'a short word inside a longer one is fine')
    assert.match(clueProblem('Beans', { word: 'Coffee', clues: [{ text: 'bean' }] }), /already/)
    assert.match(clueProblem('dark roast', { word: 'Coffee' }), /One word/)
    assert.equal(clueProblem('Morning', { word: 'Coffee', clues: [{ text: null }, { text: 'Mug' }] }), null)
  })
})

describe('meetings', () => {
  test('more than half of the players present votes someone out; Skip never does', () => {
    assert.equal(tallyVotes({ a: 'b', c: 'b', d: 'b' }, ['a', 'b', 'c', 'd']).ejectedId, 'b')
    assert.equal(tallyVotes({ a: 'b', c: 'b', d: 'a' }, ['a', 'b', 'c', 'd']).ejectedId, null, '2 of 4 isn’t a majority')
    assert.equal(tallyVotes({ a: SKIP, b: SKIP, c: SKIP }, ['a', 'b', 'c']).ejectedId, null)
    assert.equal(tallyVotes({ a: 'c', b: 'c', z: 'c' }, ['a', 'b', 'c', 'd']).ejectedId, null, 'votes from players who aren’t here don’t count')
  })
  test('the outcome', () => {
    assert.deepEqual(outcomeOf({ ejectedId: 'x', impostorId: 'x' }), { winner: 'civilians', reason: 'caught' })
    assert.deepEqual(outcomeOf({ ejectedId: 'y', impostorId: 'x' }), { winner: 'impostor', reason: 'wrong' })
    assert.equal(outcomeOf({ ejectedId: null, impostorId: 'x', final: false }), null)
    assert.deepEqual(outcomeOf({ ejectedId: null, impostorId: 'x', final: true }), { winner: 'impostor', reason: 'escaped' })
    assert.deepEqual(pointsFor({ winner: 'civilians' }, 'x', ['x', 'y', 'z']), { y: POINTS.civilian, z: POINTS.civilian })
    assert.deepEqual(pointsFor({ winner: 'impostor' }, 'x', ['x', 'y']), { x: POINTS.impostor })
  })
})

describe('a game', () => {
  test('the words go only to each player’s own phone, never into the public game', () => {
    const h = harness(), game = newGame(h)
    const json = JSON.stringify(pub(h, game))
    assert.ok(!json.includes(game.hand.words.civilian) && !json.includes(game.hand.words.odd))
    assert.ok(!json.includes(`"impostorId"`))
    const imp = game.hand.impostorId, civ = civilians(game)[0]
    assert.deepEqual([send(h, game, imp, 'oddone:me').word, send(h, game, imp, 'oddone:me').impostor], [game.hand.words.odd, true])
    assert.deepEqual([send(h, game, civ, 'oddone:me').word, send(h, game, civ, 'oddone:me').impostor], [game.hand.words.civilian, false])
    assert.equal(send(h, game, civ, 'oddone:secret').ok, false, 'a phone can’t read the host’s view')
  })
  test('the impostor isn’t told when setup says not to', () => {
    const h = harness(), game = newGame(h, { tellImpostor: false })
    assert.equal(send(h, game, game.hand.impostorId, 'oddone:me').impostor, null)
  })
  test('needs three players to start, and nobody new joins once the words are dealt', () => {
    const h = harness(), small = newGame(h, { players: 2 })
    assert.equal(small.status, 'lobby')
    const game = newGame(harness(), { players: 3 })
    assert.equal(game.status, 'playing')
    const api = harness().api
    assert.equal(api.maxPlayers(game), 3)
    assert.match(api.fullMessage(game), /already been dealt/)
  })
  test('clues go round in turn for the set rounds, then the final meeting; catching the impostor wins it for the civilians', () => {
    const h = harness({ pairs: SMALL.slice(0, 1) }), game = newGame(h, { rounds: 2 })
    assert.equal(game.hand.phase, 'word')
    allReady(h, game)
    assert.equal(game.hand.phase, 'clue')
    const [first, second] = game.hand.queue
    assert.equal(send(h, game, second, 'oddone:clue', { text: 'Hello' }).ok, false, 'not their turn')
    assert.match(send(h, game, first, 'oddone:clue', { text: wordOf(game, first) }).error, /gives your word away/)
    assert.equal(send(h, game, first, 'oddone:clue', { text: 'Hello' }).ok, true)
    assert.equal(game.hand.queue[0], second)
    assert.match(send(h, game, second, 'oddone:clue', { text: 'hellos' }).error, /already/)
    playClues(h, game)
    assert.equal(game.hand.clues.length, 8, 'four players, two rounds')
    assert.equal(game.hand.clues.filter((c) => c.round === 2)[0].playerId, game.hand.order[1], 'round two starts a seat on')
    assert.equal(game.hand.phase, 'meeting')
    assert.equal(pub(h, game).hand.meeting.final, true)
    const imp = game.hand.impostorId
    voteAll(h, game, imp)
    assert.equal(game.hand.phase, 'verdict')
    assert.deepEqual(game.hand.result, { winner: 'civilians', reason: 'caught', ejectedId: imp })
    for (const id of civilians(game)) assert.equal(game.players.get(id).score, POINTS.civilian)
    assert.equal(game.players.get(imp).score, 0)
    assert.equal(pub(h, game).hand.reveal.impostorId, imp, 'once it’s decided, everyone sees who it was')
    h.fire()
    assert.equal(game.status, 'complete')
    assert.equal(game.history.length, 1)
  })
  test('voting out a civilian wins it for the impostor', () => {
    const h = harness(), game = newGame(h, { rounds: 2 })
    allReady(h, game); playClues(h, game)
    voteAll(h, game, civilians(game)[0])
    assert.deepEqual(game.hand.result, { winner: 'impostor', reason: 'wrong', ejectedId: civilians(game)[0] })
    assert.equal(game.players.get(game.hand.impostorId).score, POINTS.impostor)
  })
  test('no majority at the final meeting: the impostor gets away', () => {
    const h = harness(), game = newGame(h, { rounds: 2 })
    allReady(h, game); playClues(h, game)
    h.fire()
    assert.equal(game.hand.result.reason, 'escaped')
  })
  test('players call a meeting mid-round; with no majority the clues pick up where they stopped', () => {
    const h = harness(), game = newGame(h, { rounds: 3 })
    allReady(h, game)
    const [first] = game.hand.queue
    assert.match(send(h, game, 'p0', 'oddone:call').error, /another clue/, 'not before anyone has given a clue')
    clueUp(h, game)
    const up = game.hand.queue[0]
    send(h, game, 'p0', 'oddone:call'); send(h, game, 'p1', 'oddone:call')
    assert.equal(game.hand.phase, 'clue', '2 of 4 isn’t enough')
    send(h, game, 'p1', 'oddone:call')
    assert.deepEqual(pub(h, game).hand.calls, ['p0'], 'a second tap takes the call back')
    send(h, game, 'p1', 'oddone:call'); send(h, game, 'p2', 'oddone:call')
    assert.equal(game.hand.phase, 'meeting')
    assert.equal(game.hand.meeting.final, false)
    for (const id of game.players.keys()) send(h, game, id, 'oddone:vote', { target: SKIP })
    assert.equal(game.hand.phase, 'verdict')
    assert.equal(game.hand.result, null)
    assert.equal(pub(h, game).hand.reveal, null, 'still secret')
    h.fire()
    assert.deepEqual([game.hand.phase, game.hand.queue[0]], ['clue', up])
    assert.ok(first !== up)
    assert.equal(pub(h, game).hand.canCall, false, 'not again until another clue')
    clueUp(h, game)
    assert.equal(pub(h, game).hand.canCall, true)
  })
  test('a turn that runs out is a pass; votes are final and not for yourself', () => {
    const h = harness(), game = newGame(h, { rounds: 2 })
    allReady(h, game)
    const up = game.hand.queue[0]
    h.fire()
    assert.deepEqual(game.hand.clues[0], { playerId: up, round: 1, text: null })
    host(h, game, 'meeting')
    assert.equal(game.hand.phase, 'meeting')
    assert.match(send(h, game, 'p0', 'oddone:vote', { target: 'p0' }).error, /yourself/)
    send(h, game, 'p0', 'oddone:vote', { target: 'p1' })
    assert.match(send(h, game, 'p0', 'oddone:vote', { target: 'p2' }).error, /already/)
  })
  test('the host’s Next is tied to the step it was tapped on', () => {
    const h = harness(), game = newGame(h)
    allReady(h, game)
    const at = h.api.nextStep(game), up = game.hand.queue[0]
    host(h, game, 'next', { at })
    host(h, game, 'next', { at })
    assert.equal(game.hand.clues.length, 1, 'a double tap passes one turn, not two')
    assert.equal(game.hand.clues[0].playerId, up)
  })
  test('kicking the impostor ends the game with no points; kicking whoever’s up moves the turn on', () => {
    const h = harness(), game = newGame(h, { players: 5 })
    allReady(h, game)
    const up = game.hand.queue[0], next = game.hand.queue[1]
    host(h, game, 'kickPlayer', { playerId: up })
    assert.equal(game.hand.queue[0], next)
    host(h, game, 'kickPlayer', { playerId: game.hand.impostorId })
    assert.equal(game.status, 'complete')
    assert.equal(game.hand.result.reason, 'left')
    assert.ok([...game.players.values()].every((p) => p.score === 0))
  })
  test('Play again goes back to the lobby with the scores kept, and deals a pair the room hasn’t played', () => {
    const h = harness(), game = newGame(h, { rounds: 2 })
    const firstPair = game.hand.pairId
    allReady(h, game); playClues(h, game); voteAll(h, game, game.hand.impostorId); h.fire()
    const scores = [...game.players.values()].map((p) => p.score)
    host(h, game, 'replay')
    assert.equal(game.status, 'lobby')
    assert.deepEqual([...game.players.values()].map((p) => p.score), scores)
    host(h, game, 'start')
    assert.notEqual(game.hand.pairId, firstPair)
    assert.equal(game.hand.n, 2)
  })
  test('a player who drops out on their turn is passed; the vote doesn’t wait for them', () => {
    const h = harness(), game = newGame(h, { rounds: 2 })
    allReady(h, game)
    const up = game.hand.queue[0]
    game.players.get(up).socketId = null
    h.api.playerLeft(game, up)
    assert.equal(game.hand.clues[0].text, null)
    host(h, game, 'meeting')
    for (const id of game.players.keys()) if (id !== up) send(h, game, id, 'oddone:vote', { target: SKIP })
    assert.equal(game.hand.phase, 'verdict')
  })
})

describe('the practice round', () => {
  test('plays a short game on the practice pair, scores nothing, then deals the real game', () => {
    const h = harness(), game = newGame(h, { hostless: true, tutorial: true })
    assert.deepEqual([game.hand.words.civilian, game.hand.words.odd], PRACTICE_PAIR)
    assert.equal(stepOf(h, game), 'word')
    allReady(h, game)
    assert.equal(stepOf(h, game), 'clue')
    playClues(h, game)
    assert.equal(game.hand.clues.length, 4, 'one round')
    assert.equal(stepOf(h, game), 'meeting')
    voteAll(h, game, game.hand.impostorId)
    assert.equal(stepOf(h, game), 'verdict')
    assert.ok([...game.players.values()].every((p) => p.score === 0))
    h.fire()
    assert.equal(stepOf(h, game), 'done')
    h.fire()
    assert.equal(game.tutorial, null)
    assert.equal(game.hand.n, 1)
    assert.equal(game.hand.phase, 'word')
    assert.ok(game.hand.pairId, 'dealt from the pack')
  })
  test('the host can skip it', () => {
    const h = harness(), game = newGame(h, { tutorial: true, hostless: false })
    host(h, game, 'skip')
    assert.equal(game.tutorial, null)
    assert.equal(game.hand.n, 1)
  })
  test('the steps', () => assert.deepEqual(ODD_TUTORIAL_STEPS, ['word', 'clue', 'meeting', 'verdict', 'done']))
  test('clocks', () => assert.ok(ODD_TIMES.wordMs > 0 && ODD_TIMES.verdictMs > 0))
})
