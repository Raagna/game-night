import { describe, test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { decodeRoom, directoryStore, encodeClosed, encodeRoom, shiftClocks, storeFromEnv, upstashStore } from './snapshot.js'

// Room snapshots: a game survives the server restarting (server/snapshot.js).

describe('encoding a room', () => {
  test('keeps Maps, Sets and shared objects as they were, and takes the planned timers along', () => {
    const round = { phase: 'answer', deadline: 1000 }
    const game = { code: 'ABCDEF', players: new Map([['p1', { id: 'p1', name: 'Ana', score: 400 }]]), taken: new Set(['x']), round, rounds: [round] }
    const data = decodeRoom(encodeRoom(game, { pindrop: { at: 1000, kind: 'phase' } }, 500))
    assert.equal(data.savedAt, 500)
    assert.deepEqual(data.timers, { pindrop: { at: 1000, kind: 'phase' } })
    assert.ok(data.game.players instanceof Map && data.game.taken instanceof Set)
    assert.equal(data.game.players.get('p1').score, 400)
    assert.equal(data.game.round, data.game.rounds[0], 'the current round is still the one in the list')
  })
  test('keeps who was holding Jeopardy’s clock, not the live hold timers', () => {
    const timer = setTimeout(() => {}, 10000)
    const game = { code: 'ABCDEF', holds: new Map([['p1', timer]]) }
    const data = decodeRoom(encodeRoom(game))
    clearTimeout(timer)
    assert.deepEqual([...data.game.holds.keys()], ['p1'])
    assert.equal(game.holds.get('p1'), timer, 'the live game keeps its timer')
  })
  test('a closed room is stored as just its reason', () => {
    assert.deepEqual(decodeRoom(encodeClosed('idle', 7)), { version: 1, savedAt: 7, closed: 'idle' })
  })
  test('shiftClocks moves every deadline on, however deep, and nothing else', () => {
    const shared = { deadline: 100 }
    const game = { clueDeadline: 100, answerDeadline: null, score: 100, lastEvent: { at: 100 }, round: { deadline: 100, reviewEndsBy: 100, proposal: { deadline: 100 } }, a: shared, b: shared, players: new Map([['p', { deadline: 100 }]]) }
    shiftClocks(game, 50)
    assert.deepEqual([game.clueDeadline, game.round.deadline, game.round.reviewEndsBy, game.round.proposal.deadline, game.players.get('p').deadline], [150, 150, 150, 150, 150])
    assert.equal(shared.deadline, 150, 'an object reached twice moves once')
    assert.deepEqual([game.answerDeadline, game.score, game.lastEvent.at], [null, 100, 100])
  })
})

describe('stores', () => {
  test('a folder store saves, loads and removes rooms, and refuses odd codes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gn-snap-')), store = directoryStore(dir)
    after(() => rm(dir, { recursive: true, force: true }))
    await store.save('ABCDEF', Buffer.from('room'))
    assert.equal(String(await store.load('ABCDEF')), 'room')
    assert.equal(await store.load('ZZZZZZ'), null)
    await store.save('../etc', Buffer.from('nope'))
    assert.deepEqual(await readdir(dir), ['ABCDEF.room'])
    await store.remove('ABCDEF')
    assert.equal(await store.load('ABCDEF'), null)
  })
  test('the Upstash store sends SET with an expiry, GET and DEL to the REST API', async () => {
    const sent = [], saved = new Map()
    const fakeFetch = async (url, { headers, body }) => {
      const args = JSON.parse(body); sent.push({ url, auth: headers.Authorization, args })
      const result = args[0] === 'SET' ? (saved.set(args[1], args[2]), 'OK') : args[0] === 'GET' ? saved.get(args[1]) ?? null : Number(saved.delete(args[1]))
      return { ok: true, status: 200, json: async () => ({ result }) }
    }
    const store = upstashStore('https://example.upstash.io/', 'secret', fakeFetch)
    await store.save('ABCDEF', Buffer.from([1, 2, 255]))
    assert.deepEqual([...await store.load('ABCDEF')], [1, 2, 255])
    await store.remove('ABCDEF')
    assert.equal(await store.load('ABCDEF'), null)
    assert.deepEqual(sent[0], { url: 'https://example.upstash.io', auth: 'Bearer secret', args: ['SET', 'game-night:room:ABCDEF', 'AQL/', 'EX', '43200'] })
    assert.deepEqual(sent.map(({ args }) => args[0]), ['SET', 'GET', 'DEL', 'GET'])
  })
  test('an Upstash error comes back as an error', async () => {
    const store = upstashStore('https://example.upstash.io', 'bad', async () => ({ ok: false, status: 401, json: async () => ({ error: 'WRONGPASS' }) }))
    await assert.rejects(store.load('ABCDEF'), /401: WRONGPASS/)
  })
  test('the store is picked from the environment, and snapshots are off without one', () => {
    assert.equal(storeFromEnv({}), null)
    assert.match(storeFromEnv({ SNAPSHOT_DIR: 'x' }).name, /folder/)
    assert.equal(storeFromEnv({ SNAPSHOT_DIR: 'x', UPSTASH_REDIS_REST_URL: 'https://u', UPSTASH_REDIS_REST_TOKEN: 't' }).name, 'Upstash Redis')
  })
})

