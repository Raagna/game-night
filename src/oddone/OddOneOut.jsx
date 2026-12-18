// Odd One Out screens: host setup, the shared TV display, players' phones, the host controller and the end of a game.
// The look is its own (oddone.css): a night-blue room of cream name tags, teal for the crowd that shares the word and
// hot pink for the one who doesn't. The mark is a row of teal dots with one pink dot out of line.
//
// The secret words never reach the TV: each phone asks for its own (oddone:me), and a hosted game's controller asks
// for both (oddone:secret), each time the server's privateRev goes up.
import React, { useEffect, useState } from "react";
import { socket, clockText } from "../shared";
import { QRCode, useJoinBase, joinLink, displayAddress } from "../JoinQR";
import { BackToHub } from "../Hub";
import { useSound, useEventSounds, playWinnersTune, playBuzz, playRoundWon } from "../survey/sounds";
import { useClockTicks } from "../wheel/sounds";
import { playPrompt, playLockIn, playAllIn, playSnap } from "../minds/sounds";
import { Coach } from "../Tutorial";
import HostControls from "../HostControls";
import {
  ROUND_COUNTS, DEFAULT_ROUNDS, CLUE_SECONDS, DEFAULT_CLUE_SECONDS, MEETING_SECONDS, DEFAULT_MEETING_SECONDS, MAX_CLUE_LENGTH, POINTS, SKIP,
} from "../../server/oddone.js";
import PACK from "./pairs.json";
import "./oddone.css";

const CATEGORIES = PACK.categories.map((category) => ({ name: category.name, count: category.pairs.length }));
const SETTINGS_KEY = "gameNight.oddone.settings.v1";
const readSettings = () => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } };
const saveSettings = (settings) => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} };

// ---------- Small helpers ----------
const nameOf = (game, id) => game.players.find((player) => player.id === id)?.name || "A player";
const ranked = (game) => [...game.players].sort((a, b) => b.score - a.score);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clearPlayerSession = () => ["playerId", "rejoinKey", "gameCode", "playerName"].forEach((key) => sessionStorage.removeItem(key));
const live = (game) => game.players.filter((player) => player.connected);
// The step a Next tap is meant for (nextStep in server/oddone.js): the server ignores it once the step has moved on.
const nextAt = (game) => `${game.hand?.n ?? "-"}:${game.hand?.step ?? 0}${game.practice?.done ? ":done" : ""}`;
const Check = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;

// One sentence on how a meeting went. Once the game is decided it names the impostor.
function verdictText(game) {
  const hand = game.hand, verdict = hand?.verdict;
  if (!verdict) return "";
  const out = verdict.ejectedId && nameOf(game, verdict.ejectedId), impostor = hand.reveal && nameOf(game, hand.reveal.impostorId);
  if (verdict.outcome === "caught") return `${out} was the impostor! The civilians win.`;
  if (verdict.outcome === "wrong") return `${out} wasn’t the impostor. ${impostor} was, and wins!`;
  if (verdict.outcome === "escaped") return `No majority, so ${impostor}, the impostor, gets away and wins!`;
  return `No majority (${verdict.cast ? `${plural(verdict.cast, "vote")}, ${verdict.needed} needed for one player` : "no votes"}). Back to the clues.`;
}
function headline(game) {
  const result = game.hand?.result;
  if (!result) return "";
  if (result.winner === "civilians") return "The civilians win!";
  if (result.winner === "impostor") return `${nameOf(game, game.hand.reveal.impostorId)} wins!`;
  return result.reason === "left" ? "The impostor left" : "Game over";
}

// ---------- The practice round's coach (see docs/tutorial.md) ----------
// The steps come from the server (practiceStep in server/oddone.js): the word, the clues, the meeting, the verdict.
const ODD_COACH = {
  word: {
    tv: ({ game }) => `Everyone has a secret word on their phone. All but one of you have the same word; the impostor’s is different but close. ${game.config.tellImpostor ? "The impostor knows they’re the impostor." : "Nobody knows who has the different word, not even the impostor."}`,
    controller: "Players are checking their words. The clues start once everyone taps Got it, or you can start them now.",
    phone: "Tap the card to see your word, then Got it. Keep it to yourself!",
  },
  clue: {
    tv: "Take turns giving one word that goes with your secret word. Too obvious and the impostor catches on; too vague and you look like the impostor. Anyone can call a meeting from their phone, and it starts once more than half of you want one.",
    controller: "Each player types a clue on their turn. Pass a turn if someone’s stuck, or call a meeting.",
    phone: ({ game, me }) => game.hand?.turnId === me ? "Your turn: type one word that goes with your word, but don’t give it away." : "Watch the clues. Think someone’s off? Tap Call a meeting.",
  },
  meeting: {
    tv: "The meeting: talk it over out loud, then vote on your phone for who you think the impostor is. More than half the votes puts a player out. After the last round, this is the final meeting: no majority and the impostor gets away.",
    controller: "Everyone votes on their phone. Close the vote early if the room has decided.",
    phone: "Vote for who you think the impostor is, or Skip.",
  },
  verdict: {
    tv: ({ game }) => `${verdictText(game)} In a real game, ${game.hand?.result ? "catching the impostor scores every civilian a point, and getting away scores the impostor 3." : "the clues would carry on from here."}`,
    phone: ({ game }) => `${verdictText(game)} That’s how a game ends.`,
    skip: "Start the game",
  },
  done: {
    tv: "That’s the practice! New words are dealt in a few seconds.",
    phone: "That’s the practice! Your real word is coming.",
    skip: "Start the game",
  },
};

