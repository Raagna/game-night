import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeRoom, decodeRoom } from './snapshot.js'
import { createTongueGames } from './tongue.js'
import { createBudgetGames } from './budget.js'
import { SPIN_MS } from './teamSpin.js'

// Both team games, without sockets or real timers; the clock only moves when a test moves it, and random() runs
// through a fixed sequence so every spin is repeatable.
function harness(kind, seed = 1) {
  const games = new Map(), timers = {}, clock = { now: 1_000_000 }
  let state = seed
  const random = () => { state = (state * 16807) % 2147483647; return (state - 1) / 2147483646 }
  const make = kind === 'tongue' ? createTongueGames : createBudgetGames
  const sockets = new Map()
  const api = make({
    io: { sockets: { sockets } }, games, emitGame: () => {}, cancelLeave: () => {},
    schedule: (game, name, ms, fn, k = name) => { timers[name] = { ms, fn, kind: k } },
    clearGameTimers: () => { for (const name in timers) delete timers[name] },
    now: () => clock.now, random,
  })
  const handlersFor = (socket) => { const handlers = new Map(); api.register({ ...socket, on: (event, fn) => handlers.set(event, fn) }); return handlers }
  return {
    api, games, timers, clock,
    host: (game, action, payload = {}) => api.hostAction(game, action, payload),
    tick: (ms) => { clock.now += ms },
    event: (game, playerId, event, payload = {}) => handlersFor({ id: game.players.get(playerId).socketId, data: {} }).get(event)({ code: game.code, playerId, ...payload }, () => {}),
  }
}
const WORDS = ['Banana', 'Mango', 'Kiwi', 'Lemon', 'Cherry', 'Tennis', 'Golf', 'Hockey', 'Boxing', 'Rugby', 'Rain', 'Snow', 'Hail', 'Fog', 'Wind', 'Piano']
function newGame(h, kind, { players = 4, ...config } = {}) {
  const game = h.api.makeGame('ABCDEF', { words: WORDS, rounds: 3, ...config })
  h.games.set(game.code, game)
  for (let i = 0; i < players; i++) {
    const player = { id: `p${i}`, name: `Player ${i}`, score: 0, socketId: `s${i}` }
    game.players.set(player.id, player); h.api.playerJoined(game, player)
  }
  return game
}
const everyone = (game) => game.teams.flatMap((team) => team.members).sort()
const spinOut = (h, game) => { while (game.spin.pool.length) { h.host(game, 'spinNext'); h.tick(SPIN_MS) } }
const phones = (game, team) => team.members.filter((id) => !game.players.get(id).noPhone)

test('each spin lands on one name, which drops into the next team in turn, until everyone has a team', () => {
  const h = harness('tongue'), game = newGame(h, 'tongue', { players: 5 })
  h.host(game, 'spinStart')
  // Five players: two teams of two, and the odd one makes a three.
  assert.equal(game.teams.length, 2)
  assert.ok(game.teams.every((team) => team.members.length === 0), 'the spinner starts with empty teams')
  assert.equal(game.spin.wheel.length, 5)
  const order = []
  for (let i = 0; i < 5; i++) {
    const before = [...game.spin.pool]
    h.host(game, 'spinNext')
    const { playerId, teamId } = game.spin.last
    assert.ok(before.includes(playerId), 'it lands on a name that was on the wheel')
    assert.deepEqual(game.spin.wheel, before, 'the wheel shows the names it spun from')
    assert.ok(!game.spin.pool.includes(playerId))
    order.push(teamId)
    h.tick(SPIN_MS)
  }
  assert.deepEqual(order, ['t1', 't2', 't1', 't2', 't1'])
  assert.deepEqual(everyone(game), ['p0', 'p1', 'p2', 'p3', 'p4'])
  assert.deepEqual(game.teams.map((t) => t.members.length), [3, 2])
  assert.equal(h.api.publicGame(game).spin.done, true)
})

