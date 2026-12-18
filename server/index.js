import express from 'express'
import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { Server } from 'socket.io'
import { importJeopardyLabs } from './jeopardylabs.js'
import { answersMatch } from './text.js'
import { createSurveyGames } from './survey.js'
import { createWheelGames } from './wheel.js'
import { createFibGames } from './fib.js'
import { createPriceGames } from './price.js'
import { createTongueGames } from './tongue.js'
import { createBudgetGames } from './budget.js'
import { createHerringGames } from './herring.js'
import { createPinDropGames } from './pindrop.js'
import { createMindsGames } from './greatminds.js'
import { createOddOneGames, pairsFromPack } from './oddone.js'
import { createAnimeGames, FOOD_BLOG } from './anime.js'
import { createFoodSource } from './food.js'
import { createPopulousGames } from './populous.js'
import { createDeepCutGames } from './deepcut.js'
import { createHitsGames, songsFromPack, deezerLookup } from './hits.js'
import { readFileSync } from 'node:fs'
import { repeatHostTap } from './taps.js'
import { decodeRoom, encodeClosed, encodeRoom, shiftClocks, storeFromEnv } from './snapshot.js'
import { beginTutorial, endTutorial, publicTutorial, registerTutorial, setTutorialStep, skipCarried } from './tutorial.js'

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, { cors: { origin: '*' } })
const games = new Map()
const gameTimers = new Map()
const dirtyRooms = new Set()
const MAX_PLAYERS = 6
// Jeopardy games have no `kind`. Every other game sets one and runs through its module in `modes` (below).
// Jeopardy-only events ignore those games, which share the same code space.
const jGame = (code) => { const game=games.get(code); return game?.kind ? undefined : game }
// Phones drop their connection when the screen locks or the browser is backgrounded. Give them this long to come back before the game moves on without them.
const RECONNECT_GRACE_MS = 20000
const leaveTimers = new Map()
const leaveKey = (code, playerId) => `${code}:${playerId}`
// Fast Money finale: the top two players race the clock through the same five clues.
// Each player gets 30 seconds per clue for their whole turn (2:30 for five clues), spent however they like.
const FAST_MONEY = { introMs: 7000, betweenMs: 8000, perClueMs: 30000, points: 1000, bonus: 5000, hostlessRevealMs: 30000 }
const fastMoneyTurnMs = (game) => FAST_MONEY.perClueMs * game.fastMoneyClues.length
const DEFAULT_ROUND_NAMES = ['Jeoparty!', 'Double Jeoparty!', 'Triple Jeoparty!']
// "Are you sure?" before submitting an answer pauses the answer clock. Each pause lasts at most HOLD_LIMIT_MS,
// and a player gets MAX_HOLDS pauses per clue, so nobody can stall the game indefinitely.
const HOLD_LIMIT_MS = 15000
const MAX_HOLDS = 3
// Without a host, a connected player who doesn't pick a clue, or doesn't wager on a Daily Double, would hold up the game
// for good. After this long the game picks a clue, or locks in the $5 minimum, for them.
const TURN_MS = 45000
function cancelLeave(code, playerId) { const key=leaveKey(code,playerId); clearTimeout(leaveTimers.get(key)); leaveTimers.delete(key) }
// A player's phone went away: if it isn't back within `ms`, the game hands off whatever it was waiting on them for.
function startLeave(game, pid, ms=RECONNECT_GRACE_MS) {
  const key=leaveKey(game.code,pid); clearTimeout(leaveTimers.get(key))
  leaveTimers.set(key, setTimeout(() => { leaveTimers.delete(key); const current=games.get(game.code); if (current) (modeOf(current)?.playerLeft ?? playerLeft)(current, pid) }, ms))
}

// Room codes are read off a TV across the room and typed on a phone, so they leave out the look-alikes 0/O and 1/I.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const roomCode = () => Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
const clone = (x) => JSON.parse(JSON.stringify(x))
const connectedPlayers = (game) => [...game.players.values()].filter((player) => player.socketId)
// The next pick goes to the lowest score in the room. It never touches a clue that's still being played.
function assignLowestConnected(game) {
  const players = connectedPlayers(game)
  if (!players.length) return null
  const low = Math.min(...players.map((player) => player.score))
  const choices = players.filter((player) => player.score === low)
  const player = choices[Math.floor(Math.random() * choices.length)]
  game.turnPlayerId = player.id
  return player
}

