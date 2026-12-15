// Anime Clue Drop screens: host setup, the shared TV display, players' phones, the host controller and the final scores.
// The rules live in server/anime.js. The look is its own (anime.css): a night-ink stage, clues on cream manga panels
// with a heavy black border and a halftone corner, and one hot red for the buzzer and the points falling.
import React, { useEffect, useId, useRef, useState } from "react";
import { socket, clockText, SERVER } from "../shared";
import { QRCode, useJoinBase, joinLink, displayAddress } from "../JoinQR";
import { BackToHub } from "../Hub";
import { useSound, useEventSounds, playWinnersTune, playDing, playBuzz, playTick } from "../survey/sounds";
import { playPegs, pegTimes, SPIN_EASE, playBuzzIn, useClockTicks } from "../wheel/sounds";
import { Coach } from "../Tutorial";
import HostControls from "../HostControls";
import { ANIME_TIMES, ANIME_PRACTICE_TIMES, FORMATS, FOOD_BLOG, POINTS, ROUND_COUNTS, MAX_ANSWER_LENGTH, cleanShow, foodKey, formatsFor, oneAtATime, pointsAt } from "../../server/anime.js";
import "./anime.css";

// ---------- The pack and dealing ----------
const PLAYED_KEY = "gameNight.anime.played.v1";
const SETTINGS_KEY = "gameNight.anime.settings.v1";
const readPlayed = () => { try { return new Set(JSON.parse(localStorage.getItem(PLAYED_KEY)) || []); } catch { return new Set(); } };
const rememberPlayed = (ids) => { try { localStorage.setItem(PLAYED_KEY, JSON.stringify([...new Set([...readPlayed(), ...ids])].slice(-600))); } catch {} };
const readSettings = () => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } };
const saveSettings = (value) => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(value)); } catch {} };
const shuffle = (list) => list.map((item) => [Math.random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);

let packRequest = null;
function loadPack() {
  packRequest ||= fetch(`${import.meta.env.BASE_URL}data/anime-pack.json`)
    .then((response) => { if (!response.ok) throw new Error("Couldn’t load the anime pack. Check your connection and try again."); return response.json(); })
    .catch((error) => { packRequest = null; throw error; });
  return packRequest;
}
// The anime the server has Food pictures for (names only; a game gets the pictures from the server when it's made).
// None when the server has no Tumblr key or can't be reached.
const loadFoodNames = () => fetch(`${SERVER}/anime/food`).then((r) => (r.ok ? r.json() : { names: [] })).then((body) => new Set(body.names || []), () => new Set());
// How often a pick prefers a show with Food pictures when its category has one, so Food comes up now and then.
const FOOD_SHARE = 0.35;
// Easy: the 150 best-known shows. Medium: the top 500. Hard: everything past the top 150.
export const DIFFICULTIES = {
  easy: { name: "Easy", test: (s) => s.rank <= 150, note: "The 150 best-known shows." },
  medium: { name: "Medium", test: (s) => s.rank <= 500, note: "The 500 best-known shows." },
  hard: { name: "Hard", test: (s) => s.rank > 150, note: "Everything past the 150 best-known, about 1,100 shows." },
};
const GENRES = ["Action", "Adventure", "Comedy", "Drama", "Fantasy", "Romance", "Sci-Fi", "Slice of Life", "Sports", "Mystery", "Supernatural", "Psychological", "Mecha", "Music", "Horror", "Thriller"];
const TAGS = { Shounen: "Shonen", Shoujo: "Shojo", Seinen: "Seinen", Isekai: "Isekai", "Super Power": "Superpowers", "Martial Arts": "Martial Arts", School: "School", Military: "Military", Magic: "Magic", Idol: "Idols", Space: "Space", Detective: "Detectives", Cooking: "Cooking", Samurai: "Samurai", Robots: "Robots", "Post-Apocalyptic": "After the End", Survival: "Survival", Demons: "Demons", Ninja: "Ninja", Swordplay: "Swordplay", "Video Games": "Video Games", "Time Manipulation": "Time Travel", Vampire: "Vampires" };
// Every category: a name and a test. Studios with enough shows in the pool get one each.
function categoriesFor(pool) {
  const list = [
    ...GENRES.map((g) => ({ name: g, test: (s) => s.genres.includes(g) })),
    ...Object.entries(TAGS).map(([tag, name]) => ({ name, test: (s) => s.tags.includes(tag) })),
    { name: "Before 2000", test: (s) => s.year && s.year < 2000 },
    { name: "2000s", test: (s) => s.year >= 2000 && s.year < 2010 },
    { name: "2010s", test: (s) => s.year >= 2010 && s.year < 2020 },
    { name: "2020s", test: (s) => s.year >= 2020 },
    { name: "Movies", test: (s) => s.format === "MOVIE" },
  ];
  const studios = {};
  for (const s of pool) if (s.studio) studios[s.studio] = (studios[s.studio] || 0) + 1;
  for (const [studio, n] of Object.entries(studios)) if (n >= 6) list.push({ name: studio, test: (s) => s.studio === studio });
  return list.map((c) => ({ ...c, size: pool.filter(c.test).length })).filter((c) => c.size >= 3);
}
// What goes to the server for one show: only what the clues and the answer need. Without song clips, no audio links.
const forGame = (s, clips = true) => ({ id: String(s.id), title: s.title, names: s.names, year: s.year, studio: s.studio, characters: s.characters.map(({ name, names, image }) => ({ name, names, image })), description: s.description?.text || "", songs: s.songs || {}, audio: clips ? s.audio || {} : {} });
// Three categories a round, none from the round before, each with a show this screen hasn't played if it can (and
// now and then one with Food pictures).
export function dealRounds(pool, count, played = new Set(), clips = true, foodNames = new Set(), random = Math.random) {
  const usable = pool.filter((s) => formatsFor(cleanShow(forGame(s, clips))).length);
  const hasFood = new Map(usable.map((s) => [s.id, [s.title, ...(s.names || [])].some((n) => foodNames.has(foodKey(n)))]));
  const categories = categoriesFor(usable), used = new Set(), rounds = [];
  let last = [];
  for (let r = 0; r < count; r++) {
    const choices = [];
    for (const category of shuffle(categories)) {
      if (choices.length === 3) break;
      if (last.includes(category.name)) continue;
      const preferFood = foodNames.size > 0 && random() < FOOD_SHARE;
      const candidates = shuffle(usable.filter((s) => category.test(s) && !used.has(s.id))).sort((a, b) => played.has(String(a.id)) - played.has(String(b.id)) || (preferFood ? hasFood.get(b.id) - hasFood.get(a.id) : 0));
      if (!candidates.length) continue;
      used.add(candidates[0].id);
      choices.push({ category: category.name, show: forGame(candidates[0], clips) });
    }
    if (choices.length) rounds.push({ choices });
    last = choices.map((c) => c.category);
  }
  return rounds;
}
const poolFor = (pack, difficulty, ecchi) => pack.shows.filter((s) => DIFFICULTIES[difficulty].test(s) && (ecchi || !s.ecchi));
// The practice round: easy shows that have a wall of faces.
const dealPractice = (pack) => dealRounds(pack.shows.filter((s) => s.rank <= 150 && !s.ecchi && s.characters.length >= 4), 1)[0];
function dealGame({ pack, difficulty, ecchi, rounds, clips = true, foodNames = new Set() }) {
  const dealt = dealRounds(poolFor(pack, difficulty, ecchi), rounds, readPlayed(), clips, foodNames);
  rememberPlayed(dealt.flatMap((r) => r.choices.map((c) => c.show.id)));
  return dealt;
}

// ---------- Small helpers ----------
const nameOf = (game, id) => game.players.find((player) => player.id === id)?.name || "A player";
const ranked = (game) => [...game.players].sort((a, b) => b.score - a.score);
const clearPlayerSession = () => ["playerId", "rejoinKey", "gameCode", "playerName"].forEach((key) => sessionStorage.removeItem(key));
const roundLabel = (game) => (game.tutorial ? "Practice" : `Round ${game.index + 1} of ${game.roundCount}`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const formatName = (id) => FORMATS[id]?.name || id;
const nextAt = (game) => `${game.tutorial ? "practice" : game.index}:${game.round?.phase}${game.practice?.done ? ":done" : ""}`;
const reducedMotion = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const stillIn = (game) => game.players.filter((p) => p.connected && !["right", "wrong"].includes(game.round?.players?.[p.id]?.state));

// The server's clock, as best this screen can tell: the offset is taken from each update.
function useServerTime(game) {
  const offset = useRef(0);
  useEffect(() => { offset.current = game.serverNow - Date.now(); }, [game.serverNow]);
  return () => Date.now() + offset.current;
}
// Redraws every `ms` while `on`.
function useTick(on, ms = 100) {
  const [, setTick] = useState(0);
  useEffect(() => { if (!on) return; const id = setInterval(() => setTick((t) => t + 1), ms); return () => clearInterval(id); }, [on, ms]);
}
// How long each phase's clock ran from the start, for the clock's ring.
function phaseMs(game) {
  const round = game.round, times = game.tutorial ? { ...ANIME_TIMES, ...ANIME_PRACTICE_TIMES } : ANIME_TIMES;
  if (!round) return 0;
  if (game.practice?.done) return ANIME_PRACTICE_TIMES.endMs;
  return { pick: times.pickMs, spin: times.spinMs, countdown: times.countdownMs, clue: times.fallMs + times.tailMs, answer: times.answerMs }[round.phase] || 0;
}

// ---------- The practice round's coach (see docs/tutorial.md) ----------
const ANIME_COACH = {
  pick: {
    tv: ({ game, name }) => `${name(game.round.picker)} picks one of three categories on their phone. Each one hides an anime.`,
    phone: ({ game, me }) => (game.round.picker === me ? "You pick! Choose a category: the anime behind it stays secret, even from you." : "Someone else is picking a category. Watch the TV."),
  },
  spin: {
    tv: "The wheel picks how the clue is given. In this practice it’s Faces: a wall of characters from the show.",
    phone: "Get your thumb on the buzzer. It opens the moment the clue starts.",
  },
  clue: {
    tv: "A new face comes up every few seconds, the least known first. Buzz in on your phone and type the anime or any character’s name. The sooner you buzz, the more you score, but a wrong answer costs 100.",
    controller: "Players buzz and type on their phones. The round ends by itself once everyone’s done; Stop the round ends it now.",
    phone: ({ game, me }) => {
      const mine = game.round.players?.[me];
      if (!mine) return "Know it? Buzz, then type the anime or a character’s name. The sooner you buzz, the more you score.";
      if (mine.state === "typing") return "Your clock stopped when you buzzed, so take a breath and type.";
      return mine.state === "right" ? "Got it! The points went by how fast you buzzed." : "Not that one. A wrong answer locks you out of the round.";
    },
  },
  answer: {
    tv: "The answer, and who got it how fast. The picker gets a bonus when somebody else gets it, so pick something people know!",
    phone: "Here’s the answer. In a real round, points fall from 1000 to 100 as the clue goes on.",
    skip: "Start the game",
  },
  done: { tv: "That’s the practice! Scores start at 0, and round one starts in a few seconds.", phone: "That’s the practice! Round one starts in a few seconds.", skip: "Start the game" },
};

// ---------- Pieces ----------
export function AnimeMark({ className = "" }) {
  // A speech-bubble burst with a falling drop: the clue dropping in.
  return (
    <svg className={`ac-mark ${className}`} viewBox="0 0 40 40" aria-hidden="true">
      <path d="M20 2l4 7 8-3-1 8 8 3-6 6 5 7-8 1 0 8-7-4-5 6-3-7-8 1 2-8-7-4 7-4-3-8 8 1 2-8z" fill="#fff6e6" stroke="#0e0c1c" strokeWidth="2" strokeLinejoin="round" />
      <path d="M20 12c3 4 5 7 5 10a5 5 0 0 1-10 0c0-3 2-6 5-10z" fill="#ff3b4a" stroke="#0e0c1c" strokeWidth="1.6" />
    </svg>
  );
}
function Logo({ small = false }) {
  return <div className={`ac-logo${small ? " is-small" : ""}`}><AnimeMark /><span>Anime<br />Clue Drop</span></div>;
}
// While somebody answers an Intros or Outros clue, the round's clock stands still at what it had left.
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
  const ms = deadline ? remaining : frozen, secs = Math.ceil(ms / 1000), left = total ? Math.min(1, ms / total) : 1;
  return <div className={`ac-clock${secs <= 5 ? " is-low" : ""}${deadline ? "" : " is-paused"}`} role="timer" aria-label={deadline ? `${secs} seconds left` : `Stopped at ${secs} seconds`} style={{ "--left": left }}><b>{clockText(secs)}</b></div>;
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
    <div className="ac-join-corner">
      <QRCode value={joinLink(base, code)} label={`QR code to join game ${code}`} />
      <span><small>Join at {displayAddress(base)}</small><b aria-label={`code ${code.split("").join(" ")}`}>{code}</b></span>
    </div>
  );
}
// Intros and Outros: the TV plays the round's song clip. It loads from the countdown (the server sends it on to the
// file on AnimeThemes), starts from the top with the clue and plays on, pausing only while somebody answers (the
// server stops the clue's clock with it) and carrying on from there; the answer lets it play on. The sound switch
// mutes it like every other sound.
function useClip(game) {
  const round = game.round, seq = game.status === "playing" ? round?.clipSeq ?? null : null, [muted] = useSound();
  const audio = useRef(null), [playing, setPlaying] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (seq == null) return;
    const a = new Audio(`${SERVER}/anime/clip/${game.code}/${seq}`);
    a.preload = "auto"; a.volume = 0.85; a.muted = muted; audio.current = a;
    const on = () => setPlaying(true), off = () => setPlaying(false), fail = () => setFailed(true);
    a.addEventListener("playing", on); a.addEventListener("pause", off); a.addEventListener("ended", off); a.addEventListener("error", fail);
    return () => { a.removeEventListener("error", fail); setFailed(false); a.pause(); a.removeAttribute("src"); a.load(); audio.current = null; setPlaying(false); };
  }, [game.code, seq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (audio.current) audio.current.muted = muted; }, [muted, seq]);
  const phase = round?.phase, paused = phase === "clue" && round?.pausedAt != null;
  useEffect(() => {
    const a = audio.current;
    if (!a || (phase !== "clue" && phase !== "answer")) return;
    if (paused) a.pause();
    else if (a.paused) a.play().catch(() => {}); // blocked until someone taps the page: the sound button says "Click for sound"
  }, [seq, phase, paused]);
  return { playing, failed };
}
function useTvSounds(game) {
  useEventSounds(game, (e) => {
    if (e.type === "buzz") playBuzzIn();
    else if (e.type === "right") playDing(e.points >= 700 ? 40 : 20);
    else if (e.type === "wrong") playBuzz();
    else if (e.type === "clue") playTick(true);
  });
}
const Check = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Cross = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>;