test('the next spin waits for the wheel to stop', () => {
  const h = harness('budget'), game = newGame(h, 'budget')
  h.host(game, 'spinStart')
  h.host(game, 'spinNext')
  h.host(game, 'spinNext')
  assert.equal(game.spin.pool.length, 3, 'a second tap while the wheel turns does nothing')
  h.tick(SPIN_MS)
  h.host(game, 'spinNext')
  assert.equal(game.spin.pool.length, 2)
})

test('Spin all deals everyone at once', () => {
  const h = harness('budget'), game = newGame(h, 'budget', { players: 7 })
  h.host(game, 'spinStart')
  h.host(game, 'spinNext')
  h.host(game, 'spinAll')
  assert.equal(game.spin.pool.length, 0)
  assert.equal(game.spin.last.all, true)
  assert.equal(game.spin.last.landed.length, 6)
  assert.deepEqual(game.teams.map((t) => t.members.length), [4, 3])
  assert.deepEqual(everyone(game), ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'])
})

test('Word Budget always spins into its two teams and keeps their names', () => {
  const h = harness('budget'), game = newGame(h, 'budget', { players: 8 })
  h.host(game, 'renameTeam', { teamId: 't1', name: 'Owls' })
  h.host(game, 'spinStart')
  assert.deepEqual(game.spin.teamIds, ['t1', 't2'])
  assert.equal(game.teams[0].name, 'Owls')
  h.host(game, 'spinAll')
  assert.deepEqual(game.teams.map((t) => t.members.length), [4, 4])
})

test('Tip of the Tongue spins into teams of two, a three when odd', () => {
  for (const [players, sizes] of [[2, [2]], [3, [3]], [4, [2, 2]], [7, [3, 2, 2]], [8, [2, 2, 2, 2]]]) {
    const h = harness('tongue'), game = newGame(h, 'tongue', { players })
    h.host(game, 'spinStart'); h.host(game, 'spinAll')
    assert.deepEqual(game.teams.map((t) => t.members.length), sizes, `${players} players`)
  }
})

test('names can be added by hand and removed, and they go on the wheel like everyone else', () => {
  const h = harness('tongue'), game = newGame(h, 'tongue', { players: 2 })
  h.host(game, 'addName', { name: '  Grandma  ' })
  h.host(game, 'addName', { name: '' })
  const added = [...game.players.values()].find((p) => p.noPhone)
  assert.equal(added.name, 'Grandma')
  assert.equal(added.socketId, null)
  assert.equal(game.players.size, 3, 'a blank name is not added')
  assert.ok(h.api.publicGame(game).players.find((p) => p.id === added.id).noPhone, 'the screens can tell who has no phone')
  h.host(game, 'spinStart')
  assert.ok(game.spin.wheel.includes(added.id))
  // Removing a name takes it off the wheel too; a player with a phone isn't removed this way (that's Remove player).
  h.host(game, 'removeName', { playerId: added.id })
  h.host(game, 'removeName', { playerId: 'p0' })
  assert.ok(!game.players.has(added.id))
  assert.ok(game.players.has('p0'))
  assert.ok(!game.spin.wheel.includes(added.id) && !game.spin.pool.includes(added.id))
})

test('every team gets someone with a phone to give the clues', () => {
  // Lots of seeds, so the wheel's picks vary; three phones and three hand-added names into two Word Budget teams, and
  // two phones and four names into Tip of the Tongue (only two teams then: one per phone).
  for (let seed = 1; seed <= 60; seed++) {
    for (const [kind, phoneCount, names] of [['budget', 2, 4], ['budget', 3, 3], ['tongue', 2, 4], ['tongue', 3, 2]]) {
      const h = harness(kind, seed), game = newGame(h, kind, { players: phoneCount })
      for (let i = 0; i < names; i++) h.host(game, 'addName', { name: `Name ${i}` })
      h.host(game, 'spinStart')
      if (seed % 2) spinOut(h, game); else h.host(game, 'spinAll')
      assert.ok(game.teams.every((team) => phones(game, team).length >= 1), `${kind}, seed ${seed}: ${JSON.stringify(game.teams.map((t) => t.members))}`)
      assert.equal(everyone(game).length, phoneCount + names)
    }
  }
})

test('swap two players after the spin, or spin again', () => {
  const h = harness('budget'), game = newGame(h, 'budget')
  h.host(game, 'spinStart'); h.host(game, 'spinAll')
  const [a] = game.teams[0].members, [b] = game.teams[1].members
  h.host(game, 'swapPlayers', { a, b })
  assert.ok(game.teams[0].members.includes(b) && game.teams[1].members.includes(a))
  // Two on the same team: nothing to swap.
  const [c, d] = game.teams[0].members
  h.host(game, 'swapPlayers', { a: c, b: d })
  assert.deepEqual(game.teams[0].members.slice(0, 2), [c, d])
  const seq = game.spin.seq
  h.host(game, 'spinStart')
  assert.ok(game.spin.seq > seq)
  assert.equal(game.spin.pool.length, 4, 'everyone goes back on the wheel')
  assert.ok(game.teams.every((t) => !t.members.length))
})

test('someone joining mid-spin goes on the wheel; closing the spinner places anyone left', () => {
  const h = harness('tongue'), game = newGame(h, 'tongue', { players: 4 })
  h.host(game, 'spinStart'); h.host(game, 'spinNext')
  const late = { id: 'late', name: 'Late', score: 0, socketId: 'sl' }
  game.players.set(late.id, late); h.api.playerJoined(game, late)
  assert.ok(game.spin.pool.includes('late'))
  h.host(game, 'spinClose')
  assert.equal(game.spin, null)
  assert.deepEqual(everyone(game), ['late', 'p0', 'p1', 'p2', 'p3'])
  // After the spinner, a new player joins the usual way (the last team, if it's short).
  assert.ok(game.teams.every((t) => t.members.length))
})

test('more players joining mid-spin get more teams of two, not one ever bigger team', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const h = harness('tongue', seed), game = newGame(h, 'tongue', { players: 2 })
    h.host(game, 'spinStart')
    assert.equal(game.teams.length, 1)
    const late = (id) => { const player = { id, name: id, score: 0, socketId: id }; game.players.set(id, player); h.api.playerJoined(game, player) }
    late('l0'); late('l1'); h.host(game, 'spinNext'); h.tick(SPIN_MS); h.host(game, 'spinNext'); h.tick(SPIN_MS)
    late('l2'); h.host(game, 'addName', { name: 'Grandma' })
    h.host(game, 'spinAll')
    assert.deepEqual(game.teams.map((team) => team.members.length), [2, 2, 2])
    assert.ok(game.teams.every((team) => phones(game, team).length >= 1), `seed ${seed}`)
    assert.equal(everyone(game).length, 6)
  }
})

