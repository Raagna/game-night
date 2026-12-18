// Odd One Out — a word game of blending in.
//
// Everyone is dealt the same secret word except one player, the impostor, who gets a different word that's close to
// it ("Coffee" for everyone, "Tea" for the impostor). Words go only to each player's own phone (oddone:me), never to
// the TV. Setup decides whether the impostor is told they're the impostor or only sees their word like everyone else.
//
// The clues: a set number of rounds (2, 3 or 4). In each round the players take turns, in a fixed order that moves on
// one seat each round, typing one word on their phone that they think goes with the secret word. Each clue goes up on
// the TV as it's given. A clue can't be your own word, and can't be a clue someone has already given. The impostor is
// never first to give a clue in the first round, so they always hear at least one clue before giving their own.
//
// Meetings: at any time during the clues, a player can call for a meeting from their phone (tap again to take it back).
// Once more than half of the connected players have called for one, the clues stop and the meeting starts. After the
// last clue of the last round, a final meeting starts by itself. At a meeting everyone votes, on their phone, for the
// player they think is the impostor (or Skip). A player with more than half of the votes is voted out:
//   - the impostor voted out: the civilians win;
//   - anyone else voted out: the impostor wins;
//   - nobody with a majority: back to the clues where they left off (a meeting can't be called again until another
//     clue has been given), or, at the final meeting, the impostor gets away and wins.
// Points carry over from game to game in the same room: every civilian scores 1 when the civilians win, and the
// impostor scores 3 when the impostor wins.
//
// With a host, the host controller sees both words and the impostor, and moves the game on (start the clues, pass a
// stalled turn, call a meeting, close the vote, continue after the verdict). Without one, the clocks do it all.
//
// Practice round (the tutorial; see docs/tutorial.md): a short game on a fixed pair (Coffee and Tea), one round of
// clues and the final meeting, where nothing scores. The coach text is ODD_COACH in src/oddone/OddOneOut.jsx.
import { answerKey, answerWords, sameAnswer } from './greatminds.js'
import { beginTutorial, setTutorialStep, endTutorial as leaveTutorial, inTutorial, skipCarried, votesNeeded } from './tutorial.js'

// wordMs: how long everyone has to look at their word (it ends sooner once everyone has tapped Got it); verdictMs:
// how long a verdict stays up without a host; awayTurnMs: a turn's clock when its player's phone isn't connected.
export const ODD_TIMES = { wordMs: 30000, verdictMs: 10000, practiceEndMs: 9000, awayTurnMs: 8000 }
export const ROUND_COUNTS = [2, 3, 4]
export const DEFAULT_ROUNDS = 3
export const CLUE_SECONDS = [20, 30, 45]
export const DEFAULT_CLUE_SECONDS = 30
export const MEETING_SECONDS = [45, 60, 90]
export const DEFAULT_MEETING_SECONDS = 60
export const ODD_TUTORIAL_STEPS = ['word', 'clue', 'meeting', 'verdict', 'done']
export const PRACTICE_PAIR = ['Coffee', 'Tea']
export const MAX_CLUE_LENGTH = 24
export const MIN_PLAYERS = 3
export const POINTS = { civilian: 1, impostor: 3 }
export const SKIP = 'skip'
const MAX_PLAYERS = 12

// ---------- The word pairs ----------
// The pack (src/oddone/pairs.json) as a flat list: [{ id, category, words: [a, b] }].
export function pairsFromPack(pack) {
  const word = (value) => (typeof value === 'string' ? value.trim() : '')
  return (Array.isArray(pack?.categories) ? pack.categories : []).flatMap((category) =>
    (Array.isArray(category?.pairs) ? category.pairs : [])
      .filter((pair) => Array.isArray(pair) && pair.length === 2 && pair.every(word) && !sameAnswer(pair[0], pair[1]))
      .map((pair) => ({ id: `${category.name}:${word(pair[0])}|${word(pair[1])}`, category: String(category.name), words: [word(pair[0]), word(pair[1])] })))
}
// Deals a pair from the chosen categories (all of them when none are chosen), one this room hasn't played if there
// is one. Either word can be the impostor's. `reset` says every pair in the pool had been played.
export function dealPair(pairs, { categories = [], used = [], random = Math.random } = {}) {
  if (!pairs.length) throw new Error('There are no word pairs to deal.')
  const chosen = categories.length ? pairs.filter((pair) => categories.includes(pair.category)) : pairs
  const pool = chosen.length ? chosen : pairs
  const fresh = pool.filter((pair) => !used.includes(pair.id))
  const from = fresh.length ? fresh : pool
  const pair = from[Math.floor(random() * from.length)], flip = random() < 0.5
  return { id: pair.id, category: pair.category, civilian: pair.words[flip ? 1 : 0], odd: pair.words[flip ? 0 : 1], reset: !fresh.length }
}

