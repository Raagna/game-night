// Deep Cut — the nichest valid answer wins. The TV shows a category ("A Pixar film"), everyone types an answer on
// their phone, and each answer is scored by how few people read its English Wikipedia article in a year:
// Luxo Jr. beats Toy Story.
//
// A round: answer (30 s; you can change your answer until the time's up or everyone's in) → judge (only if someone
// gave an answer that isn't on the list: the host rules on it, or without a host the other players vote thumbs up or
// down) → reveal (the TV lists the answers from most to least read, with a bar for each) → the next round.
//
// Scoring (pointsFor): points rise as views fall, on a log scale between CAP_VIEWS (POINTS.min) and FLOOR_VIEWS
// (POINTS.max), so 40 K against 4 M is a big gap but 4 M against 5 M isn't. Anything under the floor scores the same
// as the floor: a valid answer counts, but digging for a stub gains nothing more. Players with the same answer split
// its points. An off-list answer that's accepted counts as the category's least-read answer. A wrong answer scores
// POINTS.wrong and a blank one 0, so wild guesses don't pay.
//
// The setup deals each round's category from public/data/deepcut-pack.json (built by scripts/build-deepcut-pack.py)
// and sends it here; nothing is looked up during a game.
//
// Practice round (the tutorial; see docs/tutorial.md): one easy category, with nothing scoring. The coach text is
// DEEPCUT_COACH in src/deepcut/DeepCut.jsx. No node: imports, because the screens import this file too.
import { normalizeAnswer, editDistance } from './text.js'
import { beginTutorial, setTutorialStep, endTutorial as leaveTutorial, inTutorial, skipCarried } from './tutorial.js'

export const DEEPCUT_TIMES = { answerMs: 30000, judgeMs: 20000, revealBaseMs: 7000, revealRowMs: 1400, revealMaxMs: 26000, practiceEndMs: 8000 }
export const POINTS = { max: 100, min: 5, wrong: -10 }
export const FLOOR_VIEWS = 1000
export const CAP_VIEWS = 10_000_000
export const ROUND_COUNTS = [5, 8, 12]
export const MAX_ANSWER_LENGTH = 60
export const DEEPCUT_TUTORIAL_STEPS = ['answer', 'judge', 'reveal', 'done']
const MAX_ENTRIES = 300
const MAX_PLAYERS = 12

