import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'

// Abandoned rooms close on their own: a room with no socket event naming it for ROOM_IDLE_MS is closed with reason
// 'idle', the same way Back to settings closes it with reason 'host'. The server runs with short times here.
// Port 0: the server takes a free port and prints it (a random pick can land in a range Windows reserves).
let PORT = 0
let SERVER_URL
const IDLE_MS = 800, SWEEP_MS = 100
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let server
before(async () => {
  server = spawn(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url))], {
    env: { ...process.env, PORT: '0', ROOM_IDLE_MS: String(IDLE_MS), ROOM_SWEEP_MS: String(SWEEP_MS) }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (data) => { const port = Number(String(data).match(/listening on .*:(\d+)/)?.[1]); if (port) { PORT = port; SERVER_URL = `http://localhost:${port}`; resolve() } })
    server.on('exit', (code) => reject(new Error(`server exited with ${code}`)))
  })
})
after(() => server?.kill())
const sockets = []
const connect = () => new Promise((resolve) => {
  const socket = io(SERVER_URL, { transports: ['websocket'], forceNew: true })
  socket.closed = null
  socket.on('game:closed', (info) => { socket.closed = info })
  socket.on('connect', () => resolve(socket))
  sockets.push(socket)
})
after(() => sockets.forEach((socket) => socket.close()))
const ask = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve))

const BOARD = { boards: [[{ name: 'Test', questions: [{ question: 'Clue', answer: 'Answer', value: 200 }] }]] }
async function room() {
  const tv = await connect(), created = await ask(tv, 'host:create', BOARD)
  const phone = await connect(), joined = await ask(phone, 'player:join', { code: created.code, name: 'Ana' })
  assert.ok(created.ok && joined.ok)
  return { tv, phone, playerId: joined.playerId, rejoinKey: joined.rejoinKey, ...created }
}

describe('idle rooms', { concurrency: true }, () => {
  test('a room nobody plays in is closed, and everyone in it is told it was for being idle', async () => {
    const { tv, phone, code, hostToken } = await room()
    await sleep(IDLE_MS + 4 * SWEEP_MS)
    assert.deepEqual(tv.closed, { code, reason: 'idle' })
    assert.deepEqual(phone.closed, { code, reason: 'idle' })
    const late = await connect()
    const rejoin = await ask(late, 'player:join', { code, name: 'Bo' })
    assert.equal(rejoin.ok, false); assert.equal(rejoin.closed, true); assert.equal(rejoin.reason, 'idle')
    assert.match(rejoin.error, /without play/)
    const host = await ask(late, 'host:join', { code, hostToken })
    assert.equal(host.ok, false); assert.equal(host.reason, 'idle')
  })

  test('any event naming the room keeps it open, from a phone or a host screen', async () => {
    const { tv, phone, code, playerId, hostToken } = await room()
    const end = Date.now() + IDLE_MS * 2
    for (let i = 0; Date.now() < end; i++) {
      if (i % 2) phone.emit('player:skip', { code, playerId }); else await ask(tv, 'host:join', { code, display: true, hostToken })
      await sleep(IDLE_MS / 4)
    }
    assert.equal(tv.closed, null)
    assert.equal((await ask(tv, 'host:join', { code, display: true, hostToken })).ok, true)
  })

  test('Back to settings still closes the room with reason "host"', async () => {
    const { tv, phone, code } = await room()
    assert.equal((await ask(tv, 'host:close', { code })).ok, true)
    await sleep(100)
    assert.deepEqual(phone.closed, { code, reason: 'host' })
    const again = await ask(await connect(), 'player:join', { code, name: 'Bo' })
    assert.equal(again.reason, 'host'); assert.match(again.error, /host closed/)
  })
})

describe('codes, player IDs and /lan', { concurrency: true }, () => {
  test('room codes are six characters with no 0, O, 1 or I', async () => {
    const tv = await connect()
    for (let i = 0; i < 40; i++) {
      const { code } = await ask(tv, 'host:create', BOARD)
      assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/)
      await ask(tv, 'host:close', { code })
    }
  })
  test('player IDs are random UUIDs, and a phone rejoins with its own ID and rejoin key', async () => {
    const { code, playerId, rejoinKey } = await room()
    assert.match(playerId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    assert.match(rejoinKey, /^[\w-]{24}$/)
    const again = await ask(await connect(), 'player:join', { code, returningPlayerId: playerId, rejoinKey })
    assert.equal(again.ok, true); assert.equal(again.rejoined, true); assert.equal(again.playerId, playerId)
  })
  test('someone else’s player ID isn’t enough to take their seat', async () => {
    const { code, phone, playerId, rejoinKey } = await room()
    const intruder = await connect()
    for (const attempt of [{}, { rejoinKey: 'guess' }, { rejoinKey: rejoinKey.slice(0, -1) }, { rejoinKey: { length: 24 } }]) {
      const reply = await ask(intruder, 'player:join', { code, returningPlayerId: playerId, ...attempt })
      assert.equal(reply.ok, false); assert.equal(reply.error, 'Enter a name')
    }
    // With a name, the same phone joins as a new player of its own, and Ana keeps her seat on her own phone.
    const joined = await ask(intruder, 'player:join', { code, name: 'Eve', returningPlayerId: playerId })
    assert.ok(joined.ok && !joined.rejoined); assert.notEqual(joined.playerId, playerId); assert.notEqual(joined.rejoinKey, rejoinKey)
    const ana = joined.game.players.find((player) => player.id === playerId)
    assert.ok(ana.connected)
    assert.ok(!JSON.stringify(joined.game).includes(rejoinKey), 'keys are never in the game state')
    phone.close()
  })
  test('a name already in the room is turned down, whatever its capitals', async () => {
    const { code } = await room()
    const bob = await connect()
    for (const name of ['Ana', 'ana', ' ANA ']) {
      const reply = await ask(bob, 'player:join', { code, name })
      assert.equal(reply.ok, false); assert.match(reply.error, /already called/)
    }
    assert.ok((await ask(bob, 'player:join', { code, name: 'Anna' })).ok)
  })
  test('a null, number or string sent as any event\'s data leaves the server up', { timeout: 20000 }, async () => {
    const { code } = await room()
    const events = ['host:create', 'host:close', 'host:pair', 'host:join', 'player:join', 'host:action', 'player:buzz', 'player:dailyWager', 'player:finalSubmit',
      'player:select', 'player:holdClock', 'player:answer', 'player:fastMoney', 'player:skip', 'tutorial:skip', 'fib:write', 'minds:answer', 'anime:buzz']
    const junk = await connect()
    for (const event of events) for (const data of [null, 7, 'x']) junk.emit(event, data, () => {})
    await sleep(300)
    const late = await connect()
    assert.ok((await ask(late, 'player:join', { code, name: 'Still here' })).ok, 'the server still answers')
  })
  test('/lan answers on a home server', async () => {
    const reply = await (await fetch(`${SERVER_URL}/lan`)).json()
    assert.ok(Array.isArray(reply.addresses))
  })
})

test('/lan is off on the hosted server (RENDER set)', async () => {
  let port
  const hosted = spawn(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url))], { env: { ...process.env, PORT: '0', RENDER: 'true' }, stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    await new Promise((resolve, reject) => {
      hosted.stdout.on('data', (data) => { port = Number(String(data).match(/listening on .*:(\d+)/)?.[1]); if (port) resolve() })
      hosted.on('exit', (code) => reject(new Error(`server exited with ${code}`)))
    })
    const response = await fetch(`http://localhost:${port}/lan`)
    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), { addresses: [] })
  } finally { hosted.kill() }
})