// Every game's public state carries `tutorial` (null outside its practice round; see server/tutorial.js).
function publicGame(game) {
  const mode=modeOf(game); if(mode) return { ...mode.publicGame(game), ...(mode.rulingTurn ? { rulingTurn: mode.rulingTurn(game) } : {}), tutorial: publicTutorial(game) }
  if(game.tutorial) setTutorialStep(game, practiceStep(game))
  const activeQuestion=game.activeQuestion ? clone(game.activeQuestion) : null
  const board=game.hostless ? clone(currentBoard(game)) : currentBoard(game)
  if(game.hostless) board?.forEach((category)=>category.questions.forEach((question)=>delete question.answer))
  if(game.hostless && activeQuestion?.question && !game.reveal) delete activeQuestion.question.answer
  return {
    code: game.code, status: game.status, hostless: !!game.hostless, board, boardIndex: game.boardIndex, boardCount: game.boards.length, roundNames: game.roundNames,
    final: !game.final ? null : game.hostless && !game.reveal ? { ...game.final, answer: undefined } : game.final, hasFastMoney: !!game.fastMoneyClues, fastMoney: publicFastMoney(game),
    players: [...game.players.values()].map(({ socketId, ...player }) => ({ ...player, connected: !!socketId })),
    buzzerOpen: game.buzzerOpen, buzzedPlayer: game.buzzedPlayer, buzzedAtMs: game.buzzedAtMs, buzzTimes: game.buzzTimes, buzzInputDeadline: game.buzzInputDeadline,
    activeQuestion, reveal: game.reveal, hostConnected: !!game.hostSocketId,
    finalResponses: [...game.finalResponses.entries()].map(([playerId, response]) => ({ playerId, ...response })),
    turnPlayerId: game.turnPlayerId, answeringPlayerId: game.answeringPlayerId, incorrectPlayerIds: game.incorrectPlayerIds,
    clueDeadline: game.clueDeadline, preBuzzDeadline: game.preBuzzDeadline, answerDeadline: game.answerDeadline, turnDeadline: game.turnDeadline ?? null, finalDeadline: game.finalDeadline, finalTimeUp: !!game.finalTimeUp, clockPaused: !!game.pausedClock, pausedRemaining: game.pausedRemaining ?? null, holdsUsed: Object.fromEntries(game.holdCounts || []), skipVotes: game.skipVotes || [], tutorial: publicTutorial(game), serverNow: Date.now(), lastEvent: game.lastEvent
  }
}
// Every change to a game is sent out through here, which also marks the room for the next snapshot.
function emitGame(game) { io.to(game.code).emit('game:update', publicGame(game)); dirtyRooms.add(game.code) }
// Every game clock runs through schedule(). Besides the live timer it keeps a plan, { at, kind }, which is what a
// snapshot stores: after a restart the game's module re-arms each planned timer through its TIMERS[kind] (see
// server/snapshot.js). `kind` defaults to the timer's name; a name used for different jobs passes its own.
const timerPlans = new Map()
function clearGameTimers(game) { const timers=gameTimers.get(game.code)||{}; for(const timer of Object.values(timers)) clearTimeout(timer); gameTimers.set(game.code,{}); timerPlans.set(game.code,{}) }
function schedule(game, name, ms, fn, kind=name) {
  const timers=gameTimers.get(game.code)||{}, plans=timerPlans.get(game.code)||{}
  clearTimeout(timers[name])
  const plan={ at: Date.now()+ms, kind }; plans[name]=plan
  timers[name]=setTimeout(()=>{ if(plans[name]===plan) delete plans[name]; fn() }, ms)
  gameTimers.set(game.code,timers); timerPlans.set(game.code,plans)
}
function cancelTimer(game, name) { clearTimeout((gameTimers.get(game.code)||{})[name]); delete (timerPlans.get(game.code)||{})[name] }
// Jeopardy's clocks, by kind. Each reads what it needs off the game, so a restored game re-arms them the same way.
const JEOPARDY_TIMERS = {
  preBuzz: (game, ms) => schedule(game,'preBuzz',ms,()=>openHostlessBuzzers(game)),
  clue: (game, ms) => schedule(game,'clue',ms,()=>timeoutClue(game)),
  answer: (game, ms) => { const answering=game.answeringPlayerId; schedule(game,'answer',ms,()=>answerTimedOut(game,answering)) },
  reveal: (game, ms) => schedule(game,'reveal',ms,()=>returnToBoard(game)),
  turn: (game, ms) => schedule(game,'turn',ms,()=>turnTimedOut(game)),
  final: (game, ms) => schedule(game,'final',ms,()=>revealFinal(game)),
  finalEnd: (game, ms) => schedule(game,'finalEnd',ms,()=>afterFinal(game)),
  practiceEnd: (game, ms) => schedule(game,'practiceEnd',ms,()=>endPractice(game)),
  // Fast Money's one clock: the next turn starting (after the intro or between players), or the turn running out.
  fmTurn: (game, ms) => schedule(game,'fm',ms,()=>beginFastMoneyTurn(game),'fmTurn'),
  fmClock: (game, ms) => schedule(game,'fm',ms,()=>endFastMoneyTurn(game),'fmClock'),
  fmEnd: (game, ms) => schedule(game,'fmEnd',ms,()=>finishGame(game)),
}
const survey = createSurveyGames({ io, games, emitGame, schedule, clearGameTimers, gameTimers, cancelLeave })
const wheel = createWheelGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
const fib = createFibGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
const price = createPriceGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
const tongue = createTongueGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
const budget = createBudgetGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
const herring = createHerringGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
const pindrop = createPinDropGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
const minds = createMindsGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
// Odd One Out deals its words on the server, so they never pass through the TV that set the game up.
const oddPairs = (() => { try { return pairsFromPack(JSON.parse(readFileSync(new URL('../src/oddone/pairs.json', import.meta.url), 'utf8'))) } catch (error) { console.warn(`Odd One Out: no word pairs (${error.message})`); return [] } })()
const oddone = createOddOneGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave, pairs: oddPairs })
// Anime Clue Drop's Food pictures, read from Tumblr when there's a key (server/food.js).
const food = createFoodSource({ apiKey: process.env.TUMBLR_API_KEY })
const anime = createAnimeGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave, foodFor: food.postsFor })
const populous = createPopulousGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
const deepcut = createDeepCutGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave })
// Shortest Clip deals songs on the server (the picker chooses a genre and a year mid-game), so it reads its pack here.
// Each song's preview comes from Deezer when it's dealt: their links expire within a day, so none are kept for long.
const hitsSongs = (() => { try { return songsFromPack(JSON.parse(readFileSync(new URL('../public/data/hits-pack.json', import.meta.url), 'utf8'))) } catch (error) { console.warn(`Shortest Clip: no song pack (${error.message})`); return [] } })()
const previews = new Map()
async function hitsLookup(id) {
  const kept = previews.get(id)
  if (kept && kept.until > Date.now()) return kept.clip
  const clip = await deezerLookup(id)
  if (clip) { previews.set(id, { clip, until: Date.now() + 60 * 60 * 1000 }); if (previews.size > 2000) previews.delete(previews.keys().next().value) }
  return clip
}
const hits = createHitsGames({ io, games, emitGame, schedule, clearGameTimers, cancelLeave, songs: hitsSongs, lookup: hitsLookup })
// Each module provides { MAX_PLAYERS, makeGame, publicGame, playerJoined, playerLeft, hostAction, register },
// and optionally hostJoined(game, socket) for a host screen or controller connecting and maxPlayers(game)
// when the limit depends on the game (Spin & Solve teams take more phones than solo play), with fullMessage(game) for
// what a phone that can't join is told when the reason isn't a full room (a Red Herring case that has been dealt).
const modes = { survey, wheel, fib, price, tongue, budget, herring, minds, oddone, pindrop, anime, populous, deepcut, hits }
// Looked up with hasOwn because the name comes from the browser ("toString" must not count as a game).
const modeFor = (kind) => Object.hasOwn(modes, kind) ? modes[kind] : undefined
const modeOf = (game) => modeFor(game?.kind)
// Out of a game's tutorial into its first real round: the mode's own endTutorial(game), or Jeoparty's practice round.
const leaveTutorial = (game) => { const mode=modeOf(game); return mode ? mode.endTutorial?.(game) : endPractice(game) }
// The board being played: the practice board during the tutorial, otherwise the current round's.
const currentBoard = (game) => game.tutorial ? game.practiceBoard : game.boards[game.boardIndex]
// Every change to a score from a clue goes through here. Nothing scores in the practice round.
function award(game, player, amount) { if(!game.tutorial) player.score+=amount }
function markUsed(game) { const active=game.activeQuestion; if (!active || active.final) return; const question=currentBoard(game)?.[active.categoryIndex]?.questions?.[active.questionIndex]; if(question) question.used=true }
function startFinal(game) { clearGameTimers(game); clearHolds(game, true); game.status='final'; game.activeQuestion={final:true,question:clone(game.final)}; game.preBuzzDeadline=null; game.clueDeadline=null; game.answerDeadline=null; game.finalDeadline=Date.now()+50000; game.finalTimeUp=false; game.reveal=false; game.buzzerOpen=false; JEOPARDY_TIMERS.final(game,50000); emitGame(game) }
function returnToBoard(game) { clearGameTimers(game); markUsed(game); game.activeQuestion=null; game.preBuzzDeadline=null; game.clueDeadline=null; game.cluePausedRemaining=null; game.answerDeadline=null; game.buzzerOpen=false; game.buzzerOpenedAt=null; game.buzzedPlayer=null; game.buzzedAtMs=null; game.buzzTimes={}; game.buzzInputDeadline=null; game.answeringPlayerId=null; game.reveal=false; game.incorrectPlayerIds=[]; game.skipVotes=[]; const boardDone=currentBoard(game)?.every((category)=>category.questions.every((question)=>question.used)); if(game.tutorial) { if(boardDone && game.hostless) JEOPARDY_TIMERS.practiceEnd(game,PRACTICE_END_MS) } else if(game.hostless && boardDone) return nextBoard(game); startTurnClock(game); emitGame(game) }
function resetClueState(game) { clearHolds(game, true); game.activeQuestion=null; game.preBuzzDeadline=null; game.clueDeadline=null; game.cluePausedRemaining=null; game.answerDeadline=null; game.turnDeadline=null; game.buzzerOpen=false; game.buzzerOpenedAt=null; game.buzzedPlayer=null; game.buzzedAtMs=null; game.buzzTimes={}; game.buzzInputDeadline=null; game.answeringPlayerId=null; game.reveal=false; game.incorrectPlayerIds=[]; game.skipVotes=[] }
// Move on from the current board: the next round if there is one, otherwise Final Jeopardy, Fast Money or the end.
function nextBoard(game) { if(game.tutorial) return endPractice(game); clearGameTimers(game); resetClueState(game); if(game.boardIndex < game.boards.length-1) { game.boardIndex++; startTurnClock(game); emitGame(game) } else endRounds(game) }
function endRounds(game) { if(game.final) startFinal(game); else afterFinal(game) }
function afterFinal(game) { clearGameTimers(game); resetClueState(game); game.finalDeadline=null; game.finalTimeUp=false; if(game.fastMoneyClues && startFastMoney(game)) return; finishGame(game) }
function finishGame(game) { clearGameTimers(game); resetClueState(game); game.status='complete'; emitGame(game) }

const openClues = (game) => currentBoard(game).flatMap((category, categoryIndex)=>category.questions.map((question, questionIndex)=>({ categoryIndex, questionIndex, used: question.used }))).filter((clue)=>!clue.used)
// Starts the clock on the player a hostless game is waiting on for a pick or a wager, or stops it if it isn't waiting.
function startTurnClock(game) {
  cancelTimer(game,'turn'); game.turnDeadline=null
  const active=game.activeQuestion
  if(!game.hostless || game.status!=='playing' || (active ? !active.dailyDouble || active.dailyReady || game.reveal : !openClues(game).length)) return
  game.turnDeadline=Date.now()+TURN_MS; JEOPARDY_TIMERS.turn(game,TURN_MS)
}
function turnTimedOut(game) {
  // Nobody's here: stop, rather than play the board out to an empty room. The next player back starts the clock again.
  if(!connectedPlayers(game).length) { game.turnDeadline=null; return emitGame(game) }
  if(game.activeQuestion) return lockDailyWager(game, 5)
  const clues=openClues(game), clue=clues[game.tutorial ? 0 : Math.floor(Math.random()*clues.length)]
  if(clue) beginClue(game, clue.categoryIndex, clue.questionIndex)
}
function lockDailyWager(game, wager) {
  const active=game.activeQuestion
  active.dailyWager=wager; active.dailyReady=true; game.answeringPlayerId=null; game.buzzerOpenedAt=null; game.buzzedAtMs=null; game.clueDeadline=null; startTurnClock(game)
  if(game.hostless){ game.preBuzzDeadline=Date.now()+10000; JEOPARDY_TIMERS.preBuzz(game,10000) }
  emitGame(game)
}