// ---------- Pieces ----------
// The mark: four teal dots in a row and one pink dot out of line.
export function OddMark({ className = "" }) {
  return (
    <svg className={`oo-mark ${className}`} viewBox="0 0 56 28" aria-hidden="true">
      {[7, 19, 31].map((x) => <circle key={x} cx={x} cy="17" r="5.4" fill="#4fd1c5" />)}
      <circle cx="44" cy="9" r="5.4" fill="#ff5c8a" />
      <path d="M2 24h52" stroke="#f3eee2" strokeOpacity=".35" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
function Logo({ small = false }) {
  return <div className={`oo-logo${small ? " is-small" : ""}`}><OddMark /><span>Odd One Out</span></div>;
}
function Clock({ game, deadline = game.hand?.deadline, total = game.hand?.phaseMs }) {
  const serverNow = game.serverNow;
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const startedAt = Date.now(), startRemaining = Math.max(0, deadline - serverNow);
    const update = () => setRemaining(Math.max(0, startRemaining - (Date.now() - startedAt)));
    update(); const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [deadline, serverNow]);
  if (!deadline) return null;
  const seconds = Math.ceil(remaining / 1000), left = total ? Math.min(1, remaining / total) : 1;
  return (
    <span className={`oo-clock${seconds <= 10 ? " is-low" : ""}`} role="timer" aria-label={`${seconds} seconds left`} style={{ "--left": left }}>
      <b>{clockText(seconds)}</b>
    </span>
  );
}
const SpeakerIcon = ({ off }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
    {off ? <path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      : <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
  </svg>
);
function SoundToggle() {
  const [muted, toggle, waiting] = useSound();
  return <button className="sv-sound" aria-pressed={!muted} onClick={toggle}><SpeakerIcon off={muted} />{muted ? "Sound off" : waiting ? "Click for sound" : "Sound on"}</button>;
}
function JoinCorner({ code }) {
  const base = useJoinBase();
  return (
    <div className="oo-join-corner">
      <QRCode value={joinLink(base, code)} label={`QR code to join game ${code}`} />
      <span><small>Join at {displayAddress(base)}</small><b aria-label={`code ${code.split("").join(" ")}`}>{code}</b></span>
    </div>
  );
}
function useTvSounds(game) {
  useEventSounds(game, (e) => {
    if (e.type === "deal" || e.type === "round") playPrompt();
    else if (e.type === "clue" || e.type === "voted") playLockIn();
    else if (e.type === "call") playSnap();
    else if (e.type === "meeting") playAllIn();
    else if (e.type === "verdict") { if (e.outcome === "caught") playRoundWon(); else if (e.outcome !== "none") playBuzz(); }
  });
}

// ---------- The clue sheet ----------
// One row per player in seating order, one tile per round: the clue, a pass, or the one being given now.
function ClueSheet({ game, size = "lg", reveal = null }) {
  const hand = game.hand;
  if (!hand) return null;
  const rounds = Array.from({ length: hand.rounds }, (_, i) => i + 1);
  const seats = [...hand.order, ...hand.clues.map((clue) => clue.playerId).filter((id, i, all) => !hand.order.includes(id) && all.indexOf(id) === i)];
  return (
    <ol className={`oo-sheet is-${size}`} aria-label="Clues" style={{ "--rounds": hand.rounds }}>
      {seats.map((id) => {
        const up = hand.turnId === id, odd = reveal?.impostorId === id, out = hand.verdict?.ejectedId === id && hand.result;
        return (
          <li key={id} className={`oo-sheet-row${up ? " is-up" : ""}${odd ? " is-odd" : ""}${out ? " is-out" : ""}${game.players.some((p) => p.id === id) ? "" : " is-gone"}`}>
            <span className="oo-tag">{nameOf(game, id)}{odd && <small>impostor</small>}</span>
            {rounds.map((round) => {
              const clue = hand.clues.find((c) => c.playerId === id && c.round === round);
              const now = up && hand.round === round;
              return (
                <span key={round} className={`oo-tile${clue ? (clue.text ? " is-clue" : " is-pass") : now ? " is-now" : ""}`} aria-label={clue ? (clue.text ? `Round ${round}: ${clue.text}` : `Round ${round}: passed`) : undefined}>
                  {clue ? (clue.text || "pass") : now ? "…" : ""}
                </span>
              );
            })}
          </li>
        );
      })}
    </ol>
  );
}
// Who wants a meeting so far.
function CallMeter({ game }) {
  const hand = game.hand, calls = hand.calls.length;
  if (!calls && !hand.canCall) return null;
  return (
    <p className={`oo-calls${calls ? " is-on" : ""}`} role="status">
      <span className="oo-siren" aria-hidden="true" />
      {calls ? <>Meeting called by {plural(calls, "player")}: <b>{calls} of {game.votesNeeded}</b> needed</> : "Think someone’s off? Call a meeting on your phone."}
    </p>
  );
}
// The verdict: the votes for each player, and who voted for them.
function Tally({ game }) {
  const verdict = game.hand?.verdict;
  if (!verdict) return null;
  const targets = Object.keys(verdict.counts).sort((a, b) => verdict.counts[b] - verdict.counts[a]);
  const most = Math.max(1, ...Object.values(verdict.counts));
  return (
    <ul className="oo-tally" aria-label="Votes">
      {targets.map((target) => {
        const voters = Object.keys(verdict.votes).filter((id) => verdict.votes[id] === target);
        return (
          <li key={target} className={`${target === verdict.ejectedId ? "is-out" : ""}${target === SKIP ? " is-skip" : ""}`} style={{ "--share": verdict.counts[target] / most }}>
            <b>{target === SKIP ? "Skip" : nameOf(game, target)}</b>
            <span className="oo-bar"><span>{verdict.counts[target]}</span></span>
            <small>{voters.map((id) => nameOf(game, id)).join(", ")}</small>
          </li>
        );
      })}
      {!targets.length && <li className="is-skip"><b>No votes</b></li>}
    </ul>
  );
}
// Both words, side by side: the crowd's and the impostor's.
function WordReveal({ game, reveal }) {
  if (!reveal) return null;
  return (
    <div className="oo-reveal">
      <div className="oo-word is-crowd"><small>Everyone else</small><b>{reveal.civilian}</b></div>
      <span className="oo-vs" aria-hidden="true">vs</span>
      <div className="oo-word is-odd"><small>{nameOf(game, reveal.impostorId)}, the impostor</small><b>{reveal.odd}</b></div>
    </div>
  );
}

// ---------- The TV ----------
function Scoreboard({ game }) {
  const hand = game.hand, phase = hand?.phase;
  return (
    <section className="oo-scores" aria-label="Scores">
      <h2>Points</h2>
      <ol>
        {ranked(game).map((player) => {
          const status = phase === "word" ? (hand.ready.includes(player.id) ? "Ready" : "Looking…")
            : phase === "meeting" ? (hand.meeting.voted.includes(player.id) ? "Voted" : "Thinking…")
            : phase === "clue" && hand.calls.includes(player.id) ? "Wants a meeting" : null;
          const done = (phase === "word" && hand.ready.includes(player.id)) || (phase === "meeting" && hand.meeting.voted.includes(player.id));
          return (
            <li key={player.id} className={`${player.connected ? "" : "is-away"}${done ? " is-done" : ""}${hand?.turnId === player.id ? " is-up" : ""}`}>
              <span className="oo-score-name">{player.name}{!player.connected && <small> · away</small>}</span>
              <span className="oo-score-points">{player.score}</span>
              {status && <span className="oo-score-status">{done && <Check />}{status}</span>}
            </li>
          );
        })}
      </ol>
      <p className="oo-score-note">Civilians score {POINTS.civilian} each for catching the impostor; the impostor scores {POINTS.impostor} for getting away with it.</p>
    </section>
  );
}
function Lobby({ game, onAction }) {
  const ready = live(game).length >= game.minPlayers, base = useJoinBase();
  return (
    <div className="oo-lobby">
      <div className="oo-lobby-join">
        <div className="oo-code-card">
          <span className="oo-code-label">Room code</span>
          <b className="oo-code" aria-label={`Room code ${game.code.split("").join(" ")}`}>{game.code}</b>
          <span className="oo-lobby-url">Scan the code, or open <b>{displayAddress(base)}</b> and key it in.</span>
        </div>
        <figure className="oo-qr-card">
          <QRCode value={joinLink(base, game.code)} label={`QR code to join game ${game.code}`} />
          <figcaption>Scan to join</figcaption>
        </figure>
      </div>
      <ul className="oo-names is-lobby" aria-label="Players">
        {game.players.map((player) => <li key={player.id} className={player.connected ? "is-in" : "is-away"}>{player.name}{player.score > 0 && <b>{player.score}</b>}{!player.connected && <small> · reconnecting</small>}</li>)}
        {game.players.length < 12 && <li className="is-open">Your name here</li>}
      </ul>
      <p className="oo-lobby-note">{ready
        ? `${game.handsPlayed ? `Game ${game.handsPlayed + 1}. ` : ""}${plural(game.config.rounds, "round")} of clues, ${game.config.clueSeconds} seconds a clue. One of you has a different word. Find them before the clues run out.`
        : `Odd One Out needs at least ${game.minPlayers} players, and it’s best with 4 or more.`}</p>
      <button className="primary oo-start" disabled={!ready} onClick={() => onAction("start")}>{game.handsPlayed ? "Deal new words" : "Start game"}</button>
    </div>
  );
}
function WordStage({ game }) {
  const hand = game.hand;
  return (
    <div className="oo-center-stack">
      <p className="oo-big">Check your word</p>
      <p className="oo-callout">Your secret word is on your phone. Everyone has the same one, except one player. Keep it to yourself!</p>
      <ul className="oo-names" aria-label="Who’s ready">
        {live(game).map((player) => <li key={player.id} className={hand.ready.includes(player.id) ? "is-in" : ""}>{player.name}{hand.ready.includes(player.id) && <Check />}</li>)}
      </ul>
    </div>
  );
}
function ClueStage({ game }) {
  const hand = game.hand, up = hand.turnId;
  return (
    <div className="oo-center-stack is-wide">
      <p className="oo-up"><span>{hand.practice ? "Practice" : `Round ${hand.round} of ${hand.rounds}`}</span><b>{up ? `${nameOf(game, up)}’s clue` : "Clues"}</b></p>
      <ClueSheet game={game} />
      <CallMeter game={game} />
    </div>
  );
}
function MeetingStage({ game }) {
  const hand = game.hand, meeting = hand.meeting;
  const by = meeting.by === "players" ? "The players called a meeting." : meeting.by === "host" ? "The host called a meeting." : "The clues are done.";
  return (
    <div className="oo-center-stack is-wide">
      <p className={`oo-big is-meeting${meeting.final ? " is-final" : ""}`}>{meeting.final ? "Final meeting" : "Meeting!"}</p>
      <p className="oo-callout">{by} Talk it over, then vote on your phone for the impostor. {meeting.final ? "No majority, and the impostor gets away." : "No majority, and it’s back to the clues."}</p>
      <ClueSheet game={game} size="md" />
      <ul className="oo-names" aria-label="Who’s voted">
        {live(game).map((player) => <li key={player.id} className={meeting.voted.includes(player.id) ? "is-in" : ""}>{player.name}{meeting.voted.includes(player.id) && <Check />}</li>)}
      </ul>
    </div>
  );
}
function VerdictStage({ game }) {
  const hand = game.hand;
  return (
    <div className="oo-center-stack is-wide">
      <p className={`oo-big${hand.result ? (hand.result.winner === "civilians" ? " is-win" : " is-lose") : ""}`}>{hand.result ? headline(game) : "No majority"}</p>
      <p className="oo-callout">{verdictText(game)}</p>
      <Tally game={game} />
      {hand.reveal && <WordReveal game={game} reveal={hand.reveal} />}
    </div>
  );
}
function TvActions({ game, onAction }) {
  const hand = game.hand, step = game.tutorial?.step;
  if (game.hostless || !hand || step === "verdict" || step === "done") return null;
  const next = (label) => <button className="primary" onClick={() => onAction("next", { at: nextAt(game) })}>{label}</button>;
  return (
    <div className="oo-tv-actions">
      {hand.phase === "word" && next("Start the clues")}
      {hand.phase === "clue" && <button className="oo-btn" onClick={() => onAction("meeting")}>Call a meeting</button>}
      {hand.phase === "meeting" && next("Close the vote")}
      {hand.phase === "verdict" && next(hand.result ? "See the reveal" : "Back to the clues")}
    </div>
  );
}
function PlayerTools({ game, onAction }) {
  const [amount, setAmount] = useState("1");
  const step = Math.max(1, Math.trunc(Number(amount) || 0));
  return (
    <div className="sv-team-tools fib-player-tools oo-player-tools">
      <label className="inline-field">Adjust points by <input aria-label="Points adjustment amount" type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <ul>
        {game.players.map((player) => (
          <li key={player.id}>
            <input aria-label={`${player.name}’s name`} defaultValue={player.name} key={player.name} maxLength="20" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== player.name && onAction("renamePlayer", { playerId: player.id, name: e.target.value })} />
            <b className="oo-tool-score">{player.score}</b>
            <button className="chip-btn add" onClick={() => onAction("adjustScore", { playerId: player.id, amount: step })}>+{step}</button>
            <button className="chip-btn subtract" onClick={() => onAction("adjustScore", { playerId: player.id, amount: -step })}>−{step}</button>
            <button className="chip-btn danger" onClick={() => onAction("kickPlayer", { playerId: player.id })}>Kick</button>
          </li>
        ))}
        {!game.players.length && <li className="muted">No players yet</li>}
      </ul>
    </div>
  );
}
const tvTitle = (hand) => (hand.phase === "word" ? "New words" : hand.phase === "clue" ? "Clues" : hand.phase === "meeting" ? "Meeting" : "The verdict");

export function OddDisplay({ game, onAction }) {
  const hand = game.hand, playing = game.status !== "lobby" && hand;
  useTvSounds(game);
  useClockTicks(hand?.phase === "clue" || hand?.phase === "meeting" ? hand.deadline : null, game.serverNow);
  return (
    <main className={`display oo oo-tv is-${hand?.phase || "lobby"}`}>
      <SoundToggle />
      <header className="oo-tv-bar">
        <Logo />
        <h1 className="oo-tv-title">{playing ? tvTitle(hand) : "Join the game"}</h1>
        {playing && <Clock game={game} />}
        {playing && <JoinCorner code={game.code} />}
      </header>
      <Coach game={game} coach={ODD_COACH} place="tv" />
      {!playing ? <Lobby game={game} onAction={onAction} /> : (
        <div className="oo-stage">
          <div className="oo-center">
            {hand.phase === "word" ? <WordStage game={game} /> : hand.phase === "clue" ? <ClueStage game={game} /> : hand.phase === "meeting" ? <MeetingStage game={game} /> : <VerdictStage game={game} />}
            <TvActions game={game} onAction={onAction} />
          </div>
          <Scoreboard game={game} />
        </div>
      )}
      {game.hostless && game.players.length > 0 && (
        <details className="host-tools sv-host-tools oo-host-tools">
          <summary>Host tools</summary>
          {game.status === "playing" && !game.tutorial && <div className="sv-round-controls oo-round-controls"><button className="chip-btn danger" onClick={() => onAction("endGame")}>End this game</button></div>}
          <PlayerTools game={game} onAction={onAction} />
        </details>
      )}
      {!game.hostless && <HostControls code={game.code} />}
    </main>
  );
}

// ---------- Setup ----------
function Choices({ label, options, value, onChange, unit = "" }) {
  return (
    <div className="oo-choices" role="radiogroup" aria-label={label}>
      {options.map((n) => <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(n)}><span>{n}{unit}</span></button>)}
    </div>
  );
}
export function OddSetup({ onCreate }) {
  const saved = readSettings();
  const pick = (options, value, fallback) => (options.includes(value) ? value : fallback);
  const [rounds, setRounds] = useState(pick(ROUND_COUNTS, saved.rounds, DEFAULT_ROUNDS)),
    [clueSeconds, setClueSeconds] = useState(pick(CLUE_SECONDS, saved.clueSeconds, DEFAULT_CLUE_SECONDS)),
    [meetingSeconds, setMeetingSeconds] = useState(pick(MEETING_SECONDS, saved.meetingSeconds, DEFAULT_MEETING_SECONDS)),
    [categories, setCategories] = useState(() => (Array.isArray(saved.categories) ? saved.categories.filter((name) => CATEGORIES.some((c) => c.name === name)) : [])),
    [tellImpostor, setTellImpostor] = useState(saved.tellImpostor !== false),
    [hostless, setHostless] = useState(false),
    [practice, setPractice] = useState(true),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const all = !categories.length;
  const pairCount = CATEGORIES.filter((c) => all || categories.includes(c.name)).reduce((n, c) => n + c.count, 0);
  const toggle = (name) => setCategories((list) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]));
  const start = () => {
    setNotice(""); setBusy(true);
    const settings = { rounds, clueSeconds, meetingSeconds, categories, tellImpostor };
    saveSettings(settings);
    onCreate({ game: "oddone", ...settings, hostless, tutorial: practice }, (e) => { setBusy(false); setNotice(e); });
  };
  return (
    <main className="setup oo-setup">
      <BackToHub />
      <Logo />
      <section className="oo-setup-card">
        <h1>Set up Odd One Out</h1>
        <p className="oo-setup-intro">Everyone gets the same secret word on their phone, except the impostor, whose word is close but different (Coffee for everyone, Tea for the impostor). Take turns giving one-word clues. Anyone can call a meeting, and a majority vote decides: vote out the impostor and the civilians win; vote out anyone else, or let the clues run out with no majority, and the impostor wins.</p>
        <fieldset className="oo-fieldset">
          <legend>Rounds of clues</legend>
          <Choices label="Rounds of clues" options={ROUND_COUNTS} value={rounds} onChange={setRounds} />
          <p className="oo-hint">Every player gives one clue a round. After the last round comes the final meeting.</p>
        </fieldset>
        <div className="oo-setup-pair">
          <fieldset className="oo-fieldset">
            <legend>Time for a clue</legend>
            <Choices label="Time for a clue" options={CLUE_SECONDS} value={clueSeconds} onChange={setClueSeconds} unit="s" />
          </fieldset>
          <fieldset className="oo-fieldset">
            <legend>Time to vote</legend>
            <Choices label="Time to vote at a meeting" options={MEETING_SECONDS} value={meetingSeconds} onChange={setMeetingSeconds} unit="s" />
          </fieldset>
        </div>
        <fieldset className="oo-fieldset">
          <legend>Words</legend>
          <div className="oo-cats">
            <button type="button" className={all ? "is-on" : ""} aria-pressed={all} onClick={() => setCategories([])}>Everything</button>
            {CATEGORIES.map((c) => <button key={c.name} type="button" className={categories.includes(c.name) ? "is-on" : ""} aria-pressed={categories.includes(c.name)} onClick={() => toggle(c.name)}>{c.name}</button>)}
          </div>
          <p className="oo-hint">{pairCount} word pairs, written for this game. The words are dealt on the server and never show on this screen, so you can play too.</p>
        </fieldset>
        <section className="game-options oo-options" aria-labelledby="oo-options-title">
          <h2 id="oo-options-title">Game options</h2>
          <label className="game-mode">
            <input type="checkbox" checked={tellImpostor} onChange={(e) => setTellImpostor(e.target.checked)} />
            <span><b>Tell the impostor</b><small>The impostor’s phone says they’re the impostor. Turn it off and everyone only sees a word, so the impostor has to work out from the clues that their word is the odd one.</small></span>
          </label>
          <label className="game-mode">
            <input type="checkbox" checked={hostless} onChange={(e) => setHostless(e.target.checked)} />
            <span><b>Play without a host</b><small>The game runs on its clocks. With a host, the host controller sees both words and who the impostor is, and moves the game on: start the clues, pass a stuck turn, call a meeting, close the vote.</small></span>
          </label>
          <label className="game-mode">
            <input type="checkbox" checked={practice} onChange={(e) => setPractice(e.target.checked)} />
            <span><b>Practice round first</b><small>A short game on Coffee and Tea, one round of clues and a meeting, with tips on the TV and every phone. Nothing scores. {hostless ? "Players can vote to skip it." : "The host can skip it."}</small></span>
          </label>
        </section>
        <div className="oo-final-row">
          <p className="oo-summary">{plural(rounds, "round")} · {clueSeconds}s a clue · {meetingSeconds}s to vote · 3 to 12 players, best with 4+</p>
          <button className="primary" disabled={busy} onClick={start}>{busy ? "Creating…" : "Create lobby"}</button>
        </div>
        {notice && <p className="notice" role="alert">{notice}</p>}
      </section>
    </main>
  );
}

