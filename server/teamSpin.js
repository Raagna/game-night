// The team spinner, shared by the team games (Tip of the Tongue, Word Budget). In the lobby the host can spin
// everyone into teams: a wheel on the TV holds every player's name, each spin lands on one, and that name drops into
// the next team in turn until everyone has a team. "Spin all" does the lot at once. The host can also add names by
// hand for people without a phone (and remove them again), swap two players after the spin, or spin again. Teams lock
// when the game starts (every team move is lobby-only).
//
// A hand-added name is a player with `noPhone: true` and no socket. They only ever guess: the words are only shown on
// a phone, so a clue-giver is always someone with one. So the spinner makes sure every team gets at least one phone
// (while there are enough to go round), and each game counts a hand-added player as present for its team size.
//
// The server picks every landing; the TV only animates it. spin.wheel is the names that were on the wheel for the
// last spin (in a fixed order, so the wheel doesn't reshuffle between spins), spin.last the landing.
//
// No node: imports: the Word Budget screens import server/budget.js, which imports this, into the browser.

export const SPIN_MS = 3000 // the next spin waits this long, a little under the TV wheel's 3.2 s turn (double taps)
const MAX_NAME = 20

const text = (value, max) => String(value ?? '').trim().slice(0, max)
const hasPhone = (game, id) => !game.players.get(id)?.noPhone
// In the lobby a team counts players who are connected or were added by hand; it needs one phone to give the clues.
export const present = (game, ids) => ids.filter((id) => { const p = game.players.get(id); return p && (p.socketId || p.noPhone) })
export const playable = (game, team, live) => present(game, team.members).length >= 2 && live(game, team.members).length >= 1

// Which of the spin's teams the next name goes to: the shortest, the first of them on a tie. Dealt from empty that's
// each team in turn, and it evens the teams up again after someone leaves, switches or a team is added mid-spin.
const shortest = (sizes) => sizes.indexOf(Math.min(...sizes))
const sizesOf = (game) => game.spin.teamIds.map((id) => game.teams.find((team) => team.id === id)?.members.length ?? 0)

export function publicSpin(game) {
  const spin = game.spin
  if (!spin) return null
  return { wheel: spin.wheel, pool: spin.pool, teamIds: spin.teamIds, next: shortest(sizesOf(game)), last: spin.last, done: !spin.pool.length, seq: spin.seq }
}