// ---------- Practice round (the tutorial; see docs/tutorial.md) ----------
// Before the first round, a one-category board with two practice clues: a regular clue to buzz in and answer, then a
// Daily Double to wager on. It plays exactly like the real board, except that nothing scores. The coach text for
// each step is JEOPARTY_COACH in src/main.jsx.
const PRACTICE_STEPS = ['pick', 'read', 'buzz', 'answer', 'wager', 'reveal', 'done']
// Without a host, round one starts this long after the last practice clue. With a host, the host starts it.
const PRACTICE_END_MS = 9000
const practiceBoard = () => [{ name: 'Practice round', questions: [
  { id: 'practice-1', category: 'Practice round', question: 'Fourth from the Sun, this planet is known as the Red Planet', answer: 'Mars', value: 200, used: false, dailyDouble: false },
  { id: 'practice-2', category: 'Practice round', question: 'It’s the largest and deepest ocean on Earth', answer: 'the Pacific (Ocean)', value: 400, used: false, dailyDouble: true },
] }]
function beginPractice(game) { beginTutorial(game, PRACTICE_STEPS); game.practiceBoard=practiceBoard() }
// The step is read off the clue's state, so the coach always matches what's on screen.
function practiceStep(game) {
  const active=game.activeQuestion
  if(!active) return game.practiceBoard.every((category)=>category.questions.every((question)=>question.used)) ? 'done' : 'pick'
  if(game.reveal) return 'reveal'
  if(active.dailyDouble && !active.dailyReady) return 'wager'
  if(game.answeringPlayerId || game.buzzedPlayer) return 'answer'
  return game.buzzerOpen ? 'buzz' : 'read'
}
// The practice is over (played through or skipped): clear it away and start round one with a fresh pick.
function endPractice(game) {
  if(!endTutorial(game)) return
  clearGameTimers(game); resetClueState(game); game.practiceBoard=null
  for(const player of game.players.values()) player.score=0
  const players=connectedPlayers(game); game.turnPlayerId=players[Math.floor(Math.random()*players.length)]?.id || null
  startTurnClock(game); emitGame(game)
}

