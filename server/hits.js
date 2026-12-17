// Shortest Clip — bid on how few seconds of a hit you need to name it.
//
// A round, step by step:
// 1. Pick: the picking player (taking turns) chooses a genre ("Pop", "Hip-Hop", or All genres) and a year on their
//    phone. The song stays secret, even from them: the server deals one of that year's Billboard Year-End Hot 100 in
//    that genre that this game hasn't played (public/data/hits-pack.json, built by scripts/build-hits-pack.py).
// 2. Loading: the server asks Deezer for the song's 30-second preview (lookup, given by server/index.js). A song
//    with no preview is swapped for another from the same pick.
// 3. Bidding: opens at MAX_BID (30) seconds, the length of a preview: "I can name that song in N seconds". Anyone can bid lower on their phone, 1 to MAX_BID seconds.
//    Each bid restarts a short "going, going" clock; when it runs out, the lowest bidder has to name it. With no bid
//    in the first bidOpenMs, the song goes straight to an open round.
// 4. Countdown: 3, 2, 1.
// 5. Solo: the TV plays the clip from the top for exactly the bid, then stops. The bidder can type from the start of
//    the clip until typeMs after it stops. Right: pointsForBid(bid), 50 for every second under 31 (1500 for one second, 50 for thirty). Wrong,
//    or out of time: they lose what it was worth, missPoints(bid) (at least 100), and the song goes to the others.
// 6. Steal (or the open round): the clip plays from the top for everyone else, as long as the preview runs. One
//    buzz at a time: the song and the clock stop while that player types. Right: stealPoints, by how much of the song they'd
//    heard when they buzzed (the bid's seconds count as heard): what a bid that long is worth, halved after a miss
//    (the open round, with no bid, pays it in full). Wrong: POINTS.wrong and
//    out of the round. Everyone still in can press Skip; once all of them have, the answer comes up.
// 7. Answer: the song, the artist, the year and its place on the chart, with the cover and a link to the track on
//    Deezer. The clip plays on under it. The next round starts by itself after answerMs, with or without a host (whose
//    Next goes straight on). Replay (replayClip, from the TV or the controller) plays it from the top again, for exactly
//    the winning bid if there was one, and holds the answer up long enough to hear it.
//    Replay works in the solo too, the whole time the bidder is guessing: they hear their seconds again from the top and get at least
//    SOLO_REPLAY_TYPE_MS to type after.
//
// The clip's volume is the game's (volume, 0 to 100), so the controller can turn the TV up or down from the sofa.
//
// The answer is the song's title. A parenthesis can be left out ("Satisfaction"), and "by" and the artist after it are
// fine ("Careless Whisper by George Michael").
//
// Hosted and hostless games play the same on the phones; with a host, the controller moves on from each answer and
// can skip a round.
//
// Nothing here imports node: modules, because the screens import the constants straight from this file.
import { answersMatch, normalizeAnswer } from './text.js'

export const HITS_TIMES = { pickMs: 25000, loadMs: 10000, bidOpenMs: 12000, goingMs: 5000, countdownMs: 3000, typeMs: 15000, stealMs: 32000, stealTypeMs: 12000, answerMs: 5000 }
export const MAX_BID = 30
export const POINTS = { wrong: -100, minMiss: -100 }
export const BID_STEP_POINTS = 50
export const pointsForBid = (seconds) => (MAX_BID + 1 - seconds) * BID_STEP_POINTS
// A bidder who misses loses what the bid was worth, and never less than 100.
export const missPoints = (bid) => Math.min(POINTS.minMiss, -pointsForBid(bid))
// How much of the song a stealer had heard when they buzzed, in whole seconds: the clip so far, or the bid if that's
// more (they heard the bidder's seconds too), 1 to MAX_BID.
export const heardSeconds = (bid, elapsedMs) => Math.min(MAX_BID, Math.max(1, bid || 0, Math.ceil(Math.max(0, elapsedMs) / 1000)))
// A right steal: what a bid of that many seconds is worth, halved after a miss (the open round pays it in full).
export const stealPoints = (seconds, afterMiss) => (afterMiss ? pointsForBid(seconds) / 2 : pointsForBid(seconds))
export const ROUND_COUNTS = [6, 10, 15]
export const ALL_GENRES = 'All genres'
export const GENRES = ['Pop', 'Hip-Hop', 'Rock', 'R&B & Soul', 'Country', 'Dance']
export const MAX_ANSWER_LENGTH = 80
export const DEFAULT_VOLUME = 90
// Without a host, a replay keeps the answer up for the clip plus this long.
export const REPLAY_TAIL_MS = 4000
// A replay while the bidder is guessing leaves them at least this long to type once it ends.
export const SOLO_REPLAY_TYPE_MS = 8000
export const DEEZER_HOST = 'https://api.deezer.com/'
const MAX_PLAYERS = 10
const PREVIEW_MS = 30000
const MAX_TRIES = 4

