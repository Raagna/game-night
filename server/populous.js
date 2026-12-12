// Populous — higher or lower on population, with cities and countries mixed (is Tokyo bigger than Canada?).
//
// A game is a few rounds; each round is one run of the streak rules in server/streak.js. The TV shows a place with
// its population and the next place with its population hidden; every phone still in calls Higher or Lower; the number
// flips over; right calls keep their streak, wrong ones drop out; the new place becomes the one to beat. The last one
// standing wins the round (if the deck runs out first, everyone still in shares it).
//
// Points: POINTS.call for each right call, POINTS.win for winning a round. A player who joins mid-round sits it out
// and plays from the next round.
//
// The setup deals each round's places from a pack (public/data/populous-pack.json, built by
// scripts/build-populous-pack.py) and sends them here. Cities are counted within their official limits (city proper).
//
// Practice round (the tutorial; see docs/tutorial.md): one short run of three calls with nothing scoring and nobody
// dropping out. The coach text is POPULOUS_COACH in src/populous/Populous.jsx.
import { newRun, castVote, allVoted, settle, runOver, runWinners } from './streak.js'
import { beginTutorial, setTutorialStep, endTutorial as leaveTutorial, inTutorial, skipCarried } from './tutorial.js'

export const POPULOUS_TIMES = { voteMs: 15000, revealMs: 5500, roundEndMs: 9000, practiceEndMs: 8000 }
export const POINTS = { call: 100, win: 300 }
export const ROUND_COUNTS = [3, 5, 7]
export const DECK_SIZE = 25
export const PRACTICE_SIZE = 4
export const POPULOUS_TUTORIAL_STEPS = ['vote', 'reveal', 'done']
const KINDS = ['country', 'city', 'region']
const MAX_PLAYERS = 12

const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
export function cleanPlace(raw) {
  const name = text(raw?.name, 80), population = Math.trunc(Number(raw?.population))
  if (!name || !(population > 0) || population > 2e10) return null
  return { id: text(raw?.id, 30) || name, name, kind: KINDS.includes(raw?.kind) ? raw.kind : 'city', country: text(raw?.country, 60), code: text(raw?.code, 2).toUpperCase(), region: text(raw?.region, 4), population }
}
const cleanDeck = (list, max) => (Array.isArray(list) ? list : []).slice(0, max).map(cleanPlace).filter(Boolean)
function cleanConfig(config) {
  const rounds = (Array.isArray(config?.rounds) ? config.rounds : []).slice(0, 10).map((deck) => cleanDeck(deck, DECK_SIZE)).filter((deck) => deck.length >= 2)
  if (!rounds.length) throw new Error('A game needs at least one round of places.')
  const practice = cleanDeck(config?.practice, PRACTICE_SIZE)
  return { rounds, practice: practice.length >= 2 ? practice : null, hostless: !!config?.hostless, tutorial: !!config?.tutorial && practice.length >= 2, pack: text(config?.pack, 20) || 'world' }
}