// ---------- Fast Money ----------
const fastMoneyTarget = (game) => Math.ceil(game.fastMoneyClues.length * game.fm.playerIds.length * 0.8)
function publicFastMoney(game) {
  const fm=game.fm; if(!fm || game.status!=='fastmoney') return null
  const clues=game.fastMoneyClues, reveal=fm.phase==='reveal', current=fm.phase==='playing' && fm.queue.length ? fm.queue[0] : null
  return {
    phase: fm.phase, playerIds: fm.playerIds, activePlayerId: reveal ? null : fm.playerIds[fm.turn], deadline: fm.deadline, turnMs: fastMoneyTurnMs(game),
    target: fastMoneyTarget(game), points: FAST_MONEY.points, bonus: FAST_MONEY.bonus, clueCount: clues.length,
    current: current==null ? null : { index: current, category: clues[current].category, question: clues[current].question },
    progress: Object.fromEntries(fm.playerIds.map((id)=>[id, fm.answers[id].map((answer)=>answer.status)])),
    results: reveal ? { clues: clues.map(({ category, question, answer })=>({ category, question, answer })), answers: fm.answers, totalCorrect: fm.totalCorrect, bonusWon: fm.bonusWon, earned: fm.applied } : null,
  }
}
function startFastMoney(game) {
  const contenders=connectedPlayers(game).sort((a,b)=>b.score-a.score).slice(0,2)
  if(!contenders.length) return false
  clearGameTimers(game); resetClueState(game)
  game.status='fastmoney'
  game.fm={ playerIds: contenders.map((player)=>player.id), turn: 0, phase: 'intro', queue: [], answers: {}, applied: {}, deadline: Date.now()+FAST_MONEY.introMs }
  for(const player of contenders) game.fm.answers[player.id]=game.fastMoneyClues.map(()=>({ response: '', correct: false, status: 'pending' }))
  JEOPARDY_TIMERS.fmTurn(game,FAST_MONEY.introMs)
  emitGame(game); return true
}
function beginFastMoneyTurn(game) {
  const fm=game.fm; if(!fm || game.status!=='fastmoney') return
  const ms=fastMoneyTurnMs(game)
  fm.phase='playing'; fm.queue=game.fastMoneyClues.map((_,index)=>index); fm.deadline=Date.now()+ms
  JEOPARDY_TIMERS.fmClock(game,ms); emitGame(game)
}
function endFastMoneyTurn(game) {
  const fm=game.fm; if(!fm || fm.phase!=='playing') return
  cancelTimer(game,'fm'); fm.queue=[]
  if(fm.turn===0 && fm.playerIds.length>1) { fm.turn=1; fm.phase='between'; fm.deadline=Date.now()+FAST_MONEY.betweenMs; JEOPARDY_TIMERS.fmTurn(game,FAST_MONEY.betweenMs); emitGame(game); return }
  fm.phase='reveal'; fm.deadline=null; scoreFastMoney(game)
  game.lastEvent={ type: fm.bonusWon ? 'correct' : 'reveal', playerId: null, at: Date.now() }
  if(game.hostless) JEOPARDY_TIMERS.fmEnd(game,FAST_MONEY.hostlessRevealMs)
  emitGame(game)
}
// Applies (or, after a host override, re-applies) Fast Money winnings so each player's score changes by exactly what they earned.
function scoreFastMoney(game) {
  const fm=game.fm
  fm.totalCorrect=fm.playerIds.reduce((total,id)=>total+fm.answers[id].filter((answer)=>answer.correct).length,0)
  fm.bonusWon=fm.totalCorrect>=fastMoneyTarget(game)
  for(const id of fm.playerIds) {
    const earned=fm.answers[id].filter((answer)=>answer.correct).length*FAST_MONEY.points+(fm.bonusWon ? FAST_MONEY.bonus : 0)
    const player=game.players.get(id); if(player) player.score+=earned-(fm.applied[id]||0)
    fm.applied[id]=earned
  }
}
// `at` is the clue the phone was showing: the second half of a double tap is for a clue that has already gone.
function answerFastMoney(game, playerId, response, pass, at) {
  const fm=game.fm
  if(!fm || game.status!=='fastmoney' || fm.phase!=='playing' || fm.playerIds[fm.turn]!==playerId || !fm.queue.length || (at!=null && at!==fm.queue[0])) return
  const index=fm.queue[0], entry=fm.answers[playerId][index], text=String(response || '').trim().slice(0,200)
  if(pass || !text) { entry.status='passed'; fm.queue.push(fm.queue.shift()) }
  else { entry.response=text; entry.correct=answersMatch(text,game.fastMoneyClues[index].answer); entry.status='answered'; fm.queue.shift() }
  if(!fm.queue.length) endFastMoneyTurn(game); else emitGame(game)
}
// Shows the answer, then goes back to the board. Giving the lowest score the next pick sets who chooses the next clue
// only: nobody is answering while the answer is up (handing the clue back here let a player who had just missed a
// Daily Double submit again, and lose the wager again, on every press).
function revealThenReturn(game, eventType='reveal', giveLowestControl=false, answering=game.answeringPlayerId) { clearGameTimers(game); clearHolds(game); if(giveLowestControl) assignLowestConnected(game); game.answeringPlayerId=null; game.buzzedPlayer=null; game.buzzerOpen=false; game.reveal=true; game.answerDeadline=null; game.lastEvent={type:eventType,playerId:answering,at:Date.now()}; emitGame(game); JEOPARDY_TIMERS.reveal(game,5000) }
// Each player's answer to a clue (or to Final Jeoparty) is scored at most once, however many times a phone sends it
// or the host taps Correct / Incorrect. Returns true the first time for that player and clue.
function judgeOnce(game, playerId) { const active=game.activeQuestion; if(!active || !playerId) return false; active.judged ||= []; if(active.judged.includes(playerId)) return false; active.judged.push(playerId); return true }
const alreadyJudged = (game, playerId) => !!game.activeQuestion?.judged?.includes(playerId)
function timeoutClue(game) { const active=game.activeQuestion; if(active?.dailyDouble) { const player=game.players.get(active.dailyPlayerId); if(player && active.dailyReady && judgeOnce(game, player.id)) award(game, player, -active.dailyWager); revealThenReturn(game,'reveal',true) } else revealThenReturn(game,'reveal',true) }
// Final Jeopardy clock ran out (or everyone locked in). Hostless games score and reveal straight away.
// With a host, responses are only locked: the host reveals each player's response on the main screen, then the correct answer.
function revealFinal(game) { cancelTimer(game,'final'); clearHolds(game); game.finalDeadline=null; game.finalTimeUp=true; if(!game.hostless) { emitGame(game); return } for(const [playerId,response] of game.finalResponses){ if(response.scored) continue; const player=game.players.get(playerId); if(player){ player.score+=response.correct ? response.wager : -response.wager; response.scored=true } } game.reveal=true; JEOPARDY_TIMERS.finalEnd(game,15000); emitGame(game) }
const allFinalResponsesRevealed = (game) => [...game.finalResponses.values()].every((response)=>response.revealed)
// Nobody in the room can still answer this clue. (Someone who missed it and then dropped doesn't count for someone else.)
const everyoneOut = (game) => connectedPlayers(game).every((player)=>game.incorrectPlayerIds.includes(player.id))
function resumeBuzzersAfterIncorrect(game) { const remaining=game.cluePausedRemaining ?? 45000; game.clueDeadline=Date.now()+remaining; game.cluePausedRemaining=null; game.buzzerOpen=true; game.buzzerOpenedAt=Date.now(); game.buzzedAtMs=null; game.buzzTimes={}; game.buzzInputDeadline=null; JEOPARDY_TIMERS.clue(game,remaining) }
function resolveHostlessAnswer(game, playerId, response) { const player=game.players.get(playerId), active=game.activeQuestion; if(!player || !active || active.final || game.reveal || game.answeringPlayerId!==playerId || !judgeOnce(game, playerId)) return; cancelTimer(game,'answer'); clearHolds(game); const value=active.dailyDouble ? active.dailyWager : active.question.value; const correct=answersMatch(response,active.question.answer); game.answeringPlayerId=null; game.answerDeadline=null; game.buzzedPlayer=null; if(correct){ award(game, player, value); game.turnPlayerId=playerId; revealThenReturn(game,'correct',false,playerId); return } award(game, player, -value); if(!game.incorrectPlayerIds.includes(playerId)) game.incorrectPlayerIds.push(playerId); game.lastEvent={type:'incorrect',playerId,at:Date.now()}; if(active.dailyDouble || everyoneOut(game)) revealThenReturn(game,'reveal',true); else { resumeBuzzersAfterIncorrect(game); if(!checkSkip(game)) emitGame(game) } }
function openAnswerWindow(game, playerId) { game.buzzedPlayer=playerId; game.answeringPlayerId=playerId; game.buzzerOpen=false; game.cluePausedRemaining=game.clueDeadline ? Math.max(0,game.clueDeadline-Date.now()) : game.cluePausedRemaining; game.clueDeadline=null; game.answerDeadline=Date.now()+10000; cancelTimer(game,'clue'); game.holdCounts=new Map(); emitGame(game); JEOPARDY_TIMERS.answer(game,10000) }
function answerTimedOut(game, playerId) { if(game.answeringPlayerId!==playerId) return; if(game.hostless) resolveHostlessAnswer(game,playerId,''); else { const p=game.players.get(playerId); if(p&&game.activeQuestion&&!game.reveal&&judgeOnce(game, playerId)){const penalty=game.activeQuestion.dailyDouble ? game.activeQuestion.dailyWager : game.activeQuestion.question.value; award(game, p, -penalty); if(!game.incorrectPlayerIds.includes(playerId))game.incorrectPlayerIds.push(playerId); game.lastEvent={type:'incorrect',playerId,at:Date.now()}; game.buzzedPlayer=null;game.answeringPlayerId=null;game.answerDeadline=null; if(game.activeQuestion.dailyDouble) revealThenReturn(game,'reveal',true); else if(everyoneOut(game))revealThenReturn(game,'reveal',true); else { resumeBuzzersAfterIncorrect(game); if(!checkSkip(game)) emitGame(game) } } } }
// ---------- Confirm-before-submit clock holds ----------
// The clock being held is the answering player's 10-second window, or the shared Final Jeopardy clock.
function holdClock(game, playerId) {
  const final=game.status==='final'
  if(final ? (game.reveal || game.finalTimeUp || game.finalResponses.has(playerId) || !(game.players.get(playerId)?.score >= 1)) : (!game.hostless || game.answeringPlayerId!==playerId)) return
  game.holds ||= new Map(); game.holdCounts ||= new Map()
  if(game.holds.has(playerId) || (game.holdCounts.get(playerId) || 0) >= MAX_HOLDS) return
  if(!game.pausedClock) {
    const deadline=final ? game.finalDeadline : game.answerDeadline
    if(!deadline) return
    game.pausedRemaining=Math.max(0, deadline-Date.now()); game.pausedClock=final ? 'final' : 'answer'
    if(final) game.finalDeadline=null; else game.answerDeadline=null
    cancelTimer(game, final ? 'final' : 'answer')
  }
  game.holdCounts.set(playerId, (game.holdCounts.get(playerId) || 0)+1)
  game.holds.set(playerId, setTimeout(()=>releaseClock(game, playerId), HOLD_LIMIT_MS))
  emitGame(game)
}
// Resumes the clock from where it stopped once nobody is holding it.
function releaseClock(game, playerId, quiet=false) {
  if(!game.holds?.has(playerId)) return
  clearTimeout(game.holds.get(playerId)); game.holds.delete(playerId)
  if(!game.holds.size && game.pausedClock) {
    const ms=game.pausedRemaining, kind=game.pausedClock
    game.pausedClock=null; game.pausedRemaining=null
    if(kind==='final') { game.finalDeadline=Date.now()+ms; JEOPARDY_TIMERS.final(game,ms) }
    else { game.answerDeadline=Date.now()+ms; JEOPARDY_TIMERS.answer(game,ms) }
  }
  if(!quiet) emitGame(game)
}
function clearHolds(game, resetCounts=false) {
  for(const timer of game.holds?.values() || []) clearTimeout(timer)
  game.holds?.clear(); game.pausedClock=null; game.pausedRemaining=null
  if(resetCounts) game.holdCounts=new Map()
}
function openHostlessBuzzers(game) { if(!game.hostless || !game.activeQuestion || game.reveal) return; game.preBuzzDeadline=null; game.buzzerOpen=true; game.buzzerOpenedAt=Date.now(); game.clueDeadline=Date.now()+45000; JEOPARDY_TIMERS.clue(game,45000); emitGame(game) }
function beginClue(game, categoryIndex, questionIndex) { const q=currentBoard(game)?.[categoryIndex]?.questions[questionIndex]; if(game.activeQuestion || !q || q.used) return false; clearGameTimers(game); const dailyPlayer=q.dailyDouble ? (game.players.get(game.turnPlayerId) || connectedPlayers(game)[Math.floor(Math.random()*connectedPlayers(game).length)]) : null; if(dailyPlayer) game.lastEvent={type:'daily',playerId:dailyPlayer.id,at:Date.now()}; game.activeQuestion={categoryIndex,questionIndex,question:clone(q),dailyDouble:!!q.dailyDouble,dailyPlayerId:dailyPlayer?.id||null,dailyWager:null,dailyReady:!q.dailyDouble}; game.preBuzzDeadline=null; game.clueDeadline=null; game.cluePausedRemaining=null; game.answerDeadline=null; game.buzzerOpenedAt=null; game.buzzedPlayer=null; game.buzzedAtMs=null; game.buzzTimes={}; game.buzzInputDeadline=null; game.answeringPlayerId=null; game.incorrectPlayerIds=[]; game.skipVotes=[]; game.buzzerOpen=false; game.reveal=false; if(game.hostless && !q.dailyDouble){ game.preBuzzDeadline=Date.now()+10000; JEOPARDY_TIMERS.preBuzz(game,10000) } startTurnClock(game); emitGame(game); return true }
// Vote to skip (hostless and host mode): everyone still in the running (connected and not already wrong on this clue) must vote before the clue is skipped.
function canSkip(game) { const active=game.activeQuestion; return !!(game.status==='playing' && !game.tutorial && active && !active.final && !active.dailyDouble && !game.reveal) }
function checkSkip(game) {
  if(!canSkip(game)) return false
  const needed=connectedPlayers(game).filter((player)=>!game.incorrectPlayerIds.includes(player.id))
  if(!needed.length || !needed.every((player)=>game.skipVotes.includes(player.id))) return false
  game.answeringPlayerId=null; game.buzzedPlayer=null
  revealThenReturn(game,'reveal',true); return true
}
// Runs once a disconnected player has stayed away past the grace period.
function playerLeft(game, pid) {
  const player=game.players.get(pid)
  if (!player || player.socketId) return
  handOff(game, pid)
  if (!checkSkip(game)) emitGame(game)
}
// Hands on anything the game is waiting on this player for (they stayed away, or were kicked): a Daily Double goes to
// the lowest score, as does the next pick, and an open answer goes back to the buzzers. While an answer is up there's
// only the pick to hand on, since the reveal's own clock takes the game back to the board.
function handOff(game, pid) {
  const active=game.reveal ? null : game.activeQuestion
  if (active?.dailyDouble && active.dailyPlayerId===pid) {
    const replacement=assignLowestConnected(game)
    if (replacement) { clearGameTimers(game); clearHolds(game, true); active.dailyPlayerId=replacement.id; active.dailyReady=false; active.dailyWager=null; game.answeringPlayerId=null; game.buzzedPlayer=null; game.buzzerOpen=false; game.preBuzzDeadline=null; game.clueDeadline=null; game.answerDeadline=null; startTurnClock(game) }
  } else if (active && (game.answeringPlayerId===pid || game.buzzedPlayer===pid)) {
    cancelTimer(game,'answer'); clearHolds(game)
    game.answeringPlayerId=null; game.buzzedPlayer=null; game.answerDeadline=null
    if (everyoneOut(game)) revealThenReturn(game,'reveal',true); else resumeBuzzersAfterIncorrect(game)
  } else if (game.turnPlayerId===pid && assignLowestConnected(game) && !game.activeQuestion) startTurnClock(game)
}
// Runs when someone joins or comes back: if the game is waiting on a player who's gone for good (everyone dropped, or
// the last player was kicked, or it started with nobody in), hand that on to someone who's here.
function handToSomeoneHere(game) {
  if (game.status!=='playing') return
  const gone=(pid)=>!game.players.get(pid)?.socketId && !leaveTimers.has(leaveKey(game.code,pid)), active=game.activeQuestion
  if (active?.dailyDouble && gone(active.dailyPlayerId)) handOff(game, active.dailyPlayerId)
  if (gone(game.turnPlayerId) && assignLowestConnected(game) && !active) startTurnClock(game)
  if (!game.turnDeadline) startTurnClock(game)
}
const text = (value, max = 500) => String(value ?? '').trim().slice(0, max)
// Custom boards come from the browser, so keep only well-formed rounds of 1–6 categories with 1–6 clues each.
function cleanConfig(config) {
  const boards=(Array.isArray(config?.boards) ? config.boards : []).slice(0,3).map((board, boardIndex)=>(Array.isArray(board) ? board : []).slice(0,6).map((category, categoryIndex)=>({
    name: text(category?.name, 80) || `Category ${categoryIndex+1}`,
    questions: (Array.isArray(category?.questions) ? category.questions : []).slice(0,6).map((q, i)=>({ id: text(q?.id, 60) || `b${boardIndex}c${categoryIndex}q${i}`, category: text(q?.category || category?.name, 80), question: text(q?.question), answer: text(q?.answer, 200), value: Math.max(0, Math.min(100000, Math.trunc(Number(q?.value)) || (i+1)*(boardIndex+1)*200)) })),
  })).filter((category)=>category.questions.length)).filter((board)=>board.length)
  if(!boards.length) throw new Error('A game needs at least one board with clues.')
  const final=config?.final && text(config.final.question) && text(config.final.answer) ? { ...config.final, category: text(config.final.category, 80), question: text(config.final.question), answer: text(config.final.answer, 200) } : null
  const fastMoneyClues=Array.isArray(config?.fastMoney?.clues) ? config.fastMoney.clues.slice(0,5).map((clue)=>({ category: text(clue?.category, 80), question: text(clue?.question), answer: text(clue?.answer, 200) })).filter((clue)=>clue.question && clue.answer) : []
  const roundNames=boards.map((_, index)=>text(config?.roundNames?.[index], 40) || DEFAULT_ROUND_NAMES[index])
  return { boards, final, fastMoney: fastMoneyClues.length ? { clues: fastMoneyClues } : null, roundNames, hostless: !!config?.hostless, tutorial: !!config?.tutorial }
}
function makeGame(code, rawConfig) {
  const config=cleanConfig(rawConfig)
  // Blank squares on custom boards start out used so they show empty and never need playing.
  const boards = config.boards.map((board) => board.map((category) => ({ ...category, questions: category.questions.map((q) => ({ ...q, used: !q.question || !q.answer, dailyDouble: false })) })))
  boards.forEach((board, index) => {
    const clues=board.flatMap((category, categoryIndex)=>category.questions.map((question,questionIndex)=>({question,categoryIndex,questionIndex}))).filter(({question})=>!question.used)
    const count=Math.min(index===0 ? 1 : 2, Math.max(1, Math.floor(clues.length/10)))
    for(let i=0;i<count&&clues.length;i++){const pick=clues.splice(Math.floor(Math.random()*clues.length),1)[0];pick.question.dailyDouble=true}
  })
  return {
    code, status: 'lobby', hostSocketId: null, hostless: !!config.hostless, players: new Map(),
    config: clone(config),
    boards,
    boardIndex: 0, roundNames: config.roundNames, fastMoneyClues: config.fastMoney?.clues || null, fm: null,
    final: config.final, tutorial: null, practiceBoard: null, buzzerOpen: false, buzzerOpenedAt: null, buzzedPlayer: null, buzzedAtMs: null, buzzTimes: {}, buzzInputDeadline: null, activeQuestion: null, reveal: false, finalResponses: new Map(), turnPlayerId: null, answeringPlayerId: null, incorrectPlayerIds: [], skipVotes: [], preBuzzDeadline:null, clueDeadline: null, cluePausedRemaining: null, answerDeadline: null, turnDeadline: null, finalDeadline: null, lastEvent: null
  }
}

