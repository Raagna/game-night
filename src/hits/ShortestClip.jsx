// Shortest Clip: the TV, the setup, the phones, the host controller and the end of the game.
// The rules live in server/hits.js. The look is its own (hits.css): a late-night game-show stage, marquee bulbs, and
// the bid in big lit numbers.
import React, { useEffect, useRef, useState } from "react";
import { socket, clockText, SERVER } from "../shared";
import { QRCode, useJoinBase, joinLink, displayAddress } from "../JoinQR";
import { BackToHub } from "../Hub";
import { useSound, useEventSounds, playWinnersTune, playDing, playBuzz, playTick } from "../survey/sounds";
import { playBuzzIn, useClockTicks } from "../wheel/sounds";
import HostControls from "../HostControls";
import { HITS_TIMES, MAX_BID, POINTS, ROUND_COUNTS, ALL_GENRES, MAX_ANSWER_LENGTH, DEFAULT_VOLUME, pointsForBid, missPoints, heardSeconds, stealPoints } from "../../server/hits.js";
import "./hits.css";

// ---------- The pack (the setup only needs its years) ----------
const SETTINGS_KEY = "gameNight.hits.settings.v1";
const readSettings = () => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } };
const saveSettings = (value) => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(value)); } catch {} };
let packRequest = null;
function loadPack() {
  packRequest ||= fetch(`${import.meta.env.BASE_URL}data/hits-pack.json`)
    .then((response) => { if (!response.ok) throw new Error("Couldn’t load the song pack. Check your connection and try again."); return response.json(); })
    .catch((error) => { packRequest = null; throw error; });
  return packRequest;
}
const ERAS = [["All years", 0, 9999], ["60s", 1960, 1969], ["70s", 1970, 1979], ["80s", 1980, 1989], ["90s", 1990, 1999], ["2000s", 2000, 2009], ["2010s", 2010, 2019], ["2020s", 2020, 2029]];

