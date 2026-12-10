import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'

// Jeoparty's rules live in server/index.js with the socket server, so these tests run the real server on a spare
// port and play it from socket clients, the way phones and the host screen do. A hostless Daily Double waits the
// real 10 seconds before its buzzer opens, so the slow tests run side by side.
// Port 0: the server takes a free port and prints it (a random pick can land in a range Windows reserves).
let PORT = 0
let SERVER_URL
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let server
before(async () => {
  server = spawn(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url))], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (data) => { const port = Number(String(data).match(/listening on .*:(\d+)/)?.[1]); if (port) { PORT = port; SERVER_URL = `http://localhost:${port}`; resolve() } })
    server.on('exit', (code) => reject(new Error(`server exited with ${code}`)))
  })
})
after(() => server?.kill())

const sockets = []
const connect = () => new Promise((resolve) => {
  const socket = io(SERVER_URL, { transports: ['websocket'], forceNew: true })
  socket.state = null
  socket.on('game:update', (game) => { socket.state = game })
  socket.on('connect', () => resolve(socket))
  sockets.push(socket)
})
after(() => sockets.forEach((socket) => socket.close()))
const ask = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve))
async function until(socket, check, ms = 15000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (socket.state && check(socket.state)) return socket.state; await sleep(20) }
  throw new Error('timed out waiting for the game')
}
const scoreOf = (state, playerId) => state.players.find((player) => player.id === playerId).score

// A started game with two players, Ana and Ben (or `names`). `clues` is one category; on the first board one clue is always a
// Daily Double. Returns the host socket, each player's socket by id, and whose turn it is.
async function setup({ hostless = true, clues = [{ question: 'Capital of France?', answer: 'Paris', value: 2000 }], final = null, names = ['Ana', 'Ben'], ...config } = {}) {
  const host = await connect()
  const created = await ask(host, 'host:create', { boards: [[{ name: 'Test', questions: clues }]], hostless, final, ...config })
  const code = created.code, players = {}, keys = {}
  for (const name of names) {
    const socket = await connect(), joined = await ask(socket, 'player:join', { code, name })
    players[joined.playerId] = socket; keys[joined.playerId] = joined.rejoinKey
  }
  host.emit('host:action', { code, action: 'start' })
  const state = await until(host, (s) => s.status === 'playing' && s.turnPlayerId)
  const turn = state.turnPlayerId, other = Object.keys(players).find((id) => id !== turn)
  return { host, code, players, keys, turn, other, me: players[turn] }
}
// The Daily Double is picked (by the player whose turn it is, or by the host in a hosted game) and they lock in a wager.
async function dailyDouble(game, wager) {
  const { code, turn, me, host } = game
  const state = await until(me, (s) => s.board), index = state.board[0].questions.findIndex((q) => q.dailyDouble)
  if (state.hostless) me.emit('player:select', { code, playerId: turn, categoryIndex: 0, questionIndex: index })
  else host.emit('host:action', { code, action: 'select', payload: { categoryIndex: 0, questionIndex: index } })
  await until(me, (s) => s.activeQuestion?.dailyPlayerId === turn)
  me.emit('player:dailyWager', { code, playerId: turn, wager })
  return until(me, (s) => s.activeQuestion?.dailyReady)
}
// Hostless: wait for the Daily Double buzzer, buzz in, and send one response.
async function answerDailyDouble(game, response) {
  const { code, turn, me } = game
  await until(me, (s) => s.buzzerOpen, 14000)
  me.emit('player:buzz', { code, playerId: turn })
  await until(me, (s) => s.answeringPlayerId === turn)
  me.emit('player:answer', { code, playerId: turn, response })
}
// Everything a phone could send about a clue, 50 times over.
function spam(game, response) {
  const { code, turn, me } = game
  for (let i = 0; i < 50; i++) {
    me.emit('player:answer', { code, playerId: turn, response })
    me.emit('player:buzz', { code, playerId: turn })
    me.emit('player:dailyWager', { code, playerId: turn, wager: 2000 })
  }
}