// Rooms the host closed by going back to the settings. Their codes aren't handed out again for a while, so a
// phone holding an old code is told the game was closed rather than landing in someone else's new room.
// Each entry is { at, reason }: 'host' (Back to settings) or 'idle' (nobody played for ROOM_IDLE_MS, below).
const closedGames = new Map()
const CLOSED_CODE_MS = 12 * 60 * 60 * 1000
const wasClosed = (code) => closedGames.has(String(code || '').toUpperCase())
const closedReason = (code) => closedGames.get(String(code || '').toUpperCase())?.reason
function forgetOldClosedGames() { const now=Date.now(); for (const [code, { at }] of closedGames) if (now - at > CLOSED_CODE_MS) closedGames.delete(code) }
// End the room: every phone, TV and controller in it is told why, taken out of it, and the room is freed.
function closeGame(game, reason = 'host') {
  clearGameTimers(game); gameTimers.delete(game.code)
  for (const timer of game.holds?.values() || []) clearTimeout(timer)
  for (const playerId of game.players.keys()) cancelLeave(game.code, playerId)
  games.delete(game.code); closedGames.set(game.code, { at: Date.now(), reason }); forgetPairing(game.code)
  dirtyRooms.delete(game.code); if (snapshots) queueWrite(game.code, () => snapshots.save(game.code, encodeClosed(reason)))
  io.to(game.code).emit('game:closed', { code: game.code, reason })
  io.in(game.code).socketsLeave(game.code)
}

// Abandoned rooms. A room otherwise lasts until the host goes back to the settings, so a TV tab closed mid-game would
// keep its room (players, timers, the whole board) in memory for good. Any socket event naming the room counts as
// activity; a room with none for ROOM_IDLE_MS is closed like Back to settings, with reason 'idle'.
// The two env variables are only there so the tests can use short times.
const ROOM_IDLE_MS = Number(process.env.ROOM_IDLE_MS) || 6 * 60 * 60 * 1000
const ROOM_SWEEP_MS = Number(process.env.ROOM_SWEEP_MS) || 10 * 60 * 1000
function touchRoom(code) { const game = typeof code === 'string' && games.get(code.toUpperCase()); if (game) game.lastActiveAt = Date.now() }
function closeIdleRooms(now = Date.now()) {
  for (const game of [...games.values()]) {
    game.lastActiveAt ??= now // a room rebuilt in place (Jeoparty's replay) starts its clock at the next sweep
    if (now - game.lastActiveAt >= ROOM_IDLE_MS) closeGame(game, 'idle')
  }
  forgetOldClosedGames()
}
setInterval(closeIdleRooms, ROOM_SWEEP_MS).unref()

// ---------- Snapshots: games survive a restart (server/snapshot.js) ----------
// Off unless a store is configured. A room that changed is saved every SNAPSHOT_EVERY_MS, and every room is saved when
// the server is told to stop. After a restart a room comes back the first time a screen asks for its code.
const snapshots = storeFromEnv()
const SNAPSHOT_EVERY_MS = Number(process.env.SNAPSHOT_EVERY_MS) || 5000
// Phones take a while to find a restarted server (Render's cold start), so a restored room waits longer for its players.
const RESTORE_GRACE_MS = 60000
// One room's writes go out in order, so a save that was already on its way can't land after the room was closed.
const roomWrites = new Map()
function queueWrite(code, write) {
  const next = (roomWrites.get(code) || Promise.resolve()).then(write).catch((error) => console.warn(`Snapshot of room ${code} failed: ${error.message}`))
  roomWrites.set(code, next); next.then(() => { if (roomWrites.get(code) === next) roomWrites.delete(code) })
  return next
}
function saveRoom(code) {
  const game = games.get(code); if (!game) return
  let buffer; try { buffer = encodeRoom(game, timerPlans.get(code)) } catch (error) { return console.warn(`Room ${code} can't be saved: ${error.message}`) }
  return queueWrite(code, () => snapshots.save(code, buffer))
}
async function saveChangedRooms() {
  const codes = [...dirtyRooms]; dirtyRooms.clear()
  await Promise.all(codes.map(saveRoom))
}
if (snapshots) { setInterval(saveChangedRooms, SNAPSHOT_EVERY_MS).unref(); console.log(`Room snapshots: ${snapshots.name}`) }