// ---------- Scoring and matching (shared with the screens) ----------
export function pointsFor(views) {
  const v = Math.min(CAP_VIEWS, Math.max(FLOOR_VIEWS, Number(views) || 0))
  const share = (Math.log10(CAP_VIEWS) - Math.log10(v)) / (Math.log10(CAP_VIEWS) - Math.log10(FLOOR_VIEWS))
  return Math.max(POINTS.min, Math.round(POINTS.max * share))
}
// How answers are compared. + and # are kept as words, so "C++" and "C#" aren't both "C".
const normalize = (text) => normalizeAnswer(String(text ?? '').replace(/\+/g, ' plus ').replace(/#/g, ' sharp '))
// A name's spellings: as written and without any "(…)" part, normalized the way answers are.
const variants = (name) => [...new Set([name, name.replace(/\([^)]*\)/g, ' ')].map(normalize).filter(Boolean))]
// Every spelling of every entry, worked out once per category: [its own name's, its own and its other names'].
const spellings = new WeakMap()
function spellingsOf(entries) {
  if (!spellings.has(entries)) spellings.set(entries, [entries.map((entry) => variants(entry.name)), entries.map((entry) => [entry.name, ...entry.others].flatMap(variants))])
  return spellings.get(entries)
}
const digits = (text) => text.replace(/\D/g, '')
// Which entry an answer names: an exact spelling first (so "Toy Story" never lands on "Toy Story 2"), an entry's own
// name before another's other names, then the nearest miss of a letter or two ("Soth Carolina" is South Carolina, not
// North), which must keep the same numbers ("Toy Story 5" isn't "Toy Story 4"). -1 when none.
export function matchEntry(entries, text) {
  const given = normalize(text)
  if (!given) return -1
  const [names, keys] = spellingsOf(entries)
  for (const lists of [names, keys]) { const exact = lists.findIndex((list) => list.includes(given)); if (exact >= 0) return exact }
  const misses = keys.map((list) => Math.min(...list.map((key) => {
    if (/^\d+$/.test(key) || digits(key) !== digits(given)) return Infinity
    const allowed = key.length >= 12 ? 2 : key.length >= 5 ? 1 : 0
    if (!allowed || Math.abs(given.length - key.length) > allowed) return Infinity
    const distance = editDistance(given, key)
    return distance <= allowed ? distance : Infinity
  })))
  const nearest = Math.min(...misses)
  return nearest === Infinity ? -1 : misses.indexOf(nearest)
}

const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
export function cleanCategory(raw) {
  const prompt = text(raw?.prompt, 80)
  const entries = (Array.isArray(raw?.entries) ? raw.entries : []).slice(0, MAX_ENTRIES).map((entry) => {
    const [name, views, others] = Array.isArray(entry) ? entry : [entry?.name, entry?.views, entry?.others]
    const clean = text(name, 80), count = Math.trunc(Number(views))
    if (!clean || !(count >= 0)) return null
    return { name: clean, views: count, others: (Array.isArray(others) ? others : []).slice(0, 12).map((o) => text(o, 60)).filter(Boolean) }
  }).filter(Boolean).sort((a, b) => b.views - a.views)
  if (!prompt || entries.length < 3) return null
  return { id: text(raw?.id, 40) || prompt, prompt, entries }
}
function cleanConfig(config) {
  const rounds = (Array.isArray(config?.rounds) ? config.rounds : []).slice(0, 15).map(cleanCategory).filter(Boolean)
  if (!rounds.length) throw new Error('A game needs at least one category.')
  const practice = cleanCategory(config?.practice)
  return { rounds, practice, hostless: !!config?.hostless, tutorial: !!config?.tutorial && !!practice }
}

export function createDeepCutGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave }) {
  const cutGame = (code) => { const game = games.get(code); return game?.kind === 'deepcut' ? game : undefined }
  const isLive = (game, playerId, socket) => { const player = game?.players.get(playerId); return !!player?.socketId && (!socket || player.socketId === socket.id) }
  const connectedIds = (game) => [...game.players.values()].filter((p) => p.socketId).map((p) => p.id)
  const event = (game, type, extra = {}) => {
    game.eventSeq = (game.eventSeq || 0) + 1
    game.lastEvent = { id: game.eventSeq, type, at: Date.now(), ...extra }
    game.recentEvents = [...(game.recentEvents || []).slice(-7), game.lastEvent]
  }

  function makeGame(code, rawConfig) {
    const config = cleanConfig(rawConfig)
    return { kind: 'deepcut', code, status: 'lobby', hostSocketId: null, hostless: config.hostless, players: new Map(), config, rounds: config.rounds, index: 0, round: null, history: [], lastEvent: null, tutorial: null, practice: null }
  }
  function playerJoined() {}

  // ---------- What the screens see ----------
  // While answering, only who's in; the answers themselves come out at the judge (off-list ones) and the reveal.
  function publicRound(game) {
    const round = game.round, phase = round.phase
    return {
      phase, deadline: round.deadline, total: round.total, prompt: round.category.prompt, categoryId: round.category.id, size: round.category.entries.length,
      answered: Object.keys(round.answers), at: nextAt(game),
      judging: phase === 'judge' ? round.judging.map(({ key, text, by, ruling, up, down }) => ({ key, text, by, ruling, up: up.length, down: down.length, votes: Object.fromEntries([...up.map((id) => [id, true]), ...down.map((id) => [id, false])]) })) : null,
      result: phase === 'reveal' ? round.result : null,
    }
  }
  function publicGame(game) {
    if (inTutorial(game)) setTutorialStep(game, practiceStep(game))
    return {
      kind: 'deepcut', code: game.code, status: game.status, hostless: game.hostless, hostConnected: !!game.hostSocketId,
      index: game.index, roundCount: game.rounds.length,
      players: [...game.players.values()].map(({ socketId, ...player }) => ({ ...player, connected: !!socketId })),
      round: game.round && publicRound(game), practice: game.practice ? { done: game.practice.done } : null,
      history: game.status === 'complete' ? game.history : null,
      serverNow: Date.now(), lastEvent: game.lastEvent, events: game.recentEvents || [],
    }
  }

  // ---------- Clocks ----------
  const TIMERS = {
    phase: (game, ms) => { const round = game.round, phase = round?.phase; schedule(game, 'deepcut', ms, () => { if (game.round === round && round.phase === phase && game.status === 'playing') { advance(game); emitGame(game) } }, 'phase') },
    practiceEnd: (game, ms) => schedule(game, 'deepcut', ms, () => endTutorial(game), 'practiceEnd'),
  }
  function setPhase(game, phase, ms) {
    game.round.phase = phase
    game.round.deadline = ms ? Date.now() + ms : null
    game.round.total = ms || null // the clock's full length, since a reveal's depends on how many answers it shows
    clearGameTimers(game)
    if (ms) TIMERS.phase(game, ms)
  }

  // ---------- Rounds ----------
  function startRound(game, category = game.rounds[game.index]) {
    game.round = { category, answers: {}, judging: [], result: null, phase: 'answer', deadline: null, total: null }
    event(game, 'round')
    setPhase(game, 'answer', DEEPCUT_TIMES.answerMs)
  }
  function answer(game, playerId, raw) {
    const round = game.round
    if (game.status !== 'playing' || round?.phase !== 'answer') return { ok: false, error: 'Answers are closed.' }
    const given = text(raw, MAX_ANSWER_LENGTH)
    if (!normalize(given)) return { ok: false, error: 'Type an answer first.' }
    const first = !round.answers[playerId]
    round.answers[playerId] = given
    if (first) event(game, 'answered', { playerId })
    if (connectedIds(game).every((id) => round.answers[id])) closeAnswers(game)
    return { ok: true }
  }
  // Time's up (or everyone's in): match every answer; off-list ones go to the judge first.
  function closeAnswers(game) {
    const round = game.round, entries = round.category.entries
    round.matched = {}
    const pending = new Map()
    for (const [playerId, given] of Object.entries(round.answers)) {
      const index = matchEntry(entries, given)
      if (index >= 0) { round.matched[playerId] = index; continue }
      const key = normalize(given)
      if (!pending.has(key)) pending.set(key, { key, text: given, by: [], ruling: null, up: [], down: [] })
      pending.get(key).by.push(playerId)
    }
    round.judging = [...pending.values()]
    if (!round.judging.length) return reveal(game)
    // Alone without a host there's nobody to ask: off-list answers simply don't count.
    if (game.hostless && !connectedIds(game).some((id) => round.judging.some((item) => !item.by.includes(id)))) return reveal(game)
    event(game, 'judge')
    setPhase(game, 'judge', game.hostless ? DEEPCUT_TIMES.judgeMs : null)
  }
  const accepted = (item) => item.ruling ?? (item.up.length > item.down.length)
  function judgeDone(game) {
    const round = game.round
    if (!game.hostless) return round.judging.every((item) => item.ruling != null)
    const live = connectedIds(game)
    return round.judging.every((item) => live.filter((id) => !item.by.includes(id)).every((id) => item.up.includes(id) || item.down.includes(id)))
  }
  function award(game, playerId, points) {
    const player = game.players.get(playerId)
    if (!player || !points || inTutorial(game)) return
    player.score += points
  }
  function reveal(game) {
    const round = game.round, entries = round.category.entries, least = entries[entries.length - 1]
    const rows = new Map(), wrong = []
    for (const [playerId, index] of Object.entries(round.matched)) {
      if (!rows.has(index)) rows.set(index, { name: entries[index].name, views: entries[index].views, by: [], offList: false })
      rows.get(index).by.push(playerId)
    }
    for (const item of round.judging) {
      if (accepted(item)) rows.set(`off:${item.key}`, { name: item.text, views: least.views, by: item.by, offList: true })
      else wrong.push({ text: item.text, by: item.by })
    }
    const list = [...rows.values()].sort((a, b) => b.views - a.views || a.offList - b.offList)
    for (const row of list) {
      row.points = Math.round(pointsFor(row.views) / row.by.length)
      for (const id of row.by) award(game, id, row.points)
    }
    for (const item of wrong) for (const id of item.by) award(game, id, POINTS.wrong)
    const given = new Set(Object.values(round.matched))
    // Two answers nobody gave, for the reveal: the best-known, and the least-read one over the floor.
    const unsaid = entries.map((entry, i) => ({ ...entry, i })).filter((entry) => !given.has(entry.i))
    const deeper = [...unsaid].reverse().find((entry) => entry.views >= FLOOR_VIEWS) || unsaid.at(-1)
    round.result = {
      rows: list, wrong: wrong.map((item) => ({ ...item, points: POINTS.wrong })),
      blank: connectedIds(game).filter((id) => !round.answers[id]),
      top: entries[0].views, famous: unsaid[0] ? { name: unsaid[0].name, views: unsaid[0].views } : null,
      deeper: deeper && deeper !== unsaid[0] ? { name: deeper.name, views: deeper.views } : null,
    }
    if (!inTutorial(game)) game.history.push({ prompt: round.category.prompt, best: list.at(-1) ? { name: list.at(-1).name, views: list.at(-1).views, by: list.at(-1).by, offList: list.at(-1).offList } : null })
    event(game, 'reveal', { rows: list.length })
    const ms = Math.min(DEEPCUT_TIMES.revealMaxMs, DEEPCUT_TIMES.revealBaseMs + DEEPCUT_TIMES.revealRowMs * (list.length + wrong.length))
    setPhase(game, 'reveal', game.hostless || inTutorial(game) ? ms : null)
  }
  // The phase clock ran out, or the host tapped Next.
  function advance(game) {
    const phase = game.round.phase
    if (phase === 'answer') return closeAnswers(game)
    if (phase === 'judge') return reveal(game)
    if (phase === 'reveal') return inTutorial(game) ? practiceDone(game) : nextRound(game)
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
    return round.phase === 'answer' ? 'answer' : round.phase === 'judge' ? 'judge' : 'reveal'
  }
  // After the practice's chart has had its time (or the host's tap), the "done" step; hostless, round one follows by itself.
  function practiceDone(game) {
    clearGameTimers(game)
    game.practice.done = true
    game.round.deadline = game.hostless ? Date.now() + DEEPCUT_TIMES.practiceEndMs : null
    game.round.total = game.hostless ? DEEPCUT_TIMES.practiceEndMs : null
    if (game.hostless) TIMERS.practiceEnd(game, DEEPCUT_TIMES.practiceEndMs)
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
    if (!player || player.socketId || game.status !== 'playing') return
    const round = game.round, live = connectedIds(game)
    // One fewer phone to wait for.
    if (round.phase === 'answer' && live.length && live.every((id) => round.answers[id])) closeAnswers(game)
    else if (round.phase === 'judge' && game.hostless && judgeDone(game)) reveal(game)
    emitGame(game)
  }

  // Hostless: a thumbs vote on someone else's off-list answer. A second tap the same way takes it back.
  function vote(game, playerId, key, up) {
    const round = game.round
    if (game.status !== 'playing' || round?.phase !== 'judge' || !game.hostless) return { ok: false, error: 'There’s nothing to vote on.' }
    const item = round.judging.find((i) => i.key === key)
    if (!item) return { ok: false, error: 'That answer’s gone.' }
    if (item.by.includes(playerId)) return { ok: false, error: 'You can’t vote on your own answer.' }
    const was = item.up.includes(playerId) ? true : item.down.includes(playerId) ? false : null
    item.up = item.up.filter((id) => id !== playerId); item.down = item.down.filter((id) => id !== playerId)
    if (was !== !!up) (up ? item.up : item.down).push(playerId)
    if (judgeDone(game)) reveal(game)
    return { ok: true }
  }

  function nextAt(game) { return `${inTutorial(game) ? 'practice' : game.index}:${game.round?.phase}${game.practice?.done ? ':done' : ''}` }
  function hostAction(game, action, payload = {}) {
    const round = game.round, playing = game.status === 'playing' && round
    if (action === 'start' && game.status === 'lobby' && connectedIds(game).length >= 1) {
      game.status = 'playing'; game.index = 0
      if (game.config.tutorial) { beginTutorial(game, DEEPCUT_TUTORIAL_STEPS); game.practice = { done: false }; startRound(game, game.config.practice) } else startRound(game)
    }
    if (action === 'next' && playing && (payload.at == null || payload.at === nextAt(game))) {
      if (inTutorial(game) && game.practice.done) endTutorial(game); else advance(game)
    }
    // The host's ruling on an off-list answer: ok true accepts it, false turns it down, null takes the ruling back.
    if (action === 'judge' && playing && round.phase === 'judge' && !game.hostless) {
      const item = round.judging.find((i) => i.key === payload.key)
      if (item) { item.ruling = payload.ok == null ? null : !!payload.ok; if (judgeDone(game)) reveal(game) }
    }
    if (action === 'skip' && playing) { if (inTutorial(game)) return endTutorial(game); nextRound(game) }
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
        if (playing && round.phase === 'answer') { delete round.answers[player.id]; const live = connectedIds(game); if (live.length && live.every((id) => round.answers[id])) closeAnswers(game) }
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
    socket.on('deepcut:answer', ({ code, playerId, text: given } = {}, ack) => {
      const game = cutGame(code)
      if (!isLive(game, playerId, socket)) return ack?.({ ok: false, error: 'You’re not in this game.' })
      const result = answer(game, playerId, given)
      ack?.(result)
      if (result.ok) emitGame(game)
    })
    socket.on('deepcut:vote', ({ code, playerId, key, up } = {}, ack) => {
      const game = cutGame(code)
      if (!isLive(game, playerId, socket)) return ack?.({ ok: false, error: 'You’re not in this game.' })
      const result = vote(game, playerId, key, up)
      ack?.(result)
      if (result.ok) emitGame(game)
    })
  }

  return { MAX_PLAYERS, TIMERS, makeGame, publicGame, playerJoined, playerLeft, hostAction, register, endTutorial }
}
