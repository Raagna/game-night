// Higher-or-lower streaks, everyone at once: the rules Populous plays by, kept apart from its places so Stream Streak
// (song plays) and Bigger or Smaller (prices and other numbers) can reuse them with their own decks.
//
// A run: the TV shows one thing with its number and the next with its number hidden. Everyone still in calls Higher
// or Lower. Right calls keep their streak going; wrong calls (and no call) drop out. If everyone still in gets it
// wrong, nobody drops out (a run with two or more never ends with nobody left; solo, a wrong call ends it). The hidden thing becomes the one to beat. The run ends
// when one player is left (with two or more at the start), when nobody's left in a solo run, or when the deck runs out.
//
// No node: imports, because the screens import this file too.

// What the hidden number is next to the shown one. A tie counts as right whichever way you called it.
export const truthOf = (shown, hidden) => (hidden > shown ? 'higher' : hidden < shown ? 'lower' : 'same')
export const callIsRight = (call, truth) => truth === 'same' || call === truth

export function newRun(playerIds) {
  return { step: 0, alive: [...playerIds], solo: playerIds.length === 1, streaks: Object.fromEntries(playerIds.map((id) => [id, 0])), outAt: {}, votes: {}, last: null }
}
// A player's call for this step. Returns false for a player who's out, or a call that isn't higher or lower.
export function castVote(run, playerId, call) {
  if (!run.alive.includes(playerId) || (call !== 'higher' && call !== 'lower')) return false
  run.votes[playerId] = call
  return true
}
export const allVoted = (run, connectedIds) => run.alive.filter((id) => connectedIds.includes(id)).every((id) => run.votes[id])
// Settles the step against the hidden number: who was right, who dropped out. Returns { truth, right, wrong, spared }.
export function settle(run, shown, hidden) {
  const truth = truthOf(shown, hidden)
  const right = run.alive.filter((id) => run.votes[id] && callIsRight(run.votes[id], truth))
  const wrong = run.alive.filter((id) => !right.includes(id))
  // Solo, a wrong call simply ends the run.
  const spared = !run.solo && right.length === 0 && wrong.length > 0
  for (const id of right) run.streaks[id] = (run.streaks[id] || 0) + 1
  if (!spared) {
    for (const id of wrong) run.outAt[id] = run.step
    run.alive = right
  }
  run.last = { step: run.step, truth, votes: { ...run.votes }, right, wrong, spared }
  run.votes = {}
  run.step++
  return run.last
}
// Over when the deck has no next card, or the players are down to the winner (or, solo, the player is out).
export function runOver(run, cardsLeft) {
  if (cardsLeft <= 0) return true
  return run.solo ? run.alive.length === 0 : run.alive.length <= 1
}
// Who won the run: whoever's still in (shared if the deck ran out with several in).
export const runWinners = (run) => (run.solo ? [] : [...run.alive])
