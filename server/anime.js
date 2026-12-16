// Anime Clue Drop — a speed-buzz anime quiz.
//
// A round, step by step:
// 1. Pick: the picking player (taking turns) sees three categories on their phone and chooses one ("Shounen",
//    "2010s", "Studio Ghibli"). Each category comes with one show, dealt by the setup from the pack.
// 2. Spin: the TV spins a wheel of the formats that show has clues for, and it lands on one.
// 3. Countdown: 3, 2, 1.
// 4. Clue: the clue gives more away as the seconds go by (FORMATS below), and buzzing is open from the start.
//    Points fall from 1000 to 100 over the first fallMs.
// 5. Buzz and answer: buzzing stops your own clock (the server times it, so phone lag doesn't count) and you have
//    typeMs to type the anime or any of its characters. Everyone can buzz, once each: a right answer scores
//    by your buzz time; a wrong one (or running out of time to type) costs 100 and locks you out of the round.
//    Intros and Outros take one buzz at a time: the song, the points and the clock stop while that player types, and
//    carry on from where they stopped once they've answered (as Spin & Solve's toss-up tiles do).
// 6. Answer: the TV shows the show, its star, and who got it how fast. The picking player gets PICKER_BONUS when
//    somebody else got it, so nobody picks something impossible.
//
// Skip: every player still in the round (not right, not locked out) has a Skip toggle. Once all of them have pressed
// it, the round ends and the answer is shown. Buzzing cancels your skip; a player who drops out stops counting.
// Points already won stay won.
//
// Hosted and hostless games play the same on the phones; with a host, the controller moves on from each answer,
// and can stop a round or skip it.
//
// Practice round (the tutorial; see docs/tutorial.md): one round from the setup's practice deal, played with the real
// rules, nothing scoring. The coach text is ANIME_COACH in src/anime/AnimeClueDrop.jsx.
//
// Nothing here imports node: modules, because the screens import the constants straight from this file.
import { answersMatch, normalizeAnswer, stripAccents } from './text.js'
import { beginTutorial, setTutorialStep, endTutorial as leaveTutorial, inTutorial, skipCarried } from './tutorial.js'