// ---------- Player phone ----------
// The phone's own word: asked for again whenever the server says the words changed, and when the phone comes back.
function useMyWord(game, playerId) {
  const [me, setMe] = useState(null);
  const connected = game.players.find((player) => player.id === playerId)?.connected;
  useEffect(() => {
    if (!connected) return;
    let on = true;
    socket.timeout(5000).emit("oddone:me", { code: game.code, playerId }, (err, r) => { if (on && !err && r?.ok) setMe(r); });
    return () => { on = false; };
  }, [game.code, playerId, game.privateRev, connected, game.status]);
  return me?.dealt && me.n === game.hand?.n ? me : null;
}
// The word card: face down until tapped, so the person next to you doesn't see it.
function WordCard({ me, shown, onToggle }) {
  const odd = me?.impostor === true;
  return (
    <button type="button" className={`oo-card${shown ? " is-up" : ""}${shown && odd ? " is-odd" : ""}`} onClick={onToggle} aria-pressed={shown} aria-label={shown ? `Your word: ${me?.word}. Tap to hide it.` : "Tap to see your word"}>
      {shown && me ? (
        <>
          <small>{odd ? "You’re the impostor. Your word:" : "Your word"}</small>
          <b>{me.word}</b>
          <span className="oo-card-note">{odd ? "Everyone else has a word close to this one. Blend in!" : me.impostor === null ? "One player has a different word. It might be you." : "One player has a different word. Find them."}</span>
        </>
      ) : <><OddMark /><span className="oo-card-note">{me ? "Tap to see your word" : "Dealing…"}</span></>}
    </button>
  );
}
function ClueForm({ game, playerId }) {
  const [value, setValue] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = (e) => {
    e.preventDefault();
    const text = value.trim();
    if (!text || busy) return;
    setBusy(true); setError("");
    socket.timeout(5000).emit("oddone:clue", { code: game.code, playerId, text }, (err, result) => {
      setBusy(false);
      if (err) setError("Couldn’t reach the game. Try again.");
      else if (!result?.ok) setError(result?.error || "That didn’t go through.");
    });
  };
  return (
    <form className="oo-clue-form" onSubmit={send}>
      <label className="sr-only" htmlFor="oo-clue">Your clue</label>
      <input id="oo-clue" autoFocus autoComplete="off" autoCapitalize="sentences" enterKeyHint="send" maxLength={MAX_CLUE_LENGTH} placeholder="One word" value={value} onChange={(e) => setValue(e.target.value.replace(/\s+/g, " "))} disabled={busy} />
      {error && <p className="notice" role="alert">{error}</p>}
      <button className="primary" disabled={!value.trim() || busy}>{busy ? "Sending…" : "Give my clue"}</button>
    </form>
  );
}
function CallButton({ game, playerId }) {
  const hand = game.hand, mine = hand.calls.includes(playerId), [error, setError] = useState("");
  const call = () => socket.timeout(5000).emit("oddone:call", { code: game.code, playerId }, (err, r) => setError(err ? "Couldn’t reach the game." : r?.ok ? "" : r?.error || ""));
  return (
    <div className="oo-call">
      <button type="button" className={`oo-btn is-call${mine ? " is-on" : ""}`} aria-pressed={mine} disabled={!hand.canCall && !mine} onClick={call}>
        <span className="oo-siren" aria-hidden="true" />{mine ? "Take back my call" : "Call a meeting"}
      </button>
      <small>{hand.canCall ? `${hand.calls.length} of ${game.votesNeeded} needed` : "You can call one after the next clue."}</small>
      {error && <p className="notice" role="alert">{error}</p>}
    </div>
  );
}
function VoteList({ game, playerId }) {
  const hand = game.hand, [error, setError] = useState(""), [sent, setSent] = useState(null);
  const voted = hand.meeting.voted.includes(playerId);
  const vote = (target) => socket.timeout(5000).emit("oddone:vote", { code: game.code, playerId, target }, (err, r) => {
    if (err) setError("Couldn’t reach the game. Try again.");
    else if (!r?.ok) setError(r?.error || "That didn’t go through.");
    else { setError(""); setSent(target); }
  });
  if (voted) return <div className="oo-done"><Check /><p>{sent ? `You voted ${sent === SKIP ? "to skip" : `for ${nameOf(game, sent)}`}.` : "You’ve voted."}</p><small>{hand.meeting.voted.length} of {live(game).length} have voted.</small></div>;
  return (
    <section className="oo-vote" aria-label="Vote">
      <h2>Who’s the impostor?</h2>
      <ul>
        {game.players.filter((p) => p.id !== playerId).map((p) => <li key={p.id}><button type="button" className="oo-btn is-suspect" onClick={() => vote(p.id)}>{p.name}</button></li>)}
        <li><button type="button" className="oo-btn is-skip" onClick={() => vote(SKIP)}>Skip</button></li>
      </ul>
      {error && <p className="notice" role="alert">{error}</p>}
      <p className="oo-hint">Your vote is final. {hand.meeting.final ? "Final meeting: no majority and the impostor gets away." : "No majority and it’s back to the clues."}</p>
    </section>
  );
}
function MyTurn({ game, playerId, me }) {
  const hand = game.hand, [shown, setShown] = useState(false);
  useEffect(() => setShown(false), [hand.n]);
  const card = <WordCard me={me} shown={shown} onToggle={() => setShown((s) => !s)} />;
  if (hand.phase === "word") {
    const ready = hand.ready.includes(playerId);
    return (
      <>
        {card}
        {ready ? <p className="oo-hint">Ready. Waiting for {plural(live(game).length - hand.ready.length, "player")}…</p>
          : <button className="primary oo-wide" disabled={!me} onClick={() => socket.emit("oddone:ready", { code: game.code, playerId })}>Got it</button>}
      </>
    );
  }
  if (hand.phase === "clue") {
    const up = hand.turnId === playerId;
    return (
      <>
        {card}
        {up ? <><p className="oo-turn">Your turn! <Clock game={game} /></p><ClueForm key={`${hand.n}-${hand.clues.length}`} game={game} playerId={playerId} /></>
          : <p className="oo-turn is-waiting">{hand.turnId ? `${nameOf(game, hand.turnId)} is giving a clue…` : "…"}{hand.upNext[0] === playerId && <small>You’re next.</small>}</p>}
        <CallButton game={game} playerId={playerId} />
        <ClueSheet game={game} size="sm" />
      </>
    );
  }
  if (hand.phase === "meeting") return <><p className="oo-turn is-meeting">{hand.meeting.final ? "Final meeting" : "Meeting!"} <Clock game={game} /></p><VoteList game={game} playerId={playerId} />{card}<ClueSheet game={game} size="sm" /></>;
  // The verdict.
  const result = hand.result, won = result && (result.winner === "impostor") === (playerId === hand.reveal?.impostorId);
  return (
    <div className={`oo-result${result ? (won ? " is-win" : " is-lose") : ""}`}>
      <p className="oo-result-head">{result ? (hand.practice ? headline(game) : won ? "You win!" : "You lose") : "No majority"}</p>
      <p>{verdictText(game)}</p>
      {hand.reveal && <WordReveal game={game} reveal={hand.reveal} />}
      {!result && card}
    </div>
  );
}
export function OddPlayer({ game, playerId }) {
  const player = game.players.find((p) => p.id === playerId), hand = game.hand, me = useMyWord(game, playerId);
  const myTurn = hand?.phase === "clue" && hand.turnId === playerId;
  useEffect(() => { if (myTurn) { try { navigator.vibrate?.(120); } catch {} } }, [myTurn, hand?.clues.length]);
  if (!player) return <main className="player oo oo-phone"><p className="oo-status">You’re no longer in this game.</p></main>;
  return (
    <main className="player oo oo-phone">
      <header className="oo-phone-bar">
        <Logo small />
        <span className="oo-phone-name">{player.name}<b>{player.score}</b></span>
      </header>
      {game.status === "lobby" || !hand ? <p className="oo-status">You’re in! {game.handsPlayed ? "The next game starts when the host deals new words." : "The game starts when everyone’s here."}</p> : (
        <>
          <MyTurn game={game} playerId={playerId} me={me} />
          <Coach game={game} coach={ODD_COACH} place="phone" playerId={playerId} />
        </>
      )}
    </main>
  );
}

