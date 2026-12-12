// Populous screens: host setup, the shared TV display, players' phones, the host controller and the final scores.
// The rules live in server/populous.js and server/streak.js. The look is its own (populous.css): a deep-sea atlas
// table, places on sand-coloured census cards, and the population in big tabular figures that flip over on the reveal.
import React, { useEffect, useState } from "react";
import { socket, clockText } from "../shared";
import { QRCode, useJoinBase, joinLink, displayAddress } from "../JoinQR";
import { BackToHub } from "../Hub";
import { useSound, useEventSounds, playWinnersTune, playDing, playBuzz } from "../survey/sounds";
import { useClockTicks } from "../wheel/sounds";
import { Coach } from "../Tutorial";
import HostControls from "../HostControls";
import { POPULOUS_TIMES, POINTS, ROUND_COUNTS, DECK_SIZE, PRACTICE_SIZE } from "../../server/populous.js";
import "./populous.css";

// ---------- The pack and dealing ----------
const SETTINGS_KEY = "gameNight.populous.settings.v1";
const readSettings = () => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } };
const saveSettings = (value) => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(value)); } catch {} };
const shuffle = (list) => list.map((item) => [Math.random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
let packRequest = null;
function loadPack() {
  packRequest ||= fetch(`${import.meta.env.BASE_URL}data/populous-pack.json`)
    .then((r) => { if (!r.ok) throw new Error("Couldn’t load the places. Check your connection and try again."); return r.json(); })
    .then((pack) => ({ ...pack, places: pack.places.map(([id, name, kind, code, country, region, population]) => ({ id, name, kind, code, country, region, population })) }))
    .catch((error) => { packRequest = null; throw error; });
  return packRequest;
}
export const PACKS = {
  world: { name: "World", note: "Countries and cities of a million or more, mixed.", test: (p) => p.kind === "country" || (p.kind === "city" && p.population >= 1e6) },
  cities: { name: "Cities", note: "Cities of half a million or more.", test: (p) => p.kind === "city" && p.population >= 5e5 },
  countries: { name: "Countries", note: "Every country the World Bank counts.", test: (p) => p.kind === "country" },
  usa: { name: "USA", note: "States and cities of 100,000 or more.", test: (p) => p.code === "US" && (p.kind === "region" || p.population >= 1e5) && p.kind !== "country" },
  canada: { name: "Canada", note: "Provinces, territories and cities of 50,000 or more.", test: (p) => p.code === "CA" && p.kind !== "country" },
  close: { name: "Close calls", note: "World places, each within about 10% of the last. Hard!", test: (p) => p.kind === "country" || (p.kind === "city" && p.population >= 1e6), close: true },
};
// A run of places. Each next place shows a different figure from the last (1.41 million after 1.41 million would look
// like a tie that drops half the room out), and is usually within five times it (so it's a real question), or in Close
// calls within about 10%.
export function dealDeck(pool, size, close = false) {
  const left = shuffle(pool), deck = [left.pop()];
  while (deck.length < size && left.length) {
    const last = deck.at(-1).population, figure = formatPopulation(last), ratio = (p) => Math.max(p.population, last) / Math.min(p.population, last);
    const bands = close ? [1.1, 1.25, Infinity] : [Math.random() < 0.75 ? 5 : Infinity, Infinity];
    const i = bands.map((band) => left.findIndex((p) => ratio(p) <= band && formatPopulation(p.population) !== figure)).find((i) => i >= 0);
    if (i == null) break;
    deck.push(left.splice(i, 1)[0]);
  }
  return deck;
}
const forGame = ({ id, name, kind, code, country, region, population }) => ({ id, name, kind, code, country, region, population });
function dealGame(pack, packId, rounds) {
  const pool = pack.places.filter(PACKS[packId].test);
  return Array.from({ length: rounds }, () => dealDeck(pool, DECK_SIZE, PACKS[packId].close).map(forGame));
}
const dealPractice = (pack) => dealDeck(pack.places.filter((p) => p.kind === "country" && p.population > 2e7), PRACTICE_SIZE).map(forGame);

// ---------- Small helpers ----------
const nameOf = (game, id) => game.players.find((p) => p.id === id)?.name || "A player";
const ranked = (game) => [...game.players].sort((a, b) => b.score - a.score);
const clearPlayerSession = () => ["playerId", "rejoinKey", "gameCode", "playerName"].forEach((key) => sessionStorage.removeItem(key));
const roundLabel = (game) => (game.tutorial ? "Practice" : `Round ${game.index + 1} of ${game.roundCount}`);
// The server's tag for this moment, so a second tap on Next (or a stale one) does nothing.
const nextAt = (game) => game.round?.at;
// "8.34 million", "1.46 billion", "171,000": three significant figures.
export function formatPopulation(n) {
  if (n == null) return "?";
  if (n >= 1e9) return `${(n / 1e9).toPrecision(3)} billion`;
  if (n >= 1e6) return `${(n / 1e6).toPrecision(3)} million`;
  return Number(n.toPrecision(3)).toLocaleString("en-US");
}
const REGION_WORD = { US: "State", CA: "Province or territory" };
function placeLine(place) {
  if (place.kind === "country") return "Country";
  if (place.kind === "region") return `${REGION_WORD[place.code] || "Region"} · ${place.country}`;
  return `City${place.region ? ` · ${place.region}` : ""} · ${place.country}`;
}
const Arrow = ({ up }) => <svg className="pp-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d={up ? "M12 19V5M6 11l6-6 6 6" : "M12 5v14M6 13l6 6 6-6"} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>;

const POPULOUS_COACH = {
  vote: {
    tv: "Is the place on the right home to more people than the one on the left, or fewer? Call it on your phone. Cities count within their official limits, not the whole metro area.",
    phone: "Higher or lower? Tap one. You can change your mind until everyone’s called.",
  },
  reveal: {
    tv: "Right calls keep their streak and score 100. In a real round a wrong call drops you out, and the last one standing wins the round. (In this practice nobody drops out.)",
    phone: "The new place is now the one to beat.",
  },
  done: { tv: "That’s the practice! Scores start at 0 for round one.", phone: "That’s the practice! Round one is up next.", skip: "Start the game" },
};

// ---------- Pieces ----------
function Logo({ small = false }) {
  return (
    <div className={`pp-logo${small ? " is-small" : ""}`}>
      <svg className="pp-mark" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" fill="#e9dcc0" stroke="#0d2a33" strokeWidth="2.5" /><path d="M10 26h5V17h-5zM17.5 26h5V10h-5zM25 26h5V20h-5z" fill="#0d2a33" /><path d="M8 29h24" stroke="#e8643c" strokeWidth="2.5" strokeLinecap="round" /></svg>
      <span>Populous</span>
    </div>
  );
}
function Clock({ game, total }) {
  const deadline = game.round?.deadline, serverNow = game.serverNow, [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const startedAt = Date.now(), start = Math.max(0, deadline - serverNow);
    const update = () => setRemaining(Math.max(0, start - (Date.now() - startedAt)));
    update(); const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [deadline, serverNow]);
  if (!deadline) return null;
  const secs = Math.ceil(remaining / 1000);
  return <div className={`pp-clock${secs <= 5 ? " is-low" : ""}`} role="timer" aria-label={`${secs} seconds left`} style={{ "--left": total ? Math.min(1, remaining / total) : 1 }}><b>{clockText(secs)}</b></div>;
}
const phaseTotal = (game) => ({ vote: POPULOUS_TIMES.voteMs, reveal: POPULOUS_TIMES.revealMs, end: game.practice?.done ? POPULOUS_TIMES.practiceEndMs : POPULOUS_TIMES.roundEndMs })[game.round?.phase];
function SoundToggle() {
  const [muted, toggle, waiting] = useSound();
  return <button className="sv-sound" aria-pressed={!muted} onClick={toggle}>{muted ? "Sound off" : waiting ? "Click for sound" : "Sound on"}</button>;
}
function JoinCorner({ code }) {
  const base = useJoinBase();
  return <div className="pp-join-corner"><QRCode value={joinLink(base, code)} label={`QR code to join game ${code}`} /><span><small>Join at {displayAddress(base)}</small><b>{code}</b></span></div>;
}
function PlaceCard({ place, hidden = false, verdict = null }) {
  return (
    <div className={`pp-card is-${place.kind}${hidden ? " is-hidden" : ""}`}>
      <span className="pp-code" aria-hidden="true">{place.code}</span>
      <h2>{place.name}</h2>
      <p className="pp-line">{placeLine(place)}</p>
      <p className="pp-pop" aria-live="polite">{hidden ? "?" : formatPopulation(place.population)}</p>
      {verdict && <p className={`pp-verdict is-${verdict}`}>{verdict === "same" ? "The same!" : <><Arrow up={verdict === "higher"} />{verdict === "higher" ? "Higher" : "Lower"}</>}</p>}
    </div>
  );
}

// ---------- The TV ----------
function Players({ game }) {
  const round = game.round, last = round.last, revealing = round.phase === "reveal" && last;
  return (
    <ul className="pp-players" aria-label="Players">
      {game.players.filter((p) => p.connected || round.playing.includes(p.id)).map((p) => {
        const playing = round.playing.includes(p.id), alive = round.alive.includes(p.id), streak = round.streaks[p.id] || 0;
        // Dropped out this step (shown as wrong for the reveal), or earlier (greyed out).
        const wrongNow = revealing && last.wrong.includes(p.id), rightNow = revealing && last.right.includes(p.id);
        const out = playing && !alive && !game.tutorial && !wrongNow, called = revealing ? last.votes[p.id] : null;
        const state = !playing ? "is-waiting" : out ? "is-out" : rightNow ? "is-right" : wrongNow ? "is-wrong" : round.phase === "vote" && round.voted.includes(p.id) ? "is-in" : "";
        const note = !playing ? "next round" : out ? `out · streak ${streak}` : revealing ? `${rightNow ? "✓" : "✗"} ${called || "no call"}` : round.phase === "vote" && round.voted.includes(p.id) ? "called" : `streak ${streak}`;
        return <li key={p.id} className={state}><b>{p.name}</b><small>{note}</small></li>;
      })}
    </ul>
  );
}
function Stage({ game, onAction }) {
  const round = game.round, last = round.last;
  if (round.phase === "end" && !game.tutorial) {
    const winners = round.winners || [];
    return (
      <div className="pp-end-round">
        <p className="pp-big">{winners.length === 1 ? `${nameOf(game, winners[0])} wins the round!` : winners.length > 1 ? `${winners.map((id) => nameOf(game, id)).join(" & ")} share the round!` : "Round over!"}</p>
        <p className="pp-note">{round.next ? `Last place: ${round.next.name}, ${formatPopulation(round.next.population)}.` : ""} {winners.length ? `+${POINTS.win} for the win.` : ""}</p>
        <Players game={game} />
        {!game.hostless && <button className="primary" onClick={() => onAction("next", { at: nextAt(game) })}>{game.index >= game.roundCount - 1 ? "See final scores" : "Next round"}</button>}
      </div>
    );
  }
  return (
    <div className="pp-pair">
      <div className="pp-cards">
        <PlaceCard place={round.shown} />
        <span className="pp-vs" aria-hidden="true">vs</span>
        {round.next && <PlaceCard place={round.next} hidden={round.phase === "vote"} verdict={round.phase === "reveal" ? last?.truth : null} />}
      </div>
      {round.phase === "reveal" && last?.spared && <p className="pp-note">Everyone got that one wrong, so everyone stays in!</p>}
      <Players game={game} />
      {!game.hostless && round.phase === "reveal" && !game.tutorial && <button className="primary" onClick={() => onAction("next", { at: nextAt(game) })}>Next place</button>}
    </div>
  );
}
function Scoreboard({ game }) {
  return <section className="pp-scores" aria-label="Scores"><h2>Scores</h2><ol>{ranked(game).map((p) => <li key={p.id} className={p.connected ? "" : "is-away"}><span>{p.name}</span><b>{p.score}</b></li>)}</ol></section>;
}
function Lobby({ game, onAction }) {
  const base = useJoinBase(), ready = game.players.some((p) => p.connected);
  return (
    <div className="pp-lobby">
      <div className="pp-lobby-join">
        <div className="pp-code-card"><span>Room code</span><b>{game.code}</b><small>Scan the code, or open <b>{displayAddress(base)}</b> and key it in.</small></div>
        <figure className="pp-qr-card"><QRCode value={joinLink(base, game.code)} label={`QR code to join game ${game.code}`} /><figcaption>Scan to join</figcaption></figure>
      </div>
      <ul className="pp-bubbles">{game.players.map((p) => <li key={p.id}>{p.name}</li>)}<li className="is-open">Your name here</li></ul>
      <p className="pp-note">{PACKS[game.pack]?.name || "World"} · {game.roundCount} rounds. Higher or lower? Wrong calls drop out; the last one standing wins the round.</p>
      <button className="primary" disabled={!ready} onClick={() => onAction("start")}>Start game</button>
    </div>
  );
}
function PlayerTools({ game, onAction }) {
  return (
    <div className="sv-team-tools fib-player-tools pp-player-tools">
      <ul>
        {game.players.map((p) => (
          <li key={p.id}>
            <input aria-label={`${p.name}’s name`} defaultValue={p.name} key={p.name} maxLength="20" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.name && onAction("renamePlayer", { playerId: p.id, name: e.target.value })} />
            <b>{p.score}</b>
            <button className="chip-btn add" onClick={() => onAction("adjustScore", { playerId: p.id, amount: 100 })}>+100</button>
            <button className="chip-btn subtract" onClick={() => onAction("adjustScore", { playerId: p.id, amount: -100 })}>−100</button>
            <button className="chip-btn danger" onClick={() => onAction("kickPlayer", { playerId: p.id })}>Kick</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
function RoundControls({ game, onAction }) {
  return <div className="sv-round-controls pp-round-controls"><button className="chip-btn" onClick={() => onAction("skip")}>End this round</button><button className="chip-btn danger" onClick={() => onAction("endGame")}>End game early</button></div>;
}
export function PopulousDisplay({ game, onAction }) {
  const round = game.round, playing = game.status !== "lobby" && round;
  useEventSounds(game, (e) => { if (e.type === "reveal") (e.out ? playBuzz : playDing)(); });
  useClockTicks(round?.phase === "vote" ? round.deadline : null, game.serverNow);
  return (
    <main className={`display pp pp-tv is-${round?.phase || "lobby"}`}>
      <SoundToggle />
      <header className="pp-tv-bar">
        <Logo />
        <h1 className="pp-tv-title">{playing ? <><small>{roundLabel(game)} · {PACKS[game.pack]?.name}</small>{round.phase === "vote" ? "Higher or lower?" : round.phase === "reveal" ? "The count is in" : game.tutorial ? "Practice over" : "Round over"}</> : "Join the game"}</h1>
        {playing && <Clock game={game} total={phaseTotal(game)} />}
        {playing && <JoinCorner code={game.code} />}
      </header>
      <Coach game={game} coach={POPULOUS_COACH} place="tv" />
      {!playing ? <Lobby game={game} onAction={onAction} /> : <div className="pp-stage"><Stage game={game} onAction={onAction} /><Scoreboard game={game} /></div>}
      {game.hostless && game.players.length > 0 && <details className="host-tools sv-host-tools pp-host-tools"><summary>Host tools</summary>{game.status === "playing" && !game.tutorial && <RoundControls game={game} onAction={onAction} />}<PlayerTools game={game} onAction={onAction} /></details>}
      {!game.hostless && <HostControls code={game.code} />}
      <p className="pp-source">Countries: World Bank (CC BY 4.0). Cities, states and provinces: GeoNames (CC BY 4.0), counted within official limits.</p>
    </main>
  );
}

// ---------- Setup ----------
export function PopulousSetup({ onCreate }) {
  const saved = readSettings();
  const [packId, setPackId] = useState(PACKS[saved.pack] ? saved.pack : "world"), [rounds, setRounds] = useState(ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : 5),
    [hostless, setHostless] = useState(false), [practice, setPractice] = useState(true), [pack, setPack] = useState(null), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { loadPack().then(setPack, (e) => setNotice(e.message)); }, []);
  useEffect(() => saveSettings({ pack: packId, rounds }), [packId, rounds]);
  const start = () => {
    setBusy(true); setNotice("");
    onCreate({ game: "populous", pack: packId, rounds: dealGame(pack, packId, rounds), practice: practice ? dealPractice(pack) : null, hostless, tutorial: practice }, (e) => { setBusy(false); setNotice(e); });
  };
  const size = pack ? pack.places.filter(PACKS[packId].test).length : 0;
  return (
    <main className="setup pp-setup">
      <BackToHub />
      <Logo />
      <section>
        <h1>Set up Populous</h1>
        <p className="pp-intro">Higher or lower, on how many people live there. The TV shows a place and its population, then a new place with its number hidden: is it home to more people, or fewer? Right calls keep your streak; a wrong one drops you out, and the last one standing wins the round. Cities and countries mix, so yes, a city can beat a country.</p>
        <fieldset className="pp-fieldset">
          <legend>Places</legend>
          <div className="pp-choices" role="radiogroup" aria-label="Places">{Object.entries(PACKS).map(([id, p]) => <button key={id} role="radio" aria-checked={packId === id} onClick={() => setPackId(id)}>{p.name}</button>)}</div>
          <p className="pp-hint">{PACKS[packId].note}{pack ? ` ${size.toLocaleString()} places.` : ""}</p>
        </fieldset>
        <fieldset className="pp-fieldset">
          <legend>Rounds</legend>
          <div className="pp-choices" role="radiogroup" aria-label="Rounds">{ROUND_COUNTS.map((n) => <button key={n} role="radio" aria-checked={rounds === n} onClick={() => setRounds(n)}>{n}</button>)}</div>
        </fieldset>
        <section className="game-options" aria-label="Game options">
          <label className="game-mode"><input type="checkbox" checked={hostless} onChange={(e) => setHostless(e.target.checked)} /><span><b>Play without a host</b><small>Reveals and rounds move on by themselves. With a host, the host controller moves on from each reveal.</small></span></label>
          <label className="game-mode"><input type="checkbox" checked={practice} onChange={(e) => setPractice(e.target.checked)} /><span><b>Practice round first</b><small>Three calls on big countries, with tips on the TV and every phone. Nothing scores and nobody drops out.</small></span></label>
        </section>
        <p className="pp-hint">Populations are rounded to three figures on screen. Countries are the World Bank’s latest count; cities, states and provinces come from GeoNames and are counted within their official limits (Tokyo is 9.7 million here, not the 37 million of greater Tokyo).</p>
        <div className="pp-final-row"><p>{PACKS[packId].name} · {rounds} rounds · 1 to 12 players</p><button className="primary" disabled={busy || !pack} onClick={start}>{busy ? "Creating…" : pack ? "Create lobby" : "Loading places…"}</button></div>
        {notice && <p className="notice" role="alert">{notice}</p>}
        <p className="pp-hint">Data: World Bank (CC BY 4.0) and GeoNames (CC BY 4.0).{pack ? ` Pack built ${pack.built}.` : ""}</p>
      </section>
    </main>
  );
}

// ---------- Player phone ----------
export function PopulousPlayer({ game, playerId }) {
  const player = game.players.find((p) => p.id === playerId), round = game.round, [error, setError] = useState("");
  // The call this phone sent for this pair, kept so a reload still shows it. It's only lit while the server has a call
  // from this player, so one made in the practice doesn't look like one in round one.
  const callKey = `gameNight.populous.call.${game.code}.${game.tutorial ? "practice" : game.index}.${round?.step}`, [sent, setSent] = useState({});
  const mine = !round?.voted.includes(playerId) ? null : sent.key === callKey ? sent.call : sessionStorage.getItem(callKey);
  if (!player) return <main className="player pp pp-phone"><p className="pp-status">You’re no longer in this game.</p></main>;
  const call = (c) => socket.timeout(5000).emit("populous:vote", { code: game.code, playerId, call: c }, (err, r) => { if (err) setError("Couldn’t reach the game. Try again."); else if (!r?.ok) setError(r?.error || "That didn’t go through."); else { setError(""); setSent({ key: callKey, call: c }); try { sessionStorage.setItem(callKey, c); } catch {} } });
  let body;
  if (game.status === "lobby" || !round) body = <p className="pp-status">You’re in! The game starts when everyone’s here.</p>;
  else if (!round.playing.includes(playerId)) body = <p className="pp-status">You’ll play from the next round. Watch the TV!</p>;
  // A player who just dropped out still sees this reveal; after it, they watch.
  else if (!round.alive.includes(playerId) && !game.tutorial && !(round.phase === "reveal" && round.last?.wrong?.includes(playerId))) body = <p className="pp-status">{round.phase === "end" ? `Round over. Your streak: ${round.streaks[playerId] || 0}.` : `You’re out of this round with a streak of ${round.streaks[playerId] || 0}. Watch who lasts!`}</p>;
  else if (round.phase === "vote") body = (
    <div className="pp-vote">
      <p className="pp-q">Does <b>{round.next?.name}</b> have more people than <b>{round.shown.name}</b> ({formatPopulation(round.shown.population)})?</p>
      <button className={`pp-call is-higher${mine === "higher" ? " is-on" : ""}`} aria-pressed={mine === "higher"} onClick={() => call("higher")}><Arrow up />Higher</button>
      <button className={`pp-call is-lower${mine === "lower" ? " is-on" : ""}`} aria-pressed={mine === "lower"} onClick={() => call("lower")}><Arrow />Lower</button>
      {error && <p className="notice" role="alert">{error}</p>}
    </div>
  );
  else if (round.phase === "reveal") { const right = round.last?.right?.includes(playerId); body = <p className={`pp-status ${right ? "is-right" : "is-wrong"}`}>{right ? `Right! Streak ${round.streaks[playerId]}.` : round.last?.spared ? "Wrong, but so was everyone: you stay in." : game.tutorial ? "Wrong! In a real round you’d be out." : "Wrong! You’re out of this round."}<small>{round.next?.name}: {formatPopulation(round.next?.population)}</small></p>; }
  else body = <p className="pp-status">{round.winners?.includes(playerId) ? `You won the round! +${POINTS.win}` : "Round over. Eyes on the TV."}</p>;
  return (
    <main className="player pp pp-phone">
      <header className="pp-phone-bar"><Logo small /><span>{player.name}<b>{player.score}</b></span></header>
      {round && <div className="pp-phone-round">{roundLabel(game)}{round.phase === "vote" && <Clock game={game} total={POPULOUS_TIMES.voteMs} />}</div>}
      {body}
      <Coach game={game} coach={POPULOUS_COACH} place="phone" playerId={playerId} />
    </main>
  );
}

// ---------- Host controller ----------
export function PopulousController({ game, onAction }) {
  const round = game.round, header = <header className="pp-phone-bar"><Logo small /><b>{game.code}</b></header>;
  if (game.status === "lobby" || !round) return <main className="controller pp pp-phone">{header}<h1>Lobby</h1><p className="pp-hint">Start the game from the main screen.</p><PlayerTools game={game} onAction={onAction} /></main>;
  const label = round.phase === "vote" ? "Reveal now" : round.phase === "reveal" ? "Next place" : game.practice?.done ? "Start the game" : game.index >= game.roundCount - 1 ? "See final scores" : "Next round";
  return (
    <main className="controller pp pp-phone">
      {header}
      <Coach game={game} coach={POPULOUS_COACH} place="controller" />
      <div className="pp-phone-round">{roundLabel(game)}<Clock game={game} total={phaseTotal(game)} /></div>
      <p className="pp-q">{round.shown.name} ({formatPopulation(round.shown.population)}) vs {round.next?.name}{round.phase !== "vote" ? ` (${formatPopulation(round.next?.population)})` : ""}</p>
      <p className="pp-hint">{round.phase === "vote" ? `${round.voted.length} of ${round.alive.length} called · ` : ""}{round.alive.length} still in</p>
      <button className="wide on" onClick={() => onAction("next", { at: nextAt(game) })}>{label}</button>
      {!game.tutorial && <RoundControls game={game} onAction={onAction} />}
      <PlayerTools game={game} onAction={onAction} />
    </main>
  );
}

// ---------- End ----------
export function PopulousEnd({ game, host, display, onAction, playerId }) {
  const standings = ranked(game), best = standings[0]?.score;
  const place = (p) => 1 + standings.filter((q) => q.score > p.score).length; // tied scores share a place
  const title = !standings.length ? "Game over" : standings.filter((p) => p.score === best).length > 1 ? "It’s a tie!" : `${standings[0].name} wins!`;
  useEffect(() => { const done = game.events?.findLast((e) => e.type === "complete"); if (display && done && game.serverNow - done.at < 15000) return playWinnersTune(); }, [display]);
  const longest = Object.fromEntries(game.players.map((p) => [p.id, Math.max(0, ...(game.history || []).map((h) => h.streaks[p.id] || 0))]));
  return (
    <main className={`end pp pp-end${display ? " pp-tv" : " pp-phone"}`}>
      {display && <SoundToggle />}
      <Logo small={!display} />
      <h1 className="pp-winner">{title}</h1>
      <ol className={`pp-standings${standings.length > 5 ? " is-many" : ""}`}>{standings.map((p) => <li key={p.id} data-place={place(p)} className={`${p.score === best ? "is-winner" : ""}${p.id === playerId ? " is-me" : ""}`}><b>{p.name}</b><small>longest streak {longest[p.id]} · rounds won {(game.history || []).filter((h) => h.winners.includes(p.id)).length}</small><em>{p.score}</em></li>)}</ol>
      {host ? (
        <div className="pp-end-buttons">
          <button className="primary" onClick={() => loadPack().then((pack) => onAction("replay", { rounds: dealGame(pack, game.pack, game.roundCount), pack: game.pack }))}>Play again with new places</button>
          <a href="./" onClick={() => sessionStorage.removeItem("displayCode")}>Back to Game Night</a>
        </div>
      ) : <div className="pp-end-buttons"><p>Thanks for playing!</p><button className="primary" onClick={() => { clearPlayerSession(); location.assign("./"); }}>Join another game</button></div>}
    </main>
  );
}