export const ANIME_TIMES = { pickMs: 15000, spinMs: 4200, countdownMs: 3000, fallMs: 30000, tailMs: 10000, typeMs: 12000, answerMs: 12000 }
export const ANIME_PRACTICE_TIMES = { pickMs: 30000, answerMs: 18000, endMs: 9000 }
export const ANIME_TUTORIAL_STEPS = ['pick', 'spin', 'clue', 'answer', 'done']
export const POINTS = { top: 1000, bottom: 100, wrong: -100, picker: 200 }
export const ROUND_COUNTS = [6, 10, 15]
// How each format gives more away. `steps` lists when each part comes up, in ms from the start of the clue.
// Faces: a growing wall of characters, least known first, ending with the star. Descriptions: one vague line, up the
// whole time. Roll Call: the characters' names, one more every five seconds, least known first and the star last;
// the names on the list don't count as answers, so it takes the show's title. Missing Letters: the show's title as
// blanks, with letters filling in, in random order, every four seconds, up to 60% of them.
// Intros and Outros: the TV plays the opening (or ending) from the top and lets it run, stopping only while somebody
// answers; the year and studio come up at the last step. The audio streams from AnimeThemes while the game is on (see
// the README).
// Food: up to three screenshots of food from the show, one more each step, then the dish's name with the year and
// studio. The pictures come from the Tumblr blog FOOD_BLOG through its API (server/food.js), only for shows it has
// posted, and the TV credits the blog. Scenes wait for a source that allows them.
export const FORMATS = {
  faces: { name: 'Faces', steps: [0, 5000, 10000, 15000, 20000, 25000] },
  description: { name: 'Descriptions', steps: [0] },
  rollcall: { name: 'Roll Call', steps: [0, 5000, 10000, 15000, 20000, 25000] },
  intro: { name: 'Intros', steps: [0, 24000] },
  outro: { name: 'Outros', steps: [0, 24000] },
  food: { name: 'Food', steps: [0, 8000, 16000, 24000] },
  letters: { name: 'Missing Letters', steps: [0, 4000, 8000, 12000, 16000, 20000, 24000] },
}
// Missing Letters: the share of the title's letters showing at each step (none at first, 60% at the last).
export const LETTERS_SHOWN = 0.1
export const MAX_ROLL_CALL = 6
export const AUDIO_HOST = 'https://a.animethemes.moe/'
const CLIP_FORMATS = { intro: 'op', outro: 'ed' }
// Intros and Outros: one player answers at a time, and the clue stops while they do.
export const oneAtATime = (format) => !!CLIP_FORMATS[format]
export const MAX_ANSWER_LENGTH = 60
export const MAX_FACES = 6
const MAX_NAMES = 40
const MAX_PLAYERS = 10
const MAX_ROUNDS = 20
export const IMAGE_HOST = 'https://s4.anilist.co/'
export const FOOD_BLOG = { name: 'anime-food-daily-postings', url: 'https://anime-food-daily-postings.tumblr.com/' }
export const MAX_FOOD_PICTURES = 3
const FOOD_IMAGE = /^https:\/\/\d+\.media\.tumblr\.com\/[\w./-]+$/
// How a show's name is compared with the anime a Food post names: case, accents and punctuation don't count.
export const foodKey = (name) => String(name ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const textList = (list, n, max) => [...new Set((Array.isArray(list) ? list : []).map((v) => text(v, max)).filter(Boolean))].slice(0, n)

// ---------- What a show carries ----------
function cleanSong(raw) {
  const title = text(raw?.title, 80), artist = text(raw?.artist, 60)
  return title ? { title, artist } : null
}
// A link to a theme's audio on AnimeThemes, and the song's name for the answer.
function cleanAudio(raw) {
  const url = text(raw?.url, 200)
  return url.startsWith(AUDIO_HOST) && /^[\w.-]+\.ogg$/.test(url.slice(AUDIO_HOST.length)) ? { url, song: text(raw?.song, 80) } : null
}
export function cleanShow(raw, { clips = true } = {}) {
  const title = text(raw?.title, 100), names = textList([raw?.title, ...(raw?.names || [])], MAX_NAMES, 100)
  if (!title || !names.length) return null
  const characters = (Array.isArray(raw?.characters) ? raw.characters : []).slice(0, 8).map((c) => {
    const image = text(c?.image, 300)
    return { name: text(c?.name, 60), names: textList([c?.name, ...(c?.names || [])], 8, 60), image: image.startsWith(IMAGE_HOST) ? image : '' }
  }).filter((c) => c.name)
  const description = text(raw?.description, 240)
  return {
    id: text(raw?.id, 20) || title, title, names, year: Math.trunc(Number(raw?.year)) || null, studio: text(raw?.studio, 60),
    characters, description, songs: { op: cleanSong(raw?.songs?.op), ed: cleanSong(raw?.songs?.ed) },
    audio: clips ? { op: cleanAudio(raw?.audio?.op), ed: cleanAudio(raw?.audio?.ed) } : { op: null, ed: null },
    food: [],
  }
}
// A Food clue's pictures, from the posts about the show: the first picture of each post (in random order) before any
// second ones, so three pictures come from three posts where there are three.
export function pickFood(posts, random = Math.random) {
  const order = (Array.isArray(posts) ? posts : []).map((post) => [random(), post]).sort((a, b) => a[0] - b[0]).map(([, post]) => post)
  const out = []
  for (let i = 0; out.length < MAX_FOOD_PICTURES && order.some((post) => post.images?.[i]); i++) {
    for (const post of order) {
      const image = text(post.images?.[i], 300)
      if (out.length < MAX_FOOD_PICTURES && FOOD_IMAGE.test(image)) out.push({ image, dish: text(post.dish, 60), link: text(post.link, 300) || FOOD_BLOG.url })
    }
  }
  return out
}
// Roll Call's names: the last few characters (least known first, the star last), leaving out ones like "Narrator".
const UNNAMED = new Set(['narrator'])
export const rollCall = (show) => show.characters.filter((c) => !UNNAMED.has(c.name.toLowerCase())).slice(-MAX_ROLL_CALL)
// Missing Letters' board: the title without a tag like "(TV)" at the end. Letters and digits are hidden; spaces and
// punctuation show from the start.
export const boardTitle = (show) => show.title.replace(/\s*\([^)]*\)\s*$/, '').trim() || show.title
const HIDDEN = /[\p{L}\p{N}]/u
const hiddenCount = (title) => [...title].filter((ch) => HIDDEN.test(ch)).length
// The formats a show has clues for. Faces lead the wheel and Missing Letters ends it.
export function formatsFor(show) {
  const out = []
  if (show.characters.filter((c) => c.image).length >= 4) out.push('faces')
  if (show.description) out.push('description')
  if (rollCall(show).length >= 4) out.push('rollcall')
  if (show.audio?.op) out.push('intro')
  if (show.audio?.ed) out.push('outro')
  if (show.food?.length) out.push('food')
  if (hiddenCount(boardTitle(show)) >= 4) out.push('letters')
  return out
}
// The Food pictures are the server's own (foodFor), never what the setup sent.
function cleanChoices(raw, clips, foodFor) {
  return (Array.isArray(raw?.choices) ? raw.choices : []).slice(0, 3).map((choice) => {
    const show = cleanShow(choice?.show, { clips }), category = text(choice?.category, 40)
    if (show) show.food = foodFor(show)
    return show && category && formatsFor(show).length ? { category, show } : null
  }).filter(Boolean)
}
function cleanConfig(config, foodFor = () => []) {
  // Song clips (Intros and Outros) and Food pictures are on unless the setup turns them off.
  const clips = config?.clips !== false, food = config?.food !== false
  const rounds = (Array.isArray(config?.rounds) ? config.rounds : []).slice(0, MAX_ROUNDS).map((round) => cleanChoices(round, clips, food ? foodFor : () => [])).filter((choices) => choices.length)
  if (!rounds.length) throw new Error('A game needs at least one round.')
  const practice = cleanChoices(config?.practice, clips, () => [])
  return { rounds, practice: practice.length ? practice : null, hostless: !!config?.hostless, tutorial: !!config?.tutorial && practice.length > 0, difficulty: text(config?.difficulty, 12) || 'medium', clips, food }
}