// ---------- Turns ----------
const shuffle = (list, random = Math.random) => list.map((item) => [random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item)
// The seating for the clues: shuffled, with the impostor never first, so they always hear a clue before giving one.
export function turnOrder(ids, impostorId, random = Math.random) {
  const order = shuffle(ids, random)
  if (order[0] === impostorId && order.length > 1) [order[0], order[1]] = [order[1], order[0]]
  return order
}
// Each round starts one seat further round the table.
export const roundQueue = (order, round) => order.map((_, i) => order[(i + round - 1) % order.length])

// ---------- Clues ----------
export const tidyClue = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
// Is the clue the secret word, or a giveaway part of it ("Cream" for "Ice cream", "Catfish" for "Cat")?
export function givesAway(clue, word) {
  if (sameAnswer(clue, word)) return true
  const key = answerKey(clue)
  return answerWords(word).some((part) => part.length >= 3 && (key === part || (part.length >= 4 && key.includes(part))))
}
// Why a clue can't be given (null when it can): one word, not your own word, not one that's been given already.
export function clueProblem(text, { word, clues = [] }) {
  if (!text) return 'Type a clue.'
  if (/\s/.test(text)) return 'One word only.'
  if (text.length > MAX_CLUE_LENGTH) return `Keep it under ${MAX_CLUE_LENGTH} letters.`
  if (!answerKey(text)) return 'Type a word.'
  if (word && givesAway(text, word)) return 'That gives your word away. Clue around it.'
  if (clues.some((clue) => clue.text && sameAnswer(clue.text, text))) return 'Someone already gave that clue.'
  return null
}

// ---------- Meetings ----------
// Counts a meeting's votes from the players in `liveIds` (votes from anyone else don't count). A player with more
// than half of the live players' votes is voted out; Skip never is.
export function tallyVotes(votes, liveIds) {
  const counts = {}
  let cast = 0
  for (const id of liveIds) {
    const target = votes[id]
    if (target == null) continue
    cast++
    counts[target] = (counts[target] || 0) + 1
  }
  const needed = votesNeeded(liveIds.length)
  const out = Object.entries(counts).find(([target, n]) => target !== SKIP && n >= needed)
  return { counts, cast, needed, ejectedId: out ? out[0] : null }
}
// What a meeting decides: who wins, or null to go back to the clues.
export function outcomeOf({ ejectedId, impostorId, final }) {
  if (ejectedId) return ejectedId === impostorId ? { winner: 'civilians', reason: 'caught' } : { winner: 'impostor', reason: 'wrong' }
  return final ? { winner: 'impostor', reason: 'escaped' } : null
}
// Who scores for a finished game: { playerId: points }.
export function pointsFor(result, impostorId, playerIds) {
  if (result?.winner === 'civilians') return Object.fromEntries(playerIds.filter((id) => id !== impostorId).map((id) => [id, POINTS.civilian]))
  if (result?.winner === 'impostor' && playerIds.includes(impostorId)) return { [impostorId]: POINTS.impostor }
  return {}
}

// ---------- Game setup ----------
const text = (value, max) => String(value ?? '').trim().slice(0, max)
const pick = (options, value, fallback) => (options.includes(Number(value)) ? Number(value) : fallback)
function cleanConfig(config, categoryNames) {
  const categories = [...new Set((Array.isArray(config?.categories) ? config.categories : []).map(String))].filter((name) => categoryNames.includes(name))
  return {
    rounds: pick(ROUND_COUNTS, config?.rounds, DEFAULT_ROUNDS),
    clueSeconds: pick(CLUE_SECONDS, config?.clueSeconds, DEFAULT_CLUE_SECONDS),
    meetingSeconds: pick(MEETING_SECONDS, config?.meetingSeconds, DEFAULT_MEETING_SECONDS),
    tellImpostor: config?.tellImpostor !== false,
    categories, hostless: !!config?.hostless, tutorial: !!config?.tutorial,
  }
}

export function createOddOneGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave, pairs = [], random = Math.random }) {
  const categoryNames = [...new Set(pairs.map((pair) => pair.category))]
  const oddGame = (code) => { const game = games.get(code); return game?.kind === 'oddone' ? game : undefined }
  const isLive = (game, playerId, socket) => { const player = game?.players.get(playerId); return !!player?.socketId && (!socket || player.socketId === socket.id) }
  const liveIds = (game) => [...game.players.values()].filter((player) => player.socketId).map((player) => player.id)
  const event = (game, type, extra = {}) => {
    game.eventSeq = (game.eventSeq || 0) + 1
    game.lastEvent = { id: game.eventSeq, type, at: Date.now(), ...extra }
    game.recentEvents = [...(game.recentEvents || []).slice(-7), game.lastEvent]
  }
  // The words changed: phones (and the host controller) ask for them again when this goes up.
  const touch = (game) => { game.privateRev = (game.privateRev || 0) + 1 }

  function makeGame(code, rawConfig) {
    const config = cleanConfig(rawConfig, categoryNames)
    return {
      kind: 'oddone', code, status: 'lobby', hostSocketId: null, hostless: config.hostless, players: new Map(), config,
      hand: null, handsPlayed: 0, used: [], history: [], practice: null, tutorial: null, lastEvent: null, privateRev: 0,
    }
  }
  function playerJoined() {}
  // Words are dealt to the players in the room when a game starts, so nobody new can join until the next one.
  const maxPlayers = (game) => (game.status === 'lobby' ? MAX_PLAYERS : game.players.size)
  const fullMessage = (game) => (game.status === 'lobby' || game.players.size >= MAX_PLAYERS ? null : 'The words have already been dealt. Ask the host to let you in on the next game.')

  // ---------- What the screens see ----------
  // The words and the impostor stay off the public game until the game is decided.
  function publicHand(game) {
    const hand = game.hand
    if (!hand) return null
    const live = liveIds(game), decided = !!hand.result
    return {
      n: hand.n, practice: hand.practice, phase: hand.phase, step: hand.step, deadline: hand.deadline, phaseMs: hand.phaseMs, round: hand.round, rounds: hand.rounds, order: hand.order,
      turnId: hand.phase === 'clue' ? hand.queue[0] ?? null : null, upNext: hand.phase === 'clue' ? hand.queue.slice(1) : [],
      clues: hand.clues, ready: hand.ready.filter((id) => game.players.has(id)),
      calls: hand.phase === 'clue' ? hand.calls.filter((id) => live.includes(id)) : [], canCall: hand.phase === 'clue' && hand.clues.length >= hand.callableAt,
      meeting: hand.meeting && { n: hand.meeting.n, final: hand.meeting.final, by: hand.meeting.by, voted: Object.keys(hand.meeting.votes).filter((id) => game.players.has(id)) },
      verdict: hand.phase === 'verdict' || decided ? hand.verdict : null, meetings: hand.meetings.length,
      result: hand.result, points: decided ? hand.points : null,
      reveal: decided ? { civilian: hand.words.civilian, odd: hand.words.odd, impostorId: hand.impostorId, category: hand.category } : null,
    }
  }
  function publicGame(game) {
    if (inTutorial(game)) setTutorialStep(game, practiceStep(game))
    const live = liveIds(game)
    return {
      kind: 'oddone', code: game.code, status: game.status, hostless: game.hostless, hostConnected: !!game.hostSocketId,
      config: { rounds: game.config.rounds, clueSeconds: game.config.clueSeconds, meetingSeconds: game.config.meetingSeconds, tellImpostor: game.config.tellImpostor, categories: game.config.categories },
      players: [...game.players.values()].map(({ socketId, ...player }) => ({ ...player, connected: !!socketId })),
      hand: publicHand(game), handsPlayed: game.handsPlayed, history: game.history, practice: game.practice ? { done: game.practice.done } : null,
      votesNeeded: votesNeeded(live.length), minPlayers: MIN_PLAYERS,
      serverNow: Date.now(), lastEvent: game.lastEvent, events: game.recentEvents || [], privateRev: game.privateRev,
    }
  }
  // A phone's own word, and whether it's the impostor's (only when setup says to tell them).
  function privateView(game, playerId) {
    const hand = game.hand
    if (!hand || !hand.order.includes(playerId) && hand.impostorId !== playerId) return { dealt: false }
    const odd = playerId === hand.impostorId
    return { dealt: true, n: hand.n, practice: hand.practice, word: odd ? hand.words.odd : hand.words.civilian, impostor: game.config.tellImpostor ? odd : null }
  }
  // The host controller's view: both words and the impostor.
  function secretView(game) {
    const hand = game.hand
    if (!hand) return { dealt: false }
    return { dealt: true, n: hand.n, practice: hand.practice, civilian: hand.words.civilian, odd: hand.words.odd, impostorId: hand.impostorId, category: hand.category }
  }

  // ---------- Phases and clocks ----------
  function setPhase(game, phase, ms = null) {
    const hand = game.hand
    hand.phase = phase
    hand.step = (hand.step || 0) + 1
    hand.phaseMs = ms
    hand.deadline = ms ? Date.now() + ms : null
    clearGameTimers(game)
    if (ms) TIMERS.phase(game, ms)
  }
  // The clocks, by kind: a restored game re-arms each saved clock through these (see server/snapshot.js).
  const TIMERS = {
    phase: (game, ms) => { const hand = game.hand, step = hand.step; schedule(game, 'oddone', ms, () => timedOut(game, hand, step), 'phase') },
    practiceEnd: (game, ms) => schedule(game, 'oddone', ms, () => endTutorial(game), 'practiceEnd'),
  }
  function timedOut(game, hand, step) {
    if (game.hand !== hand || hand.step !== step || game.status !== 'playing') return
    if (hand.phase === 'word') startClues(game)
    else if (hand.phase === 'clue') passTurn(game)
    else if (hand.phase === 'meeting') closeMeeting(game)
    else if (hand.phase === 'verdict') afterVerdict(game)
    emitGame(game)
  }

  // ---------- A game: the deal, the clues, the meetings ----------
  function deal(game, { practice = false } = {}) {
    const ids = [...game.players.keys()]
    let words, pairId = null, category = null
    if (practice) words = { civilian: PRACTICE_PAIR[0], odd: PRACTICE_PAIR[1] }
    else {
      const pair = dealPair(pairs, { categories: game.config.categories, used: game.used, random })
      game.used = pair.reset ? [pair.id] : [...game.used, pair.id]
      words = { civilian: pair.civilian, odd: pair.odd }; pairId = pair.id; category = pair.category
    }
    const impostorId = ids[Math.floor(random() * ids.length)]
    game.hand = {
      n: practice ? 0 : game.handsPlayed + 1, practice, pairId, category, words, impostorId, order: turnOrder(ids, impostorId, random),
      rounds: practice ? 1 : game.config.rounds, round: 0, queue: [], phase: 'word', step: 0, phaseMs: null, deadline: null,
      ready: [], clues: [], calls: [], callableAt: 1, meeting: null, meetings: [], verdict: null, result: null, points: null,
    }
    touch(game)
    event(game, 'deal', { n: game.hand.n })
    setPhase(game, 'word', ODD_TIMES.wordMs)
  }
  // Got it: a player has seen their word. Once everyone here has, the clues start.
  function ready(game, playerId) {
    const hand = game.hand
    if (game.status !== 'playing' || hand?.phase !== 'word') return { ok: false, error: 'The clues have started.' }
    if (!hand.ready.includes(playerId)) hand.ready.push(playerId)
    checkReady(game)
    return { ok: true }
  }
  function checkReady(game) {
    const hand = game.hand
    if (game.status !== 'playing' || hand?.phase !== 'word') return
    const live = liveIds(game)
    if (live.length && live.every((id) => hand.ready.includes(id))) startClues(game)
  }
  function startClues(game) {
    const hand = game.hand
    hand.round = 1
    hand.queue = roundQueue(hand.order, 1)
    event(game, 'clues')
    startTurn(game)
  }
  // The next turn: the player at the front of this round's queue, or the next round, or, after the last round, the
  // final meeting.
  function startTurn(game) {
    const hand = game.hand
    hand.queue = hand.queue.filter((id) => game.players.has(id))
    while (!hand.queue.length) {
      if (hand.round >= hand.rounds || !hand.order.length) return startMeeting(game, 'end', true)
      hand.round++
      hand.queue = roundQueue(hand.order, hand.round).filter((id) => game.players.has(id))
      event(game, 'round', { round: hand.round })
    }
    const playerId = hand.queue[0]
    setPhase(game, 'clue', isLive(game, playerId) ? game.config.clueSeconds * 1000 : ODD_TIMES.awayTurnMs)
    event(game, 'turn', { playerId })
  }
  function giveClue(game, playerId, raw) {
    const hand = game.hand
    if (game.status !== 'playing' || hand?.phase !== 'clue') return { ok: false, error: 'It’s not time for clues.' }
    if (hand.queue[0] !== playerId) return { ok: false, error: 'It’s not your turn.' }
    const clean = tidyClue(raw)
    const problem = clueProblem(clean, { word: privateView(game, playerId).word, clues: hand.clues })
    if (problem) return { ok: false, error: problem }
    hand.clues.push({ playerId, round: hand.round, text: clean })
    hand.queue.shift()
    event(game, 'clue', { playerId })
    startTurn(game)
    return { ok: true }
  }
  // The turn's clock ran out, the player's phone went away, or the host passed them: no clue this time.
  function passTurn(game) {
    const hand = game.hand
    if (hand?.phase !== 'clue' || !hand.queue.length) return
    const playerId = hand.queue.shift()
    hand.clues.push({ playerId, round: hand.round, text: null })
    event(game, 'passed', { playerId })
    startTurn(game)
  }
  // A player's call for a meeting, or taking it back. More than half of the connected players calling starts one.
  function callMeeting(game, playerId) {
    const hand = game.hand
    if (game.status !== 'playing' || hand?.phase !== 'clue') return { ok: false, error: 'You can call a meeting while the clues are going round.' }
    if (hand.clues.length < hand.callableAt) return { ok: false, error: 'Hear another clue first.' }
    hand.calls = hand.calls.includes(playerId) ? hand.calls.filter((id) => id !== playerId) : [...hand.calls, playerId]
    if (hand.calls.includes(playerId)) event(game, 'call', { playerId })
    checkCalls(game)
    return { ok: true }
  }
  function checkCalls(game) {
    const hand = game.hand
    if (game.status !== 'playing' || hand?.phase !== 'clue' || hand.clues.length < hand.callableAt) return
    const live = liveIds(game)
    if (live.length && hand.calls.filter((id) => live.includes(id)).length >= votesNeeded(live.length)) startMeeting(game, 'players', false)
  }
  // `by`: 'players' (they called it), 'host', or 'end' (the clues are over: the final meeting).
  function startMeeting(game, by, final) {
    const hand = game.hand
    hand.meeting = { n: hand.meetings.length + 1, final, by, votes: {} }
    hand.calls = []
    setPhase(game, 'meeting', game.config.meetingSeconds * 1000)
    event(game, 'meeting', { final, by })
  }
  function vote(game, playerId, target) {
    const hand = game.hand
    if (game.status !== 'playing' || hand?.phase !== 'meeting') return { ok: false, error: 'There’s no vote on.' }
    if (hand.meeting.votes[playerId] != null) return { ok: false, error: 'You’ve already voted.' }
    if (target === playerId) return { ok: false, error: 'You can’t vote for yourself.' }
    if (target !== SKIP && !game.players.has(target)) return { ok: false, error: 'Pick a player, or Skip.' }
    hand.meeting.votes[playerId] = target
    event(game, 'voted', { playerId })
    checkVotes(game)
    return { ok: true }
  }
  // Everyone here has voted: no need to wait for the clock.
  function checkVotes(game) {
    const hand = game.hand
    if (game.status !== 'playing' || hand?.phase !== 'meeting') return
    const live = liveIds(game)
    if (live.length && live.every((id) => hand.meeting.votes[id] != null)) closeMeeting(game)
  }
  function closeMeeting(game) {
    const hand = game.hand, meeting = hand.meeting
    const votes = Object.fromEntries(Object.entries(meeting.votes).filter(([voter, target]) => game.players.has(voter) && (target === SKIP || game.players.has(target))))
    const { counts, cast, needed, ejectedId } = tallyVotes(votes, liveIds(game))
    const outcome = outcomeOf({ ejectedId, impostorId: hand.impostorId, final: meeting.final })
    hand.verdict = { n: meeting.n, final: meeting.final, by: meeting.by, votes, counts, cast, needed, ejectedId, outcome: outcome?.reason || 'none' }
    hand.meetings.push(hand.verdict)
    hand.meeting = null
    if (outcome) decide(game, { ...outcome, ejectedId })
    else hand.callableAt = hand.clues.length + 1
    setPhase(game, 'verdict', game.hostless ? ODD_TIMES.verdictMs : null)
    event(game, 'verdict', { outcome: hand.verdict.outcome, ejectedId })
  }
  // The game is decided: who won, and their points (none in the practice).
  function decide(game, result) {
    const hand = game.hand
    hand.result = result
    hand.points = hand.practice ? {} : pointsFor(result, hand.impostorId, [...game.players.keys()])
    for (const [id, n] of Object.entries(hand.points)) { const player = game.players.get(id); if (player) player.score += n }
  }
  function afterVerdict(game) {
    const hand = game.hand
    if (!hand.result) return startTurn(game)
    if (hand.practice) return finishPractice(game)
    finish(game)
  }
  function finish(game) {
    const hand = game.hand
    clearGameTimers(game)
    hand.deadline = null
    game.status = 'complete'
    game.handsPlayed = hand.n
    game.history.push({
      n: hand.n, civilian: hand.words.civilian, odd: hand.words.odd, category: hand.category, impostorId: hand.impostorId,
      winner: hand.result.winner, reason: hand.result.reason, ejectedId: hand.result.ejectedId ?? null, points: hand.points,
      clues: hand.clues.filter((clue) => clue.text).length, meetings: hand.meetings.length,
    })
    event(game, 'complete', { winner: hand.result.winner })
  }
  // The host ended it, or the impostor left: show the words, and nobody scores.
  function abandon(game, reason) {
    const hand = game.hand
    if (!hand || hand.result) return
    hand.result = { winner: null, reason }
    hand.points = {}
    if (hand.practice) return endTutorial(game)
    finish(game)
  }

  // ---------- Practice round ----------
  function beginPractice(game) {
    beginTutorial(game, ODD_TUTORIAL_STEPS)
    game.practice = { done: false }
    deal(game, { practice: true })
  }
  // The step is read off the game, so the coach always matches the screen.
  function practiceStep(game) {
    const hand = game.hand
    if (!game.practice || game.practice.done || !hand) return 'done'
    return ODD_TUTORIAL_STEPS.includes(hand.phase) ? hand.phase : 'done'
  }
  // After the practice's verdict: without a host, the real game is dealt a few seconds later; with one, the host
  // deals it.
  function finishPractice(game) {
    if (!game.hostless) return endTutorial(game)
    game.practice.done = true
    clearGameTimers(game)
    game.hand.deadline = Date.now() + ODD_TIMES.practiceEndMs
    game.hand.phaseMs = ODD_TIMES.practiceEndMs
    TIMERS.practiceEnd(game, ODD_TIMES.practiceEndMs)
    event(game, 'practiceDone')
  }
  // Out of the practice (played through, skipped by the host or voted off) and into the real game, with new words.
  function endTutorial(game) {
    if (!leaveTutorial(game)) return
    clearGameTimers(game)
    game.practice = null
    for (const player of game.players.values()) player.score = 0
    deal(game)
    emitGame(game)
  }

  // ---------- Players coming and going ----------
  // A player left (after the reconnect grace period) or was kicked: don't wait for them.
  function recheck(game) {
    const hand = game.hand
    if (game.status !== 'playing' || !hand) return
    if (hand.phase === 'word') checkReady(game)
    else if (hand.phase === 'clue') { if (hand.queue[0] && !isLive(game, hand.queue[0])) passTurn(game); else checkCalls(game) }
    else if (hand.phase === 'meeting') checkVotes(game)
  }
  function playerLeft(game, playerId) {
    const player = game.players.get(playerId)
    if (!player || player.socketId) return
    recheck(game)
    emitGame(game)
  }
  function removeFromHand(game, playerId) {
    const hand = game.hand
    if (!hand || hand.result) return
    if (playerId === hand.impostorId) return abandon(game, 'left')
    const wasUp = hand.phase === 'clue' && hand.queue[0] === playerId
    hand.order = hand.order.filter((id) => id !== playerId)
    hand.queue = hand.queue.filter((id) => id !== playerId)
    hand.ready = hand.ready.filter((id) => id !== playerId)
    hand.calls = hand.calls.filter((id) => id !== playerId)
    if (hand.meeting) {
      // Their vote goes, and so do the votes for them: those players vote again.
      for (const [voter, target] of Object.entries(hand.meeting.votes)) if (voter === playerId || target === playerId) delete hand.meeting.votes[voter]
    }
    if (wasUp) startTurn(game)
  }

  // A host's Next only counts on the step it was tapped on, so a double tap can't skip two turns.
  const nextStep = (game) => `${game.hand?.n ?? '-'}:${game.hand?.step ?? 0}${game.practice?.done ? ':done' : ''}`
  function hostAction(game, action, payload) {
    const hand = game.hand, playing = game.status === 'playing' && hand
    if (action === 'start' && game.status === 'lobby' && liveIds(game).length >= MIN_PLAYERS) {
      game.status = 'playing'
      if (game.config.tutorial) beginPractice(game); else deal(game)
    }
    if (action === 'next' && playing && payload.at != null && payload.at !== nextStep(game)) return emitGame(game)
    if (action === 'next' && playing) {
      if (game.practice?.done) return endTutorial(game)
      if (hand.phase === 'word') startClues(game)
      else if (hand.phase === 'clue') passTurn(game)
      else if (hand.phase === 'meeting') closeMeeting(game)
      else if (hand.phase === 'verdict') afterVerdict(game)
    }
    if (action === 'meeting' && playing && hand.phase === 'clue') startMeeting(game, 'host', false)
    if (action === 'skip' && playing && inTutorial(game)) return endTutorial(game)
    if (action === 'endGame' && playing && !inTutorial(game)) abandon(game, 'ended')
    if (action === 'adjustScore') { const player = game.players.get(payload.playerId), amount = Math.trunc(Number(payload.amount)); if (player && Number.isFinite(amount)) player.score += amount }
    if (action === 'renamePlayer') { const player = game.players.get(payload.playerId), name = text(payload.name, 20); if (player && name) player.name = name }
    if (action === 'kickPlayer') {
      const player = game.players.get(payload.playerId)
      if (player) {
        cancelLeave(game.code, player.id)
        const socket = io.sockets.sockets.get(player.socketId)
        socket?.leave(game.code); socket?.emit('player:kicked')
        game.players.delete(player.id)
        if (game.status === 'playing') removeFromHand(game, player.id)
        recheck(game)
        // One fewer player can carry a vote to skip the practice.
        if (skipCarried(game)) return endTutorial(game)
      }
    }
    // Another game in the same room: back to the lobby (so new players can join), scores kept, no practice.
    if (action === 'replay' && game.status === 'complete') {
      clearGameTimers(game)
      Object.assign(game, { status: 'lobby', hand: null, tutorial: null, practice: null, lastEvent: null, config: { ...game.config, tutorial: false } })
      touch(game)
    }
    emitGame(game)
  }

  function register(socket) {
    const reply = (game, ack, result) => { ack?.(result); if (result.ok) emitGame(game) }
    const player = (name, run) => socket.on(name, (data, ack) => {
      const { code, playerId } = data ?? {} // a null payload mustn't throw
      const game = oddGame(code)
      if (!isLive(game, playerId, socket)) return ack?.({ ok: false, error: 'You’re not in this game.' })
      reply(game, ack, run(game, playerId, data))
    })
    // A phone's own word; asked for again whenever privateRev goes up.
    socket.on('oddone:me', (data, ack) => {
      const { code, playerId } = data ?? {}
      const game = oddGame(code)
      if (!isLive(game, playerId, socket)) return ack?.({ ok: false })
      ack?.({ ok: true, rev: game.privateRev, ...privateView(game, playerId) })
    })
    // Both words and the impostor: only for a hosted game's controller (never the TV, which everyone can see).
    socket.on('oddone:secret', (data, ack) => {
      const { code } = data ?? {}
      const game = oddGame(code)
      if (!game || game.hostless || socket.data.controllerGame !== code || socket.id === game.hostSocketId) return ack?.({ ok: false })
      ack?.({ ok: true, rev: game.privateRev, ...secretView(game) })
    })
    player('oddone:ready', (game, playerId) => ready(game, playerId))
    player('oddone:clue', (game, playerId, data) => giveClue(game, playerId, data.text))
    player('oddone:call', (game, playerId) => callMeeting(game, playerId))
    player('oddone:vote', (game, playerId, data) => vote(game, playerId, String(data.target ?? '')))
  }

  return { MAX_PLAYERS, TIMERS, maxPlayers, fullMessage, makeGame, publicGame, playerJoined, playerLeft, hostAction, register, endTutorial, nextStep, privateView, secretView }
}
