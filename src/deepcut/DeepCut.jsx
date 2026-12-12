// Deep Cut screens: host setup, the shared TV display, players' phones, the host controller and the final scores.
// The rules live in server/deepcut.js. The look is its own (deepcut.css): a late-night record shop, the category on a
// sleeve, answers charted like a playlist from the hits down to the B-sides, each with a bar for how many people read
// about it.
import React, { useEffect, useState } from "react";
import { socket, clockText } from "../shared";
import { QRCode, useJoinBase, joinLink, displayAddress } from "../JoinQR";
import { BackToHub } from "../Hub";
import { useSound, useEventSounds, playWinnersTune, playDing, playBuzz } from "../survey/sounds";
import { useClockTicks } from "../wheel/sounds";
import { Coach } from "../Tutorial";
import HostControls from "../HostControls";
import { DEEPCUT_TIMES, POINTS, ROUND_COUNTS, MAX_ANSWER_LENGTH, FLOOR_VIEWS, pointsFor } from "../../server/deepcut.js";
import "./deepcut.css";

// ---------- The pack and dealing ----------
const SETTINGS_KEY = "gameNight.deepcut.settings.v1";
const PLAYED_KEY = "gameNight.deepcut.played.v1";
const readJSON = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const saveJSON = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const shuffle = (list) => list.map((item) => [Math.random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
let packRequest = null;
function loadPack() {
  packRequest ||= fetch(`${import.meta.env.BASE_URL}data/deepcut-pack.json`)
    .then((r) => { if (!r.ok) throw new Error("Couldn’t load the categories. Check your connection and try again."); return r.json(); })
    .catch((error) => { packRequest = null; throw error; });
  return packRequest;
}
const PRACTICE_IDS = ["us-state", "europe", "element"];
// Categories this screen hasn't played come first, so a few games in a row don't repeat.
export function dealCategories(pack, groups, count, played = []) {
  const pool = pack.categories.filter((c) => groups.includes(c.group) && !PRACTICE_IDS.includes(c.id));
  const fresh = shuffle(pool.filter((c) => !played.includes(c.id))), seen = shuffle(pool.filter((c) => played.includes(c.id)));
  return [...fresh, ...seen].slice(0, count);
}
// Deals a game and remembers its categories, dropping the oldest so there's always a game's worth to deal afresh.
function dealGame(pack, groups, count) {
  const played = readJSON(PLAYED_KEY, []), dealt = dealCategories(pack, groups, count, played);
  saveJSON(PLAYED_KEY, [...new Set([...dealt.map((c) => c.id), ...played])].slice(0, Math.max(0, pack.categories.length - count)));
  return dealt;
}
const dealPractice = (pack) => pack.categories.find((c) => c.id === PRACTICE_IDS.find((id) => pack.categories.some((x) => x.id === id))) || null;

// ---------- Small helpers ----------
const nameOf = (game, id) => game.players.find((p) => p.id === id)?.name || "A player";
const namesOf = (game, ids) => ids.map((id) => nameOf(game, id)).join(" & ");
const ranked = (game) => [...game.players].sort((a, b) => b.score - a.score);
const clearPlayerSession = () => ["playerId", "rejoinKey", "gameCode", "playerName"].forEach((key) => sessionStorage.removeItem(key));
const roundLabel = (game) => (game.tutorial ? "Practice" : `Round ${game.index + 1} of ${game.roundCount}`);
const nextAt = (game) => game.round?.at;
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
// "4.1 M", "38 K", "873" views.
export function formatViews(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} K`;
  return String(n);
}
// A bar's length on a log scale, from the floor (a sliver) to the category's best-known answer (full).
const barShare = (views, top) => Math.max(0.04, (Math.log10(Math.max(views, 10)) - 1) / Math.max(0.5, Math.log10(Math.max(top, 100)) - 1));

const DEEPCUT_COACH = {
  answer: {
    tv: "Name something that fits, but think deep: the fewer people read its Wikipedia page, the more it scores. You can change your answer until the time’s up.",
    phone: "Type an answer that fits the category. Big hits score a little; deep cuts score a lot. Wrong answers lose points.",
  },
  judge: {
    tv: "An answer that isn’t on the list goes to the host, or without one, to a thumbs vote. If it’s accepted, it counts as the deepest cut on the list.",
    phone: "Does this answer fit? Thumbs up or down. You can’t vote on your own.",
  },
  reveal: {
    tv: "The answers, from most read to least. The bar is how many people read about it in a year; the shorter the bar, the bigger the score. Same answer? You split the points.",
    phone: "Here’s how yours did. Nothing scores in the practice.",
  },
  done: { tv: "That’s the practice! Scores start at 0 for round one.", phone: "That’s the practice! Round one is up next.", skip: "Start the game" },
};

// ---------- Pieces ----------
function Logo({ small = false }) {
  return (
    <div className={`dc-logo${small ? " is-small" : ""}`}>
      <svg className="dc-mark" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#141016" /><circle cx="20" cy="20" r="14" fill="none" stroke="#3a3040" strokeWidth="1" /><circle cx="20" cy="20" r="10.5" fill="none" stroke="#3a3040" strokeWidth="1" /><circle cx="20" cy="20" r="6.5" fill="#f2b632" /><circle cx="20" cy="20" r="1.6" fill="#141016" /><path d="M31 6l-9 12" stroke="#e8577a" strokeWidth="2.6" strokeLinecap="round" /></svg>
      <span>Deep Cut</span>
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
  if (!deadline || !total) return null;
  const secs = Math.ceil(remaining / 1000);
  return <div className={`dc-clock${secs <= 5 ? " is-low" : ""}`} role="timer" aria-label={`${secs} seconds left`} style={{ "--left": Math.min(1, remaining / total) }}><b>{clockText(secs)}</b></div>;
}
// The clock's full length: the server's, since a reveal lasts longer the more answers it shows.
const phaseTotal = (game) => game.round?.total || ({ answer: DEEPCUT_TIMES.answerMs, judge: DEEPCUT_TIMES.judgeMs })[game.round?.phase];
function SoundToggle() {
  const [muted, toggle, waiting] = useSound();
  return <button className="sv-sound" aria-pressed={!muted} onClick={toggle}>{muted ? "Sound off" : waiting ? "Click for sound" : "Sound on"}</button>;
}
function JoinCorner({ code }) {
  const base = useJoinBase();
  return <div className="dc-join-corner"><QRCode value={joinLink(base, code)} label={`QR code to join game ${code}`} /><span><small>Join at {displayAddress(base)}</small><b>{code}</b></span></div>;
}
const Thumb = ({ up }) => <svg className="dc-thumb" viewBox="0 0 24 24" aria-hidden="true" style={up ? null : { transform: "rotate(180deg)" }}><path d="M7 10v11H3V10zM7 10l4-8c1.7 0 2.8 1.2 2.5 2.9L13 9h6.2a2 2 0 0 1 2 2.3l-1.3 8A2 2 0 0 1 18 21H7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>;

// ---------- The TV ----------
function Sleeve({ game }) {
  const round = game.round;
  return (
    <div className="dc-sleeve">
      <small>{roundLabel(game)} · {round.size} answers on the list</small>
      <h2>{round.prompt}</h2>
    </div>
  );
}
function Answered({ game }) {
  const round = game.round;
  return (
    <ul className="dc-in" aria-label="Who’s answered">
      {game.players.filter((p) => p.connected || round.answered.includes(p.id)).map((p) => <li key={p.id} className={round.answered.includes(p.id) ? "is-in" : ""}>{p.name}<small>{round.answered.includes(p.id) ? "in" : "thinking"}</small></li>)}
    </ul>
  );
}
function Judging({ game }) {
  const items = game.round.judging || [];
  return (
    <section className={`dc-judging${items.length > 4 ? " is-many" : ""}`} aria-label="Answers not on the list">
      <h3>Not on the list. Does it count?</h3>
      <ul>
        {items.map((item) => (
          <li key={item.key} className={item.ruling === true ? "is-yes" : item.ruling === false ? "is-no" : ""}>
            <b>{item.text}</b><small>{namesOf(game, item.by)}</small>
            <span>{game.hostless ? <><Thumb up /> {item.up} <Thumb /> {item.down}</> : item.ruling == null ? "The host is checking…" : item.ruling ? "Accepted" : "Turned down"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
function Chart({ game, compact = false }) {
  const result = game.round.result;
  if (!result) return null;
  const rows = result.rows, n = rows.length;
  return (
    <section className={`dc-chart${compact ? " is-compact" : n + result.wrong.length > 4 ? " is-many" : ""}`} aria-label="The answers, from most read to least">
      <ol>
        {rows.map((row, i) => (
          <li key={row.name + i} className={`${i === n - 1 && n > 1 ? "is-deepest" : ""}${row.offList ? " is-off" : ""}`} style={{ "--i": i, "--bar": barShare(row.views, result.top) }}>
            <span className="dc-row-name"><b>{row.name}</b><small>{namesOf(game, row.by)}{row.offList ? " · not on the list, accepted" : ""}</small></span>
            <span className="dc-bar" aria-hidden="true"><i /></span>
            <span className="dc-views">{row.offList ? "deepest" : `${formatViews(row.views)} views`}</span>
            <em>{game.tutorial ? "" : signed(row.points)}</em>
          </li>
        ))}
        {result.wrong.map((item, i) => (
          <li key={`w${item.text}`} className="is-wrong" style={{ "--i": n + i }}>
            <span className="dc-row-name"><b>{item.text}</b><small>{namesOf(game, item.by)} · doesn’t fit</small></span>
            <span className="dc-bar" aria-hidden="true" /><span className="dc-views">✗</span><em>{game.tutorial ? "" : signed(item.points)}</em>
          </li>
        ))}
      </ol>
      {!compact && (result.famous || result.deeper) && (
        <p className="dc-unsaid" style={{ "--i": n + result.wrong.length }}>
          {result.famous && <>Nobody said <b>{result.famous.name}</b> ({formatViews(result.famous.views)} views)</>}
          {result.famous && result.deeper && ". "}
          {result.deeper && <>Deeper still: <b>{result.deeper.name}</b>, {formatViews(result.deeper.views)} views.</>}
        </p>
      )}
      {!compact && result.blank.length > 0 && <p className="dc-blank" style={{ "--i": n + result.wrong.length + 1 }}>No answer: {namesOf(game, result.blank)}</p>}
    </section>
  );
}
function Scoreboard({ game }) {
  return <section className="dc-scores" aria-label="Scores"><h2>Scores</h2><ol>{ranked(game).map((p) => <li key={p.id} className={p.connected ? "" : "is-away"}><span>{p.name}</span><b>{p.score}</b></li>)}</ol></section>;
}
function Lobby({ game, onAction }) {
  const base = useJoinBase(), ready = game.players.some((p) => p.connected);
  return (
    <div className="dc-lobby">
      <div className="dc-lobby-join">
        <div className="dc-code-card"><span>Room code</span><b>{game.code}</b><small>Scan the code, or open <b>{displayAddress(base)}</b> and key it in.</small></div>
        <figure className="dc-qr-card"><QRCode value={joinLink(base, game.code)} label={`QR code to join game ${game.code}`} /><figcaption>Scan to join</figcaption></figure>
      </div>
      <ul className="dc-bubbles">{game.players.map((p) => <li key={p.id}>{p.name}</li>)}<li className="is-open">Your name here</li></ul>
      <p className="dc-note">{game.roundCount} categories. Name something that fits; the less-read it is, the more it scores.</p>
      <button className="primary" disabled={!ready} onClick={() => onAction("start")}>Start game</button>
    </div>
  );
}
function PlayerTools({ game, onAction }) {
  return (
    <div className="sv-team-tools fib-player-tools dc-player-tools">
      <ul>
        {game.players.map((p) => (
          <li key={p.id}>
            <input aria-label={`${p.name}’s name`} defaultValue={p.name} key={p.name} maxLength="20" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.name && onAction("renamePlayer", { playerId: p.id, name: e.target.value })} />
            <b>{p.score}</b>
            <button className="chip-btn add" onClick={() => onAction("adjustScore", { playerId: p.id, amount: 10 })}>+10</button>
            <button className="chip-btn subtract" onClick={() => onAction("adjustScore", { playerId: p.id, amount: -10 })}>−10</button>
            <button className="chip-btn danger" onClick={() => onAction("kickPlayer", { playerId: p.id })}>Kick</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
function RoundControls({ game, onAction }) {
  return <div className="sv-round-controls dc-round-controls"><button className="chip-btn" onClick={() => onAction("skip")}>Skip this category</button><button className="chip-btn danger" onClick={() => onAction("endGame")}>End game early</button></div>;
}
// Without a host the chart moves on by itself; this says so where the host's Next button would be.
const autoNext = (game) => (game.tutorial ? "The practice wraps up when the clock runs out." : game.index >= game.roundCount - 1 ? "Final scores when the clock runs out." : "The next category comes up when the clock runs out.");
const nextLabel = (game) => (game.practice?.done ? "Start the game" : game.tutorial ? "Next" : game.index >= game.roundCount - 1 ? "See final scores" : "Next category");
export function DeepCutDisplay({ game, onAction }) {
  const round = game.round, playing = game.status !== "lobby" && round, phase = round?.phase;
  useEventSounds(game, (e) => { if (e.type === "reveal") playDing(); if (e.type === "judge") playBuzz(); });
  useClockTicks(phase === "answer" ? round.deadline : null, game.serverNow);
  return (
    <main className={`display dc dc-tv is-${phase || "lobby"}`}>
      <SoundToggle />
      <header className="dc-tv-bar">
        <Logo />
        <h1 className="dc-tv-title">{!playing ? "Join the game" : phase === "answer" ? "Name one. Go deep." : phase === "judge" ? "Does it count?" : "The chart"}</h1>
        {playing && <Clock game={game} total={phaseTotal(game)} />}
        {playing && <JoinCorner code={game.code} />}
      </header>
      <Coach game={game} coach={DEEPCUT_COACH} place="tv" />
      {!playing ? <Lobby game={game} onAction={onAction} /> : (
        <div className="dc-stage">
          <div className="dc-main">
            <Sleeve game={game} />
            {phase === "answer" && <Answered game={game} />}
            {phase === "judge" && <Judging game={game} />}
            {phase === "reveal" && <Chart game={game} />}
            {game.hostless && phase === "reveal" && !game.practice?.done && <p className="dc-note dc-auto-next">{autoNext(game)}</p>}
            {!game.hostless && phase === "reveal" && !game.practice?.done && <button className="primary dc-next" onClick={() => onAction("next", { at: nextAt(game) })}>{nextLabel(game)}</button>}
          </div>
          <Scoreboard game={game} />
        </div>
      )}
      {game.hostless && game.players.length > 0 && <details className="host-tools sv-host-tools dc-host-tools"><summary>Host tools</summary>{game.status === "playing" && !game.tutorial && <RoundControls game={game} onAction={onAction} />}<PlayerTools game={game} onAction={onAction} /></details>}
      {!game.hostless && <HostControls code={game.code} />}
      <p className="dc-source">Answers: Wikidata (CC0). Views: English Wikipedia page views, the last 60 days scaled to a year (Wikimedia).</p>
    </main>
  );
}

// ---------- Setup ----------
export function DeepCutSetup({ onCreate }) {
  const saved = readJSON(SETTINGS_KEY, {});
  const [pack, setPack] = useState(null), [groups, setGroups] = useState(Array.isArray(saved.groups) ? saved.groups : null), [rounds, setRounds] = useState(ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : 8),
    [hostless, setHostless] = useState(false), [practice, setPractice] = useState(true), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { loadPack().then((p) => { setPack(p); setGroups((g) => g?.filter((x) => p.categories.some((c) => c.group === x)).length ? g : [...new Set(p.categories.map((c) => c.group))]); }, (e) => setNotice(e.message)); }, []);
  useEffect(() => { if (groups) saveJSON(SETTINGS_KEY, { groups, rounds }); }, [groups, rounds]);
  const allGroups = pack ? [...new Set(pack.categories.map((c) => c.group))] : [];
  const available = pack && groups ? pack.categories.filter((c) => groups.includes(c.group) && !PRACTICE_IDS.includes(c.id)).length : 0;
  const toggle = (g) => setGroups((list) => (list.includes(g) ? list.filter((x) => x !== g) : [...list, g]));
  const start = () => {
    const dealt = dealGame(pack, groups, rounds);
    setBusy(true); setNotice("");
    onCreate({ game: "deepcut", rounds: dealt, practice: practice ? dealPractice(pack) : null, hostless, tutorial: practice }, (e) => { setBusy(false); setNotice(e); });
  };
  return (
    <main className="setup dc-setup">
      <BackToHub />
      <Logo />
      <section>
        <h1>Set up Deep Cut</h1>
        <p className="dc-intro">The TV names a category: “A Pixar film”. Everyone types something that fits. Then the chart: every answer ranked by how many people read its Wikipedia page last year. The hits score a little; the deep cuts score a lot. Luxo Jr. beats Toy Story. A wrong answer costs {Math.abs(POINTS.wrong)}, and two players with the same answer split it.</p>
        <fieldset className="dc-fieldset">
          <legend>Categories</legend>
          <div className="dc-choices">{allGroups.map((g) => <button key={g} role="checkbox" aria-checked={!!groups?.includes(g)} onClick={() => toggle(g)}>{g}</button>)}</div>
          <p className="dc-hint">{pack ? `${available} categories to deal from.` : "Loading categories…"}</p>
        </fieldset>
        <fieldset className="dc-fieldset">
          <legend>Rounds</legend>
          <div className="dc-choices" role="radiogroup" aria-label="Rounds">{ROUND_COUNTS.map((n) => <button key={n} role="radio" aria-checked={rounds === n} onClick={() => setRounds(n)}>{n}</button>)}</div>
        </fieldset>
        <section className="game-options" aria-label="Game options">
          <label className="game-mode"><input type="checkbox" checked={hostless} onChange={(e) => setHostless(e.target.checked)} /><span><b>Play without a host</b><small>Answers that aren’t on the list go to a thumbs vote, and the rounds move on by themselves. With a host, the host rules on them.</small></span></label>
          <label className="game-mode"><input type="checkbox" checked={practice} onChange={(e) => setPractice(e.target.checked)} /><span><b>Practice round first</b><small>One easy category, with tips on the TV and every phone. Nothing scores.</small></span></label>
        </section>
        <p className="dc-hint">Scores run from {POINTS.max} (under {FLOOR_VIEWS.toLocaleString()} views a year) down to {POINTS.min} (10 million or more), on a log scale: {pointsFor(40000)} for 40 K views, {pointsFor(4e6)} for 4 M.</p>
        <div className="dc-final-row"><p>{pack ? Math.min(rounds, available) : rounds} categories · 1 to 12 players</p><button className="primary" disabled={busy || !pack || available < 1} onClick={start}>{busy ? "Creating…" : pack ? "Create lobby" : "Loading…"}</button></div>
        {notice && <p className="notice" role="alert">{notice}</p>}
        <p className="dc-hint">Answers from Wikidata (CC0); views from the Wikimedia pageviews API.{pack ? ` Pack built ${pack.built} (views from ${pack.window}).` : ""}</p>
      </section>
    </main>
  );
}

// ---------- Player phone ----------
// Keyed by the category too, so a replay in the same room doesn't show the last game's answer.
const answerKey = (game) => `gameNight.deepcut.answer.${game.code}.${game.tutorial ? "practice" : game.index}.${game.round?.categoryId}`;
function AnswerForm({ game, playerId }) {
  const [value, setValue] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [sent, setSent] = useState(() => sessionStorage.getItem(answerKey(game)) || "");
  const send = (e) => {
    e.preventDefault();
    const given = value.trim();
    if (!given || busy) return;
    setBusy(true); setError("");
    socket.timeout(5000).emit("deepcut:answer", { code: game.code, playerId, text: given }, (err, result) => {
      setBusy(false);
      if (err) setError("Couldn’t reach the game. Try again.");
      else if (!result?.ok) setError(result?.error || "That didn’t go through.");
      else { setSent(given); setValue(""); try { sessionStorage.setItem(answerKey(game), given); } catch {} }
    });
  };
  return (
    <form className="dc-answer-form" onSubmit={send}>
      <p className="dc-q">{game.round.prompt}</p>
      {sent && <p className="dc-sent">In: <b>{sent}</b><small>Type another to change it.</small></p>}
      <label className="sr-only" htmlFor="dc-answer">Your answer</label>
      <input id="dc-answer" autoFocus autoComplete="off" autoCapitalize="words" enterKeyHint="send" maxLength={MAX_ANSWER_LENGTH} placeholder={sent ? "A different answer" : "Your answer"} value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} />
      {error && <p className="notice" role="alert">{error}</p>}
      <button className="primary" disabled={!value.trim() || busy}>{busy ? "Sending…" : sent ? "Change it" : "Lock it in"}</button>
    </form>
  );
}
function VoteList({ game, playerId }) {
  const [error, setError] = useState("");
  const items = (game.round.judging || []).filter((item) => !item.by.includes(playerId));
  const vote = (key, up) => socket.timeout(5000).emit("deepcut:vote", { code: game.code, playerId, key, up }, (err, r) => { if (err) setError("Couldn’t reach the game. Try again."); else if (!r?.ok) setError(r?.error || "That didn’t go through."); else setError(""); });
  if (!items.length) return <p className="dc-status">The others are voting on your answer. Fingers crossed.</p>;
  return (
    <div className="dc-votes">
      <p className="dc-q">Does it count as “{game.round.prompt}”?</p>
      {items.map((item) => (
        <div key={item.key} className="dc-vote-row">
          <b>{item.text}</b>
          <button aria-pressed={item.votes[playerId] === true} className="is-up" onClick={() => vote(item.key, true)}><Thumb up /><span className="sr-only">Counts</span></button>
          <button aria-pressed={item.votes[playerId] === false} className="is-down" onClick={() => vote(item.key, false)}><Thumb /><span className="sr-only">Doesn’t count</span></button>
        </div>
      ))}
      {error && <p className="notice" role="alert">{error}</p>}
    </div>
  );
}
function MyResult({ game, playerId }) {
  const result = game.round.result, row = result.rows.find((r) => r.by.includes(playerId)), wrong = result.wrong.find((w) => w.by.includes(playerId));
  const practice = game.tutorial ? " (practice)" : "";
  if (row) return <p className={`dc-status is-right${result.rows.at(-1) === row && result.rows.length > 1 ? " is-deepest" : ""}`}>{signed(row.points)}{practice}<small>{row.name}: {row.offList ? "accepted, counted as the deepest cut" : `${formatViews(row.views)} views`}{row.by.length > 1 ? `, split ${row.by.length} ways` : ""}</small></p>;
  if (wrong) return <p className="dc-status is-wrong">{signed(wrong.points)}{practice}<small>“{wrong.text}” doesn’t fit.</small></p>;
  return <p className="dc-status">No answer this time.<small>Eyes on the chart.</small></p>;
}
export function DeepCutPlayer({ game, playerId }) {
  const player = game.players.find((p) => p.id === playerId), round = game.round;
  if (!player) return <main className="player dc dc-phone"><p className="dc-status">You’re no longer in this game.</p></main>;
  let body;
  if (game.status === "lobby" || !round) body = <p className="dc-status">You’re in! The game starts when everyone’s here.</p>;
  else if (round.phase === "answer") body = <AnswerForm key={answerKey(game)} game={game} playerId={playerId} />;
  else if (round.phase === "judge") body = game.hostless ? <VoteList game={game} playerId={playerId} /> : <p className="dc-status">The host is checking answers that aren’t on the list.</p>;
  else body = <MyResult game={game} playerId={playerId} />;
  return (
    <main className="player dc dc-phone">
      <header className="dc-phone-bar"><Logo small /><span>{player.name}<b>{player.score}</b></span></header>
      {round && <div className="dc-phone-round">{roundLabel(game)}<Clock game={game} total={phaseTotal(game)} /></div>}
      {body}
      <Coach game={game} coach={DEEPCUT_COACH} place="phone" playerId={playerId} />
    </main>
  );
}

// ---------- Host controller ----------
export function DeepCutController({ game, onAction }) {
  const round = game.round, header = <header className="dc-phone-bar"><Logo small /><b>{game.code}</b></header>;
  if (game.status === "lobby" || !round) return <main className="controller dc dc-phone">{header}<h1>Lobby</h1><p className="dc-hint">Start the game from the main screen.</p><PlayerTools game={game} onAction={onAction} /></main>;
  const phase = round.phase;
  return (
    <main className="controller dc dc-phone">
      {header}
      <Coach game={game} coach={DEEPCUT_COACH} place="controller" />
      <div className="dc-phone-round">{roundLabel(game)}<Clock game={game} total={phaseTotal(game)} /></div>
      <p className="dc-q">{round.prompt}</p>
      {phase === "answer" && <><p className="dc-hint">{round.answered.length} of {game.players.filter((p) => p.connected).length} answered</p><button className="wide on" onClick={() => onAction("next", { at: nextAt(game) })}>Close answers</button></>}
      {phase === "judge" && (
        <div className="dc-rulings">
          <p className="dc-hint">Not on the list. Does it fit “{round.prompt}”?</p>
          {round.judging.map((item) => (
            <div key={item.key} className="dc-vote-row">
              <b>{item.text}<small>{namesOf(game, item.by)}</small></b>
              <button aria-pressed={item.ruling === true} className="is-up" onClick={() => onAction("judge", { key: item.key, ok: item.ruling === true ? null : true })}><Thumb up /><span className="sr-only">Accept</span></button>
              <button aria-pressed={item.ruling === false} className="is-down" onClick={() => onAction("judge", { key: item.key, ok: item.ruling === false ? null : false })}><Thumb /><span className="sr-only">Turn down</span></button>
            </div>
          ))}
          <button className="wide" onClick={() => onAction("next", { at: nextAt(game) })}>Turn down the rest and reveal</button>
        </div>
      )}
      {phase === "reveal" && <><Chart game={game} compact /><button className="wide on" onClick={() => onAction("next", { at: nextAt(game) })}>{nextLabel(game)}</button></>}
      {!game.tutorial && <RoundControls game={game} onAction={onAction} />}
      <PlayerTools game={game} onAction={onAction} />
    </main>
  );
}

// ---------- End ----------
export function DeepCutEnd({ game, host, display, onAction, playerId }) {
  const standings = ranked(game), best = standings[0]?.score;
  const place = (p) => 1 + standings.filter((q) => q.score > p.score).length; // tied scores share a place
  const title = !standings.length ? "Game over" : standings.filter((p) => p.score === best).length > 1 ? "It’s a tie!" : `${standings[0].name} wins!`;
  useEffect(() => { const done = game.events?.findLast((e) => e.type === "complete"); if (display && done && game.serverNow - done.at < 15000) return playWinnersTune(); }, [display]);
  const cuts = (game.history || []).filter((h) => h.best);
  return (
    <main className={`end dc dc-end${display ? " dc-tv" : " dc-phone"}`}>
      {display && <SoundToggle />}
      <Logo small={!display} />
      <h1 className="dc-winner">{title}</h1>
      <ol className={`dc-standings${standings.length > 5 ? " is-many" : ""}`}>{standings.map((p) => <li key={p.id} data-place={place(p)} className={`${p.score === best ? "is-winner" : ""}${p.id === playerId ? " is-me" : ""}`}><b>{p.name}</b><em>{p.score}</em></li>)}</ol>
      {display && cuts.length > 0 && (
        <section className="dc-cuts" aria-label="The deepest cut of each round">
          <h2>Deepest cuts</h2>
          <ul>{cuts.map((h, i) => <li key={i}><small>{h.prompt}</small><b>{h.best.name}</b><span>{h.best.offList ? "not on the list, accepted" : `${formatViews(h.best.views)} views`} · {namesOf(game, h.best.by)}</span></li>)}</ul>
        </section>
      )}
      {host ? (
        <div className="dc-end-buttons">
          <button className="primary" onClick={() => loadPack().then((pack) => { const groups = readJSON(SETTINGS_KEY, {}).groups || [...new Set(pack.categories.map((c) => c.group))]; onAction("replay", { rounds: dealGame(pack, groups, game.roundCount) }); })}>Play again with new categories</button>
          <a href="./" onClick={() => sessionStorage.removeItem("displayCode")}>Back to Game Night</a>
        </div>
      ) : <div className="dc-end-buttons"><p>Thanks for playing!</p><button className="primary" onClick={() => { clearPlayerSession(); location.assign("./"); }}>Join another game</button></div>}
    </main>
  );
}
