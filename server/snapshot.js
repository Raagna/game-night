// Room snapshots, so a game survives the server restarting (a deploy, or Render putting it to sleep).
//
// Each room is saved on its own, a few seconds after it changes and again when the server is told to stop (SIGTERM),
// and it comes back the first time a screen asks for its code after a restart. Restoring on demand rather than at boot
// matters on Render, which starts the new server before stopping the old one: the old one keeps running its games
// until it saves them and drops its sockets, and only then do the screens reconnect and ask the new one for the room.
//
// A room is stored with v8.serialize (the structured-clone format), which keeps Maps, Sets and shared references as
// they are, so no game module has to convert its state. Live timers can't be stored: each one is saved as its
// deadline and a kind, and the game's module re-arms it from those (see TIMERS in each server/*.js game module).
//
// Where snapshots live is set by environment variables; with neither set, snapshots are off and a restart loses the
// games (the screens then say so):
//   UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN   a Redis database on Upstash (survives Render's wiped disk)
//   SNAPSHOT_DIR                                        a folder on disk (local play, or a Render persistent disk)
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { deserialize, serialize } from 'node:v8'

// A stored room is dropped after this long without a save; idle rooms close after 6 hours anyway (server/index.js).
export const SNAPSHOT_TTL_S = 12 * 60 * 60
const KEY_PREFIX = 'game-night:room:'
const validCode = (code) => /^[A-Z0-9]{4,8}$/.test(String(code || ''))

// What goes into a snapshot: the room minus its sockets and live timers, the planned timers, and when it was taken.
// `closed` marks a room that was closed on purpose, so a phone holding its code hears why rather than "restarted".
export function encodeRoom(game, timers = {}, now = Date.now()) {
  const room = { ...game }
  // Jeopardy's "Are you sure?" holds are live timers keyed by player; keep who was holding, not the timers.
  if (game.holds) room.holds = new Map([...game.holds.keys()].map((playerId) => [playerId, null]))
  return serialize({ version: 1, savedAt: now, game: room, timers })
}
export const encodeClosed = (reason, now = Date.now()) => serialize({ version: 1, savedAt: now, closed: reason })
export function decodeRoom(buffer) {
  const data = deserialize(buffer)
  return data?.version === 1 ? data : null
}

// The server was down for `ms`: move every clock in the room on by that much, so each timer has the time it had left
// when the snapshot was taken (and the phones' countdowns agree with it). Clocks are the fields named *deadline,
// *Deadline and *EndsBy, which is how every game module names them.
const CLOCK_FIELD = /(deadline|EndsBy)$/i
export function shiftClocks(value, ms, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value
  seen.add(value)
  const entries = value instanceof Map ? [...value.values()] : value instanceof Set ? [...value] : null
  if (entries) { for (const item of entries) shiftClocks(item, ms, seen); return value }
  for (const [key, field] of Object.entries(value)) {
    if (typeof field === 'number' && CLOCK_FIELD.test(key) && field > 0) value[key] = field + ms
    else if (field && typeof field === 'object') shiftClocks(field, ms, seen)
  }
  return value
}

// ---------- Stores ----------
// Every store has the same three calls, all of which resolve (a store that's down only costs the snapshot):
//   save(code, buffer), load(code) → buffer or null, remove(code).
export function directoryStore(dir) {
  const file = (code) => join(dir, `${code}.room`)
  let ready
  return {
    name: `folder ${dir}`,
    async save(code, buffer) {
      if (!validCode(code)) return
      ready ??= mkdir(dir, { recursive: true })
      await ready
      // Write then rename, so a server killed mid-write never leaves half a room behind.
      const temp = `${file(code)}.${process.pid}.tmp`
      await writeFile(temp, buffer); await rename(temp, file(code))
    },
    async load(code) {
      if (!validCode(code)) return null
      try { return await readFile(file(code)) } catch { return null }
    },
    async remove(code) { if (validCode(code)) await rm(file(code), { force: true }) },
  }
}

// Upstash's REST API: one HTTPS POST per command, so no Redis client is needed. Rooms are base64 strings that expire
// after SNAPSHOT_TTL_S.
export function upstashStore(url, token, fetchImpl = fetch) {
  const command = async (args) => {
    const response = await fetchImpl(url.replace(/\/$/, ''), {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), signal: AbortSignal.timeout(4000),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || body.error) throw new Error(`Upstash ${response.status}: ${body.error || 'request failed'}`)
    return body.result
  }
  return {
    name: 'Upstash Redis',
    async save(code, buffer) { if (validCode(code)) await command(['SET', KEY_PREFIX + code, buffer.toString('base64'), 'EX', String(SNAPSHOT_TTL_S)]) },
    async load(code) {
      if (!validCode(code)) return null
      const value = await command(['GET', KEY_PREFIX + code])
      return typeof value === 'string' ? Buffer.from(value, 'base64') : null
    },
    async remove(code) { if (validCode(code)) await command(['DEL', KEY_PREFIX + code]) },
  }
}

export function storeFromEnv(env = process.env) {
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) return upstashStore(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN)
  if (env.SNAPSHOT_DIR) return directoryStore(env.SNAPSHOT_DIR)
  return null
}