describe('a Daily Double scores once, however often a phone submits', { concurrency: true }, () => {
  test('50 submits after a wrong answer lose the wager once', async () => {
    const game = await setup()
    await dailyDouble(game, 1000)
    await answerDailyDouble(game, 'London')
    spam(game, 'London')
    await sleep(800)
    assert.equal(scoreOf(game.me.state, game.turn), -1000)
    assert.equal(game.me.state.answeringPlayerId, null, 'nobody is answering while the answer is shown')
    // And once the clue is closed, more submits still change nothing.
    await until(game.me, (s) => !s.activeQuestion, 8000)
    spam(game, 'Paris')
    await sleep(500)
    assert.equal(scoreOf(game.me.state, game.turn), -1000)
  })
  test('50 submits after a right answer win the wager once', async () => {
    const game = await setup()
    await dailyDouble(game, 1000)
    await answerDailyDouble(game, 'Paris')
    spam(game, 'Paris')
    await sleep(800)
    assert.equal(scoreOf(game.me.state, game.turn), 1000)
    assert.equal(game.me.state.lastEvent.type, 'correct')
    assert.equal(game.me.state.lastEvent.playerId, game.turn, 'their own phone shows the right-answer signal')
  })
  test('submits from the other player, or sent under the answering player’s id from another phone, are ignored', async () => {
    const game = await setup()
    await dailyDouble(game, 1000)
    const { code, turn, other, players, me } = game
    await until(me, (s) => s.buzzerOpen, 14000)
    me.emit('player:buzz', { code, playerId: turn })
    await until(me, (s) => s.answeringPlayerId === turn)
    for (let i = 0; i < 20; i++) {
      players[other].emit('player:answer', { code, playerId: other, response: 'Paris' })
      players[other].emit('player:answer', { code, playerId: turn, response: 'London' })
    }
    await sleep(500)
    assert.equal(scoreOf(me.state, turn), 0)
    assert.equal(scoreOf(me.state, other), 0)
    assert.equal(me.state.answeringPlayerId, turn, 'still waiting on the real answer')
  })
})

describe('wagers', () => {
  for (const [sent, locked] of [['abc', 5], [-500, 5], [1e9, 2000], [3.7, 5], [1234.9, 1234], [null, 5]]) {
    test(`a wager of ${JSON.stringify(sent)} locks in as $${locked}`, async () => {
      const game = await setup()
      const state = await dailyDouble(game, sent)
      assert.equal(state.activeQuestion.dailyWager, locked)
    })
  }
  test('a wager can’t be changed once it’s locked', async () => {
    const game = await setup()
    await dailyDouble(game, 300)
    game.me.emit('player:dailyWager', { code: game.code, playerId: game.turn, wager: 2000 })
    await sleep(300)
    assert.equal(game.me.state.activeQuestion.dailyWager, 300)
  })
})

describe('the host’s Correct / Incorrect counts once', { concurrency: true }, () => {
  test('a Daily Double judged Incorrect 50 times loses the wager once', async () => {
    const game = await setup({ hostless: false })
    await dailyDouble(game, 800)
    const { host, code, turn, me } = game
    host.emit('host:action', { code, action: 'buzzer', payload: { open: true } })
    await until(me, (s) => s.buzzerOpen)
    me.emit('player:buzz', { code, playerId: turn })
    await until(host, (s) => s.answeringPlayerId === turn)
    for (let i = 0; i < 50; i++) host.emit('host:action', { code, action: 'score', payload: { playerId: turn, amount: -99999 } })
    await sleep(500)
    assert.equal(scoreOf(host.state, turn), -800, 'the locked wager, once, whatever amount the tap sent')
  })
  test('a regular clue judged Correct 50 times scores its value once', async () => {
    const clues = Array.from({ length: 4 }, (_, i) => ({ question: `Q${i}?`, answer: `A${i}`, value: 200 * (i + 1) }))
    const game = await setup({ hostless: false, clues })
    const { host, code, turn, me } = game
    const index = (await until(host, (s) => s.board)).board[0].questions.findIndex((q) => !q.dailyDouble)
    host.emit('host:action', { code, action: 'select', payload: { categoryIndex: 0, questionIndex: index } })
    await until(host, (s) => s.activeQuestion)
    host.emit('host:action', { code, action: 'buzzer', payload: { open: true } })
    await until(me, (s) => s.buzzerOpen)
    me.emit('player:buzz', { code, playerId: turn })
    await until(host, (s) => s.answeringPlayerId === turn)
    for (let i = 0; i < 50; i++) host.emit('host:action', { code, action: 'score', payload: { playerId: turn, amount: 100000 } })
    await sleep(500)
    assert.equal(scoreOf(host.state, turn), clues[index].value)
  })
  test('Final Jeoparty judged 50 times applies the wager once', async () => {
    const final = { category: 'Final', question: 'Largest planet?', answer: 'Jupiter' }
    const game = await setup({ hostless: false, final })
    const { host, code, turn, me } = game
    host.emit('host:action', { code, action: 'adjustScore', payload: { playerId: turn, amount: 3000 } })
    await until(host, (s) => scoreOf(s, turn) === 3000)
    host.emit('host:action', { code, action: 'final' })
    await until(me, (s) => s.status === 'final')
    const reply = await ask(me, 'player:finalSubmit', { code, playerId: turn, wager: 1000, response: 'Jupiter' })
    assert.equal(reply.ok, true)
    const again = await ask(me, 'player:finalSubmit', { code, playerId: turn, wager: 3000, response: 'Saturn' })
    assert.equal(again.ok, false, 'one Final response per player')
    host.emit('host:action', { code, action: 'finalStop' })
    await until(host, (s) => s.finalTimeUp)
    for (let i = 0; i < 50; i++) host.emit('host:action', { code, action: 'score', payload: { playerId: turn, amount: 1 } })
    // Wait for the first one to land (a busy machine can take a while), then give the other 49 time to add more.
    await until(host, (s) => scoreOf(s, turn) !== 3000)
    await sleep(500)
    assert.equal(scoreOf(host.state, turn), 4000)
  })
})