// The room for a code: the live one, or (once, however many screens ask at the same moment) the saved one.
const restoring = new Map()
function findGame(rawCode) {
  const code = String(rawCode || '').toUpperCase(), game = games.get(code)
  if (game || !snapshots || closedGames.has(code) || !code) return game
  if (!restoring.has(code)) restoring.set(code, restoreRoom(code).finally(() => restoring.delete(code)))
  return restoring.get(code)
}
async function restoreRoom(code) {
  let data; try { const buffer = await snapshots.load(code); data = buffer && decodeRoom(buffer) } catch (error) { console.warn(`Room ${code} couldn't be read back: ${error.message}`); return undefined }
  if (games.has(code)) return games.get(code)
  if (!data) return undefined
  if (data.closed) { closedGames.set(code, { at: data.savedAt, reason: data.closed }); return undefined }
  const game = data.game, now = Date.now(), downtime = Math.max(0, now - data.savedAt)
  if (now - (game.lastActiveAt ?? data.savedAt) >= ROOM_IDLE_MS) return undefined
  // Every clock gets back the time it had left when the room was saved.
  shiftClocks(game, downtime)
  game.hostSocketId = null; game.lastActiveAt = now
  for (const player of game.players.values()) player.socketId = null
  games.set(code, game)
  const timers = modeOf(game)?.TIMERS ?? JEOPARDY_TIMERS
  for (const [name, plan] of Object.entries(data.timers || {})) {
    if (Object.hasOwn(timers, plan.kind)) timers[plan.kind](game, Math.max(0, plan.at + downtime - now))
    else console.warn(`Room ${code}: no way to bring back its ${name} clock (${plan.kind})`)
  }
  // Jeopardy's "Are you sure?" holds start over, so a held clock still runs again in at most HOLD_LIMIT_MS.
  for (const playerId of game.holds?.keys() || []) game.holds.set(playerId, setTimeout(() => releaseClock(game, playerId), HOLD_LIMIT_MS))
  for (const playerId of game.players.keys()) startLeave(game, playerId, RESTORE_GRACE_MS)
  console.log(`Restored room ${code} (saved ${Math.round(downtime / 1000)} s ago)`)
  return game
}

// Render sends SIGTERM before it stops the server (a deploy, or going to sleep): save every room, then drop the
// sockets so the screens reconnect to the new server, which restores the rooms as they ask for them.
let stopping = false
async function stop(signal) {
  if (stopping) return; stopping = true
  if (snapshots) {
    console.log(`${signal}: saving ${games.size} room(s)`)
    for (const code of games.keys()) dirtyRooms.add(code)
    await saveChangedRooms(); await Promise.all(roomWrites.values())
  }
  io.close(); process.exit(0)
}
process.on('SIGTERM', () => stop('SIGTERM')); process.on('SIGINT', () => stop('SIGINT'))
// Once it's serving, one room's bug mustn't end every game on the server: log it and keep going. (The room it happened in
// may be stuck, but its players can start a new one, and everyone else plays on.) Before then, such as a port that's
// taken, the server still stops, so a failed start is never mistaken for a running one.
const keepServing = (what) => (error) => { if (!httpServer.listening) { console.error(error); process.exit(1) } console.error(`${what}, still serving:`, error) }
process.on('uncaughtException', keepServing('Uncaught error'))
process.on('unhandledRejection', keepServing('Unhandled rejection'))