const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

// ---------- The pack ----------
// A pack row: [year, rank, title, artist, deezer id, genre, [other titles]].
export function songsFromPack(pack) {
  return (Array.isArray(pack?.songs) ? pack.songs : []).map(([year, rank, title, artist, id, genre, names]) => ({
    year: Math.trunc(Number(year)), rank: Math.trunc(Number(rank)), title: text(title, 120), artist: text(artist, 160), id: Math.trunc(Number(id)), genre: text(genre, 20),
    names: (Array.isArray(names) ? names : []).map((n) => text(n, 120)).filter(Boolean),
  })).filter((s) => s.year && s.title && s.id > 0)
}
const inGenre = (song, genre) => genre === ALL_GENRES || song.genre === genre

// ---------- Answers ----------
// How a title is compared, on top of answersMatch's own rules (case, accents, punctuation, a typo or two): a leading
// "the" and anything in brackets don't count, nor does "featuring ..." or "by <artist>" at the end of what's typed.
const titleForm = (value) => normalizeAnswer(text(value, 160)).replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s+(feat\.?|featuring|ft\.?)\s.*$/, '').replace(/^the\s+/, '').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim()
export function answerIsRight(song, answer) {
  const typed = text(answer, MAX_ANSWER_LENGTH)
  const tries = [typed, typed.replace(/\s+by\s+.*$/i, ''), typed.replace(/^.*?\s+-\s+/, '')].map(titleForm).filter(Boolean)
  const forms = [song.title, ...(song.names || [])].map(titleForm).filter(Boolean)
  return tries.some((given) => forms.some((form) => answersMatch(given, form)))
}