test('a Switch team tap that lands just after the wheel came up doesn’t put a player on a team and the wheel', () => {
  for (const kind of ['budget', 'tongue']) {
    const h = harness(kind), game = newGame(h, kind)
    h.host(game, 'spinStart')
    h.event(game, 'p0', `${kind}:team`, { teamId: 't2' })
    h.host(game, 'movePlayer', { playerId: 'p1', teamId: 't1' })
    h.host(game, 'spinAll')
    assert.deepEqual(everyone(game), ['p0', 'p1', 'p2', 'p3'], kind)
  }
})

test('teams lock when the game starts', () => {
  for (const kind of ['tongue', 'budget']) {
    const h = harness(kind), game = newGame(h, kind, { players: 4, hostless: true })
    h.host(game, 'spinStart'); h.host(game, 'spinNext')
    h.host(game, 'start')
    assert.equal(game.status, 'playing', kind)
    assert.equal(game.spin, null, `${kind}: starting closes the spinner`)
    assert.deepEqual(everyone(game), ['p0', 'p1', 'p2', 'p3'], `${kind}: and places everyone still on the wheel`)
    const before = JSON.stringify(game.teams.map((t) => t.members))
    const [a] = game.teams[0].members, [b] = game.teams[1].members
    h.host(game, 'swapPlayers', { a, b })
    h.host(game, 'spinStart')
    h.host(game, 'addName', { name: 'Too late' })
    assert.equal(JSON.stringify(game.teams.map((t) => t.members)), before, `${kind}: no swaps or spins once it's playing`)
    assert.equal(game.players.size, 4)
  }
})