// hooks: teamCount(game, players, phones) → how many teams to spin into; resetTeams(game, count) → the emptied teams,
// in spin order; addTeam(game) → one more team, for a spin that more players join (only if teamCount can grow);
// join(game, player) → the game's own rule for a new player outside a spin; maxPlayers; now; random.
export function createTeamSpin({ teamCount, resetTeams, addTeam, join, maxPlayers, now = Date.now, random = Math.random }) {
  const shuffle = (list) => list.map((item) => [random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item)
  const teamOf = (game, id) => game.teams.find((team) => team.members.includes(id))

  const countFor = (game) => { const ids = [...game.players.keys()]; return Math.max(1, Math.min(ids.length, teamCount(game, ids.length, ids.filter((id) => hasPhone(game, id)).length))) }

  function start(game) {
    const ids = [...game.players.keys()]
    if (!ids.length) return false
    const count = countFor(game)
    const teams = resetTeams(game, count)
    const order = shuffle(ids)
    game.spin = { order, wheel: order, pool: order, teamIds: teams.map((team) => team.id), last: null, seq: (game.spin?.seq || 0) + 1, readyAt: 0 }
    return true
  }

  // Which names this landing (on team `next`) may pick so every team can still end up with a phone: it's known which
  // teams the picks still to come go to, so it's possible as long as there are as many phones left as phoneless teams
  // still to get a name.
  function candidates(game, next) {
    const spin = game.spin, pool = spin.pool
    const phones = pool.filter((id) => hasPhone(game, id)), others = pool.filter((id) => !hasPhone(game, id))
    if (!phones.length || !others.length) return pool
    const teams = spin.teamIds.map((id) => game.teams.find((team) => team.id === id))
    const withPhone = teams.map((team) => !!team?.members.some((id) => hasPhone(game, id)))
    // How many more names each team gets after this one.
    const later = teams.map(() => 0), sizes = sizesOf(game)
    sizes[next]++
    for (let k = 1; k < pool.length; k++) { const i = shortest(sizes); sizes[i]++; later[i]++ }
    const fine = (pickPhone) => {
      const covered = withPhone.map((has, i) => has || (pickPhone && i === next))
      const needy = covered.filter((has, i) => !has && later[i] > 0).length
      const stuck = covered.some((has, i) => !has && later[i] === 0)
      return !stuck && phones.length - (pickPhone ? 1 : 0) >= needy
    }
    // Only narrow the wheel when one kind of pick would leave a team with no phone.
    if (!fine(false)) return phones
    if (!fine(true)) return others
    return pool
  }

  function land(game) {
    const spin = game.spin, next = shortest(sizesOf(game))
    const choices = candidates(game, next), playerId = choices[Math.floor(random() * choices.length)]
    const teamId = spin.teamIds[next], team = game.teams.find((t) => t.id === teamId)
    team.members.push(playerId)
    spin.pool = spin.pool.filter((id) => id !== playerId)
    return { playerId, teamId }
  }

  function spinOne(game) {
    const spin = game.spin
    if (!spin?.pool.length || now() < spin.readyAt) return false
    spin.wheel = spin.pool
    const landing = land(game)
    spin.seq++
    // A little jitter for where inside the name's slice the pointer stops, so landings don't all look the same.
    spin.last = { ...landing, seq: spin.seq, jitter: Math.round((random() - 0.5) * 60) / 100 }
    spin.readyAt = now() + SPIN_MS
    return true
  }
  function spinAll(game) {
    const spin = game.spin
    if (!spin?.pool.length) return false
    spin.wheel = spin.pool
    const landed = []
    while (spin.pool.length) landed.push(land(game))
    spin.seq++
    spin.last = { all: true, landed, seq: spin.seq }
    spin.readyAt = 0
    return true
  }

  function addName(game, raw) {
    const name = text(raw, MAX_NAME)
    if (!name || game.players.size >= maxPlayers) return false
    const player = { id: globalThis.crypto.randomUUID(), name, score: 0, socketId: null, noPhone: true }
    game.players.set(player.id, player)
    playerJoined(game, player)
    return true
  }
  function removeName(game, playerId) {
    const player = game.players.get(playerId)
    if (!player?.noPhone) return false
    game.players.delete(playerId)
    for (const team of game.teams) team.members = team.members.filter((id) => id !== playerId)
    if (game.spin) { game.spin.pool = game.spin.pool.filter((id) => id !== playerId); game.spin.order = game.spin.order.filter((id) => id !== playerId); game.spin.wheel = game.spin.wheel.filter((id) => id !== playerId) }
    return true
  }
  // Two players trade places (lobby only), wherever they are.
  function swap(game, a, b) {
    const teamA = teamOf(game, a), teamB = teamOf(game, b)
    if (!teamA || !teamB || teamA === teamB) return false
    teamA.members[teamA.members.indexOf(a)] = b
    teamB.members[teamB.members.indexOf(b)] = a
    return true
  }
  // Someone joining while names are still on the wheel goes onto it, with another team to spin into once there are
  // enough players for one; otherwise the game's own rule places them.
  function playerJoined(game, player) {
    const spin = game.spin
    if (game.status === 'lobby' && spin?.pool.length) {
      spin.pool = [...spin.pool, player.id]; spin.order = [...spin.order, player.id]
      if (addTeam) while (spin.teamIds.length < countFor(game)) spin.teamIds = [...spin.teamIds, addTeam(game).id]
      return
    }
    join(game, player)
  }
  // Out of the spinner: anyone still on the wheel is placed the same way first, so nobody is left without a team.
  function close(game) {
    if (!game.spin) return false
    while (game.spin.pool.length) land(game)
    game.spin = null
    return true
  }
  // A player who leaves the game comes off the wheel too.
  function forget(game, playerId) {
    if (!game.spin) return
    for (const key of ['pool', 'order', 'wheel']) game.spin[key] = game.spin[key].filter((id) => id !== playerId)
  }

  // The lobby actions, from the TV or the host controller. Returns true when it handled the action.
  function hostAction(game, action, payload) {
    if (!['spinStart', 'spinNext', 'spinAll', 'spinClose', 'addName', 'removeName', 'swapPlayers'].includes(action)) return false
    if (game.status !== 'lobby') return true
    if (action === 'spinStart') start(game)
    if (action === 'spinNext') spinOne(game)
    if (action === 'spinAll') spinAll(game)
    if (action === 'spinClose') close(game)
    if (action === 'addName') addName(game, payload.name)
    if (action === 'removeName') removeName(game, payload.playerId)
    if (action === 'swapPlayers') swap(game, payload.a, payload.b)
    return true
  }

  return { hostAction, playerJoined, forget, publicSpin, start, spinOne, spinAll, close, addName, removeName, swap }
}