// ---------- Host controller ----------
// Both words and the impostor, behind a tap in case the host is sitting with the players.
function useSecret(game) {
  const [secret, setSecret] = useState(null);
  useEffect(() => {
    if (game.hostless) return;
    let on = true;
    const ask = () => socket.timeout(5000).emit("oddone:secret", { code: game.code }, (err, r) => { if (on && !err && r?.ok) setSecret(r); });
    ask(); socket.on("connect", ask);
    return () => { on = false; socket.off("connect", ask); };
  }, [game.code, game.privateRev, game.status]);
  return secret?.dealt && secret.n === game.hand?.n ? secret : null;
}
function SecretPanel({ game }) {
  const secret = useSecret(game);
  if (!secret) return null;
  return (
    <details className="oo-secret">
      <summary>Show the words</summary>
      <div className="oo-reveal is-small">
        <div className="oo-word is-crowd"><small>Civilians</small><b>{secret.civilian}</b></div>
        <div className="oo-word is-odd"><small>{nameOf(game, secret.impostorId)}, the impostor</small><b>{secret.odd}</b></div>
      </div>
      {secret.category && <p className="oo-hint">From {secret.category}.</p>}
    </details>
  );
}
export function OddController({ game, onAction }) {
  const hand = game.hand, step = game.tutorial?.step;
  const header = <header className="oo-phone-bar"><Logo small /><b className="oo-ctrl-code" aria-label={`Game code ${game.code}`}>{game.code}</b></header>;
  if (game.status === "lobby" || !hand)
    return (
      <main className="controller oo oo-phone">
        {header}
        <h1>Lobby</h1>
        <p className="oo-hint">Start the game from the main screen once at least {game.minPlayers} players have joined. {plural(game.config.rounds, "round")} of clues, {game.config.clueSeconds} seconds each.</p>
        <section className="controller-players"><h2>Players</h2><PlayerTools game={game} onAction={onAction} /></section>
      </main>
    );
  const nextLabel = hand.phase === "word" ? "Start the clues" : hand.phase === "clue" ? `Pass ${nameOf(game, hand.turnId)}’s turn` : hand.phase === "meeting" ? "Close the vote" : hand.result ? "See the reveal" : "Back to the clues";
  const status = hand.phase === "word" ? `${hand.ready.length} of ${live(game).length} have seen their word`
    : hand.phase === "clue" ? `Round ${hand.round} of ${hand.rounds}: ${nameOf(game, hand.turnId)} is up. ${hand.calls.length ? `${hand.calls.length} of ${game.votesNeeded} want a meeting.` : ""}`
    : hand.phase === "meeting" ? `${hand.meeting.voted.length} of ${live(game).length} have voted`
    : verdictText(game);
  return (
    <main className="controller oo oo-phone">
      {header}
      <Coach game={game} coach={ODD_COACH} place="controller" />
      <SecretPanel game={game} />
      <p className="oo-ctrl-status" role="status">{status} <Clock game={game} /></p>
      {!(step === "verdict" || step === "done") && <button className="wide on" onClick={() => onAction("next", { at: nextAt(game) })}>{nextLabel}</button>}
      {hand.phase === "clue" && <button className="oo-btn oo-wide" onClick={() => onAction("meeting")}>Call a meeting now</button>}
      {hand.phase === "verdict" && <Tally game={game} />}
      <ClueSheet game={game} size="sm" />
      {!game.tutorial && <div className="sv-round-controls oo-round-controls"><button className="chip-btn danger" onClick={() => onAction("endGame")}>End this game</button></div>}
      <section className="controller-players"><h2>Players</h2><PlayerTools game={game} onAction={onAction} /></section>
    </main>
  );
}