test('a spin in progress survives a restart', () => {
  const h = harness('budget'), game = newGame(h, 'budget', { players: 5 })
  h.host(game, 'addName', { name: 'Grandpa' })
  h.host(game, 'spinStart'); h.host(game, 'spinNext')
  const restored = decodeRoom(encodeRoom(game)).game
  assert.deepEqual(restored.spin, game.spin)
  assert.equal([...restored.players.values()].filter((p) => p.noPhone).length, 1)
})

test('Tip of the Tongue: a hand-added partner only guesses, and the clue-giver taps Got it in a typed game', () => {
  const h = harness('tongue'), game = newGame(h, 'tongue', { players: 1, guessing: 'typed', hostless: true })
  h.host(game, 'addName', { name: 'Grandma' })
  const grandma = [...game.players.values()].find((p) => p.noPhone).id
  assert.deepEqual(game.teams[0].members, ['p0', grandma], 'a hand-added name pairs up like anyone joining')
  h.host(game, 'start')
  assert.equal(game.status, 'playing', 'a phone and a hand-added name make a team')
  for (let round = 0; round < 3; round++) {
    assert.ok(['p0', null].includes(game.turn.clueGiverId), 'the player with the phone always gives the clues')
    if (game.status !== 'playing') break
    if (game.turn.phase === 'choose') h.event(game, 'p0', 'tongue:choose')
    assert.equal(game.turn.clueGiverId, 'p0')
    h.event(game, 'p0', 'tongue:start')
    h.event(game, 'p0', 'tongue:word', { action: 'got' })
    assert.equal(game.turn.points, 1, 'Got it counts from the clue-giver, since Grandma can’t type')
    h.host(game, 'next'); h.host(game, 'next'); h.tick(1000)
  }
})

test('Tip of the Tongue: Got it from the clue-giver stays off in a typed game when the guesser has a phone', () => {
  const h = harness('tongue'), game = newGame(h, 'tongue', { players: 2, guessing: 'typed', hostless: true })
  h.host(game, 'start')
  h.event(game, game.turn.clueGiverId, 'tongue:start')
  h.event(game, game.turn.clueGiverId, 'tongue:word', { action: 'got' })
  assert.equal(game.turn.points, 0)
})

test('Word Budget: a team of one phone and one hand-added name can play, and the phone gives the clues', () => {
  const h = harness('budget'), game = newGame(h, 'budget', { players: 2, hostless: true })
  // p0 on Team 1, p1 on Team 2; one hand-added name each.
  h.host(game, 'addName', { name: 'Ann' }); h.host(game, 'addName', { name: 'Bob' })
  assert.deepEqual(game.teams.map((t) => t.members.length), [2, 2])
  h.host(game, 'start')
  assert.equal(game.status, 'playing')
  assert.deepEqual(Object.values(game.turn.givers).sort(), ['p0', 'p1'])
})

test('a team of two hand-added names and no phone cannot play', () => {
  const h = harness('budget'), game = newGame(h, 'budget', { players: 2, hostless: true })
  for (const name of ['A', 'B', 'C', 'D']) h.host(game, 'addName', { name })
  // Put both phones on Team 1 by hand: Team 2 is all hand-added names.
  const [p0, p1] = ['p0', 'p1'], t2 = game.teams[1]
  h.host(game, 'movePlayer', { playerId: p1, teamId: 't1' })
  assert.ok(game.teams[0].members.includes(p0) && game.teams[0].members.includes(p1))
  assert.ok(t2.members.every((id) => game.players.get(id).noPhone))
  h.host(game, 'start')
  assert.equal(game.status, 'lobby')
})