// Three players, and four clues (one of them the Daily Double).
const THREE = { names: ['Ana', 'Ben', 'Cal'], clues: Array.from({ length: 4 }, (_, i) => ({ question: `Q${i}?`, answer: `answer${i}`, value: 200 * (i + 1) })) }
async function openClue(game, dailyDouble = false) {
  const { host, code, turn, me } = game, index = (await until(host, (s) => s.board)).board[0].questions.findIndex((q) => q.dailyDouble === dailyDouble)
  me.emit('player:select', { code, playerId: turn, categoryIndex: 0, questionIndex: index })
  await until(host, (s) => s.activeQuestion)
  return index
}
const say = (game, playerId, event, more = {}) => game.players[playerId].emit(event, { code: game.code, playerId, ...more })
async function buzzAndAnswer(game, playerId, response) {
  say(game, playerId, 'player:buzz'); await until(game.host, (s) => s.answeringPlayerId === playerId)
  say(game, playerId, 'player:answer', { response }); await until(game.host, (s) => s.answeringPlayerId === null)
}
describe('players who drop out of a hostless game, or do nothing', { concurrency: true }, () => {
  test('a player who missed the clue and dropped doesn’t use up somebody else’s chance at it', async () => {
    const game = await setup(THREE), { host } = game, [first, second, third] = Object.keys(game.players)
    const index = await openClue(game); await until(host, (s) => s.buzzerOpen)
    await buzzAndAnswer(game, first, 'nope')
    game.players[first].close(); await until(host, (s) => !s.players.find((p) => p.id === first).connected)
    await buzzAndAnswer(game, second, 'nope')
    await until(host, (s) => s.incorrectPlayerIds.length === 2)
    assert.equal(host.state.reveal, false, 'the third player can still answer')
    await buzzAndAnswer(game, third, `answer${index}`)
    assert.equal(scoreOf(host.state, third), THREE.clues[index].value)
  })
  const kick = (game, playerId) => game.host.emit('host:action', { code: game.code, action: 'kickPlayer', payload: { playerId } })
  test('the player who picked a clue drops for good: its buzzers stay open for the others', async () => {
    const game = await setup(THREE), { host, turn } = game
    await openClue(game); game.players[turn].close()
    await until(host, (s) => s.turnPlayerId !== turn, 25000)
    assert.equal(host.state.buzzerOpen, true)
    assert.equal(host.state.answeringPlayerId, null, 'nobody is made to answer')
  })
  test('the answering player is kicked: the buzzers open again', async () => {
    const game = await setup(THREE), { host, turn } = game
    await openClue(game); await until(host, (s) => s.buzzerOpen)
    say(game, turn, 'player:buzz'); await until(host, (s) => s.answeringPlayerId === turn)
    kick(game, turn); await until(host, (s) => s.players.length === 2)
    assert.equal(host.state.answeringPlayerId, null)
    assert.equal(host.state.buzzerOpen, true)
    assert.ok(host.state.clueDeadline > Date.now(), 'the clue’s clock runs again')
  })
  test('the only player is kicked while answering: the clue closes by itself', async () => {
    const game = await setup({ ...THREE, names: ['Ana'] }), { host, turn } = game
    await openClue(game); await until(host, (s) => s.buzzerOpen)
    say(game, turn, 'player:buzz'); await until(host, (s) => s.answeringPlayerId === turn)
    kick(game, turn); await until(host, (s) => !s.activeQuestion, 8000)
  })
  test('the Daily Double player is gone before the answer comes down: the game goes back to the board', async () => {
    const game = await setup(THREE), { host, turn } = game
    await dailyDouble(game, 500); await answerDailyDouble(game, 'nope'); await until(host, (s) => s.reveal)
    kick(game, turn); await until(host, (s) => s.players.length === 2)
    await until(host, (s) => !s.activeQuestion, 8000)
    assert.ok(game.players[host.state.turnPlayerId] && host.state.turnPlayerId !== turn, 'someone still here has the pick')
  })
  test('the Daily Double player is gone after wagering: the next one wagers before any buzzer opens', async () => {
    const game = await setup(THREE), { host, turn } = game
    await dailyDouble(game, 500); kick(game, turn)
    const state = await until(host, (s) => s.activeQuestion.dailyPlayerId !== turn)
    assert.equal(state.activeQuestion.dailyReady, false)
    await sleep(11000)
    assert.equal(host.state.buzzerOpen, false)
  })
  test('everyone drops for good, then the one without the pick comes back: they get it', async () => {
    const game = await setup(), { host, code, turn, other } = game
    game.players[turn].close(); game.players[other].close()
    await sleep(21000)
    const back = await connect(), reply = await ask(back, 'player:join', { code, returningPlayerId: other, rejoinKey: game.keys[other] })
    assert.equal(reply.rejoined, true)
    assert.equal(reply.game.turnPlayerId, other)
  })
  test('a player back within the grace period keeps the pick, whoever is back first', async () => {
    const game = await setup(), { host, code, turn, other } = game
    game.players[turn].close(); game.players[other].close()
    await until(host, (s) => s.players.every((p) => !p.connected))
    const reply = await ask(await connect(), 'player:join', { code, returningPlayerId: other, rejoinKey: game.keys[other] })
    assert.equal(reply.game.turnPlayerId, turn)
  })
  test('a game started with nobody in gives the first to join the pick', async () => {
    const host = await connect(), { code } = await ask(host, 'host:create', { boards: [[{ name: 'Test', questions: THREE.clues }]], hostless: true })
    host.emit('host:action', { code, action: 'start' }); await until(host, (s) => s.status === 'playing')
    const reply = await ask(await connect(), 'player:join', { code, name: 'Ana' })
    assert.equal(reply.game.turnPlayerId, reply.playerId)
  })
  test('a clue is picked for a player who doesn’t pick one', async () => {
    const game = await setup(THREE), { host } = game
    assert.ok(host.state.turnDeadline > Date.now())
    const state = await until(host, (s) => s.activeQuestion, 48000)
    assert.equal(state.activeQuestion.dailyDouble ? state.turnDeadline > Date.now() : state.turnDeadline === null, true)
  })
  test('the $5 minimum is locked in for a player who doesn’t wager', async () => {
    const game = await setup(THREE), { host } = game
    await openClue(game, true)
    const state = await until(host, (s) => s.activeQuestion.dailyReady, 48000)
    assert.equal(state.activeQuestion.dailyWager, 5)
    assert.ok(state.preBuzzDeadline > Date.now(), 'the buzzer is on its way')
  })
  test('the game waits while nobody is connected, and the clock starts again for the first one back', async () => {
    const game = await setup(), { host, code, turn } = game
    for (const socket of Object.values(game.players)) socket.close()
    await until(host, (s) => s.turnDeadline === null, 48000)
    assert.equal(host.state.activeQuestion, null)
    const reply = await ask(await connect(), 'player:join', { code, returningPlayerId: turn, rejoinKey: game.keys[turn] })
    assert.ok(reply.game.turnDeadline > Date.now())
  })
  test('a hosted game has no such clock', async () => {
    const { host } = await setup({ hostless: false })
    assert.equal(host.state.turnDeadline, null)
  })
})