// ---------- The wheel ----------
// One wedge per slot (the show's formats, repeated to six). The server has picked the landing; the TV turns the
// wheel to it. With reduced motion it's just shown landed.
const point = (angle, radius) => [radius * Math.sin((angle * Math.PI) / 180), -radius * Math.cos((angle * Math.PI) / 180)];
const SPIN_ANIM = 3200;
// A wedge's label, on two lines when it's too long for one ("Missing Letters").
const wedgeLines = (slot) => { const name = formatName(slot).toUpperCase(), cut = name.indexOf(" "); return name.length > 12 && cut > 0 ? [name.slice(0, cut), name.slice(cut + 1)] : [name]; };
function FormatWheel({ round, onTv }) {
  const slots = round.wheel || [], n = Math.max(1, slots.length), size = 360 / n, R = 100;
  const [view, setView] = useState({ angle: 0, ms: 0 }), seen = useRef(null);
  useEffect(() => {
    if (round.landing == null || seen.current === round.spinSeq) return;
    seen.current = round.spinSeq;
    const target = 360 * 5 - round.landing * size;
    if (reducedMotion()) { setView({ angle: target, ms: 0 }); return; }
    setView({ angle: 0, ms: 0 });
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setView({ angle: target, ms: SPIN_ANIM })));
    if (onTv) playPegs(pegTimes(target, size, SPIN_ANIM));
    return () => cancelAnimationFrame(id);
  }, [round.spinSeq, round.landing]);
  const gid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <div className="ac-wheel">
      <svg viewBox="-112 -124 224 236" aria-hidden="true">
        <defs><radialGradient id={`${gid}-hub`}><stop offset="0" stopColor="#fff6e6" /><stop offset="1" stopColor="#bdb3a0" /></radialGradient></defs>
        <circle r="108" className="ac-wheel-rim" />
        <g style={{ transform: `rotate(${view.angle}deg)`, transition: view.ms ? `transform ${view.ms}ms cubic-bezier(${SPIN_EASE.join(", ")})` : "none" }}>
          {slots.map((slot, i) => {
            const [x1, y1] = point(i * size - size / 2, R), [x2, y2] = point(i * size + size / 2, R);
            return <path key={i} d={`M0 0 L${x1} ${y1} A${R} ${R} 0 0 1 ${x2} ${y2} Z`} className={`ac-wedge is-${slot}`} />;
          })}
          {slots.map((slot, i) => (
            <g key={i} transform={`rotate(${i * size})`}><text transform={`translate(0 ${-R * 0.58}) rotate(90)`} className="ac-wedge-text" dominantBaseline="middle" textAnchor="middle">{wedgeLines(slot).map((line, j, all) => <tspan key={j} x="0" dy={j ? "1.1em" : `${-0.55 * (all.length - 1)}em`}>{line}</tspan>)}</text></g>
          ))}
          {slots.map((_, i) => { const [x, y] = point(i * size - size / 2, 96); return <circle key={i} cx={x} cy={y} r="1.8" className="ac-peg" />; })}
          <circle r="15" fill={`url(#${gid}-hub)`} stroke="#0e0c1c" strokeWidth="2" />
        </g>
        <path d="M0 -90 L-8 -118 Q0 -123 8 -118 Z" className="ac-pointer" />
      </svg>
    </div>
  );
}