// End to end: a real server saving to a folder is stopped and started again.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const sockets = []
after(() => sockets.forEach((socket) => socket.close()))
async function startServer(dir) {
  const server = spawn(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url))], {
    env: { ...process.env, PORT: '0', SNAPSHOT_DIR: dir, SNAPSHOT_EVERY_MS: '100' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  server.log = ''
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (data) => { server.log += data; const port = String(data).match(/listening on .*:(\d+)/)?.[1]; if (port) { server.url = `http://localhost:${port}`; resolve() } })
    server.on('exit', (code) => reject(new Error(`server exited with ${code}`)))
  })
  return server
}
const stopServer = (server) => new Promise((resolve) => { server.removeAllListeners('exit'); server.on('exit', resolve); server.kill() })
const connect = (url) => new Promise((resolve) => {
  const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false })
  socket.state = null
  socket.on('game:update', (game) => { socket.state = game })
  socket.on('connect', () => resolve(socket))
  sockets.push(socket)
})
const ask = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve))
async function until(socket, check, ms = 5000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (socket.state && check(socket.state)) return socket.state; await sleep(20) }
  throw new Error('timed out waiting for the game')
}
const BOARD = { hostless: true, boards: [[{ name: 'Test', questions: [{ question: 'Clue', answer: 'Answer', value: 200 }, { question: 'Two', answer: 'Second', value: 400 }] }]] }

describe('a server restart', () => {
  // Two server starts and a 10-second read clock: on a busy machine this takes well over 30 s.
  test('brings back a game mid-clue, with its clock and its players, and remembers closed rooms', { timeout: 90000 }, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gn-snap-'))
    after(() => rm(dir, { recursive: true, force: true }))
    let server = await startServer(dir)
    // Whichever server is running when the test ends, even by timing out, is stopped, or `node --test` never exits.
    after(() => server.kill())

    // A hostless Jeopardy game: Ana picks a clue, and its 10-second read clock is running when the server goes down.
    const tv = await connect(server.url), created = await ask(tv, 'host:create', BOARD)
    const phone = await connect(server.url), joined = await ask(phone, 'player:join', { code: created.code, name: 'Ana' })
    tv.emit('host:action', { code: created.code, action: 'start' })
    const started = await until(phone, (game) => game.status === 'playing' && game.turnPlayerId === joined.playerId)
    // Not the Daily Double (every board has one), which waits for a wager instead of running the read clock.
    const questionIndex = started.board[0].questions.findIndex((question) => !question.dailyDouble)
    phone.emit('player:select', { code: created.code, playerId: joined.playerId, categoryIndex: 0, questionIndex })
    const before = await until(phone, (game) => game.activeQuestion && game.preBuzzDeadline)
    const leftBefore = before.preBuzzDeadline - before.serverNow
    // Another room the host closed.
    const tv2 = await connect(server.url), closed = await ask(tv2, 'host:create', BOARD)
    assert.ok((await ask(tv2, 'host:close', { code: closed.code })).ok)
    await sleep(400) // a few snapshot ticks
    await stopServer(server)
    await sleep(1000) // the server is down for a second

    server = await startServer(dir)
    const phoneAgain = await connect(server.url)
    const rejoined = await ask(phoneAgain, 'player:join', { code: created.code, returningPlayerId: joined.playerId, rejoinKey: joined.rejoinKey })
    assert.ok(rejoined.ok && rejoined.rejoined, 'the phone gets its seat back')
    assert.equal(rejoined.game.status, 'playing')
    assert.equal(rejoined.game.activeQuestion.question.question, before.activeQuestion.question.question)
    assert.equal(rejoined.game.players[0].name, 'Ana')
    const leftAfter = rejoined.game.preBuzzDeadline - rejoined.game.serverNow
    assert.ok(leftAfter <= leftBefore && leftAfter > leftBefore - 1500, `the read clock keeps its time (${leftBefore} ms before, ${leftAfter} ms after)`)
    assert.match(server.log, new RegExp(`Restored room ${created.code}`))

    // The TV comes back with its host key, and the clue's clock still runs out on its own: the buzzers open.
    const tvAgain = await connect(server.url)
    assert.ok((await ask(tvAgain, 'host:join', { code: created.code, display: true, hostToken: created.hostToken })).ok)
    assert.equal((await ask(tvAgain, 'host:join', { code: created.code, hostToken: 'wrong' })).denied, true, 'still only with the key')
    await until(phoneAgain, (game) => game.buzzerOpen, 12000)

    // The closed room still says it was closed; a code that never existed is still not found.
    const late = await connect(server.url)
    assert.deepEqual(await ask(late, 'player:join', { code: closed.code, name: 'Bo' }).then(({ ok, closed, reason }) => ({ ok, closed, reason })), { ok: false, closed: true, reason: 'host' })
    assert.equal((await ask(late, 'player:join', { code: 'QQQQQQ', name: 'Bo' })).error, 'Game not found')
  })
})