// ---------- Scoring and answers ----------
// 1000 at the first moment, falling evenly to 100 at fallMs, in steps of 10; 100 after that.
export function pointsAt(ms) {
  const fall = Math.min(1, Math.max(0, ms) / ANIME_TIMES.fallMs)
  return Math.max(POINTS.bottom, Math.round((POINTS.top - (POINTS.top - POINTS.bottom) * fall) / 10) * 10)
}
// How a name is compared, on top of answersMatch's own rules (case, accents, punctuation, a typo or two): honorifics
// don't count ("Kaguya-sama" is "Kaguya"), nor do doubled vowels in romaji ("Gojou", "Gojo"; "Yuuji", "Yuji"), nor a
// season or movie tag at the end ("Attack on Titan Season 2").
const HONORIFIC = /[-\s](san|kun|chan|sama|senpai|sensei|tan|dono)\b/g
const SEASON_TAG = /\s*(\b(season|part|cour)\s*\d+|\b\d+(st|nd|rd|th)\s+season|\b(the\s+)?movie|\(tv\))\s*$/
export const nameForm = (value) => stripAccents(text(value, 120)).toLowerCase().replace(HONORIFIC, '').replace(SEASON_TAG, '').replace(/ou/g, 'o').replace(/([aeiou])\1+/g, '$1').trim()
const words = (value) => value.split(/[\s:;,.!?–—-]+/).map(normalizeAnswer).filter(Boolean)
// The first words of a long title count ("Campfire Cooking" for "Campfire Cooking in Another World with my Absurd
// Skill"): at least two whole words and ten letters, of a title five words long or more.
function startsLongTitle(given, title) {
  const said = words(given), full = words(title)
  return full.length >= 5 && said.length >= 2 && said.length < full.length && said.join('').length >= 10 && said.every((word, i) => word === full[i])
}
// The show's own titles, and every name of every character in the pack for it ("Luffy" and "One Piece" both count),
// a character's two-part name in either order ("Uzumaki Naruto").
// Characters in `shown` (Roll Call's names, already on screen) don't count.
export function answerIsRight(show, answer, shown = []) {
  const given = nameForm(text(answer, MAX_ANSWER_LENGTH))
  if (!normalizeAnswer(given)) return false
  if (show.names.some((name) => { const form = nameForm(name); return answersMatch(given, form) || startsLongTitle(given, form) })) return true
  return show.characters.filter((c) => !shown.some((s) => s.name === c.name)).some((c) => c.names.some((name) => {
    const form = nameForm(name), parts = form.split(/\s+/)
    return answersMatch(given, form) || (parts.length === 2 && answersMatch(given, `${parts[1]} ${parts[0]}`))
  }))
}