// ---------- End of a game ----------
function History({ game }) {
  const history = game.history || [];
  if (history.length < 2) return null;
  return (
    <section className="oo-history" aria-label="Games so far">
      <h2>Games so far</h2>
      <ol>
        {history.map((h) => (
          <li key={h.n}>
            <span className="oo-r-num">{h.n}</span>
            <span><b>{h.civilian}</b> vs <b className="is-odd">{h.odd}</b></span>
            <small>{h.winner === "civilians" ? `${nameOf(game, h.impostorId)} caught` : h.winner === "impostor" ? `${nameOf(game, h.impostorId)} got away` : "No result"}</small>
          </li>
        ))}
      </ol>
    </section>
  );
}
export function OddEnd({ game, host, display, onAction, playerId }) {
  const hand = game.hand, result = hand?.result, reveal = hand?.reveal, standings = ranked(game);
  const mine = playerId && result?.winner ? ((result.winner === "impostor") === (playerId === reveal?.impostorId) ? "You win!" : "You lose") : null;
  useEffect(() => {
    const finished = game.events?.findLast((e) => e.type === "complete");
    if (display && finished && game.serverNow - finished.at < 15000) return playWinnersTune();
  }, [display]);
  const how = !result ? "" : result.reason === "caught" ? `The room voted ${nameOf(game, reveal.impostorId)} out, and they were the impostor.`
    : result.reason === "wrong" ? `The room voted out ${nameOf(game, result.ejectedId)}, who had the same word as everyone else.`
    : result.reason === "escaped" ? "The clues ran out without a majority, so the impostor got away."
    : result.reason === "left" ? "The impostor left the game, so nobody scores this time."
    : "The game was ended early. Nobody scores this time.";
  return (
    <main className={`end oo oo-end${display ? " oo-tv" : " oo-phone"}`}>
      {display && <SoundToggle />}
      <Logo small={!display} />
      <h1 className={`oo-winner${result?.winner === "civilians" ? " is-win" : result?.winner === "impostor" ? " is-lose" : ""}`}>{mine || headline(game)}</h1>
      <p className="oo-how">{how}</p>
      <WordReveal game={game} reveal={reveal} />
      <div className="oo-end-grid">
        <section className="oo-end-sheet" aria-label="The clues"><h2>The clues</h2><ClueSheet game={game} size={display ? "md" : "sm"} reveal={reveal} /></section>
        <section aria-label="Points">
          <h2>Points{game.handsPlayed > 1 ? ` after ${plural(game.handsPlayed, "game")}` : ""}</h2>
          <ol className="oo-standings">
            {standings.map((p) => {
              const gained = hand?.points?.[p.id];
              return (
                <li key={p.id} className={`${gained ? "is-winner" : ""}${p.id === reveal?.impostorId ? " is-odd" : ""}${p.id === playerId ? " is-me" : ""}`}>
                  <b>{p.name}</b>
                  {p.id === reveal?.impostorId && <small>impostor</small>}
                  {gained ? <span className="oo-gain">+{gained}</span> : null}
                  <span className="oo-standing-score">{p.score}</span>
                </li>
              );
            })}
          </ol>
          <History game={game} />
        </section>
      </div>
      {host ? (
        <div className="oo-end-buttons">
          <button className="primary" onClick={() => onAction("replay")}>Play again with new words</button>
          <a href="./" onClick={() => sessionStorage.removeItem("displayCode")}>Back to Game Night</a>
        </div>
      ) : (
        <div className="oo-end-buttons"><p>Stay here for the next game: the host deals new words.</p><button className="oo-btn" onClick={() => { clearPlayerSession(); location.assign("./"); }}>Leave and join another game</button></div>
      )}
    </main>
  );
}