// ---------- The clue ----------
function PointsMeter({ game }) {
  const round = game.round, now = useServerTime(game), paused = round.pausedAt != null;
  useTick(round.phase === "clue" && !paused, 100);
  const elapsed = round.clueAt ? Math.max(0, (paused ? round.pausedAt : now()) - round.clueAt) : 0, points = pointsAt(elapsed), left = Math.max(0, 1 - elapsed / ANIME_TIMES.fallMs);
  return (
    <div className="ac-meter" role="img" aria-label={`A right answer now scores ${points}`}>
      <span className="ac-meter-bar" style={{ "--left": left }} />
      <b>{points}</b><small>points now</small>
    </div>
  );
}
// A picture from another site: if it doesn't load, its frame says so instead of showing the browser's broken image.
function Picture({ src, alt }) {
  const [failed, setFailed] = useState(null);
  if (failed === src) return <em className="ac-no-picture">Didn’t load</em>;
  return <img src={src} alt={alt} referrerPolicy="no-referrer" loading="eager" onError={() => setFailed(src)} />;
}
function Faces({ clue, answer = null }) {
  const faces = answer ? answer.faces : clue.faces.map((image) => ({ image })), total = answer ? answer.faces.length : clue.total;
  return (
    <ol className={`ac-faces is-${total}`} aria-label="Faces">
      {Array.from({ length: total }, (_, i) => {
        const face = faces[i];
        return (
          <li key={i} className={face ? "is-in" : "is-waiting"}>
            {face ? <Picture src={face.image} alt={answer ? face.name : `Face ${i + 1}`} /> : <span aria-hidden="true">?</span>}
            {answer && <small>{face.name}</small>}
          </li>
        );
      })}
    </ol>
  );
}
// Roll Call: the characters' names, one more at a time, the star last. In the answer, every name.
function RollCall({ names, total }) {
  return (
    <ol className="ac-roll" aria-label="Roll call">
      {Array.from({ length: total }, (_, i) => <li key={i} className={names[i] ? "is-in" : "is-waiting"}>{names[i] || <span aria-hidden="true">?</span>}</li>)}
    </ol>
  );
}
// Missing Letters: the title as tiles, a blank for each letter still hidden. Words stay whole when the line wraps.
function Letters({ board }) {
  const left = board.flat().filter((ch) => ch == null).length;
  return (
    <div className="ac-letters" role="img" aria-label={`The title, with ${left} letters still hidden`}>
      {board.map((word, w) => (
        <span key={w} className="ac-word">
          {word.map((ch, i) => <span key={i} className={`ac-tile${ch == null ? " is-blank" : /[\p{L}\p{N}]/u.test(ch) ? "" : " is-mark"}`}>{ch ?? ""}</span>)}
        </span>
      ))}
    </div>
  );
}
function Clip({ game, playing, failed }) {
  const round = game.round, clue = round.clue || {};
  const answering = round.pausedAt != null && Object.keys(round.players || {}).find((id) => round.players[id].state === "typing");
  return (
    <div className={`ac-clip${playing ? " is-playing" : ""}`}>
      <p className="ac-clip-kind">{round.format === "intro" ? "Opening" : "Ending"}</p>
      <div className="ac-eq" aria-hidden="true">{[55, 80, 40, 95, 65, 85, 45, 70, 50].map((h, i) => <span key={i} style={{ "--i": i, "--h": `${h}%` }} />)}</div>
      <p className={`ac-clip-state${answering ? " is-paused" : ""}`} role="status">{answering ? <>Paused: <b>{nameOf(game, answering)}</b> is answering</> : Object.keys(round.players || {}).length ? "Playing on" : "Playing from the top"}</p>
      {failed && <p className="ac-clip-failed" role="status">This song didn’t load. Press Skip on your phones to move on.</p>}
      {clue.extra && <p className="ac-extra">{[clue.extra.year, clue.extra.studio].filter(Boolean).join(" · ")}</p>}
    </div>
  );
}
// Food: the pictures so far (empty frames for the ones still to come), then the dish's name. The blog is credited the
// whole time; its posts are linked with the answer.
function Food({ clue, answer = null }) {
  const pictures = answer ? answer.food : clue.pictures.map((image) => ({ image })), total = answer ? answer.food.length : clue.total;
  return (
    <div className="ac-food">
      <ol className={`ac-food-pics is-${total}`} aria-label="Food pictures">
        {Array.from({ length: total }, (_, i) => {
          const pic = pictures[i];
          return (
            <li key={i} className={pic ? "is-in" : "is-waiting"}>
              {pic ? <Picture src={pic.image} alt={answer && pic.dish ? pic.dish : `Food picture ${i + 1}`} /> : <span aria-hidden="true">?</span>}
              {answer && pic.dish && <small>{pic.dish}</small>}
            </li>
          );
        })}
      </ol>
      {!answer && clue.dish && <p className="ac-dish"><small>The dish</small><b>{clue.dish}</b></p>}
      {!answer && clue.extra && <p className="ac-extra">{[clue.extra.year, clue.extra.studio].filter(Boolean).join(" · ")}</p>}
      {answer
        ? <p className="ac-food-credit">Pictures via <a href={FOOD_BLOG.url} target="_blank" rel="noreferrer">{FOOD_BLOG.name}</a> on Tumblr{answer.food.map((pic, i) => <React.Fragment key={i}>{i === 0 ? ": " : ", "}<a href={pic.link} target="_blank" rel="noreferrer">post {i + 1}</a></React.Fragment>)}</p>
        : <p className="ac-food-credit">Pictures via <b>{FOOD_BLOG.name}</b> on Tumblr</p>}
    </div>
  );
}
function ClueStage({ game, clip }) {
  const round = game.round, clue = round.clue || {};
  return (
    <div className={`ac-panel ac-clue is-${round.format}`}>
      <p className="ac-panel-tag"><span>{round.category}</span><span>{formatName(round.format)}</span></p>
      {round.format === "faces" && <Faces clue={clue} />}
      {round.format === "description" && <p className="ac-description">{clue.description}</p>}
      {round.format === "rollcall" && <RollCall {...clue} />}
      {round.format === "letters" && clue.board && <Letters board={clue.board} />}
      {(round.format === "intro" || round.format === "outro") && <Clip game={game} {...clip} />}
      {round.format === "food" && clue.pictures && <Food clue={clue} />}
    </div>
  );
}
function Statuses({ game, compact = false }) {
  const round = game.round, players = game.players.filter((p) => p.connected || round.players[p.id]);
  const skips = round.skips || [], left = stillIn(game);
  return (
    <div className="ac-statuses">
      <ul aria-label="Players this round">
        {players.map((p) => {
          const mine = round.players[p.id], state = mine?.state || (skips.includes(p.id) ? "skip" : "in");
          return (
            <li key={p.id} className={`is-${state}`}>
              <b>{p.name}</b>
              {state === "typing" && <small>Typing…</small>}
              {state === "right" && <small><Check />{signed(mine.points)}{!compact && ` · ${seconds(mine.ms)}`}</small>}
              {state === "wrong" && <small><Cross />{signed(mine.points)}</small>}
              {state === "cut" && <small>Too late</small>}
              {state === "skip" && <small>Skip</small>}
            </li>
          );
        })}
      </ul>
      {round.phase === "clue" && skips.length > 0 && <p className="ac-skip-tally" role="status">{skips.length} of {left.filter((p) => round.players[p.id]?.state !== "typing").length} want to skip</p>}
    </div>
  );
}
function AnswerStage({ game, onAction }) {
  const round = game.round, answer = round.answer, results = Object.entries(round.players).sort((a, b) => (b[1].points ?? -999) - (a[1].points ?? -999));
  return (
    <div className="ac-answer">
      <div className="ac-panel ac-reveal">
        <p className="ac-panel-tag"><span>{round.category}</span><span>{formatName(round.format)}</span></p>
        <h2 className="ac-title">{answer.title}</h2>
        <p className="ac-meta">{[answer.year, answer.studio].filter(Boolean).join(" · ")}</p>
        {answer.star && <figure className="ac-star"><Picture src={answer.star.image} alt="" /><figcaption>{answer.star.name}</figcaption></figure>}
        {round.format === "faces" && <Faces answer={answer} />}
        {round.format === "rollcall" && answer.roll && <RollCall names={answer.roll} total={answer.roll.length} />}
        {round.format === "description" && <p className="ac-description is-small">{answer.description}</p>}
        {round.format === "food" && answer.food?.length > 0 && <Food answer={answer} />}
        {answer.clip && <p className="ac-now-playing"><small>{answer.clip.kind === "op" ? "Opening" : "Ending"}</small><b>“{answer.clip.song || answer.songs?.[answer.clip.kind]?.title}”</b></p>}
      </div>
      <div className="ac-results">
        <h3>{results.some(([, p]) => p.state === "right") ? "Who got it" : answer.skipped ? "Skipped" : "Nobody got it"}</h3>
        <ol>
          {results.map(([id, p]) => (
            <li key={id} className={`is-${p.state}`}>
              <b>{nameOf(game, id)}</b>
              <span>{p.guess ? `“${p.guess}”` : p.state === "wrong" ? "Ran out of time" : ""}</span>
              <em>{game.tutorial ? (p.state === "right" ? seconds(p.ms) : "") : p.state === "right" ? `${signed(p.points)} · ${seconds(p.ms)}` : p.points ? signed(p.points) : ""}</em>
            </li>
          ))}
        </ol>
        {answer.pickerBonus && <p className="ac-bonus">{nameOf(game, round.picker)} picked it: +{answer.pickerBonus} picker’s bonus</p>}
        {!game.hostless && !game.tutorial && <button className="primary ac-next" onClick={() => onAction("next", { at: nextAt(game) })}>{game.index >= game.roundCount - 1 ? "See final scores" : "Next round"}</button>}
      </div>
    </div>
  );
}
function Countdown({ game }) {
  const now = useServerTime(game);
  useTick(true, 100);
  const left = Math.max(1, Math.ceil((game.round.deadline - now()) / 1000));
  return <p className="ac-countdown" aria-live="assertive" key={left}>{left}</p>;
}