export function createHitsGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave, songs = [], lookup = async () => null, random = Math.random }) {
  const hitsGame = (code) => { const game = games.get(code); return game?.kind === 'hits' ? game : undefined }
  const isLive = (game, playerId, socket) => { const player = game?.players.get(playerId); return !!player?.socketId && (!socket || player.socketId === socket.id) }
  const connected = (game) => [...game.players.values()].filter((player) => player.socketId)
  const event = (game, type, extra = {}) => {
    game.eventSeq = (game.eventSeq || 0) + 1
    game.lastEvent = { id: game.eventSeq, type, at: Date.now(), ...extra }
    game.recentEvents = [...(game.recentEvents || []).slice(-7), game.lastEvent]
  }

  function cleanConfig(config) {
    const years = songs.map((s) => s.year), first = Math.min(...years), last = Math.max(...years)
    const clampYear = (value, fallback) => { const n = Math.trunc(Number(value)); return Number.isFinite(n) ? Math.min(last, Math.max(first, n)) : fallback }
    let from = clampYear(config?.yearFrom, first), to = clampYear(config?.yearTo, last)
    if (from > to) [from, to] = [to, from]
    const rounds = ROUND_COUNTS.includes(Number(config?.rounds)) ? Number(config.rounds) : 10
    if (!songs.some((s) => s.year >= from && s.year <= to)) throw new Error('There are no songs for those years.')
    return { rounds, yearFrom: from, yearTo: to, hostless: !!config?.hostless }
  }
  function makeGame(code, rawConfig) {
    if (!songs.length) throw new Error('The song pack isn’t on this server.')
    const config = cleanConfig(rawConfig)
    return { kind: 'hits', code, status: 'lobby', hostSocketId: null, hostless: config.hostless, players: new Map(), config, index: 0, round: null, pickTurn: 0, played: [], history: [], lastEvent: null, volume: DEFAULT_VOLUME }
  }
  function playerJoined() {}

  // ---------- What the picker can choose ----------
  // Every genre with the years (in the game's range) that still have a song this game hasn't played.
  function menuFor(game) {
    const played = new Set(game.played), out = {}
    for (const genre of [ALL_GENRES, ...GENRES]) {
      const years = new Set(songs.filter((s) => s.year >= game.config.yearFrom && s.year <= game.config.yearTo && inGenre(s, genre) && !played.has(s.id)).map((s) => s.year))
      if (years.size) out[genre] = [...years].sort((a, b) => a - b)
    }
    return out
  }
  const candidates = (game, genre, year) => { const played = new Set(game.played); return songs.filter((s) => s.year === year && inGenre(s, genre) && !played.has(s.id)) }

  // ---------- What the screens see ----------
  // Nothing that names the song before the answer, and never the clip's link (the TV asks /hits/clip for it).
  function publicRound(game) {
    const round = game.round, revealed = round.phase === 'answer' || game.status === 'complete'
    const statuses = Object.fromEntries(Object.entries(round.players).map(([id, p]) => [id, { state: p.state, points: p.points ?? null, ...(revealed ? { guess: p.guess ?? null, heard: p.heard ?? null } : {}), ...(p.state === 'typing' ? { until: p.until, worth: p.worth ?? null } : {}) }]))
    return {
      phase: round.phase, deadline: round.deadline, picker: round.picker, genre: round.genre, year: round.year, notice: round.notice || null,
      menu: round.phase === 'pick' ? menuFor(game) : null,
      bid: round.bid, bidder: round.bidder, bids: round.bids, solo: round.solo,
      playAt: round.playAt, playMs: round.playMs, pausedAt: round.pausedAt ?? null, pausedLeft: round.pausedLeft ?? null,
      clipSeq: clipFor(game) ? round.seq : null, replays: round.replays || 0, replayMs: ['answer', 'solo'].includes(round.phase) && round.bid ? round.bid * 1000 : null,
      players: statuses, skips: round.skips, closed: !!round.closed,
      answer: revealed && round.song ? { title: round.song.title, artist: round.song.artist, year: round.song.year, rank: round.song.rank, genre: round.song.genre, cover: round.clip?.cover || null, link: round.clip?.link || null, skipped: !!round.skipped } : null,
    }
  }
  function publicGame(game) {
    return {
      kind: 'hits', code: game.code, status: game.status, hostless: game.hostless, hostConnected: !!game.hostSocketId,
      yearFrom: game.config.yearFrom, yearTo: game.config.yearTo, index: game.index, roundCount: game.config.rounds,
      players: [...game.players.values()].map(({ socketId, ...player }) => ({ ...player, connected: !!socketId })),
      round: game.round && publicRound(game), volume: game.volume ?? DEFAULT_VOLUME,
      history: game.status === 'complete' ? game.history : null,
      serverNow: Date.now(), lastEvent: game.lastEvent, events: game.recentEvents || [],
    }
  }
  // The preview the TV plays: from the countdown on (so it's loaded when the clip starts) to the end of the answer.
  function clipFor(game) {
    const round = game.round
    return game.status === 'playing' && round?.clip?.preview && ['countdown', 'solo', 'steal', 'answer'].includes(round.phase) ? round.clip.preview : null
  }

  // ---------- Clocks ----------
  // One clock for the phase and one for the earliest typing deadline. Each reads what it needs off the game, so a
  // restored game re-arms them the same way (see server/snapshot.js).
  const TIMERS = {
    phase: (game, ms) => { const round = game.round, phase = round?.phase; schedule(game, 'hits', ms, () => { if (game.round === round && round.phase === phase && game.status === 'playing') { advance(game); emitGame(game) } }, 'phase') },
    typing: (game, ms) => { const round = game.round; schedule(game, 'hitsTyping', ms, () => { if (game.round === round) { typingRanOut(game); emitGame(game) } }, 'typing') },
  }
  function setPhase(game, phase, ms) {
    const round = game.round
    round.phase = phase
    round.replays = 0 // Replay is once a phase
    round.deadline = ms ? Date.now() + ms : null
    if (ms) TIMERS.phase(game, ms)
  }
  function armTyping(game) {
    const typing = Object.values(game.round.players).filter((p) => p.state === 'typing')
    if (typing.length) TIMERS.typing(game, Math.max(0, Math.min(...typing.map((p) => p.until)) - Date.now()))
  }
  // A steal buzz stops the clip and the clock; they carry on once nobody is typing.
  function pauseClock(game) {
    const round = game.round, now = Date.now()
    round.pausedAt = now
    round.pausedLeft = round.deadline ? Math.max(0, round.deadline - now) : 0
    round.deadline = null
    clearGameTimers(game)
  }
  function resumeClock(game) {
    const round = game.round, now = Date.now()
    round.playAt += now - round.pausedAt
    round.deadline = now + round.pausedLeft
    round.pausedAt = null
    round.pausedLeft = null
    TIMERS.phase(game, round.deadline - now)
  }

  // ---------- The round ----------
  function nextPicker(game) {
    const ids = [...game.players.values()].map((p) => p.id), live = new Set(connected(game).map((p) => p.id))
    for (let i = 0; i < ids.length; i++) {
      const id = ids[(game.pickTurn + i) % ids.length]
      if (live.has(id)) { game.pickTurn = (game.pickTurn + i + 1) % ids.length; return id }
    }
    return null
  }
  function startRound(game) {
    clearGameTimers(game)
    game.round = { phase: 'pick', deadline: null, picker: nextPicker(game), genre: null, year: null, song: null, clip: null, seq: (game.round?.seq || 0) + 1, bid: null, bidder: null, bids: [], solo: null, playAt: null, playMs: null, pausedAt: null, pausedLeft: null, players: {}, skips: [], skipped: false, closed: false, notice: null }
    event(game, 'pick', { picker: game.round.picker })
    setPhase(game, 'pick', HITS_TIMES.pickMs)
  }
  // The picker's genre and year (or chance's, when the pick clock runs out). The song loads before bidding opens.
  function choose(game, genre, year) {
    const round = game.round
    if (round.phase !== 'pick' || !candidates(game, genre, year).length) return false
    round.genre = genre
    round.year = year
    round.notice = null
    clearGameTimers(game)
    setPhase(game, 'loading', HITS_TIMES.loadMs)
    load(game, round)
    return true
  }
  function chooseAtRandom(game) {
    const menu = menuFor(game), genres = Object.keys(menu)
    if (!genres.length) return finish(game)
    const genre = genres[Math.floor(random() * genres.length)], years = menu[genre]
    choose(game, genre, years[Math.floor(random() * years.length)])
  }
  // Tries the pick's songs in random order until Deezer has a preview for one. None: back to the pick.
  async function load(game, round) {
    const order = candidates(game, round.genre, round.year).map((s) => [random(), s]).sort((a, b) => a[0] - b[0]).map(([, s]) => s).slice(0, MAX_TRIES)
    for (const song of order) {
      let clip = null
      try { clip = await lookup(song.id) } catch {}
      if (game.round !== round || round.phase !== 'loading') return
      if (clip?.preview) {
        round.song = song
        round.clip = clip
        game.played.push(song.id)
        event(game, 'bidding')
        setPhase(game, 'bidding', HITS_TIMES.bidOpenMs)
        return emitGame(game)
      }
      game.played.push(song.id) // no preview: don't deal it again
    }
    if (game.round !== round || round.phase !== 'loading') return
    backToPick(game, 'That pick’s songs didn’t load. Pick again.')
    emitGame(game)
  }
  function backToPick(game, notice) {
    const round = game.round
    clearGameTimers(game)
    round.genre = null
    round.year = null
    round.notice = notice
    setPhase(game, 'pick', HITS_TIMES.pickMs)
  }
  function bid(game, playerId, seconds) {
    const round = game.round, n = Math.trunc(Number(seconds))
    if (game.status !== 'playing' || round?.phase !== 'bidding') return { ok: false, error: 'Bidding is closed.' }
    if (!Number.isFinite(n) || n < 1 || n > MAX_BID) return { ok: false, error: `Bid 1 to ${MAX_BID} seconds.` }
    if (round.bidder === playerId) return { ok: false, error: 'You have the lowest bid.' }
    if (round.bid != null && n >= round.bid) return { ok: false, error: `Bid under ${round.bid} seconds.` }
    round.bid = n
    round.bidder = playerId
    round.bids = [...round.bids, { playerId, seconds: n }]
    event(game, 'bid', { playerId, seconds: n })
    // One second is as low as it goes: nobody can beat it, so it's sold.
    if (n === 1) { clearGameTimers(game); setPhase(game, 'countdown', HITS_TIMES.countdownMs) } else setPhase(game, 'bidding', HITS_TIMES.goingMs)
    return { ok: true }
  }
  function startSolo(game) {
    const round = game.round, now = Date.now()
    round.solo = round.bidder
    round.playAt = now
    round.playMs = round.bid * 1000
    round.players[round.solo] = { state: 'typing', until: now + round.playMs + HITS_TIMES.typeMs }
    event(game, 'solo', { playerId: round.solo, seconds: round.bid })
    setPhase(game, 'solo', round.playMs + HITS_TIMES.typeMs)
    armTyping(game)
  }
  function startSteal(game) {
    const round = game.round, now = Date.now()
    clearGameTimers(game)
    round.playAt = now
    round.playMs = null
    round.skips = []
    round.closed = false
    event(game, 'steal', { open: !round.solo })
    setPhase(game, 'steal', HITS_TIMES.stealMs)
  }
  // Who can still buzz in a steal: connected, not the bidder, and neither right nor locked out.
  const stillIn = (game) => connected(game).filter((p) => p.id !== game.round.solo && !['right', 'wrong', 'missed'].includes(game.round.players[p.id]?.state))
  function checkDone(game) {
    const round = game.round
    if (round?.phase !== 'steal') return
    const left = stillIn(game)
    if (!left.length) return endRound(game)
    if (left.every((p) => round.skips.includes(p.id))) { round.skipped = true; endRound(game) }
  }
  function endRound(game) {
    const round = game.round
    clearGameTimers(game)
    round.pausedAt = null
    round.pausedLeft = null
    for (const p of Object.values(round.players)) if (p.state === 'typing') { p.state = 'cut'; delete p.until }
    if (round.song) game.history.push({ title: round.song.title, artist: round.song.artist, year: round.song.year, genre: round.genre, bid: round.bid, bidder: round.solo, skipped: round.skipped, players: Object.fromEntries(Object.entries(round.players).map(([id, p]) => [id, { state: p.state, points: p.points ?? null }])) })
    event(game, 'answer', { skipped: round.skipped })
    setPhase(game, 'answer', HITS_TIMES.answerMs)
  }
  // The phase clock ran out, or the host tapped Next.
  function advance(game) {
    const round = game.round
    if (round.phase === 'pick') chooseAtRandom(game)
    else if (round.phase === 'loading') backToPick(game, 'That song took too long to load. Pick again.')
    else if (round.phase === 'bidding') round.bid == null ? startOpen(game) : setPhase(game, 'countdown', HITS_TIMES.countdownMs)
    else if (round.phase === 'countdown') round.bidder && !round.solo ? startSolo(game) : startSteal(game)
    else if (round.phase === 'solo') { const mine = round.players[round.solo]; if (mine?.state === 'typing') missed(game, mine) }
    else if (round.phase === 'steal') {
      // Time's up, but let anyone mid-answer finish typing.
      if (Object.values(round.players).some((p) => p.state === 'typing')) { round.deadline = null; round.closed = true; clearGameTimers(game); armTyping(game) } else endRound(game)
    } else if (round.phase === 'answer') nextRound(game)
  }
  // Nobody bid: the clip plays for everyone after the countdown.
  function startOpen(game) { event(game, 'open'); setPhase(game, 'countdown', HITS_TIMES.countdownMs) }
  function missed(game, mine) {
    const round = game.round
    mine.state = 'missed'
    mine.points = missPoints(round.bid)
    delete mine.until
    award(game, round.solo, mine.points)
    event(game, 'wrong', { playerId: round.solo })
    if (connected(game).some((p) => p.id !== round.solo)) startSteal(game); else endRound(game)
  }
  function nextRound(game) {
    if (game.index < game.config.rounds - 1 && Object.keys(menuFor(game)).length) { game.index++; return startRound(game) }
    finish(game)
  }
  function finish(game) {
    clearGameTimers(game)
    game.status = 'complete'
    if (game.round) game.round.deadline = null
    event(game, 'complete')
  }

  // ---------- Answering ----------
  function award(game, playerId, points) {
    const player = game.players.get(playerId)
    if (player && points) player.score += points
  }
  function buzz(game, playerId) {
    const round = game.round
    if (game.status !== 'playing' || round?.phase !== 'steal' || round.closed) return { ok: false, error: 'Buzzing is closed.' }
    if (playerId === round.solo) return { ok: false, error: 'You had your turn. Watch the others try.' }
    if (round.players[playerId]) return { ok: false, error: round.players[playerId].state === 'typing' ? 'Type your answer!' : 'You’re done for this round.' }
    const answering = Object.keys(round.players).find((id) => round.players[id].state === 'typing')
    if (answering) return { ok: false, error: `${game.players.get(answering)?.name || 'Someone'} is answering. Wait for your turn.` }
    const now = Date.now(), heard = heardSeconds(round.solo ? round.bid : 0, round.closed ? Infinity : now - round.playAt)
    round.players[playerId] = { state: 'typing', until: now + HITS_TIMES.stealTypeMs, heard, worth: stealPoints(heard, !!round.solo) }
    round.skips = round.skips.filter((id) => id !== playerId)
    event(game, 'buzz', { playerId })
    if (!round.closed) pauseClock(game)
    armTyping(game)
    return { ok: true }
  }
  function answer(game, playerId, raw) {
    const round = game.round, mine = round?.players[playerId]
    if (game.status !== 'playing' || !['solo', 'steal'].includes(round?.phase) || mine?.state !== 'typing') return { ok: false, error: round?.phase === 'steal' ? 'Buzz in first.' : 'It’s not your turn to answer.' }
    const guess = text(raw, MAX_ANSWER_LENGTH)
    if (!guess) return { ok: false, error: 'Type an answer.' }
    mine.guess = guess
    delete mine.until
    const right = answerIsRight(round.song, guess)
    if (round.phase === 'solo') {
      if (!right) { missed(game, mine); return { ok: true, right: false, points: mine.points } }
      mine.state = 'right'
      mine.points = pointsForBid(round.bid)
      award(game, playerId, mine.points)
      event(game, 'right', { playerId, points: mine.points })
      endRound(game)
      return { ok: true, right: true, points: mine.points }
    }
    mine.state = right ? 'right' : 'wrong'
    mine.points = right ? mine.worth ?? stealPoints(MAX_BID, !!round.solo) : POINTS.wrong
    award(game, playerId, mine.points)
    event(game, right ? 'right' : 'wrong', { playerId, points: mine.points })
    if (right) endRound(game); else afterSteal(game)
    return { ok: true, right, points: mine.points }
  }
  // Out of time to type: the same as a wrong answer.
  function typingRanOut(game) {
    const round = game.round, now = Date.now()
    for (const [id, p] of Object.entries(round.players)) {
      if (p.state !== 'typing' || p.until > now + 50) continue
      if (round.phase === 'solo') return missed(game, p)
      p.state = 'wrong'; p.points = POINTS.wrong; delete p.until; award(game, id, POINTS.wrong); event(game, 'wrong', { playerId: id, late: true })
    }
    if (round.phase === 'steal') afterSteal(game)
  }
  function afterSteal(game) {
    const round = game.round
    if (round.closed) return Object.values(round.players).some((p) => p.state === 'typing') ? armTyping(game) : endRound(game)
    if (round.pausedAt != null) resumeClock(game)
    checkDone(game)
  }
  function toggleSkip(game, playerId) {
    const round = game.round
    if (game.status !== 'playing' || round?.phase !== 'steal') return { ok: false, error: 'Nothing to skip.' }
    if (round.players[playerId] || playerId === round.solo) return { ok: false, error: 'You’re already done for this round.' }
    round.skips = round.skips.includes(playerId) ? round.skips.filter((id) => id !== playerId) : [...round.skips, playerId]
    checkDone(game)
    return { ok: true }
  }

  // ---------- Players coming and going ----------
  function playerLeft(game, playerId) {
    const player = game.players.get(playerId)
    if (!player || player.socketId) return
    if (game.status === 'playing' && game.round) checkDone(game)
    emitGame(game)
  }

  // The step a Next tap is meant for: the server ignores a stale one.
  const nextAt = (game) => `${game.index}:${game.round?.phase}`
  function hostAction(game, action, payload) {
    const round = game.round, playing = game.status === 'playing' && round
    if (action === 'start' && game.status === 'lobby' && connected(game).length >= 1) {
      game.status = 'playing'; game.index = 0; game.pickTurn = 0
      startRound(game)
    }
    if (action === 'next' && playing && (payload.at == null || payload.at === nextAt(game))) {
      if (round.phase === 'steal' || round.phase === 'solo') { round.closed = false; endRound(game) } else if (round.phase !== 'loading') advance(game)
    }
    if (action === 'skip' && playing) {
      if (['solo', 'steal'].includes(round.phase)) { round.skipped = true; endRound(game) } else if (round.phase !== 'answer') { if (round.song) game.history.push({ title: round.song.title, artist: round.song.artist, year: round.song.year, genre: round.genre, bid: null, bidder: null, skipped: true, players: {} }); nextRound(game) } else nextRound(game)
    }
    // One replay a turn: once while the bidder is guessing, once on the answer (setPhase starts each count at 0).
    if (action === 'replayClip' && playing && round.clip?.preview && !round.replays) {
      const now = Date.now(), mine = round.players[round.solo]
      if (round.phase === 'answer') {
        const need = (round.bid ? round.bid * 1000 : PREVIEW_MS) + REPLAY_TAIL_MS
        if (round.deadline && round.deadline - now < need) setPhase(game, 'answer', need)
        round.replays = (round.replays || 0) + 1
      } else if (round.phase === 'solo' && mine?.state === 'typing') {
        // The bidder hears their seconds again, and still has a while to type once they end.
        mine.until = Math.max(mine.until, now + round.playMs + SOLO_REPLAY_TYPE_MS)
        round.deadline = mine.until
        TIMERS.phase(game, round.deadline - now)
        armTyping(game)
        round.replays = (round.replays || 0) + 1
      }
    }
    if (action === 'volume') { const level = Math.round(Number(payload?.level)); if (Number.isFinite(level)) game.volume = Math.min(100, Math.max(0, level)) }
    if (action === 'endGame' && game.status === 'playing') finish(game)
    if (action === 'adjustScore') { const player = game.players.get(payload.playerId), amount = Math.trunc(Number(payload.amount)); if (player && Number.isFinite(amount)) player.score += amount }
    if (action === 'renamePlayer') { const player = game.players.get(payload.playerId), name = text(payload.name, 20); if (player && name) player.name = name }
    if (action === 'kickPlayer') {
      const player = game.players.get(payload.playerId)
      if (player) {
        cancelLeave(game.code, player.id)
        const socket = io.sockets.sockets.get(player.socketId)
        socket?.leave(game.code); socket?.emit('player:kicked')
        if ([...game.players.keys()].indexOf(player.id) < game.pickTurn) game.pickTurn--
        game.players.delete(player.id)
        if (game.status === 'playing') checkDone(game)
      }
    }
    if (action === 'replay') {
      let config = game.config
      try { config = cleanConfig({ ...game.config, ...payload, hostless: game.hostless }) } catch {}
      clearGameTimers(game)
      Object.assign(game, { status: 'lobby', config, index: 0, round: null, pickTurn: 0, history: [], lastEvent: null })
      for (const player of game.players.values()) player.score = 0
    }
    emitGame(game)
  }

  function register(socket) {
    const on = (name, handle) => socket.on(name, (data, ack) => {
      const { code, playerId, ...payload } = data ?? {}
      const game = hitsGame(code)
      if (!isLive(game, playerId, socket)) return ack?.({ ok: false, error: 'You’re not in this game.' })
      const result = handle(game, playerId, payload)
      ack?.(result)
      if (result.ok) emitGame(game)
    })
    on('hits:pick', (game, playerId, { genre, year }) => {
      if (game.round?.phase !== 'pick' || game.round.picker !== playerId) return { ok: false, error: 'It’s not your pick.' }
      return choose(game, String(genre), Math.trunc(Number(year))) ? { ok: true } : { ok: false, error: 'Pick a genre and one of its years.' }
    })
    on('hits:bid', (game, playerId, { seconds }) => bid(game, playerId, seconds))
    on('hits:buzz', (game, playerId) => buzz(game, playerId))
    on('hits:answer', (game, playerId, { text: guess }) => answer(game, playerId, guess))
    on('hits:skip', (game, playerId) => toggleSkip(game, playerId))
  }

  return { MAX_PLAYERS, TIMERS, makeGame, publicGame, playerJoined, playerLeft, hostAction, register, clipFor, nextAt }
}

// The preview for a Deezer track, asked fresh (its links expire within a day): { preview, cover, link }, or null.
export async function deezerLookup(id, fetchImpl = fetch) {
  const response = await fetchImpl(`${DEEZER_HOST}track/${Math.trunc(Number(id))}`, { signal: AbortSignal.timeout(6000) })
  if (!response.ok) return null
  const track = await response.json()
  const preview = String(track?.preview || '')
  if (!/^https:\/\/[\w.-]+\.dzcdn\.net\//.test(preview)) return null
  const cover = String(track.album?.cover_medium || '')
  return { preview, cover: /^https:\/\/[\w.-]+\.dzcdn\.net\//.test(cover) ? cover : null, link: /^https:\/\/www\.deezer\.com\//.test(track.link || '') ? track.link : null }
}