// ---------- Small helpers ----------
const nameOf = (game, id) => game.players.find((player) => player.id === id)?.name || "A player";
const ranked = (game) => [...game.players].sort((a, b) => b.score - a.score);
const clearPlayerSession = () => ["playerId", "rejoinKey", "gameCode", "playerName"].forEach((key) => sessionStorage.removeItem(key));
const roundLabel = (game) => `Round ${game.index + 1} of ${game.roundCount}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const secs = (n) => `${n} second${n === 1 ? "" : "s"}`;
const nextAt = (game) => `${game.index}:${game.round?.phase}`;
const pickLabel = (round) => (round.genre ? `${round.genre} · ${round.year}` : "");
function phaseMs(game) {
  const round = game.round;
  if (!round) return 0;
  if (round.phase === "bidding") return round.bid == null ? HITS_TIMES.bidOpenMs : HITS_TIMES.goingMs;
  if (round.phase === "solo") return (round.playMs || 0) + HITS_TIMES.typeMs;
  return { pick: HITS_TIMES.pickMs, loading: HITS_TIMES.loadMs, countdown: HITS_TIMES.countdownMs, steal: HITS_TIMES.stealMs, answer: HITS_TIMES.answerMs }[round.phase] || 0;
}
function useServerTime(game) {
  const offset = useRef(0);
  useEffect(() => { offset.current = game.serverNow - Date.now(); }, [game.serverNow]);
  return () => Date.now() + offset.current;
}
function useTick(on, ms = 100) {
  const [, setTick] = useState(0);
  useEffect(() => { if (!on) return; const id = setInterval(() => setTick((t) => t + 1), ms); return () => clearInterval(id); }, [on, ms]);
}

// ---------- Pieces ----------
function Mark() {
  return (
    <svg className="sc-mark" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="18" fill="#140a1f" stroke="#ffd166" strokeWidth="2" />
      <circle cx="20" cy="20" r="12" fill="none" stroke="#3b2552" strokeWidth="1.5" />
      <circle cx="20" cy="20" r="5" fill="#ff4f8b" />
      <path d="M20 4v8M20 28v8" stroke="#ffd166" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
function Logo({ small = false }) {
  return <div className={`sc-logo${small ? " is-small" : ""}`}><Mark /><span>Shortest<br />Clip</span></div>;
}
// While somebody answers a steal, the round's clock stands still at what it had left.
function Clock({ game, deadline = game.round?.deadline, total = phaseMs(game), frozen = deadline === game.round?.deadline ? game.round?.pausedLeft ?? null : null }) {
  const serverNow = game.serverNow, [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const startedAt = Date.now(), startRemaining = Math.max(0, deadline - serverNow);
    const update = () => setRemaining(Math.max(0, startRemaining - (Date.now() - startedAt)));
    update(); const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [deadline, serverNow]);
  if (!deadline && frozen == null) return null;
  const ms = deadline ? remaining : frozen, s = Math.ceil(ms / 1000), left = total ? Math.min(1, ms / total) : 1;
  return <div className={`sc-clock${s <= 5 ? " is-low" : ""}${deadline ? "" : " is-paused"}`} role="timer" aria-label={deadline ? `${s} seconds left` : `Stopped at ${s} seconds`} style={{ "--left": left }}><b>{clockText(s)}</b></div>;
}
const SpeakerIcon = ({ off }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
    {off ? <path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
  </svg>
);
function SoundToggle() {
  const [muted, toggle, waiting] = useSound();
  return <button className="sv-sound" aria-pressed={!muted} onClick={toggle}><SpeakerIcon off={muted} />{muted ? "Sound off" : waiting ? "Click for sound" : "Sound on"}</button>;
}
function JoinCorner({ code }) {
  const base = useJoinBase();
  return (
    <div className="sc-join-corner">
      <QRCode value={joinLink(base, code)} label={`QR code to join game ${code}`} />
      <span><small>Join at {displayAddress(base)}</small><b aria-label={`code ${code.split("").join(" ")}`}>{code}</b></span>
    </div>
  );
}
const Check = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Cross = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>;

// ---------- The clip on the TV ----------
// The TV loads the round's preview from the countdown (the server sends it on to Deezer's file). Solo: it plays from
// the top and stops at the bid, to the tenth of a second. A steal: from the top again, pausing while somebody answers.
// The answer lets it play on. Replay (any time the bidder is guessing, or on the answer) starts it from the top
// again and stops it at the bid, as the bidder heard it.
// The sound switch mutes it like every other sound; the volume is the game's, so the controller can set it too.
function useClip(game, volume) {
  const round = game.round, seq = game.status === "playing" ? round?.clipSeq ?? null : null, [muted] = useSound();
  const audio = useRef(null), heardReplay = useRef(null), [state, setState] = useState({ playing: false, failed: false, at: 0 });
  useEffect(() => {
    if (seq == null) return;
    const a = new Audio(`${SERVER}/hits/clip/${game.code}/${seq}`);
    a.preload = "auto"; a.volume = volume / 100; a.muted = muted; audio.current = a;
    const sync = () => setState((s) => ({ ...s, playing: !a.paused, at: a.currentTime }));
    const fail = () => setState((s) => ({ ...s, failed: true }));
    for (const name of ["playing", "pause", "ended", "timeupdate"]) a.addEventListener(name, sync);
    a.addEventListener("error", fail);
    return () => { a.pause(); a.removeAttribute("src"); a.load(); audio.current = null; setState({ playing: false, failed: false, at: 0 }); };
  }, [game.code, seq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (audio.current) audio.current.muted = muted; }, [muted, seq]);
  useEffect(() => { if (audio.current) audio.current.volume = volume / 100; }, [volume, seq]);
  const phase = round?.phase, paused = round?.pausedAt != null, replays = round?.replays || 0;
  const stopAt = phase === "solo" ? (round.playMs || 0) / 1000 : phase === "answer" && replays && round.replayMs ? round.replayMs / 1000 : null;
  // A new solo or steal starts the clip from the top.
  useEffect(() => {
    const a = audio.current;
    if (!a || (phase !== "solo" && phase !== "steal")) return;
    try { a.currentTime = 0; } catch {}
  }, [seq, phase, round?.solo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const a = audio.current;
    if (!a || !["solo", "steal", "answer"].includes(phase)) return;
    // Each Replay (a new count) starts the clip from the top.
    const replay = `${seq}:${phase}:${replays}`;
    if ((phase === "answer" || phase === "solo") && replays && heardReplay.current !== replay) { heardReplay.current = replay; try { a.currentTime = 0; } catch {} }
    if (paused || (stopAt != null && a.currentTime >= stopAt)) { a.pause(); return; }
    if (a.paused) a.play().catch(() => {}); // blocked until someone taps the page: the sound button says "Click for sound"
    if (stopAt == null) return;
    // Stop at the bid: checked every frame, since timeupdate comes only a few times a second.
    let frame = 0;
    const watch = () => { if (a.currentTime >= stopAt) a.pause(); else frame = requestAnimationFrame(watch); };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [seq, phase, paused, stopAt, replays]);
  return state;
}
function useTvSounds(game) {
  useEventSounds(game, (e) => {
    if (e.type === "buzz") playBuzzIn();
    else if (e.type === "right") playDing(e.points >= 700 ? 40 : 20);
    else if (e.type === "wrong") playBuzz();
    else if (e.type === "bid") playTick(false);
    else if (e.type === "solo" || e.type === "steal") playTick(true);
  });
}
function Equalizer({ on }) {
  return <div className={`sc-eq${on ? " is-on" : ""}`} aria-hidden="true">{[55, 80, 40, 95, 65, 85, 45, 70, 50, 90, 60].map((h, i) => <span key={i} style={{ "--i": i, "--h": `${h}%` }} />)}</div>;
}

// ---------- The TV ----------
function Scoreboard({ game }) {
  return (
    <section className="sc-scores" aria-label="Scores">
      <h2>Scores</h2>
      <ol>{ranked(game).map((p) => <li key={p.id} className={p.connected ? "" : "is-away"}><span>{p.name}{!p.connected && <small> · away</small>}</span><b>{p.score}</b></li>)}</ol>
    </section>
  );
}
function PickStage({ game }) {
  const round = game.round, genres = Object.keys(round.menu || {});
  return (
    <div className="sc-pick">
      <p className="sc-callout"><b>{nameOf(game, round.picker)}</b> is picking a genre and a year</p>
      <ul className="sc-genres">{genres.map((g) => <li key={g}>{g}<small>{round.menu[g].length === 1 ? round.menu[g][0] : `${round.menu[g][0]}–${round.menu[g].at(-1)}`}</small></li>)}</ul>
      {round.notice && <p className="sc-notice" role="status">{round.notice}</p>}
    </div>
  );
}
function BidStage({ game }) {
  const round = game.round;
  return (
    <div className="sc-bidding">
      <p className="sc-callout">{pickLabel(round)}</p>
      <p className="sc-claim">I can name that song in</p>
      <p className="sc-bid" aria-live="polite"><b key={round.bid ?? "open"}>{round.bid ?? MAX_BID}</b><span>{round.bid === 1 ? "second" : "seconds"}</span></p>
      <p className="sc-bidder">{round.bidder ? <>— <b>{nameOf(game, round.bidder)}</b>{round.bid > 1 ? ". Going…" : ". Sold!"}</> : "Who’ll bid? Tap a number on your phone."}</p>
      {round.bids.length > 1 && <ol className="sc-ladder" aria-label="Bids so far">{round.bids.map((b, i) => <li key={i}><b>{b.seconds}</b>{nameOf(game, b.playerId)}</li>)}</ol>}
    </div>
  );
}
function Countdown({ game }) {
  const now = useServerTime(game);
  useTick(true, 200);
  const left = Math.max(1, Math.ceil((game.round.deadline - now()) / 1000)), round = game.round;
  return (
    <div className="sc-countdown-wrap">
      <p className="sc-callout">{round.bidder ? <><b>{nameOf(game, round.bidder)}</b> names it in {secs(round.bid)}</> : <>No bids: it plays for <b>everyone</b></>}</p>
      <p className="sc-countdown" aria-live="assertive" key={left}>{left}</p>
    </div>
  );
}
function Statuses({ game }) {
  const round = game.round;
  const players = game.players.filter((p) => p.connected || round.players[p.id]);
  return (
    <ul className="sc-statuses" aria-label="Who’s in">
      {players.map((p) => {
        const mine = round.players[p.id], state = p.id === round.solo && round.phase === "steal" ? "out" : mine?.state || (round.skips.includes(p.id) ? "skip" : "in");
        return <li key={p.id} className={`is-${state}`}>{p.name}<small>{{ typing: "answering", right: "got it", wrong: "wrong", missed: "missed", cut: "cut off", skip: "skip", out: "bidder" }[state] || ""}</small></li>;
      })}
    </ul>
  );
}
function PlayStage({ game, clip, onAction }) {
  const round = game.round, solo = round.phase === "solo", answering = Object.keys(round.players).find((id) => round.players[id].state === "typing");
  const played = Math.min(solo ? round.bid : 30, clip.at);
  return (
    <div className={`sc-play${solo ? " is-solo" : " is-steal"}`}>
      <p className="sc-callout">{solo ? <><b>{nameOf(game, round.solo)}</b> bid {secs(round.bid)}</> : round.solo ? <>Steal! Buzz in, everyone but <b>{nameOf(game, round.solo)}</b></> : <>Open round: <b>buzz in</b> when you know it</>}</p>
      <Equalizer on={clip.playing} />
      {!solo && <StealMeter game={game} />}
      {solo && <div className="sc-meter" role="img" aria-label={`${played.toFixed(1)} of ${round.bid} seconds played`}><span style={{ "--done": Math.min(1, played / round.bid) }} /><b>{played.toFixed(1)}</b><small>of {round.bid} s</small></div>}
      {solo && round.players[round.solo]?.state === "typing" && <ReplayButton game={game} onAction={onAction} />}
      <p className={`sc-clip-state${answering ? " is-paused" : ""}`} role="status">
        {clip.failed ? "This song didn’t load. Press Skip on your phones to move on." : solo ? (answering ? (clip.playing ? "Listen…" : "Time to type!") : "") : answering ? <>Paused: <b>{nameOf(game, answering)}</b> is answering</> : clip.playing ? "Playing from the top" : "…"}
      </p>
      <Statuses game={game} />
    </div>
  );
}
// What a right steal scores this moment, draining as the clip plays (as Anime Clue Drop's intros and outros do). It
// runs on the server's clock from when the steal started, as the server scores it, and stops while someone answers.
function StealMeter({ game }) {
  const round = game.round, now = useServerTime(game), paused = round.pausedAt != null;
  useTick(round.phase === "steal" && !paused && !round.closed, 100);
  const elapsed = round.closed ? Infinity : Math.max(0, (paused ? round.pausedAt : now()) - (round.playAt || 0));
  const points = stealPoints(heardSeconds(round.solo ? round.bid : 0, elapsed), !!round.solo), left = Math.max(0, 1 - elapsed / (MAX_BID * 1000));
  return (
    <div className={`sc-points${paused ? " is-paused" : ""}`} role="img" aria-label={`A right steal now scores ${points}`}>
      <span className="sc-points-bar" style={{ "--left": left }} />
      <b>{points}</b><small>points now</small>
    </div>
  );
}
// The single's cover from Deezer, or the mark when there's none or it doesn't load.
function Cover({ src }) {
  const [failed, setFailed] = useState(null);
  if (!src || failed === src) return <div className="sc-cover is-blank" aria-hidden="true"><Mark /></div>;
  return <img className="sc-cover" src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} />;
}
function AnswerStage({ game, onAction }) {
  const round = game.round, answer = round.answer, results = Object.entries(round.players).sort((a, b) => (b[1].points ?? -999) - (a[1].points ?? -999));
  return (
    <div className="sc-answer">
      <div className="sc-reveal">
        <Cover src={answer.cover} />
        <div>
          <p className="sc-tag">{round.genre} · #{answer.rank} of {answer.year}</p>
          <h2 className="sc-title">{answer.title}</h2>
          <p className="sc-artist">{answer.artist}</p>
          {answer.link && <a className="sc-listen" href={answer.link} target="_blank" rel="noreferrer">Listen on Deezer</a>}
        </div>
      </div>
      <div className="sc-results">
        <h3>{results.some(([, p]) => p.state === "right") ? "Who got it" : answer.skipped ? "Skipped" : "Nobody got it"}</h3>
        <ol>
          {results.map(([id, p]) => (
            <li key={id} className={`is-${p.state}`}>
              <b>{nameOf(game, id)}</b>
              <em>{p.points != null ? signed(p.points) : ""}</em>
              {p.guess && <small>“{p.guess}”{id === round.solo ? ` · bid ${secs(round.bid)}` : p.heard ? ` · buzzed at ${secs(p.heard)}` : ""}</small>}
            </li>
          ))}
        </ol>
        <div className="sc-answer-actions">
          {!game.hostless && <button className="primary sc-next" onClick={() => onAction("next", { at: nextAt(game) })}>{game.index >= game.roundCount - 1 ? "See final scores" : "Next round"}</button>}
          <ReplayButton game={game} onAction={onAction} />
        </div>
      </div>
    </div>
  );
}
const replayLabel = (round) => (round.bid ? `Replay the ${secs(round.bid)}` : "Replay the clip");
function ReplayButton({ game, onAction, className = "secondary sc-replay" }) {
  const round = game.round;
  if (game.status !== "playing" || !(round?.phase === "answer" || (round?.phase === "solo" && round.players[round.solo]?.state === "typing"))) return null;
  // One press a turn: once it's used, the button says so and stays put so the layout doesn't jump.
  const used = round.replays > 0;
  return <button className={className} disabled={used} onClick={() => onAction("replayClip")}><ReplayIcon /> {used ? "Replayed" : replayLabel(round)}</button>;
}
const ReplayIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10a5.5 5.5 0 1 0 1.8-4.1" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /><path d="M3.5 3.5v4h4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
// The clip's volume. It's the game's, so the TV and the host's controller show and set the same level; the slider
// moves at once and sends the level on.
function VolumeSlider({ game, onAction, className = "" }) {
  const level = game.volume ?? DEFAULT_VOLUME, [value, setValue] = useState(level);
  useEffect(() => setValue(level), [level]);
  return (
    <label className={`sc-volume ${className}`}>
      <span>Volume</span>
      <input type="range" min="0" max="100" step="5" value={value} aria-valuetext={`${value}%`}
        onChange={(e) => { const next = Number(e.target.value); setValue(next); onAction("volume", { level: next }); }} />
      <b aria-hidden="true">{value}</b>
    </label>
  );
}
function Lobby({ game, onAction }) {
  const ready = game.players.some((p) => p.connected), base = useJoinBase();
  return (
    <div className="sc-lobby">
      <div className="sc-lobby-join">
        <div className="sc-code-card">
          <span>Room code</span>
          <b aria-label={`Room code ${game.code.split("").join(" ")}`}>{game.code}</b>
          <small>Scan the code, or open <b>{displayAddress(base)}</b> and key it in.</small>
        </div>
        <figure className="sc-qr-card"><QRCode value={joinLink(base, game.code)} label={`QR code to join game ${game.code}`} /><figcaption>Scan to join</figcaption></figure>
      </div>
      <ul className="sc-bubbles" aria-label="Players">
        {game.players.map((p) => <li key={p.id} className={p.connected ? "" : "is-away"}>{p.name}</li>)}
        {game.players.length < 10 && <li className="is-open">Your name here</li>}
      </ul>
      <p className="sc-lobby-note">{plural(game.roundCount, "round")} · {game.yearFrom === game.yearTo ? game.yearFrom : `${game.yearFrom}–${game.yearTo}`}. Bid how few seconds you need, then name the song.</p>
      <button className="primary sc-start" disabled={!ready} onClick={() => onAction("start")}>Start game</button>
    </div>
  );
}
function PlayerTools({ game, onAction }) {
  const [amount, setAmount] = useState("100");
  const step = Math.max(1, Math.trunc(Number(amount) || 0));
  return (
    <div className="sv-team-tools fib-player-tools sc-player-tools">
      <label className="inline-field">Adjust scores by <input aria-label="Score adjustment amount" type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <ul>
        {game.players.map((p) => (
          <li key={p.id}>
            <input aria-label={`${p.name}’s name`} defaultValue={p.name} key={p.name} maxLength="20" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.name && onAction("renamePlayer", { playerId: p.id, name: e.target.value })} />
            <b className="sc-tool-score">{p.score}</b>
            <button className="chip-btn add" onClick={() => onAction("adjustScore", { playerId: p.id, amount: step })}>+{step}</button>
            <button className="chip-btn subtract" onClick={() => onAction("adjustScore", { playerId: p.id, amount: -step })}>−{step}</button>
            <button className="chip-btn danger" onClick={() => onAction("kickPlayer", { playerId: p.id })}>Kick</button>
          </li>
        ))}
        {!game.players.length && <li className="muted">No players yet</li>}
      </ul>
    </div>
  );
}
function RoundControls({ game, onAction }) {
  return (
    <div className="sv-round-controls sc-round-controls">
      {game.round && game.round.phase !== "answer" && <button className="chip-btn" onClick={() => onAction("skip")}>Skip this round</button>}
      <button className="chip-btn danger" onClick={() => onAction("endGame")}>End game early</button>
    </div>
  );
}
const TV_TITLES = { pick: "Pick a genre and year", loading: "Finding a song…", bidding: "Place your bids", countdown: "Get ready", solo: "Name that song", steal: "Buzz in!", answer: "The song" };
export function HitsDisplay({ game, onAction }) {
  const round = game.round, playing = game.status !== "lobby" && round;
  useTvSounds(game);
  const clip = useClip(game, game.volume ?? DEFAULT_VOLUME);
  useClockTicks(round?.phase === "pick" || round?.phase === "bidding" ? round.deadline : null, game.serverNow);
  return (
    <main className={`display sc sc-tv is-${round?.phase || "lobby"}`}>
      <SoundToggle />
      {game.status === "playing" && <VolumeSlider game={game} onAction={onAction} className="is-tv" />}
      <div className="sc-bulbs" aria-hidden="true" />
      <header className="sc-tv-bar">
        <Logo />
        <h1 className="sc-tv-title">{playing ? <><small>{roundLabel(game)}</small>{TV_TITLES[round.phase]}</> : "Join the game"}</h1>
        {playing && round.phase !== "countdown" && <Clock game={game} />}
        {playing && <JoinCorner code={game.code} />}
      </header>
      {!playing ? <Lobby game={game} onAction={onAction} /> : (
        <div className="sc-stage">
          <div className="sc-center">
            {round.phase === "pick" && <PickStage game={game} />}
            {round.phase === "loading" && <p className="sc-callout"><b>{pickLabel(round)}</b>: cueing up a hit…</p>}
            {round.phase === "bidding" && <BidStage game={game} />}
            {round.phase === "countdown" && <Countdown game={game} />}
            {(round.phase === "solo" || round.phase === "steal") && <PlayStage game={game} clip={clip} onAction={onAction} />}
            {round.phase === "answer" && <AnswerStage game={game} onAction={onAction} />}
          </div>
          <Scoreboard game={game} />
        </div>
      )}
      {game.hostless && game.players.length > 0 && (
        <details className="host-tools sv-host-tools sc-host-tools">
          <summary>Host tools</summary>
          {game.status === "playing" && <RoundControls game={game} onAction={onAction} />}
          <PlayerTools game={game} onAction={onAction} />
        </details>
      )}
      {!game.hostless && <HostControls code={game.code} />}
    </main>
  );
}

// ---------- Setup ----------
export function HitsSetup({ onCreate }) {
  const saved = readSettings();
  const [era, setEra] = useState(ERAS.some(([name]) => name === saved.era) ? saved.era : "All years"),
    [rounds, setRounds] = useState(ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : 10),
    [hostless, setHostless] = useState(false),
    [pack, setPack] = useState(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => { loadPack().then(setPack, (e) => setNotice(e.message)); }, []);
  useEffect(() => saveSettings({ era, rounds }), [era, rounds]);
  const [, from, to] = ERAS.find(([name]) => name === era);
  const years = pack ? pack.songs.map((s) => s[0]) : [], first = Math.min(...years), last = Math.max(...years);
  const inPlay = pack ? pack.songs.filter((s) => s[0] >= from && s[0] <= to).length : 0;
  const start = () => {
    setNotice(""); setBusy(true);
    onCreate({ game: "hits", rounds, yearFrom: Math.max(from, first), yearTo: Math.min(to, last), hostless }, (e) => { setBusy(false); setNotice(e); });
  };
  return (
    <main className="setup sc-setup">
      <BackToHub />
      <Logo />
      <section className="sc-setup-card">
        <h1>Set up Shortest Clip</h1>
        <p className="sc-setup-intro">Each round a player picks a genre and a year, and one of that year’s top 100 hits is cued up. Bidding opens at 30 seconds: “I can name that song in 20 seconds.” “12.” “5!” The lowest bid hears exactly that much and has to name it, for up to 1500 points. Miss, and everyone else gets to steal.</p>
        <fieldset className="sc-fieldset">
          <legend>Years</legend>
          <div className="sc-choice-row" role="radiogroup" aria-label="Years">
            {ERAS.map(([name]) => <button key={name} role="radio" aria-checked={era === name} onClick={() => setEra(name)}><span>{name}</span></button>)}
          </div>
          <p className="sc-hint">{pack ? `${inPlay.toLocaleString()} songs in play, from Billboard’s Year-End Hot 100 of ${Math.max(from, first)}–${Math.min(to, last)}. The picker chooses the year within these.` : "Loading songs…"}</p>
        </fieldset>
        <fieldset className="sc-fieldset">
          <legend>Rounds</legend>
          <div className="sc-choice-row" role="radiogroup" aria-label="Number of rounds">
            {ROUND_COUNTS.map((n) => <button key={n} role="radio" aria-checked={rounds === n} onClick={() => setRounds(n)}><span>{n}</span></button>)}
          </div>
          <p className="sc-hint">About {Math.round((rounds * 80) / 60)} minutes.</p>
        </fieldset>
        <section className="game-options sc-options" aria-labelledby="sc-options-title">
          <h2 id="sc-options-title">Game options</h2>
          <label className="game-mode">
            <input type="checkbox" checked={hostless} onChange={(e) => setHostless(e.target.checked)} />
            <span><b>Play without a host</b><small>The game runs itself: each answer stays up a few seconds, then the next round starts. With a host, the host controller moves on from each answer.</small></span>
          </label>
        </section>
        <p className="sc-formats">Bidding opens at {MAX_BID} seconds. Scoring: a right answer scores {pointsForBid(1)} for a 1-second bid, {pointsForBid(1) - pointsForBid(2)} less for each second more ({pointsForBid(MAX_BID)} at {MAX_BID} seconds). A miss costs the bidder what it was worth (at least {-POINTS.minMiss}). A steal scores by how much of the song you’d heard when you buzzed, counting the bid: half of what a bid that long is worth (in full in an open round, when nobody bid). A wrong steal costs {-POINTS.wrong}. The songs play on the TV, so it needs the internet and its sound on.</p>
        <div className="sc-final-row">
          <p className="sc-summary">{rounds} rounds · {era} · 1 to 10 players</p>
          <button className="primary" disabled={busy || !pack || !inPlay} onClick={start}>{busy ? "Creating…" : pack ? "Create lobby" : "Loading songs…"}</button>
        </div>
        {notice && <p className="notice" role="alert">{notice}</p>}
        <p className="sc-credit">Charts from Billboard’s Year-End Hot 100, as listed on <a href="https://en.wikipedia.org" target="_blank" rel="noreferrer">Wikipedia</a>. Song previews, covers and genres from <a href="https://www.deezer.com" target="_blank" rel="noreferrer">Deezer</a>, streamed while you play.{pack ? ` Pack built ${pack.built}.` : ""}</p>
      </section>
    </main>
  );
}

// ---------- Player phone ----------
function useSend(game, playerId) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const send = (event, payload = {}) => {
    setBusy(true); setError("");
    socket.timeout(5000).emit(event, { code: game.code, playerId, ...payload }, (err, result) => {
      setBusy(false);
      if (err) setError("No answer from the game. Try again.");
      else if (!result?.ok) setError(result?.error || "That didn’t work.");
    });
  };
  return { send, error, busy };
}
function PickForm({ game, playerId }) {
  const round = game.round, menu = round.menu || {}, [genre, setGenre] = useState(null), { send, error, busy } = useSend(game, playerId);
  if (!genre)
    return (
      <div className="sc-picker">
        <div className="sc-form-top"><span>Your pick! Choose a genre.</span><Clock game={game} /></div>
        {round.notice && <p className="notice" role="status">{round.notice}</p>}
        <div className="sc-pick-grid">{Object.keys(menu).map((g) => <button key={g} className="sc-pick-btn" onClick={() => setGenre(g)}>{g}<small>{plural(menu[g].length, "year")}</small></button>)}</div>
      </div>
    );
  const years = menu[genre] || [], decades = [...new Set(years.map((y) => Math.floor(y / 10) * 10))];
  return (
    <div className="sc-picker">
      <div className="sc-form-top"><span><b>{genre}</b>: now a year.</span><Clock game={game} /></div>
      {decades.map((d) => (
        <div key={d} className="sc-years" role="group" aria-label={`${d}s`}>
          {years.filter((y) => y >= d && y < d + 10).map((y) => <button key={y} disabled={busy} onClick={() => send("hits:pick", { genre, year: y })}>{y}</button>)}
        </div>
      ))}
      <button className="secondary" onClick={() => setGenre(null)}>Back to genres</button>
      {error && <p className="notice" role="alert">{error}</p>}
    </div>
  );
}
function BidPad({ game, playerId }) {
  const round = game.round, { send, error, busy } = useSend(game, playerId), top = round.bid == null ? MAX_BID : round.bid - 1;
  if (round.bidder === playerId)
    return <div className="sc-mine is-holding"><p>You bid <b>{secs(round.bid)}</b></p><small>{round.bid === 1 ? "Sold! Get ready to type." : "Lowest bid so far. If nobody goes lower, you have to name it."}</small></div>;
  return (
    <div className="sc-bidpad">
      <div className="sc-form-top"><span>{round.bid == null ? "Open the bidding" : <>Beat <b>{secs(round.bid)}</b> ({nameOf(game, round.bidder)})</>}</span><Clock game={game} /></div>
      <div className="sc-bid-grid">{Array.from({ length: top }, (_, i) => top - i).map((n) => <button key={n} disabled={busy} onClick={() => send("hits:bid", { seconds: n })}>{n}<small>{pointsForBid(n)} pts</small></button>)}</div>
      <p className="sc-hint">Tap how many seconds you need. Lower is worth more, and a miss costs you what it was worth.</p>
      {error && <p className="notice" role="alert">{error}</p>}
    </div>
  );
}
function TypeAnswer({ game, playerId, mine }) {
  const [value, setValue] = useState(""), { send, error, busy } = useSend(game, playerId), round = game.round;
  const submit = (e) => { e.preventDefault(); if (value.trim() && !busy) send("hits:answer", { text: value.trim() }); };
  return (
    <form className="sc-answer-form" onSubmit={submit}>
      <div className="sc-form-top"><span>{round.phase === "solo" ? `Your ${secs(round.bid)} · worth ${pointsForBid(round.bid)}` : `Steal · worth ${mine.worth ?? "?"}`}</span><Clock game={game} deadline={mine.until} total={round.phase === "solo" ? (round.playMs || 0) + HITS_TIMES.typeMs : HITS_TIMES.stealTypeMs} /></div>
      <label className="sr-only" htmlFor="sc-answer">The song’s title</label>
      <input id="sc-answer" autoFocus autoComplete="off" autoCapitalize="words" enterKeyHint="send" maxLength={MAX_ANSWER_LENGTH} placeholder="The song’s title" value={value} onChange={(e) => setValue(e.target.value)} />
      {error && <p className="notice" role="alert">{error}</p>}
      <button className="primary" disabled={!value.trim() || busy}>{busy ? "Sending…" : "Answer"}</button>
    </form>
  );
}
function PhonePlay({ game, playerId }) {
  const round = game.round, mine = round.players?.[playerId], skipped = round.skips?.includes(playerId), { send, error, busy } = useSend(game, playerId);
  if (mine?.state === "typing") return <TypeAnswer key={mine.until} game={game} playerId={playerId} mine={mine} />;
  if (mine?.state === "right") return <div className="sc-mine is-right"><Check /><p>Got it! <b>{signed(mine.points)}</b></p></div>;
  if (mine?.state === "wrong" || mine?.state === "missed") return <div className="sc-mine is-wrong"><Cross /><p>Not this time <b>{signed(mine.points)}</b></p><small>{mine.state === "missed" ? "The others get a chance to steal." : "You’re out of this round."}</small></div>;
  if (round.phase === "solo") return <p className="sc-status"><b>{nameOf(game, round.solo)}</b> is naming it in {secs(round.bid)}…<small>If they miss, you can steal.</small></p>;
  if (round.solo === playerId) return <p className="sc-status">The others are trying to steal it.</p>;
  const answering = Object.keys(round.players || {}).find((id) => round.players[id].state === "typing");
  return (
    <div className="sc-buzz-wrap">
      <button className="sc-buzz" disabled={busy || round.closed || !!answering} onClick={() => { try { navigator.vibrate?.(60); } catch {} send("hits:buzz"); }}>
        <span>Buzz</span><small>{round.closed ? "Time’s up" : answering ? `${nameOf(game, answering)} is answering…` : "I know it!"}</small>
      </button>
      {error && <p className="notice" role="alert">{error}</p>}
      <button type="button" className={`secondary sc-skip${skipped ? " is-on" : ""}`} aria-pressed={!!skipped} onClick={() => send("hits:skip")}>{skipped ? "Undo skip" : "Skip"}</button>
    </div>
  );
}
function PhoneRound({ game, playerId }) {
  const round = game.round;
  if (round.phase === "pick") return round.picker === playerId ? <PickForm key={round.notice || "pick"} game={game} playerId={playerId} /> : <p className="sc-status"><b>{nameOf(game, round.picker)}</b> is picking a genre and a year…</p>;
  if (round.phase === "loading") return <p className="sc-status">Cueing up a {round.genre === ALL_GENRES ? "" : `${round.genre} `}hit from {round.year}…</p>;
  if (round.phase === "bidding") return <BidPad game={game} playerId={playerId} />;
  if (round.phase === "countdown") return <p className="sc-status is-ready">{round.bidder === playerId ? <>Listen close: you get {secs(round.bid)}.<small>The answer box opens as the song starts.</small></> : round.bidder ? <><b>{nameOf(game, round.bidder)}</b> names it in {secs(round.bid)}.<small>Get your thumb ready to steal.</small></> : "No bids: everyone can buzz in once it starts."}</p>;
  if (round.phase === "solo" || round.phase === "steal") return <PhonePlay game={game} playerId={playerId} />;
  const mine = round.players?.[playerId], answer = round.answer;
  return (
    <div className={`sc-mine is-${mine?.state || "none"}`}>
      <p className="sc-mine-title"><small>It was</small>{answer.title}<small>{answer.artist} · {answer.year}</small></p>
      <p>{mine?.state === "right" ? `You got it: ${signed(mine.points)}` : mine?.points != null ? `You said “${mine.guess || "…"}”: ${signed(mine.points)}` : "You didn’t answer this time."}</p>
    </div>
  );
}
export function HitsPlayer({ game, playerId }) {
  const player = game.players.find((p) => p.id === playerId), round = game.round;
  const myPick = round?.phase === "pick" && round.picker === playerId;
  useEffect(() => { if (myPick) { try { navigator.vibrate?.(120); } catch {} } }, [myPick, game.index]);
  if (!player) return <main className="player sc sc-phone"><p className="sc-status">You’re no longer in this game.</p></main>;
  return (
    <main className="player sc sc-phone">
      <header className="sc-phone-bar"><Logo small /><span className="sc-phone-name">{player.name}<b>{player.score}</b></span></header>
      {game.status === "lobby" || !round ? <p className="sc-status">You’re in! The game starts when everyone’s here.</p> : (
        <>
          <p className="sc-phone-round">{roundLabel(game)}{round.genre ? ` · ${pickLabel(round)}` : ""}</p>
          <PhoneRound game={game} playerId={playerId} />
        </>
      )}
    </main>
  );
}

// ---------- Host controller ----------
export function HitsController({ game, onAction }) {
  const round = game.round;
  const header = <header className="sc-phone-bar"><Logo small /><b className="sc-ctrl-code" aria-label={`Game code ${game.code}`}>{game.code}</b></header>;
  if (game.status === "lobby" || !round)
    return (
      <main className="controller sc sc-phone">
        {header}
        <h1>Lobby</h1>
        <p className="sc-hint">Start the game from the main screen once players have joined. {plural(game.roundCount, "round")}.</p>
        <section className="controller-players"><h2>Players</h2><PlayerTools game={game} onAction={onAction} /></section>
      </main>
    );
  const label = { pick: "Pick for them", bidding: round.bid == null ? "Open it to everyone" : "Close the bidding", countdown: "Start the song", solo: "Stop the round", steal: "Stop the round", answer: game.index >= game.roundCount - 1 ? "See final scores" : "Next round" }[round.phase];
  return (
    <main className="controller sc sc-phone">
      {header}
      <p className="sc-phone-round">{roundLabel(game)}{round.genre ? ` · ${pickLabel(round)}` : ""}<Clock game={game} /></p>
      {round.phase === "answer" && <p className="sc-ctrl-answer">It was <b>{round.answer.title}</b> by {round.answer.artist}</p>}
      {round.phase === "pick" && <p className="sc-hint"><b>{nameOf(game, round.picker)}</b> is picking.</p>}
      {round.phase === "bidding" && <p className="sc-hint">{round.bidder ? <><b>{nameOf(game, round.bidder)}</b> bid {secs(round.bid)}.</> : "No bids yet."}</p>}
      {label && <button className="wide on" onClick={() => onAction("next", { at: nextAt(game) })}>{label}</button>}
      <ReplayButton game={game} onAction={onAction} className="wide sc-replay" />
      <VolumeSlider game={game} onAction={onAction} />
      <RoundControls game={game} onAction={onAction} />
      <section className="controller-players"><h2>Players</h2><PlayerTools game={game} onAction={onAction} /></section>
    </main>
  );
}

// ---------- End of game ----------
function Breakdown({ game, only }) {
  const history = game.history || [], players = only ? game.players.filter((p) => p.id === only) : ranked(game);
  if (!history.length) return null;
  return (
    <section className="sc-breakdown" aria-label="Round by round">
      <h2>Round by round</h2>
      <div className="sc-table-wrap">
        <table>
          <thead><tr><th scope="col">Song</th>{players.map((p) => <th key={p.id} scope="col">{p.name}</th>)}</tr></thead>
          <tbody>
            {history.map((round, i) => (
              <tr key={i}>
                <th scope="row"><b>{round.title}</b><small>{round.artist} · {round.year}{round.bid ? ` · bid ${round.bid} s` : ""}{round.skipped && !Object.values(round.players).some((p) => p.state === "right") ? " · skipped" : ""}</small></th>
                {players.map((p) => { const mine = round.players[p.id]; return <td key={p.id} className={`is-${mine?.state || "none"}`}>{mine?.points != null ? signed(mine.points) : "–"}</td>; })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export function HitsEnd({ game, host, display, onAction, playerId }) {
  const standings = ranked(game), best = standings[0]?.score, winners = standings.filter((p) => p.score === best && standings.length);
  const title = !standings.length ? "Game over" : winners.length > 1 ? "It’s a tie!" : `${winners[0].name} wins!`;
  useEffect(() => {
    const finished = game.events?.findLast((e) => e.type === "complete");
    if (display && finished && game.serverNow - finished.at < 15000) return playWinnersTune();
  }, [display]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <main className={`end sc sc-end${display ? " sc-tv" : " sc-phone"}`}>
      {display && <SoundToggle />}
      <Logo small={!display} />
      <h1 className="sc-winner">{title}</h1>
      <ol className="sc-standings">
        {standings.map((p) => <li key={p.id} className={`${p.score === best ? "is-winner" : ""}${p.id === playerId ? " is-me" : ""}`}><span>{1 + standings.filter((q) => q.score > p.score).length}</span><b>{p.name}</b><em>{p.score}</em></li>)}
      </ol>
      <Breakdown game={game} only={display || host ? null : playerId} />
      {host ? (
        <div className="sc-end-buttons">
          <button className="primary" onClick={() => onAction("replay", {})}>Play again</button>
          <a href="./" onClick={() => sessionStorage.removeItem("displayCode")}>Back to Game Night</a>
        </div>
      ) : (
        <div className="sc-end-buttons"><p>Thanks for playing!</p><button className="primary" onClick={() => { clearPlayerSession(); location.assign("./"); }}>Join another game</button></div>
      )}
    </main>
  );
}