// ---------- The TV ----------
function Scoreboard({ game }) {
  return (
    <section className="ac-scores" aria-label="Scores">
      <h2>Scores</h2>
      <ol>{ranked(game).map((p) => <li key={p.id} className={p.connected ? "" : "is-away"}><span>{p.name}{!p.connected && <small> · away</small>}</span><b>{p.score}</b></li>)}</ol>
    </section>
  );
}
function PickStage({ game }) {
  const round = game.round;
  return (
    <div className="ac-pick">
      <p className="ac-callout"><b>{nameOf(game, round.picker)}</b> is picking a category</p>
      <ul className="ac-choices">{(round.choices || []).map((c) => <li key={c}>{c}</li>)}</ul>
    </div>
  );
}
function Lobby({ game, onAction }) {
  const ready = game.players.some((p) => p.connected), base = useJoinBase();
  return (
    <div className="ac-lobby">
      <div className="ac-lobby-join">
        <div className="ac-code-card">
          <span>Room code</span>
          <b aria-label={`Room code ${game.code.split("").join(" ")}`}>{game.code}</b>
          <small>Scan the code, or open <b>{displayAddress(base)}</b> and key it in.</small>
        </div>
        <figure className="ac-qr-card"><QRCode value={joinLink(base, game.code)} label={`QR code to join game ${game.code}`} /><figcaption>Scan to join</figcaption></figure>
      </div>
      <ul className="ac-bubbles" aria-label="Players">
        {game.players.map((p) => <li key={p.id} className={p.connected ? "" : "is-away"}>{p.name}</li>)}
        {game.players.length < 10 && <li className="is-open">Your name here</li>}
      </ul>
      <p className="ac-lobby-note">{plural(game.roundCount, "round")} · {game.difficulty[0].toUpperCase() + game.difficulty.slice(1)}. Buzz in with the anime or any character’s name: the sooner, the more you score.</p>
      <button className="primary ac-start" disabled={!ready} onClick={() => onAction("start")}>Start game</button>
    </div>
  );
}
function PlayerTools({ game, onAction }) {
  const [amount, setAmount] = useState("100");
  const step = Math.max(1, Math.trunc(Number(amount) || 0));
  return (
    <div className="sv-team-tools fib-player-tools ac-player-tools">
      <label className="inline-field">Adjust scores by <input aria-label="Score adjustment amount" type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <ul>
        {game.players.map((p) => (
          <li key={p.id}>
            <input aria-label={`${p.name}’s name`} defaultValue={p.name} key={p.name} maxLength="20" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.name && onAction("renamePlayer", { playerId: p.id, name: e.target.value })} />
            <b className="ac-tool-score">{p.score}</b>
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
    <div className="sv-round-controls ac-round-controls">
      {game.round && game.round.phase !== "answer" && <button className="chip-btn" onClick={() => onAction("skip")}>Skip this round</button>}
      <button className="chip-btn danger" onClick={() => onAction("endGame")}>End game early</button>
    </div>
  );
}
const TV_TITLES = { pick: "Pick a category", spin: "Spin the format", countdown: "Get ready", clue: "Buzz in!", answer: "The answer" };
export function AnimeDisplay({ game, onAction }) {
  const round = game.round, playing = game.status !== "lobby" && round;
  useTvSounds(game);
  const clip = useClip(game);
  useClockTicks(round?.phase === "pick" ? round.deadline : null, game.serverNow);
  return (
    <main className={`display ac ac-tv is-${round?.phase || "lobby"}`}>
      <SoundToggle />
      <header className="ac-tv-bar">
        <Logo />
        <h1 className="ac-tv-title">{playing ? <><small>{roundLabel(game)}</small>{TV_TITLES[round.phase]}</> : "Join the game"}</h1>
        {playing && round.phase !== "countdown" && <Clock game={game} />}
        {playing && <JoinCorner code={game.code} />}
      </header>
      <Coach game={game} coach={ANIME_COACH} place="tv" />
      {!playing ? <Lobby game={game} onAction={onAction} /> : (
        <div className="ac-stage">
          <div className="ac-center">
            {round.phase === "pick" && <PickStage game={game} />}
            {round.phase === "spin" && <div className="ac-spin"><p className="ac-callout">Category: <b>{round.category}</b></p><FormatWheel round={round} onTv /></div>}
            {round.phase === "countdown" && <div className="ac-spin"><p className="ac-callout"><b>{round.category}</b> · {formatName(round.format)}</p><Countdown game={game} /></div>}
            {round.phase === "clue" && <><ClueStage game={game} clip={clip} /><PointsMeter game={game} /><Statuses game={game} /></>}
            {round.phase === "answer" && <AnswerStage game={game} onAction={onAction} />}
          </div>
          <Scoreboard game={game} />
        </div>
      )}
      {game.hostless && game.players.length > 0 && (
        <details className="host-tools sv-host-tools ac-host-tools">
          <summary>Host tools</summary>
          {game.status === "playing" && !game.tutorial && <RoundControls game={game} onAction={onAction} />}
          <PlayerTools game={game} onAction={onAction} />
        </details>
      )}
      {!game.hostless && <HostControls code={game.code} />}
    </main>
  );
}

// ---------- Setup ----------
export function AnimeSetup({ onCreate }) {
  const saved = readSettings();
  const [difficulty, setDifficulty] = useState(DIFFICULTIES[saved.difficulty] ? saved.difficulty : "medium"),
    [rounds, setRounds] = useState(ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : 10),
    [ecchi, setEcchi] = useState(!!saved.ecchi),
    [clips, setClips] = useState(saved.clips !== false),
    [food, setFood] = useState(saved.food !== false),
    [foodNames, setFoodNames] = useState(null),
    [hostless, setHostless] = useState(false),
    [practice, setPractice] = useState(true),
    [pack, setPack] = useState(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => { loadPack().then(setPack, (e) => setNotice(e.message)); loadFoodNames().then(setFoodNames); }, []);
  useEffect(() => saveSettings({ difficulty, rounds, ecchi, clips, food }), [difficulty, rounds, ecchi, clips, food]);
  const foodReady = foodNames?.size > 0, foodOn = food && foodReady;
  const pool = pack ? poolFor(pack, difficulty, ecchi) : [];
  const foodShows = foodReady ? pool.filter((s) => [s.title, ...(s.names || [])].some((n) => foodNames.has(foodKey(n)))).length : 0;
  const start = () => {
    if (!pack) return;
    setNotice(""); setBusy(true);
    const dealt = dealGame({ pack, difficulty, ecchi, rounds, clips, foodNames: foodOn ? foodNames : new Set() });
    onCreate({ game: "anime", rounds: dealt, practice: practice ? dealPractice(pack) : null, difficulty, hostless, tutorial: practice, clips, food: foodOn }, (e) => { setBusy(false); setNotice(e); });
  };
  return (
    <main className="setup ac-setup">
      <BackToHub />
      <Logo />
      <section className="ac-setup-card">
        <h1>Set up Anime Clue Drop</h1>
        <p className="ac-setup-intro">Each round a player picks a category, the wheel picks the format, and the clue gives away more and more. Buzz in on your phone with the anime or any of its characters: the sooner you buzz, the more you score. A wrong answer costs 100 and locks you out of the round.</p>
        <fieldset className="ac-fieldset">
          <legend>Difficulty</legend>
          <div className="ac-choice-row" role="radiogroup" aria-label="Difficulty">
            {Object.entries(DIFFICULTIES).map(([id, d]) => <button key={id} role="radio" aria-checked={difficulty === id} onClick={() => setDifficulty(id)}><span>{d.name}</span></button>)}
          </div>
          <p className="ac-hint">{DIFFICULTIES[difficulty].note}{pack ? ` ${pool.length.toLocaleString()} shows in play.` : ""}</p>
        </fieldset>
        <fieldset className="ac-fieldset">
          <legend>Rounds</legend>
          <div className="ac-choice-row" role="radiogroup" aria-label="Number of rounds">
            {ROUND_COUNTS.map((n) => <button key={n} role="radio" aria-checked={rounds === n} onClick={() => setRounds(n)}><span>{n}</span></button>)}
          </div>
          <p className="ac-hint">About {Math.round((rounds * 75) / 60)} minutes. Shows this screen hasn’t played come first.</p>
        </fieldset>
        <section className="game-options ac-options" aria-labelledby="ac-options-title">
          <h2 id="ac-options-title">Game options</h2>
          <label className="game-mode">
            <input type="checkbox" checked={hostless} onChange={(e) => setHostless(e.target.checked)} />
            <span><b>Play without a host</b><small>The game runs itself: each answer stays up a few seconds, then the next round starts. With a host, the host controller moves on from each answer.</small></span>
          </label>
          <label className="game-mode">
            <input type="checkbox" checked={practice} onChange={(e) => setPractice(e.target.checked)} />
            <span><b>Practice round first</b><small>One easy Faces round before round one, with tips on the TV and every phone. Nothing scores. {hostless ? "Players can vote to skip it." : "The host can skip it."}</small></span>
          </label>
          <label className="game-mode">
            <input type="checkbox" checked={ecchi} onChange={(e) => setEcchi(e.target.checked)} />
            <span><b>Include ecchi shows</b><small>Shows AniList lists as Ecchi (fan service) are left out unless this is on.</small></span>
          </label>
          <label className="game-mode">
            <input type="checkbox" checked={clips} onChange={(e) => setClips(e.target.checked)} />
            <span><b>Song clips</b><small>Adds Intros and Outros to the wheel: the TV plays a show’s opening or ending from the top, and it pauses while somebody answers. The songs stream from AnimeThemes, so the TV needs the internet and its sound on.</small></span>
          </label>
          <label className="game-mode">
            <input type="checkbox" checked={foodOn} disabled={!foodReady} onChange={(e) => setFood(e.target.checked)} />
            <span><b>Food pictures</b><small>{foodReady ? `Adds Food to the wheel for shows that ${FOOD_BLOG.name} on Tumblr has posted food from (${foodShows} of the shows in play): a screenshot of the food, one more each step, then the dish’s name.` : foodNames ? "Not available right now: the game server has no Food pictures (it needs a Tumblr API key)." : "Checking for Food pictures…"}</small></span>
          </label>
        </section>
        <p className="ac-formats">Formats on the wheel: <b>Faces</b> (a wall of characters, least known first), <b>Descriptions</b> (one vague line), <b>Roll Call</b> (the characters’ names, least known first; for this one, answer with the anime’s title), <b>Missing Letters</b> (the title, filling in letter by letter), and with the options above <b>Intros</b>, <b>Outros</b> and <b>Food</b>. Scenes are still to come.</p>
        <div className="ac-final-row">
          <p className="ac-summary">{rounds} rounds · {DIFFICULTIES[difficulty].name} · 1 to 10 players</p>
          <button className="primary" disabled={busy || !pack} onClick={start}>{busy ? "Creating…" : pack ? "Create lobby" : "Loading shows…"}</button>
        </div>
        {notice && <p className="notice" role="alert">{notice}</p>}
        <p className="ac-credit">Shows, characters and pictures from <a href="https://anilist.co" target="_blank" rel="noreferrer">AniList</a> (pictures load from AniList while you play); more title names from <a href="https://mangadex.org" target="_blank" rel="noreferrer">MangaDex</a>; song names from <a href="https://anisongdb.com" target="_blank" rel="noreferrer">AnisongDB</a>; song clips from <a href="https://animethemes.moe" target="_blank" rel="noreferrer">AnimeThemes</a>; food pictures from <a href={FOOD_BLOG.url} target="_blank" rel="noreferrer">{FOOD_BLOG.name}</a> on Tumblr.{pack ? ` Pack built ${pack.built}.` : ""}</p>
      </section>
    </main>
  );
}

// ---------- Player phone ----------
function useSend(game, playerId) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const send = (event, payload = {}, done) => {
    setBusy(true); setError("");
    socket.timeout(5000).emit(event, { code: game.code, playerId, ...payload }, (err, result) => {
      setBusy(false);
      if (err) setError("Couldn’t reach the game. Try again.");
      else if (!result?.ok) setError(result?.error || "That didn’t go through.");
      else done?.(result);
    });
  };
  return { send, error, busy };
}
function TypeAnswer({ game, playerId, mine }) {
  const [value, setValue] = useState(""), { send, error, busy } = useSend(game, playerId);
  // Roll Call shows the characters, so their names don't count: it takes the anime's title.
  const prompt = game.round.format === "rollcall" ? "The anime’s title" : "The anime or a character";
  const submit = (e) => { e.preventDefault(); if (value.trim() && !busy) send("anime:answer", { text: value.trim() }); };
  return (
    <form className="ac-answer-form" onSubmit={submit}>
      <div className="ac-form-top"><span>Buzzed at {seconds(mine.ms)} · worth {pointsAt(mine.ms)}</span><Clock game={game} deadline={mine.until} total={ANIME_TIMES.typeMs} /></div>
      <label className="sr-only" htmlFor="ac-answer">{prompt}</label>
      <input id="ac-answer" autoFocus autoComplete="off" autoCapitalize="words" enterKeyHint="send" maxLength={MAX_ANSWER_LENGTH} placeholder={prompt} value={value} onChange={(e) => setValue(e.target.value)} />
      {error && <p className="notice" role="alert">{error}</p>}
      <button className="primary" disabled={!value.trim() || busy}>{busy ? "Sending…" : "Answer"}</button>
    </form>
  );
}
function PhoneClue({ game, playerId }) {
  const round = game.round, mine = round.players?.[playerId], skipped = round.skips?.includes(playerId);
  const { send, error, busy } = useSend(game, playerId);
  if (mine?.state === "typing") return <TypeAnswer key={mine.until} game={game} playerId={playerId} mine={mine} />;
  if (mine?.state === "right") return <div className="ac-mine is-right"><Check /><p>Got it! <b>{game.tutorial ? `would be ${signed(mine.points)}` : signed(mine.points)}</b></p><small>Buzzed at {seconds(mine.ms)}. Waiting for the others…</small></div>;
  if (mine?.state === "wrong") return <div className="ac-mine is-wrong"><Cross /><p>Not this time <b>{game.tutorial ? `would be ${signed(mine.points)}` : signed(mine.points)}</b></p><small>You’re out of this round. The answer’s coming up.</small></div>;
  const left = stillIn(game).filter((p) => round.players[p.id]?.state !== "typing").length;
  // Intros and Outros take one buzz at a time: the buzzer waits while somebody else answers.
  const answering = oneAtATime(round.format) && Object.keys(round.players || {}).find((id) => round.players[id].state === "typing");
  return (
    <div className="ac-buzz-wrap">
      <button className="ac-buzz" disabled={busy || round.closed || !!answering} onClick={() => { try { navigator.vibrate?.(60); } catch {} send("anime:buzz"); }}>
        <span>Buzz</span><small>{round.closed ? "Time’s up" : answering ? `${nameOf(game, answering)} is answering…` : "I know it!"}</small>
      </button>
      {error && <p className="notice" role="alert">{error}</p>}
      <button type="button" className={`secondary ac-skip${skipped ? " is-on" : ""}`} aria-pressed={!!skipped} onClick={() => send("anime:skip")}>{skipped ? "Undo skip" : "Skip"}</button>
      <p className="ac-hint" role="status">{round.skips?.length ? `${round.skips.length} of ${left} want to skip.` : "The round ends early once everyone still in presses Skip."}</p>
    </div>
  );
}
function PhoneRound({ game, playerId }) {
  const round = game.round, { send, error, busy } = useSend(game, playerId);
  if (round.phase === "pick") {
    if (round.picker !== playerId) return <p className="ac-status"><b>{nameOf(game, round.picker)}</b> is picking a category…</p>;
    return (
      <div className="ac-picker">
        <div className="ac-form-top"><span>Your pick! The anime stays hidden, even from you.</span><Clock game={game} /></div>
        {round.choices.map((c, i) => <button key={c} className="ac-pick-btn" disabled={busy} onClick={() => send("anime:pick", { index: i })}>{c}</button>)}
        {error && <p className="notice" role="alert">{error}</p>}
      </div>
    );
  }
  if (round.phase === "spin" || round.phase === "countdown") return <p className="ac-status is-ready"><small>{round.category}{round.phase === "countdown" ? ` · ${formatName(round.format)}` : ""}</small>Get your thumb on the buzzer…</p>;
  if (round.phase === "clue") return <PhoneClue game={game} playerId={playerId} />;
  const mine = round.players?.[playerId], answer = round.answer;
  return (
    <div className={`ac-mine is-${mine?.state || "none"}`}>
      <p className="ac-mine-title"><small>It was</small>{answer.title}</p>
      <p>{mine?.state === "right" ? `You got it: ${signed(mine.points)}` : mine?.state === "wrong" ? `You said “${mine.guess || "…"}”: ${signed(mine.points)}` : "You didn’t buzz this time."}</p>
      {answer.pickerBonus && round.picker === playerId && <p className="ac-bonus">Picker’s bonus: +{answer.pickerBonus}</p>}
    </div>
  );
}
export function AnimePlayer({ game, playerId }) {
  const player = game.players.find((p) => p.id === playerId), round = game.round;
  const myPick = round?.phase === "pick" && round.picker === playerId;
  useEffect(() => { if (myPick) { try { navigator.vibrate?.(120); } catch {} } }, [myPick, game.index]);
  if (!player) return <main className="player ac ac-phone"><p className="ac-status">You’re no longer in this game.</p></main>;
  return (
    <main className="player ac ac-phone">
      <header className="ac-phone-bar"><Logo small /><span className="ac-phone-name">{player.name}<b>{player.score}</b></span></header>
      {game.status === "lobby" || !round ? <p className="ac-status">You’re in! The game starts when everyone’s here.</p> : (
        <>
          <p className="ac-phone-round">{roundLabel(game)}{round.category ? ` · ${round.category}` : ""}</p>
          <PhoneRound game={game} playerId={playerId} />
          <Coach game={game} coach={ANIME_COACH} place="phone" playerId={playerId} />
        </>
      )}
    </main>
  );
}

// ---------- Host controller ----------
export function AnimeController({ game, onAction }) {
  const round = game.round, step = game.tutorial?.step;
  const header = <header className="ac-phone-bar"><Logo small /><b className="ac-ctrl-code" aria-label={`Game code ${game.code}`}>{game.code}</b></header>;
  if (game.status === "lobby" || !round)
    return (
      <main className="controller ac ac-phone">
        {header}
        <h1>Lobby</h1>
        <p className="ac-hint">Start the game from the main screen once players have joined. {plural(game.roundCount, "round")}.</p>
        <section className="controller-players"><h2>Players</h2><PlayerTools game={game} onAction={onAction} /></section>
      </main>
    );
  const label = { pick: "Pick for them", spin: "Skip the spin", countdown: "Start the clue", clue: "Stop the round", answer: game.index >= game.roundCount - 1 ? "See final scores" : "Next round" }[round.phase];
  return (
    <main className="controller ac ac-phone">
      {header}
      <Coach game={game} coach={ANIME_COACH} place="controller" />
      <p className="ac-phone-round">{roundLabel(game)}{round.category ? ` · ${round.category}` : ""}{round.format && round.phase !== "pick" ? ` · ${formatName(round.format)}` : ""}<Clock game={game} /></p>
      {round.phase === "answer" && <p className="ac-ctrl-answer">It was <b>{round.answer.title}</b></p>}
      {round.phase === "pick" && <p className="ac-hint"><b>{nameOf(game, round.picker)}</b> is picking from: {round.choices.join(", ")}.</p>}
      {round.phase === "clue" && <Statuses game={game} compact />}
      {!(round.phase === "answer" && step === "answer") && <button className="wide on" onClick={() => onAction("next", { at: nextAt(game) })}>{label}</button>}
      {!game.tutorial && <RoundControls game={game} onAction={onAction} />}
      <section className="controller-players"><h2>Players</h2><PlayerTools game={game} onAction={onAction} /></section>
    </main>
  );
}

// ---------- End of game ----------
function Breakdown({ game, only }) {
  const history = game.history || [], players = only ? game.players.filter((p) => p.id === only) : ranked(game);
  if (!history.length) return null;
  return (
    <section className="ac-breakdown" aria-label="Round by round">
      <h2>Round by round</h2>
      <div className="ac-table-wrap">
        <table>
          <thead><tr><th scope="col">Round</th>{players.map((p) => <th key={p.id} scope="col">{p.name}</th>)}</tr></thead>
          <tbody>
            {history.map((round, i) => (
              <tr key={i}>
                <th scope="row"><b>{round.title}</b><small>{round.category} · {formatName(round.format)}{round.skipped && !Object.values(round.players).some((p) => p.state === "right") ? " · skipped" : ""}</small></th>
                {players.map((p) => { const mine = round.players[p.id]; return <td key={p.id} className={`is-${mine?.state || "none"}`}>{mine?.points != null ? signed(mine.points) : "–"}{round.picker === p.id && <small> picked</small>}</td>; })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export function AnimeEnd({ game, host, display, onAction, playerId }) {
  const standings = ranked(game), best = standings[0]?.score, winners = standings.filter((p) => p.score === best && standings.length);
  const title = !standings.length ? "Game over" : winners.length > 1 ? "It’s a tie!" : `${winners[0].name} wins!`;
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    const finished = game.events?.findLast((e) => e.type === "complete");
    if (display && finished && game.serverNow - finished.at < 15000) return playWinnersTune();
  }, [display]);
  const replay = () => {
    setBusy(true); setError("");
    Promise.all([loadPack(), game.food ? loadFoodNames() : new Set()]).then(([pack, foodNames]) => {
      const saved = readSettings();
      onAction("replay", { rounds: dealGame({ pack, difficulty: game.difficulty, ecchi: !!saved.ecchi, rounds: game.roundCount, clips: game.clips !== false, foodNames }), difficulty: game.difficulty, clips: game.clips !== false });
    }, (e) => setError(e.message)).finally(() => setBusy(false));
  };
  return (
    <main className={`end ac ac-end${display ? " ac-tv" : " ac-phone"}`}>
      {display && <SoundToggle />}
      <Logo small={!display} />
      <h1 className="ac-winner">{title}</h1>
      <ol className="ac-standings">
        {standings.map((p, i) => <li key={p.id} className={`${p.score === best ? "is-winner" : ""}${p.id === playerId ? " is-me" : ""}`}><span>{1 + standings.filter((q) => q.score > p.score).length}</span><b>{p.name}</b><em>{p.score}</em></li>)}
      </ol>
      <Breakdown game={game} only={display || host ? null : playerId} />
      {host ? (
        <div className="ac-end-buttons">
          <button className="primary" disabled={busy} onClick={replay}>Play again with new shows</button>
          {error && <p className="notice" role="alert">{error}</p>}
          <a href="./" onClick={() => sessionStorage.removeItem("displayCode")}>Back to Game Night</a>
        </div>
      ) : (
        <div className="ac-end-buttons"><p>Thanks for playing!</p><button className="primary" onClick={() => { clearPlayerSession(); location.assign("./"); }}>Join another game</button></div>
      )}
    </main>
  );
}