export function createPopulousGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave }) {
  const popGame = (code) => { const game = games.get(code); return game?.kind === 'populous' ? game : undefined }
  const isLive = (game, playerId, socket) => { const player = game?.players.get(playerId); return !!player?.socketId && (!socket || player.socketId === socket.id) }
  const connectedIds = (game) => [...game.players.values()].filter((p) => p.socketId).map((p) => p.id)
  const event = (game, type, extra = {}) => {
    game.eventSeq = (game.eventSeq || 0) + 1
    game.lastEvent = { id: game.eventSeq, type, at: Date.now(), ...extra }
    game.recentEvents = [...(game.recentEvents || []).slice(-7), game.lastEvent]
  }

  function makeGame(code, rawConfig) {
    const config = cleanConfig(rawConfig)
    return { kind: 'populous', code, status: 'lobby', hostSocketId: null, hostless: config.hostless, players: new Map(), config, rounds: config.rounds, index: 0, round: null, history: [], lastEvent: null, tutorial: null, practice: null }
  }
  function playerJoined() {}

  // ---------- What the screens see ----------
  // The place to beat with its number; the next one without it until the reveal.
  function publicRound(game) {
    const round = game.round, run = round.run, deck = round.deck
    // During the reveal and after the round the step has already moved on: show the pair that was just settled.
    const settled = (round.phase === 'reveal' || round.phase === 'end') && run.step > 0
    const at = settled ? run.step - 1 : run.step, pair = [deck[at], deck[at + 1]]
    return {
      phase: round.phase, deadline: round.deadline, step: at, deckSize: deck.length, at: nextAt(game),
      shown: pair[0] || null, next: pair[1] ? (settled ? pair[1] : { ...pair[1], population: null }) : null,
      alive: run.alive, streaks: run.streaks, outAt: run.outAt, voted: Object.keys(run.votes), last: settled ? run.last : null,
      playing: round.playing, winners: round.winners, gained: round.gained,
    }
  }
  function publicGame(game) {
    seatReturning(game)
    if (inTutorial(game)) setTutorialStep(game, practiceStep(game))
    return {
      kind: 'populous', code: game.code, status: game.status, hostless: game.hostless, hostConnected: !!game.hostSocketId, pack: game.config.pack,
      index: game.index, roundCount: game.rounds.length,
      players: [...game.players.values()].map(({ socketId, ...player }) => ({ ...player, connected: !!socketId })),
      round: game.round && publicRound(game), practice: game.practice ? { done: game.practice.done } : null,
      history: game.status === 'complete' ? game.history : null,
      serverNow: Date.now(), lastEvent: game.lastEvent, events: game.recentEvents || [],
    }
  }

  // ---------- Clocks ----------
  const TIMERS = {
    phase: (game, ms) => { const round = game.round, phase = round?.phase, step = round?.run.step; schedule(game, 'populous', ms, () => { if (game.round === round && round.phase === phase && round.run.step === step && game.status === 'playing') { advance(game); emitGame(game) } }, 'phase') },
    practiceEnd: (game, ms) => schedule(game, 'populous', ms, () => endTutorial(game), 'practiceEnd'),
  }
  function setPhase(game, phase, ms) {
    const round = game.round
    round.phase = phase
    round.deadline = ms ? Date.now() + ms : null
    clearGameTimers(game)
    if (ms) TIMERS.phase(game, ms)
  }

  // ---------- Rounds ----------
  function startRound(game, deck = game.rounds[game.index]) {
    const playing = connectedIds(game)
    game.round = { deck, run: newRun(playing), playing, roster: [...game.players.keys()], phase: 'vote', deadline: null, winners: null, gained: {} }
    event(game, 'round')
    setPhase(game, 'vote', POPULOUS_TIMES.voteMs)
  }
  // A phone that was asleep when the round began (they lock while their player watches the last one end) is dealt in if
  // it's back before the first reveal. Only someone new to the game waits for the next round.
  function seatReturning(game) {
    const round = game.round
    if (game.status !== 'playing' || round?.phase !== 'vote' || round.run.step > 0) return
    for (const id of connectedIds(game)) if (round.roster?.includes(id) && !round.playing.includes(id)) {
      round.playing.push(id); round.run.alive.push(id); round.run.streaks[id] = 0
      round.run.solo = round.playing.length === 1
    }
  }
  function vote(game, playerId, call) {
    const round = game.round
    if (game.status !== 'playing' || round?.phase !== 'vote') return { ok: false, error: 'Voting is closed.' }
    if (!round.run.alive.includes(playerId)) return { ok: false, error: round.playing.includes(playerId) ? 'You’re out of this round.' : 'You’ll play from the next round.' }
    if (!castVote(round.run, playerId, call)) return { ok: false, error: 'Higher or lower?' }
    event(game, 'voted', { playerId })
    if (allVoted(round.run, connectedIds(game))) reveal(game)
    return { ok: true }
  }
  function award(game, playerId, points) {
    const player = game.players.get(playerId)
    if (!player || !points || inTutorial(game)) return
    player.score += points
    game.round.gained[playerId] = (game.round.gained[playerId] || 0) + points
  }
  function reveal(game) {
    const round = game.round, run = round.run, deck = round.deck
    const before = run.step
    // In the practice, nobody drops out: everyone keeps going whatever they called.
    const alive = [...run.alive]
    const result = settle(run, deck[before].population, deck[before + 1].population)
    if (inTutorial(game)) { run.alive = alive; run.outAt = {} }
    for (const id of result.right) award(game, id, POINTS.call)
    event(game, 'reveal', { truth: result.truth, spared: result.spared, out: inTutorial(game) ? 0 : result.wrong.length })
    setPhase(game, 'reveal', game.hostless || inTutorial(game) ? POPULOUS_TIMES.revealMs : null)
  }
  // Everyone still in has gone, with others left watching: none of them called and none is back. Nobody can drop out of
  // a run like that, so without this the rest would sit through the whole deck.
  function deserted(game) {
    const { run } = game.round, live = connectedIds(game)
    return live.length > 0 && !Object.keys(run.last?.votes || {}).length && !run.alive.some((id) => live.includes(id))
  }
  // The phase clock ran out, or the host tapped Next.
  function advance(game) {
    const round = game.round
    if (round.phase === 'vote') return reveal(game)
    if (round.phase === 'reveal') {
      const cardsLeft = round.deck.length - 1 - round.run.step
      if (inTutorial(game) ? cardsLeft <= 0 : runOver(round.run, cardsLeft) || deserted(game)) return endRound(game)
      event(game, 'next')
      return setPhase(game, 'vote', POPULOUS_TIMES.voteMs)
    }
    if (round.phase === 'end') nextRound(game)
  }
  function endRound(game) {
    const round = game.round
    if (inTutorial(game)) return practiceOver(game)
    round.winners = runWinners(round.run)
    for (const id of round.winners) award(game, id, POINTS.win)
    game.history.push({ steps: round.run.step, streaks: { ...round.run.streaks }, winners: round.winners, gained: { ...round.gained }, best: Math.max(0, ...Object.values(round.run.streaks)) })
    event(game, 'roundEnd', { winners: round.winners })
    setPhase(game, 'end', game.hostless ? POPULOUS_TIMES.roundEndMs : null)
  }
  function nextRound(game) {
    if (game.index < game.rounds.length - 1) { game.index++; return startRound(game) }
    finish(game)
  }
  function finish(game) {
    clearGameTimers(game)
    game.status = 'complete'
    if (game.round) game.round.deadline = null
    event(game, 'complete')
  }

  // ---------- Practice round ----------
  function practiceStep(game) {
    const round = game.round
    if (!round || game.practice?.done) return 'done'
    return round.phase === 'vote' ? 'vote' : 'reveal'
  }
  function practiceOver(game) {
    game.practice.done = true
    clearGameTimers(game)
    game.round.phase = 'end'
    game.round.deadline = game.hostless ? Date.now() + POPULOUS_TIMES.practiceEndMs : null
    if (game.hostless) TIMERS.practiceEnd(game, POPULOUS_TIMES.practiceEndMs)
    event(game, 'practiceDone')
  }
  function endTutorial(game) {
    if (!leaveTutorial(game)) return
    clearGameTimers(game)
    game.practice = null
    for (const player of game.players.values()) player.score = 0
    game.index = 0
    startRound(game)
    emitGame(game)
  }

  function playerLeft(game, playerId) {
    const player = game.players.get(playerId)
    if (!player || player.socketId) return
    // One fewer phone to wait for: if everyone left in has called, reveal now.
    const run = game.round?.run, live = connectedIds(game)
    if (game.status === 'playing' && game.round.phase === 'vote' && live.some((id) => run.alive.includes(id)) && allVoted(run, live)) reveal(game)
    emitGame(game)
  }

  const nextAt = (game) => `${inTutorial(game) ? 'practice' : game.index}:${game.round?.phase}:${game.round?.run.step}`
  function hostAction(game, action, payload) {
    const round = game.round, playing = game.status === 'playing' && round
    if (action === 'start' && game.status === 'lobby' && connectedIds(game).length >= 1) {
      game.status = 'playing'; game.index = 0
      if (game.config.tutorial) { beginTutorial(game, POPULOUS_TUTORIAL_STEPS); game.practice = { done: false }; startRound(game, game.config.practice) } else startRound(game)
    }
    if (action === 'next' && playing && (payload.at == null || payload.at === nextAt(game))) {
      if (inTutorial(game) && game.practice.done) endTutorial(game); else advance(game)
    }
    if (action === 'skip' && playing) { if (inTutorial(game)) return endTutorial(game); if (round.phase === 'end') nextRound(game); else endRound(game) }
    if (action === 'endGame' && game.status === 'playing' && !inTutorial(game)) finish(game)
    if (action === 'adjustScore') { const player = game.players.get(payload.playerId), amount = Math.trunc(Number(payload.amount)); if (player && Number.isFinite(amount)) player.score += amount }
    if (action === 'renamePlayer') { const player = game.players.get(payload.playerId), name = text(payload.name, 20); if (player && name) player.name = name }
    if (action === 'kickPlayer') {
      const player = game.players.get(payload.playerId)
      if (player) {
        cancelLeave(game.code, player.id)
        const socket = io.sockets.sockets.get(player.socketId)
        socket?.leave(game.code); socket?.emit('player:kicked')
        game.players.delete(player.id)
        if (round?.run) { round.run.alive = round.run.alive.filter((id) => id !== player.id); if (round.phase === 'vote' && round.run.alive.length && allVoted(round.run, connectedIds(game))) reveal(game) }
        if (skipCarried(game)) return endTutorial(game)
      }
    }
    if (action === 'replay') {
      let config = game.config
      try { if (payload.rounds) config = cleanConfig({ ...payload, hostless: game.hostless }) } catch {}
      config = { ...config, tutorial: false }
      clearGameTimers(game)
      Object.assign(game, { status: 'lobby', config, rounds: config.rounds, index: 0, round: null, history: [], lastEvent: null, tutorial: null, practice: null })
      for (const player of game.players.values()) player.score = 0
    }
    emitGame(game)
  }

  function register(socket) {
    socket.on('populous:vote', ({ code, playerId, call } = {}, ack) => {
      const game = popGame(code)
      if (!isLive(game, playerId, socket)) return ack?.({ ok: false, error: 'You’re not in this game.' })
      const result = vote(game, playerId, call)
      ack?.(result)
      if (result.ok) emitGame(game)
    })
  }

  return { MAX_PLAYERS, TIMERS, makeGame, publicGame, playerJoined, playerLeft, hostAction, register, endTutorial }
}