// The host's key to a room. Only the screen that created it gets it (it's never in the public game), and only a
// screen holding it can become the TV or the host controller, so knowing the room code isn't enough to run the game.
const newSecret = () => randomBytes(18).toString('base64url')
function sameSecret(token, secret) {
  if (typeof secret !== 'string') return false
  const given = Buffer.from(String(token || '')), expected = Buffer.from(secret)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
const isHostToken = (game, token) => sameSecret(token, game.hostToken)
// Each player's key back into their own seat. Player IDs are in the public game (every phone sees them), so an ID
// alone would let anyone in the room take over someone else's seat. The key goes only to that player's phone, and
// lives in game.rejoinKeys rather than on the player, because the games send their players out as they are.
function giveRejoinKey(game, playerId) { game.rejoinKeys ||= new Map(); game.rejoinKeys.set(playerId, newSecret()); return game.rejoinKeys.get(playerId) }
const canRejoin = (game, playerId, key) => sameSecret(key, game.rejoinKeys?.get(playerId))
// "Host controls on your phone": the TV shows a QR code the host's phone scans to become the controller. The TV is
// in full view of the players, so the code doesn't carry the host key itself but a pairing token that works once,
// for PAIR_TTL_MS. The phone trades it for the host key on host:join. One live pairing per room; a new one
// replaces it. Kept out of the game object so no game's public state can ever include it.
const PAIR_TTL_MS = Number(process.env.PAIR_TTL_MS) || 2 * 60 * 1000
const pairings = new Map() // room code -> { token, expires }
const forgetPairing = (code) => pairings.delete(code)
function takePairing(code, token) {
  const pairing = pairings.get(code); if (!pairing) return false
  if (pairing.expires <= Date.now()) { pairings.delete(code); return false }
  if (!sameSecret(token, pairing.token)) return false
  pairings.delete(code); return true
}

io.on('connection', (socket) => {
  socket.use((packet, next) => {
    // Every event's data is an object. A phone or script sending null, or a bare number or string, would throw in a
    // handler's destructuring (a "= {}" default only covers a missing value), so it's swapped for an empty object.
    if (packet[1] === null || (packet[1] !== undefined && typeof packet[1] !== 'object' && typeof packet[1] !== 'function')) packet[1] = {}
    touchRoom(packet[1]?.code); next()
  })
  socket.on('host:create', (config, ack) => {
    forgetOldClosedGames()
    let code; do { code = roomCode() } while (games.has(code) || closedGames.has(code))
    const mode = modeFor(config?.game)
    let game; try { game = mode ? mode.makeGame(code, config) : makeGame(code, config) } catch (error) { return ack?.({ ok: false, error: error.message }) }
    game.hostSocketId = socket.id; game.hostToken = newSecret(); game.lastActiveAt = Date.now(); games.set(code, game)
    socket.join(code); ack?.({ ok: true, code, hostToken: game.hostToken, game: publicGame(game) })
  })
  socket.on('host:close', ({ code } = {}, ack) => {
    const game = games.get(code); if (!game || (game.hostSocketId !== socket.id && socket.data.controllerGame !== code)) return ack?.({ ok: false })
    closeGame(game); ack?.({ ok: true })
  })
  socket.on('host:pair', async ({ code, hostToken } = {}, ack) => {
    const game = await findGame(code)
    if (!game || !isHostToken(game, hostToken)) return ack?.({ ok: false, error: 'Only the host’s screens can do that.' })
    const token = newSecret(); pairings.set(game.code, { token, expires: Date.now() + PAIR_TTL_MS })
    ack?.({ ok: true, pairToken: token, expiresIn: PAIR_TTL_MS })
  })
  socket.on('host:join', async ({ code, display, hostToken, pairToken } = {}, ack) => {
    const game = await findGame(code); if (!game) return ack?.({ ok: false, closed: wasClosed(code), reason: closedReason(code), error: 'Game not found' })
    // A phone pairing from the TV's QR code becomes a controller (never the TV) and is handed the host key to keep.
    const paired = !display && !isHostToken(game, hostToken) && pairToken != null && takePairing(game.code, pairToken)
    if (!paired && !isHostToken(game, hostToken)) return ack?.({ ok: false, denied: true, paired: pairToken != null, error: 'Only the host’s screens can open this game.' })
    socket.data.controllerGame = game.code; if (display) game.hostSocketId = socket.id
    socket.join(game.code); ack?.({ ok: true, game: publicGame(game), ...(paired && { hostToken: game.hostToken }) }); emitGame(game)
    if (paired) io.to(game.hostSocketId).emit('host:paired', { code: game.code })
    modeOf(game)?.hostJoined?.(game, socket)
  })
  socket.on('player:join', async ({ code, name, returningPlayerId, rejoinKey } = {}, ack) => {
    const game = await findGame(code)
    if (!game) return ack?.(wasClosed(code) ? { ok: false, closed: true, reason: closedReason(code), error: closedReason(code) === 'idle' ? 'This game was closed after hours without play. Ask for a new code.' : 'The host closed this game. Ask for the new code.' } : { ok: false, error: 'Game not found' })
    // Back into a seat only with that seat's key; a phone with just an ID joins as a new player (with a name) instead.
    const returning = typeof returningPlayerId === 'string' && canRejoin(game, returningPlayerId, rejoinKey) ? game.players.get(returningPlayerId) : null
    if (returning) {
      cancelLeave(game.code, returning.id)
      returning.socketId = socket.id
      socket.join(game.code); socket.data.game = game.code; socket.data.player = returning.id
      if (!game.kind) handToSomeoneHere(game)
      ack?.({ ok: true, playerId: returning.id, rejoinKey, game: publicGame(game), rejoined: true }); emitGame(game)
      return
    }
    const mode = modeOf(game), maxPlayers = mode ? (mode.maxPlayers?.(game) ?? mode.MAX_PLAYERS) : MAX_PLAYERS
    if (!['lobby', 'playing'].includes(game.status)) return ack?.({ ok: false, error: 'This game is no longer accepting new players.' })
    if (game.players.size >= maxPlayers) return ack?.({ ok: false, error: mode?.fullMessage?.(game) || `This game already has the maximum of ${maxPlayers} players.` })
    const clean = String(name || '').trim().slice(0, 20); if (!clean) return ack?.({ ok: false, error: 'Enter a name' })
    // Two players with one name can't be told apart on the TV, or in Red Herring, where guests are accused by name.
    const taken = (other) => other.name.toLocaleLowerCase() === clean.toLocaleLowerCase()
    if ([...game.players.values()].some(taken)) return ack?.({ ok: false, error: `Someone here is already called ${clean}. Pick another name.` })
    const player = { id: randomUUID(), name: clean, score: 0, socketId: socket.id }
    game.players.set(player.id, player); mode?.playerJoined(game, player); socket.join(game.code); socket.data.game = game.code; socket.data.player = player.id
    if (!mode) handToSomeoneHere(game)
    ack?.({ ok: true, playerId: player.id, rejoinKey: giveRejoinKey(game, player.id), game: publicGame(game) }); emitGame(game)
  })
  socket.on('host:action', ({ code, action, payload }) => {
    const game = games.get(code); if (!game || (game.hostSocketId !== socket.id && socket.data.controllerGame !== code)) return
    if (repeatHostTap(game, action, payload)) return
    const mode = modeOf(game)
    // A ruling tagged with the turn it was meant for only counts while that's still the turn (see survey.js).
    if (mode?.RULINGS?.has(action) && payload?.turn != null && payload.turn !== mode.rulingTurn(game)) return emitGame(game)
    if (mode) return mode.hostAction(game, action, payload || {})
    if (action === 'start') { const fromLobby=game.status==='lobby'; game.status = 'playing'; const players=connectedPlayers(game); game.turnPlayerId=players[Math.floor(Math.random()*players.length)]?.id || null; if(fromLobby && game.config.tutorial) beginPractice(game); startTurnClock(game) }
    if (action === 'select') {
      beginClue(game, payload.categoryIndex, payload.questionIndex); return
    }
    if (action === 'buzzer') { if(game.activeQuestion && !game.reveal && !game.answeringPlayerId && (!payload.open || !game.activeQuestion.dailyDouble || game.activeQuestion.dailyReady)) { game.buzzerOpen = !!payload.open; if (payload.open) { game.buzzedPlayer = null; game.buzzedAtMs=null; game.buzzTimes={}; game.buzzInputDeadline=null; game.buzzerOpenedAt=Date.now(); const remaining=game.cluePausedRemaining ?? 45000; game.clueDeadline=Date.now()+remaining; game.cluePausedRemaining=null; JEOPARDY_TIMERS.clue(game,remaining) } } }
    if (action === 'score') {
      // The host's Correct / Incorrect. It counts once per player per clue (a double tap, or a tap during the reveal, is
      // ignored), only for the player who is answering (or, in Final Jeoparty, a submitted response once time is up),
      // and the amount is the clue's value, the locked Daily Double wager or the Final wager, never what the tap sent.
      const p = game.players.get(payload.playerId), active = game.activeQuestion, sign = Math.sign(Number(payload.amount) || 0)
      const finalResponse = active?.final ? game.finalResponses.get(payload.playerId) : null
      const judgeable = p && sign && active && (active.final ? game.status === 'final' && game.finalTimeUp && finalResponse : game.status === 'playing' && !game.reveal && (game.answeringPlayerId === p.id || game.buzzedPlayer === p.id) && (!active.dailyDouble || (active.dailyReady && active.dailyPlayerId === p.id)))
      if (!judgeable || !judgeOnce(game, p.id)) return emitGame(game)
      cancelTimer(game,'answer')
      const amount = sign * (active.final ? finalResponse.wager : active.dailyDouble ? active.dailyWager : (active.question.value || 1000))
      award(game, p, amount)
      // A correct regular-clue ruling immediately awards control and returns to the board.
      if (p && amount > 0 && game.status === 'playing' && game.activeQuestion && !game.activeQuestion.final) {
        game.turnPlayerId = p.id; revealThenReturn(game,'correct'); return
      } else if (p && amount < 0 && game.status === 'playing' && game.activeQuestion && !game.activeQuestion.final) {
        if (game.activeQuestion.dailyDouble) { revealThenReturn(game,'reveal',true); return }
        if (!game.incorrectPlayerIds.includes(p.id)) game.incorrectPlayerIds.push(p.id)
        cancelTimer(game,'answer'); game.lastEvent={type:'incorrect',playerId:p.id,at:Date.now()}; game.answeringPlayerId=null; game.buzzedPlayer=null; game.answerDeadline=null
        if (everyoneOut(game)) { revealThenReturn(game,'reveal',true); return }
        resumeBuzzersAfterIncorrect(game)
        if (checkSkip(game)) return
      }
    }
    if (action === 'close' && game.status === 'final') { afterFinal(game); return }
    if (action === 'close' && game.status === 'fastmoney') { finishGame(game); return }
    if (action === 'fmJudge' && game.fm?.phase === 'reveal') { const entry=game.fm.answers[payload.playerId]?.[payload.index]; if(entry) { entry.correct=!!payload.correct; scoreFastMoney(game) } }
    if (action === 'close') {
      clearGameTimers(game)
      if (game.activeQuestion && !game.activeQuestion.final) markUsed(game)
      game.activeQuestion = null; game.clueDeadline=null; game.cluePausedRemaining=null; game.answerDeadline=null; game.buzzerOpen = false; game.buzzerOpenedAt=null; game.buzzedPlayer = null; game.buzzedAtMs=null; game.buzzTimes={}; game.buzzInputDeadline=null; game.answeringPlayerId = null; game.reveal = false
      if (game.status === 'final') game.status = 'complete'
    }
    if (action === 'timeoutClue' && game.activeQuestion && !game.activeQuestion.final) { revealThenReturn(game,'reveal',true); return }
    if (action === 'adjustScore') { const p=game.players.get(payload.playerId), amount=Math.trunc(Number(payload.amount)); if(p && Number.isFinite(amount) && amount) p.score+=amount }
    if (action === 'renamePlayer') { const p=game.players.get(payload.playerId), name=String(payload.name || '').trim().slice(0,20); if(p && name) p.name=name }
    if (action === 'kickPlayer') { const p=game.players.get(payload.playerId); if(p) { cancelLeave(game.code, p.id); const playerSocket=io.sockets.sockets.get(p.socketId); playerSocket?.leave(game.code); playerSocket?.emit('player:kicked'); game.players.delete(p.id); if(game.fm?.phase==='playing' && game.fm.playerIds[game.fm.turn]===p.id) endFastMoneyTurn(game); handOff(game, p.id); if(checkSkip(game)) return; if(skipCarried(game)) return leaveTutorial(game) } }
    if (action === 'final') { endRounds(game); return }
    if (action === 'finalStop' && game.status === 'final' && !game.finalTimeUp) { revealFinal(game); return }
    if (action === 'reveal' && game.status === 'final') { if(game.reveal) game.reveal=false; else if(game.finalTimeUp && allFinalResponsesRevealed(game)) game.reveal=true }
    if (action === 'revealFinalPlayer' && game.status === 'final' && game.finalTimeUp) { const response = game.finalResponses.get(payload.playerId); if (response && !(response.revealed && game.reveal)) response.revealed = !response.revealed }
    if (action === 'nextBoard') { nextBoard(game); return }
    if (action === 'timeout') { const players=[...game.players.values()]; if(players.length){const low=Math.min(...players.map(p=>p.score)); const choices=players.filter(p=>p.score===low); const next=choices[Math.floor(Math.random()*choices.length)]; game.turnPlayerId=next.id; game.answeringPlayerId=game.activeQuestion?next.id:null; game.buzzerOpen=false; game.buzzedPlayer=null} }
    if (action === 'replay') {
      const reset = makeGame(game.code, { ...game.config, tutorial: false, roundNames: game.roundNames, fastMoney: game.fastMoneyClues ? { clues: game.fastMoneyClues } : null })
      reset.hostSocketId = game.hostSocketId; reset.hostToken = game.hostToken; reset.rejoinKeys = game.rejoinKeys
      reset.players = game.players
      for (const player of reset.players.values()) player.score = 0
      games.set(game.code, reset)
      emitGame(reset)
      return
    }
    emitGame(game)
  })
  // A player's events count only from that player's own phone, and only for a clue that's open to them.
  const own = (game, playerId) => { const player=game?.players.get(playerId); return player?.socketId && player.socketId === socket.id ? player : null }
  socket.on('player:buzz', ({ code, playerId }) => {
    const game = jGame(code), player=own(game, playerId), active=game?.activeQuestion, daily=active?.dailyDouble
    if (!game || !player || !active || active.final || game.reveal || game.incorrectPlayerIds.includes(playerId) || alreadyJudged(game, playerId)) return
    const reactionTime=Math.max(0,Date.now()-(game.buzzerOpenedAt||Date.now()))
    if (game.buzzedPlayer) { if(!daily && game.buzzInputDeadline && Date.now()<=game.buzzInputDeadline && game.buzzTimes[playerId] == null) { game.buzzTimes[playerId]=reactionTime; emitGame(game) }; return }
    if (!game.buzzerOpen || (daily && (!active.dailyReady || active.dailyPlayerId!==playerId))) return
    game.buzzedAtMs=daily ? null : reactionTime; game.buzzTimes=daily ? {} : { [playerId]: reactionTime }; game.buzzInputDeadline=daily ? null : Date.now()+2000; game.lastEvent={type:'buzz',playerId,at:Date.now()}; openAnswerWindow(game, playerId)
  })
  socket.on('player:dailyWager', ({ code, playerId, wager }) => {
    const game=jGame(code), active=game?.activeQuestion, player=own(game, playerId)
    if(!game||!active?.dailyDouble||active.dailyPlayerId!==playerId||active.dailyReady||game.reveal||!player)return
    // A whole number of dollars from $5 up to the larger of their score and the board's top value; anything else
    // (text, negative, NaN, Infinity) is clamped into that range.
    const top=Math.max(0, ...currentBoard(game).flatMap((category)=>category.questions.map((question)=>question.value)))
    const max=Math.max(player.score, top, 5), asked=Math.trunc(Number(wager)); const value=Math.max(5,Math.min(Number.isFinite(asked) ? asked : 5,max))
    lockDailyWager(game, value)
  })
  socket.on('player:finalSubmit', ({ code, playerId, wager, response }, ack) => {
    const game = jGame(code); const player = own(game, playerId)
    if (!game || !player || player.score < 1 || game.status !== 'final' || game.finalResponses.has(playerId)) return ack?.({ ok: false, error: 'Final response is not available.' })
    if (game.finalTimeUp || game.reveal) return ack?.({ ok: false, error: 'Time is up. Responses are locked.' })
    const asked = Math.trunc(Number(wager)), amount = Math.max(0, Math.min(Number.isFinite(asked) ? asked : 0, player.score))
    const text = String(response || '').trim().slice(0, 500)
    if (!text) return ack?.({ ok: false, error: 'Enter your response.' })
    releaseClock(game, playerId, true)
    game.finalResponses.set(playerId, { wager: amount, response: text, revealed: false, correct: game.hostless ? answersMatch(text,game.final.answer) : undefined, scored:false })
    ack?.({ ok: true }); const eligible=connectedPlayers(game).filter((p)=>p.score>=1); if(eligible.length && eligible.every((p)=>game.finalResponses.has(p.id))) revealFinal(game); else emitGame(game)
  })
  socket.on('player:select', ({ code, playerId, categoryIndex, questionIndex }) => {
    const game=jGame(code); if(!game?.hostless || game.status!=='playing' || game.turnPlayerId!==playerId || !own(game, playerId)) return
    beginClue(game,categoryIndex,questionIndex)
  })
  socket.on('player:holdClock', ({ code, playerId, hold }) => {
    const game=jGame(code); if(!game || !own(game, playerId)) return
    if(hold) holdClock(game, playerId); else releaseClock(game, playerId)
  })
  socket.on('player:answer', ({ code, playerId, response }) => {
    const game=jGame(code); if(!game?.hostless || !own(game, playerId)) return
    // After the answer clock runs out the timer rules on it; a late submit doesn't get in first.
    if(game.answerDeadline && Date.now() > game.answerDeadline + 250) return
    resolveHostlessAnswer(game,playerId,String(response || '').slice(0,500))
  })
  socket.on('player:fastMoney', ({ code, playerId, response, pass, index }) => {
    const game=jGame(code); if(!game || !own(game, playerId)) return
    answerFastMoney(game, playerId, response, pass, index)
  })
  socket.on('player:skip', ({ code, playerId }) => {
    const game=jGame(code); if(!game || !canSkip(game) || !own(game, playerId)) return
    game.skipVotes=game.skipVotes.includes(playerId) ? game.skipVotes.filter((id)=>id!==playerId) : [...game.skipVotes, playerId]
    if(!checkSkip(game)) emitGame(game)
  })
  for (const mode of Object.values(modes)) mode.register(socket)
  registerTutorial(socket, { games, emitGame, end: leaveTutorial })
  socket.on('disconnect', () => {
    for (const game of games.values()) {
      if (game.hostSocketId === socket.id) { game.hostSocketId = null; emitGame(game) }
      for (const [pid, player] of game.players) if (player.socketId === socket.id) {
        player.socketId = null
        // One fewer connected player can carry a vote to skip the tutorial.
        if (skipCarried(game)) leaveTutorial(game); else emitGame(game)
        startLeave(game, pid)
      }
    }
  })
})

app.get('/health', (_, res) => res.json({ ok: true, games: games.size }))
// Anime Clue Drop's song clips: the TV's audio player asks for the round's clip here and is sent on to the file on
// AnimeThemes, so the link (whose file name names the show) never goes out in the game state the phones get.
app.get('/anime/clip/:code/:seq', (req, res) => {
  const game = games.get(String(req.params.code).toUpperCase()), url = game?.kind === 'anime' ? anime.clipFor(game) : null
  res.set('Cache-Control', 'no-store')
  if (!url || String(game.round.spinSeq) !== req.params.seq) return res.status(404).end()
  res.redirect(302, url)
})
// Shortest Clip's song preview, the same way: the TV is sent on to Deezer's file, and the phones never see the link.
app.get('/hits/clip/:code/:seq', (req, res) => {
  const game = games.get(String(req.params.code).toUpperCase()), url = game?.kind === 'hits' ? hits.clipFor(game) : null
  res.set('Cache-Control', 'no-store')
  if (!url || String(game.round.seq) !== req.params.seq) return res.status(404).end()
  res.redirect(302, url)
})
// The anime names that have Food pictures, so the setup can deal some of those shows. No pictures or links here:
// a game gets those from the server when it's made.
app.get('/anime/food', (_, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Cache-Control', 'no-store')
  res.json({ names: food.names(), blog: FOOD_BLOG.name })
})
// When the host screen runs on localhost, phones can't reach "localhost". The host page asks for this
// computer's Wi-Fi/LAN address so the join QR code points somewhere a phone on the same network can open.
// Only for a server on the home network: on the hosted server (Render sets RENDER; NODE_ENV=production elsewhere)
// it would just hand out the machine's internal addresses.
const ON_PRODUCTION = !!process.env.RENDER || process.env.NODE_ENV === 'production'
app.get('/lan', (_, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  if (ON_PRODUCTION) return res.status(404).json({ addresses: [] })
  const addresses=Object.values(networkInterfaces()).flat().filter((net)=>net && net.family==='IPv4' && !net.internal).map((net)=>net.address)
  res.json({ addresses })
})
const importLog = new Map()
app.get('/import/jeopardylabs', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  const now=Date.now(), recent=(importLog.get(req.ip) || []).filter((at)=>now-at<60000)
  if(recent.length>=10) return res.status(429).json({ ok: false, error: 'Too many imports in a minute. Wait a moment and try again.' })
  importLog.set(req.ip, [...recent, now])
  try { res.json({ ok: true, board: await importJeopardyLabs(req.query.url) }) }
  catch (error) { res.status(400).json({ ok: false, error: error.name === 'TimeoutError' ? 'JeopardyLabs took too long to answer. Try again.' : error.message }) }
})
// PORT=0 takes any free port (the tests do this); the line below says which.
const PORT = process.env.PORT ? Number(process.env.PORT) : 3001
httpServer.listen(PORT, () => console.log(`Game Night server listening on http://localhost:${httpServer.address().port}`))
food.start()