test('a double tap on Answer in Fast Money doesn’t pass the next clue', async () => {
  const clues = ['a', 'b', 'c'].map((x) => ({ category: 'Fast', question: `${x}?`, answer: `answer ${x}` }))
  const game = await setup({ names: ['Ana'], fastMoney: { clues } }), { host, code, turn } = game
  host.emit('host:action', { code, action: 'final' })
  await until(host, (s) => s.fastMoney?.phase === 'playing')
  say(game, turn, 'player:fastMoney', { response: 'answer a', index: 0 })
  say(game, turn, 'player:fastMoney', { response: '', index: 0 })
  await sleep(300)
  assert.deepEqual(host.state.fastMoney.progress[turn], ['answered', 'pending', 'pending'])
  assert.equal(host.state.fastMoney.current.index, 1)
})

test('a submit to a clue that isn’t open changes nothing', async () => {
  const game = await setup()
  const { code, turn, me } = game
  // No clue picked yet: nothing to answer.
  for (let i = 0; i < 20; i++) { me.emit('player:answer', { code, playerId: turn, response: 'Paris' }); me.emit('player:buzz', { code, playerId: turn }) }
  await sleep(400)
  assert.equal(scoreOf(me.state, turn), 0)
  // Daily Double picked but no wager yet: the buzzer is closed, so answers and buzzes are ignored too.
  const index = (await until(me, (s) => s.board)).board[0].questions.findIndex((q) => q.dailyDouble)
  me.emit('player:select', { code, playerId: turn, categoryIndex: 0, questionIndex: index })
  await until(me, (s) => s.activeQuestion)
  for (let i = 0; i < 20; i++) { me.emit('player:answer', { code, playerId: turn, response: 'Paris' }); me.emit('player:buzz', { code, playerId: turn }) }
  await sleep(400)
  assert.equal(scoreOf(me.state, turn), 0)
  assert.equal(me.state.answeringPlayerId, null)
})