// foodFor(show): the Food posts the server has for a show (server/food.js); none without a Tumblr key.
export function createAnimeGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave, random = Math.random, foodFor = () => [] }) {
  const foodPictures = (show) => pickFood(foodFor(show), random)
  const animeGame = (code) => { const game = games.get(code); return game?.kind === 'anime' ? game : undefined }
  const isLive = (game, playerId, socket) => { const player = game?.players.get(playerId); return !!player?.socketId && (!socket || player.socketId === socket.id) }
  const connected = (game) => [...game.players.values()].filter((player) => player.socketId)
  const event = (game, type, extra = {}) => {
    game.eventSeq = (game.eventSeq || 0) + 1
    game.lastEvent = { id: game.eventSeq, type, at: Date.now(), ...extra }
    game.recentEvents = [...(game.recentEvents || []).slice(-7), game.lastEvent]
  }
  const timesFor = (game) => (inTutorial(game) ? { ...ANIME_TIMES, ...ANIME_PRACTICE_TIMES } : ANIME_TIMES)

  function makeGame(code, rawConfig) {
    const config = cleanConfig(rawConfig, foodPictures)
    return { kind: 'anime', code, status: 'lobby', hostSocketId: null, hostless: config.hostless, players: new Map(), config, rounds: config.rounds, index: 0, round: null, pickTurn: 0, history: [], lastEvent: null, tutorial: null, practice: null }
  }
  function playerJoined() {}

  // ---------- What the screens see ----------
  // Before the answer: the clue only as far as it has come up, and nothing that names the show. The answer phase
  // shows it all.
  function publicClue(round) {
    const show = round.show, step = round.step
    if (round.format === 'faces') return { faces: show.characters.filter((c) => c.image).slice(-MAX_FACES).slice(0, step + 1).map((c) => c.image), total: Math.min(MAX_FACES, show.characters.filter((c) => c.image).length) }
    if (round.format === 'description') return { description: show.description }
    if (round.format === 'rollcall') { const names = rollCall(show); return { names: names.slice(0, step + 1).map((c) => c.name), total: names.length } }
    if (round.format === 'letters') return { board: letterBoard(round, step) }
    if (CLIP_FORMATS[round.format]) {
      const last = FORMATS[round.format].steps.length - 1
      return { extra: step >= last ? { year: show.year, studio: show.studio } : null }
    }
    if (round.format === 'food') {
      // The pictures only: each post's link carries its caption (which names the show), so it waits for the answer.
      const last = step >= FORMATS.food.steps.length - 1
      return { pictures: show.food.slice(0, step + 1).map((p) => p.image), total: show.food.length, dish: last ? show.food.find((p) => p.dish)?.dish || null : null, extra: last ? { year: show.year, studio: show.studio } : null, credit: FOOD_BLOG.name }
    }
    return {}
  }
  // Missing Letters' board at a step: the title's words, each a list of characters with null for a hidden one. The
  // hidden ones fill in in the order dealt at the spin (round.letterOrder), never the whole title.
  function letterBoard(round, step) {
    const chars = [...boardTitle(round.show)], hidden = chars.map((ch, i) => (HIDDEN.test(ch) ? i : -1)).filter((i) => i >= 0)
    const order = round.letterOrder || hidden.map((_, n) => n), count = Math.min(hidden.length - 1, Math.round(hidden.length * LETTERS_SHOWN * step))
    const shown = new Set(order.slice(0, count).map((n) => hidden[n]))
    const out = [[]]
    chars.forEach((ch, i) => { if (ch === ' ') out.push([]); else out.at(-1).push(HIDDEN.test(ch) && !shown.has(i) ? null : ch) })
    return out.filter((word) => word.length)
  }
  // The song that goes with the answer: the clip's own song.
  function answerClip(round) {
    const kind = CLIP_FORMATS[round.format], audio = kind && round.show.audio[kind]
    return audio ? { kind, url: audio.url, song: audio.song } : null
  }
  // The audio the TV may play right now, if any. The screens never see this link (its file name names the show):
  // the TV asks for /anime/clip/CODE/SEQ and the server sends it on to the file (server/index.js).
  function clipFor(game) {
    const round = game.round
    if (!round || game.status !== 'playing') return null
    if (round.phase === 'countdown' || round.phase === 'clue') return CLIP_FORMATS[round.format] ? round.show.audio[CLIP_FORMATS[round.format]]?.url || null : null
    return round.phase === 'answer' ? answerClip(round)?.url || null : null
  }
  function publicRound(game) {
    // A game ended early may have stopped at the pick, before the round had a show to reveal.
    const round = game.round, revealed = !!round.show && (round.phase === 'answer' || game.status === 'complete')
    const statuses = Object.fromEntries(Object.entries(round.players).map(([id, p]) => [id, { state: p.state, ms: p.ms ?? null, points: p.points ?? null, ...(revealed ? { guess: p.guess ?? null } : {}), ...(p.state === 'typing' ? { until: p.until } : {}) }]))
    return {
      phase: round.phase, deadline: round.deadline, picker: round.picker, category: round.category,
      choices: round.phase === 'pick' ? round.choices.map((choice) => choice.category) : null,
      wheel: round.wheel, format: round.phase === 'pick' ? null : round.format, landing: round.phase === 'pick' ? null : round.landing, spinSeq: round.spinSeq,
      clueAt: round.clueAt, step: round.step, steps: round.format ? FORMATS[round.format].steps : null,
      // While somebody answers an Intros or Outros clue: when it stopped, and how long the clue had left.
      pausedAt: round.pausedAt ?? null, pausedLeft: round.pausedLeft ?? null,
      clue: round.phase === 'clue' || revealed ? publicClue(round) : null,
      // Which clip the TV can load (from the countdown on, so the song starts with the clue): the round's spin number.
      clipSeq: clipFor(game) ? round.spinSeq : null,
      players: statuses, skips: round.skips, closed: !!round.closed,
      answer: revealed ? { title: round.show.title, year: round.show.year, studio: round.show.studio, star: round.show.characters.at(-1) || null, faces: round.show.characters.filter((c) => c.image).slice(-MAX_FACES).map(({ name, image }) => ({ name, image })), songs: round.show.songs, clip: answerClip(round) && { kind: answerClip(round).kind, song: answerClip(round).song }, description: round.show.description, roll: round.format === 'rollcall' ? rollCall(round.show).map((c) => c.name) : null, food: round.format === 'food' ? round.show.food : null, skipped: round.skipped, pickerBonus: round.pickerBonus } : null,
    }
  }
  function publicGame(game) {
    if (inTutorial(game)) setTutorialStep(game, practiceStep(game))
    return {
      kind: 'anime', code: game.code, status: game.status, hostless: game.hostless, hostConnected: !!game.hostSocketId, difficulty: game.config.difficulty, clips: game.config.clips, food: game.config.food,
      index: game.index, roundCount: game.rounds.length,
      players: [...game.players.values()].map(({ socketId, ...player }) => ({ ...player, connected: !!socketId })),
      round: game.round && publicRound(game), practice: game.practice ? { done: game.practice.done } : null,
      history: game.status === 'complete' ? game.history : null,
      serverNow: Date.now(), lastEvent: game.lastEvent, events: game.recentEvents || [],
    }
  }

  // ---------- Clocks ----------
  // One clock for the phase, one for the clue's steps, one for the earliest typing deadline. Each reads what it needs
  // off the game, so a restored game re-arms them the same way (see server/snapshot.js).
  const TIMERS = {
    phase: (game, ms) => { const round = game.round, phase = round?.phase; schedule(game, 'anime', ms, () => { if (game.round === round && round.phase === phase && game.status === 'playing') { advance(game); emitGame(game) } }, 'phase') },
    step: (game, ms) => { const round = game.round; schedule(game, 'animeStep', ms, () => { if (game.round === round && round.phase === 'clue') { round.step++; armStep(game); emitGame(game) } }, 'step') },
    typing: (game, ms) => { const round = game.round; schedule(game, 'animeTyping', ms, () => { if (game.round === round && round.phase === 'clue') { typingRanOut(game); emitGame(game) } }, 'typing') },
    practiceEnd: (game, ms) => schedule(game, 'anime', ms, () => endTutorial(game), 'practiceEnd'),
  }
  function setPhase(game, phase, ms) {
    const round = game.round
    round.phase = phase
    round.deadline = ms ? Date.now() + ms : null
    clearGameTimers(game)
    if (ms) TIMERS.phase(game, ms)
  }
  function armStep(game) {
    const round = game.round, next = FORMATS[round.format].steps[round.step + 1]
    if (next != null && round.format === 'faces' && round.step + 1 >= publicClue({ ...round, step: 0 }).total) return
    if (next != null) TIMERS.step(game, Math.max(0, round.clueAt + next - Date.now()))
  }
  function armTyping(game) {
    const typing = Object.values(game.round.players).filter((p) => p.state === 'typing')
    if (typing.length) TIMERS.typing(game, Math.max(0, Math.min(...typing.map((p) => p.until)) - Date.now()))
  }
  // Intros and Outros stop while somebody answers: the phase clock and the steps are put away with the time they had
  // left, and the TV pauses the song. Carrying on moves the clue's start on by the time it stood still, so the points,
  // the steps and the song all pick up where they stopped.
  function pauseClue(game) {
    const round = game.round, now = Date.now()
    round.pausedAt = now
    round.pausedLeft = round.deadline ? Math.max(0, round.deadline - now) : 0
    round.deadline = null
    clearGameTimers(game)
  }
  function resumeClue(game) {
    const round = game.round, now = Date.now()
    round.clueAt += now - round.pausedAt
    round.deadline = now + round.pausedLeft
    round.pausedAt = null
    round.pausedLeft = null
    TIMERS.phase(game, round.deadline - now)
    armStep(game)
  }

  // ---------- The round ----------
  const choicesFor = (game) => (inTutorial(game) ? game.config.practice : game.rounds[game.index])
  // The picker takes turns in join order, skipping phones that are away.
  function nextPicker(game) {
    const ids = [...game.players.values()].map((p) => p.id), live = new Set(connected(game).map((p) => p.id))
    for (let i = 0; i < ids.length; i++) {
      const id = ids[(game.pickTurn + i) % ids.length]
      if (live.has(id)) { game.pickTurn = (game.pickTurn + i + 1) % ids.length; return id }
    }
    return null
  }
  function startRound(game) {
    const choices = choicesFor(game)
    game.round = { phase: 'pick', deadline: null, picker: nextPicker(game), choices, category: null, show: null, format: null, wheel: null, spinSeq: (game.round?.spinSeq || 0), clueAt: null, step: 0, pausedAt: null, pausedLeft: null, players: {}, skips: [], skipped: false, pickerBonus: null }
    event(game, 'pick', { picker: game.round.picker })
    setPhase(game, 'pick', timesFor(game).pickMs)
  }
  function choose(game, index) {
    const round = game.round, choice = round.choices[index]
    if (round.phase !== 'pick' || !choice) return false
    round.category = choice.category
    round.show = choice.show
    // The wheel shows every format the show has, repeated to six wedges (more when it has more formats); the landing
    // is one of them at random.
    const formats = formatsFor(choice.show)
    round.wheel = Array.from({ length: Math.max(6, formats.length) }, (_, i) => formats[i % formats.length])
    const landing = Math.floor(random() * round.wheel.length)
    round.format = inTutorial(game) && formats.includes('faces') ? 'faces' : round.wheel[landing]
    round.spinSeq++
    round.landing = inTutorial(game) ? round.wheel.indexOf(round.format) : landing
    // Missing Letters: the order the letters fill in, dealt now so every step of the clue agrees.
    const letters = [...boardTitle(round.show)].filter((ch) => HIDDEN.test(ch)).length
    round.letterOrder = round.format === 'letters' ? Array.from({ length: letters }, (_, n) => [random(), n]).sort((a, b) => a[0] - b[0]).map(([, n]) => n) : null
    event(game, 'spin', { category: round.category, format: round.format })
    setPhase(game, 'spin', ANIME_TIMES.spinMs)
    return true
  }
  function startClue(game) {
    const round = game.round, times = timesFor(game)
    round.clueAt = Date.now()
    round.step = 0
    event(game, 'clue', { format: round.format })
    setPhase(game, 'clue', times.fallMs + times.tailMs)
    armStep(game)
  }
  // Who's still in: connected, and neither right nor locked out.
  const stillIn = (game) => connected(game).filter((p) => !['right', 'wrong'].includes(game.round.players[p.id]?.state))
  function checkDone(game) {
    const round = game.round
    if (round?.phase !== 'clue') return
    const left = stillIn(game)
    if (!left.length) return endRound(game)
    if (left.every((p) => round.skips.includes(p.id) && round.players[p.id]?.state !== 'typing')) { round.skipped = true; endRound(game) }
  }
  function endRound(game) {
    const round = game.round
    clearGameTimers(game)
    round.pausedAt = null
    round.pausedLeft = null
    // Anyone still typing when the round ends gets their answer cut off (no penalty).
    for (const p of Object.values(round.players)) if (p.state === 'typing') { p.state = 'cut'; delete p.until }
    const someoneElse = Object.entries(round.players).some(([id, p]) => p.state === 'right' && id !== round.picker)
    if (someoneElse && round.picker) round.pickerBonus = award(game, round.picker, POINTS.picker) ? POINTS.picker : null
    if (!inTutorial(game)) game.history.push({ title: round.show.title, category: round.category, format: round.format, picker: round.picker, skipped: round.skipped, players: Object.fromEntries(Object.entries(round.players).map(([id, p]) => [id, { state: p.state, ms: p.ms ?? null, points: p.points ?? null }])) })
    event(game, 'answer', { skipped: round.skipped })
    const times = timesFor(game)
    setPhase(game, 'answer', game.hostless || inTutorial(game) ? times.answerMs : null)
  }
  // The phase clock ran out, or the host tapped Next.
  function advance(game) {
    const round = game.round
    if (round.phase === 'pick') choose(game, Math.floor(random() * round.choices.length))
    else if (round.phase === 'spin') setPhase(game, 'countdown', ANIME_TIMES.countdownMs)
    else if (round.phase === 'countdown') startClue(game)
    else if (round.phase === 'clue') {
      // Time's up, but let anyone mid-answer finish typing.
      if (Object.values(round.players).some((p) => p.state === 'typing')) { round.deadline = null; round.closed = true; clearGameTimers(game); armTyping(game) } else endRound(game)
    } else if (round.phase === 'answer') nextRound(game)
  }
  function nextRound(game) {
    if (inTutorial(game)) return practiceOver(game)
    if (game.index < game.rounds.length - 1) { game.index++; return startRound(game) }
    finish(game)
  }
  function finish(game) {
    clearGameTimers(game)
    game.status = 'complete'
    if (game.round) game.round.deadline = null
    event(game, 'complete')
  }

  // ---------- Buzzing and answering ----------
  function award(game, playerId, points) {
    const player = game.players.get(playerId)
    if (!player || !points || inTutorial(game)) return false
    player.score += points
    return true
  }
  function buzz(game, playerId) {
    const round = game.round
    if (game.status !== 'playing' || round?.phase !== 'clue' || round.closed) return { ok: false, error: 'Buzzing is closed.' }
    if (round.players[playerId]) return { ok: false, error: round.players[playerId].state === 'typing' ? 'Type your answer!' : 'You’re done for this round.' }
    const one = oneAtATime(round.format), answering = one && Object.keys(round.players).find((id) => round.players[id].state === 'typing')
    if (answering) return { ok: false, error: `${game.players.get(answering)?.name || 'Someone'} is answering. Wait for your turn.` }
    const now = Date.now()
    round.players[playerId] = { state: 'typing', ms: Math.max(0, now - round.clueAt), until: now + ANIME_TIMES.typeMs }
    round.skips = round.skips.filter((id) => id !== playerId)
    event(game, 'buzz', { playerId })
    if (one) pauseClue(game)
    armTyping(game)
    return { ok: true }
  }
  function answer(game, playerId, raw) {
    const round = game.round, mine = round?.players[playerId]
    if (game.status !== 'playing' || round?.phase !== 'clue' || mine?.state !== 'typing') return { ok: false, error: 'Buzz in first.' }
    const guess = text(raw, MAX_ANSWER_LENGTH)
    if (!guess) return { ok: false, error: 'Type an answer.' }
    mine.guess = guess
    delete mine.until
    if (answerIsRight(round.show, guess, round.format === 'rollcall' ? rollCall(round.show) : [])) {
      mine.state = 'right'
      mine.points = pointsAt(mine.ms)
      award(game, playerId, mine.points)
      event(game, 'right', { playerId, points: mine.points })
    } else {
      mine.state = 'wrong'
      mine.points = POINTS.wrong
      award(game, playerId, POINTS.wrong)
      event(game, 'wrong', { playerId })
    }
    afterTyping(game)
    return { ok: true, right: mine.state === 'right', points: mine.points }
  }
  // Out of time to type: the same as a wrong answer.
  function typingRanOut(game) {
    const round = game.round, now = Date.now()
    for (const [id, p] of Object.entries(round.players)) {
      if (p.state === 'typing' && p.until <= now + 50) { p.state = 'wrong'; p.points = POINTS.wrong; delete p.until; award(game, id, POINTS.wrong); event(game, 'wrong', { playerId: id, late: true }) }
    }
    afterTyping(game)
  }
  function afterTyping(game) {
    const round = game.round
    if (round.closed && !Object.values(round.players).some((p) => p.state === 'typing')) return endRound(game)
    if (round.closed) { clearGameTimers(game); return armTyping(game) }
    // Keep the phase clock and clue steps; re-arm only the typing clock. A stopped Intros or Outros clue carries on
    // once nobody is typing.
    armTyping(game)
    if (round.pausedAt != null && !Object.values(round.players).some((p) => p.state === 'typing')) resumeClue(game)
    checkDone(game)
  }
  function toggleSkip(game, playerId) {
    const round = game.round
    if (game.status !== 'playing' || round?.phase !== 'clue') return { ok: false, error: 'Nothing to skip.' }
    if (round.players[playerId]) return { ok: false, error: 'You’re already done for this round.' }
    round.skips = round.skips.includes(playerId) ? round.skips.filter((id) => id !== playerId) : [...round.skips, playerId]
    checkDone(game)
    return { ok: true }
  }

  // ---------- Practice round ----------
  function beginPractice(game) {
    beginTutorial(game, ANIME_TUTORIAL_STEPS)
    game.practice = { done: false }
    startRound(game)
  }
  function practiceStep(game) {
    const round = game.round
    if (!round || game.practice?.done) return 'done'
    if (round.phase === 'pick') return 'pick'
    if (round.phase === 'spin' || round.phase === 'countdown') return 'spin'
    return round.phase === 'clue' ? 'clue' : 'answer'
  }
  function practiceOver(game) {
    if (game.practice.done) return endTutorial(game)
    game.practice.done = true
    clearGameTimers(game)
    game.round.deadline = game.hostless ? Date.now() + ANIME_PRACTICE_TIMES.endMs : null
    if (game.hostless) TIMERS.practiceEnd(game, ANIME_PRACTICE_TIMES.endMs)
    event(game, 'practiceDone')
  }
  function endTutorial(game) {
    if (!leaveTutorial(game)) return
    clearGameTimers(game)
    game.practice = null
    for (const player of game.players.values()) player.score = 0
    game.index = 0
    game.pickTurn = 0
    startRound(game)
    emitGame(game)
  }

  // ---------- Players coming and going ----------
  function playerLeft(game, playerId) {
    const player = game.players.get(playerId)
    if (!player || player.socketId) return
    if (game.status === 'playing' && game.round) {
      // A picker who drops out: the pick goes to chance when the clock runs out, as it would anyway.
      checkDone(game)
    }
    emitGame(game)
  }

  // The step a Next tap is meant for: the server ignores a stale one.
  const nextAt = (game) => `${inTutorial(game) ? 'practice' : game.index}:${game.round?.phase}${game.practice?.done ? ':done' : ''}`
  function hostAction(game, action, payload) {
    const round = game.round, playing = game.status === 'playing' && round
    if (action === 'start' && game.status === 'lobby' && connected(game).length >= 1) {
      game.status = 'playing'; game.index = 0; game.pickTurn = 0
      if (game.config.tutorial) beginPractice(game); else startRound(game)
    }
    if (action === 'next' && playing && (payload.at == null || payload.at === nextAt(game))) {
      if (inTutorial(game) && game.practice.done) endTutorial(game)
      else if (round.phase === 'clue') { round.closed = false; endRound(game) } else advance(game)
    }
    if (action === 'pick' && playing && round.phase === 'pick') choose(game, Math.trunc(Number(payload.index)))
    // Skip: during a round, show the answer now (with no picker bonus unless somebody got it); in the practice, leave it.
    if (action === 'skip' && playing) {
      if (inTutorial(game)) return endTutorial(game)
      if (round.phase === 'clue') { round.skipped = true; endRound(game) } else if (round.phase !== 'answer') { clearGameTimers(game); nextRound(game) } else nextRound(game)
    }
    if (action === 'endGame' && game.status === 'playing' && !inTutorial(game)) finish(game)
    if (action === 'adjustScore') { const player = game.players.get(payload.playerId), amount = Math.trunc(Number(payload.amount)); if (player && Number.isFinite(amount)) player.score += amount }
    if (action === 'renamePlayer') { const player = game.players.get(payload.playerId), name = text(payload.name, 20); if (player && name) player.name = name }
    if (action === 'kickPlayer') {
      const player = game.players.get(payload.playerId)
      if (player) {
        cancelLeave(game.code, player.id)
        const socket = io.sockets.sockets.get(player.socketId)
        socket?.leave(game.code); socket?.emit('player:kicked')
        // Everyone after them moves up a place, and so does the turn to pick.
        if ([...game.players.keys()].indexOf(player.id) < game.pickTurn) game.pickTurn--
        game.players.delete(player.id)
        if (game.status === 'playing') checkDone(game)
        if (skipCarried(game)) return endTutorial(game)
      }
    }
    if (action === 'replay') {
      let config = game.config
      try { if (payload.rounds) config = cleanConfig({ clips: game.config.clips, food: game.config.food, ...payload, hostless: game.hostless }, foodPictures) } catch {}
      config = { ...config, tutorial: false }
      clearGameTimers(game)
      Object.assign(game, { status: 'lobby', config, rounds: config.rounds, index: 0, round: null, pickTurn: 0, history: [], lastEvent: null, tutorial: null, practice: null })
      for (const player of game.players.values()) player.score = 0
    }
    emitGame(game)
  }

  function register(socket) {
    const on = (name, handle) => socket.on(name, (data, ack) => {
      const { code, playerId, ...payload } = data ?? {} // a null payload mustn't throw
      const game = animeGame(code)
      if (!isLive(game, playerId, socket)) return ack?.({ ok: false, error: 'You’re not in this game.' })
      const result = handle(game, playerId, payload)
      ack?.(result)
      if (result.ok) emitGame(game)
    })
    on('anime:pick', (game, playerId, { index }) => {
      if (game.round?.phase !== 'pick' || game.round.picker !== playerId) return { ok: false, error: 'It’s not your pick.' }
      return choose(game, Math.trunc(Number(index))) ? { ok: true } : { ok: false, error: 'Pick one of the three.' }
    })
    on('anime:buzz', (game, playerId) => buzz(game, playerId))
    on('anime:answer', (game, playerId, { text: guess }) => answer(game, playerId, guess))
    on('anime:skip', (game, playerId) => toggleSkip(game, playerId))
  }

  return { MAX_PLAYERS, TIMERS, makeGame, publicGame, playerJoined, playerLeft, hostAction, register, endTutorial, clipFor }
}
