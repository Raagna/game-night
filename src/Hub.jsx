// Game Night: the site's main page, built as the departure board. Each game is a row (its lamp, its name on
// flaps, how many play, and a Set up cell), in two columns where there's room; players with a code key it into the six cells under the board (most
// players skip this page entirely by scanning the QR code on the host's screen).
import React, { useState } from "react";
import Flap, { Brand } from "./Flap";

const GAMES = [
  {
    id: "jeopardy",
    name: "Jeoparty!",
    tag: "Up to 6 players",
    blurb: "Every season of the show built in, plus your own boards. Buzz in from your phone, wager on Daily Doubles, finish with Final Jeoparty or Fast Money.",
  },
  {
    id: "survey",
    name: "Survey Says!",
    tag: "Two teams · up to 12 players",
    blurb: "We asked 100 people… Face off for control, guess the top answers, and don’t get three strikes — or the other team steals the points.",
  },
  {
    id: "wheel",
    name: "Spin & Solve",
    tag: "2–6 players, or teams of up to 12",
    blurb: "Spin the wheel, call a letter and cash in for every time it shows up. Buy vowels, dodge Bankrupt, and solve the puzzle to bank the round.",
  },
  {
    id: "fib",
    name: "Fib or Fact",
    tag: "2–8 players",
    blurb: "Write a fake answer to a real Jeopardy clue, then spot the real one among everyone’s fakes. Score for finding the fact — and for every friend your fib fools.",
  },
  {
    id: "minds",
    name: "Great Minds",
    tag: "2–12 players, best with 3+",
    blurb: "Everyone answers the same prompt on their phone, and you score for every player who said what you said. End up alone and you take the Lone Wolf, and whoever holds it at the end can’t win.",
  },
  {
    id: "oddone",
    name: "Odd One Out",
    tag: "3–12 players, best with 4+",
    blurb: "Everyone gets the same secret word, except the impostor, whose word is close but not quite. Take turns giving one-word clues, call a meeting when someone sounds off, and vote them out before the clues run out.",
  },
  {
    id: "price",
    name: "Price Check",
    tag: "2–8 players",
    blurb: "Bid on real products at real store prices — closest without going over wins. Call prices higher or lower, fill a cart on a budget, then the leaders bid on a showcase.",
  },
  {
    id: "tongue",
    name: "Tip of the Tongue",
    tag: "Teams of two · up to 12 players",
    blurb: "One partner sees the word, the other guesses. Clue as many as you can in 45 seconds — and clear all seven for a bonus on every second left.",
  },
  {
    id: "budget",
    name: "Word Budget",
    tag: "Two teams · 4–16 players",
    blurb: "Five words, one budget. Bid down to the fewest clue words you need, then get your team to say all five while the other side counts every word. Blow it and they can steal.",
  },
  {
    id: "herring",
    name: "Red Herring",
    tag: "5–12 players",
    blurb: "A body at the manor, and one of the detectives did it. Everyone holds a secret alibi card; the killer has to lie, and the ledger on the TV counts every guest. Investigate, run the lab, and put a suspect on trial.",
  },
  {
    id: "pindrop",
    name: "Pin Drop",
    tag: "1–10 players",
    blurb: "A clue for a place goes up on the TV: a wonder, a landmark, a city with a story. Drop a pin on the map on your phone, then watch the map fly to the real spot. Closest pin scores most.",
  },
  {
    id: "anime",
    name: "Anime Clue Drop",
    tag: "1–10 players",
    blurb: "Pick a category, spin for the format, then watch the clue build: a wall of faces, a vague one-liner, a roll call of names, a title with missing letters, the opening itself, the food on screen. Buzz in with the anime or any character’s name. The faster you buzz, the more you score.",
  },
  {
    id: "populous",
    name: "Populous",
    tag: "1–12 players",
    blurb: "Higher or lower, on how many people live there. A place and its population on the TV, then a new one with its number hidden: more people, or fewer? Cities and countries mix. A wrong call drops you out; the last one standing wins the round.",
  },
  {
    id: "hits",
    name: "Shortest Clip",
    tag: "1–10 players",
    blurb: "Pick a genre and a year, and one of its top 100 hits is cued up. Then the bidding: “I can name that song in 6 seconds.” “4.” “2!” The lowest bid hears exactly that much and has to name it. Miss, and everyone else can steal.",
  },
  {
    id: "deepcut",
    name: "Deep Cut",
    tag: "1–12 players",
    blurb: "Name a Pixar film, a dog breed, a Beatles song. Then the chart: every answer ranked by how many people read about it on Wikipedia. The hits score a little and the deep cuts a lot. Luxo Jr. beats Toy Story.",
  },
];

// Each game's row carries a small motif of its own show in the lamp cell, drawn in the colours of that game's look:
// the quiz board's gold dollar on a blue screen, the survey's numbered answer bars and strike, the wheel's wedges,
// a '70s sunrise, a price tag, word tiles, a fanned hand of cards, a moon over a case file, a census card's three bars, and a record. The board itself stays
// a split-flap board; only the motif, the row's edge and its lit Set up cell change.
const MOTIFS = {
  jeopardy: <><rect x="2" y="3" width="20" height="18" rx="1" fill="#1d3ad6" /><rect x="2" y="3" width="20" height="18" rx="1" fill="none" stroke="#000" strokeOpacity=".5" /><text x="12" y="17.5" textAnchor="middle" fontFamily="Barlow Condensed, Arial Narrow, sans-serif" fontWeight="700" fontSize="15" fill="#f5c542">$</text></>,
  survey: <><rect x="1.5" y="3" width="21" height="7.5" rx="1" fill="#0f2a8a" stroke="#f2b33d" strokeWidth="1.2" /><circle cx="6" cy="6.75" r="2.4" fill="#f2b33d" /><rect x="1.5" y="13.5" width="13" height="7.5" rx="1" fill="#0f2a8a" stroke="#f2b33d" strokeWidth="1.2" /><path d="M17.5 14.5l4 5.5M21.5 14.5l-4 5.5" stroke="#e0473b" strokeWidth="2.2" strokeLinecap="round" /></>,
  wheel: <>{["#e8483f", "#f5a623", "#f2d43a", "#45c26b", "#2f8fe0", "#8b5cf6", "#ec4899", "#14b8a6"].map((color, i) => { const a = (i * Math.PI) / 4, b = ((i + 1) * Math.PI) / 4; return <path key={color} d={`M12 12L${12 + 10 * Math.cos(a)} ${12 + 10 * Math.sin(a)}A10 10 0 0 1 ${12 + 10 * Math.cos(b)} ${12 + 10 * Math.sin(b)}Z`} fill={color} />; })}<circle cx="12" cy="12" r="2.6" fill="#f5c542" stroke="#000" strokeOpacity=".4" /></>,
  fib: <><path d="M2 20a10 10 0 0 1 20 0" fill="none" stroke="#f08a3c" strokeWidth="3" /><path d="M6 20a6 6 0 0 1 12 0" fill="none" stroke="#e0607e" strokeWidth="3" /><path d="M10 20a2 2 0 0 1 4 0" fill="none" stroke="#a46ae0" strokeWidth="3" /></>,
  minds: <><circle cx="8.6" cy="12" r="6.6" fill="#ff6f4f" /><circle cx="15.4" cy="12" r="6.6" fill="#ffc53d" /><path d="M12 6.3A6.6 6.6 0 0 1 12 17.7A6.6 6.6 0 0 1 12 6.3Z" fill="#fff4e4" /><circle cx="8.6" cy="12" r="6.6" fill="none" stroke="#2a1711" strokeWidth="1.3" /><circle cx="15.4" cy="12" r="6.6" fill="none" stroke="#2a1711" strokeWidth="1.3" /></>,
  oddone: <><rect x="1.5" y="3" width="21" height="18" rx="2" fill="#111a2c" /><circle cx="6" cy="14.5" r="2.6" fill="#4fd1c5" /><circle cx="12" cy="14.5" r="2.6" fill="#4fd1c5" /><circle cx="18" cy="9" r="2.6" fill="#ff5c8a" /><path d="M3.5 18.5h17" stroke="#f3eee2" strokeOpacity=".5" strokeWidth="1" strokeLinecap="round" /></>,
  price: <><path d="M3 6.5l6-4h12v19H9l-6-4z" transform="rotate(-12 12 12)" fill="#f7c93c" stroke="#f05aa0" strokeWidth="1.4" strokeLinejoin="round" /><circle cx="7.6" cy="12.6" r="1.6" fill="#16171a" /><text x="15" y="15.5" textAnchor="middle" fontFamily="Barlow Condensed, Arial Narrow, sans-serif" fontWeight="700" fontSize="9" fill="#c2410c" transform="rotate(-12 12 12)">$</text></>,
  tongue: <><rect x="1.5" y="6" width="10" height="12" rx="1.2" fill="#f2b33d" /><rect x="12.5" y="6" width="10" height="12" rx="1.2" fill="#2f6fd6" /><path d="M4.5 14.5l2-6 2 6M5.2 12.6h2.6" stroke="#16171a" strokeWidth="1.3" fill="none" strokeLinecap="round" /><path d="M15.5 8.5h4M17.5 8.5v6" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" /></>,
  budget: <><rect x="3" y="5" width="11" height="15" rx="1.6" transform="rotate(-14 8.5 12.5)" fill="#ff5b6e" /><rect x="9" y="4" width="11" height="15" rx="1.6" transform="rotate(10 14.5 11.5)" fill="#ffd23f" stroke="#16171a" strokeWidth="1" /><text x="14.6" y="15.6" textAnchor="middle" fontFamily="Barlow Condensed, Arial Narrow, sans-serif" fontWeight="700" fontSize="8" fill="#16171a" transform="rotate(10 14.5 11.5)">5</text></>,
  herring: <><path d="M3 10h7l1.5 1.8H21V21H3z" fill="#e9e6dc" /><path d="M3 13h18" stroke="#b9b3a2" strokeWidth=".8" /><path d="M17.5 2.5a4.2 4.2 0 1 0 3.8 6 3.4 3.4 0 1 1-3.8-6z" fill="#b8c4f4" /></>,
  pindrop: <><path d="M2 7l6-2.5 8 2.5 6-2.5v14.5l-6 2.5-8-2.5-6 2.5z" fill="#ecdcb0" stroke="#2f6f86" strokeWidth="1.1" strokeLinejoin="round" /><path d="M8 4.5v14.5M16 7v14.5" stroke="#2f6f86" strokeWidth=".8" opacity=".55" /><path d="M4.5 16.5c3-1 4 1 7-1s3-2.5 4.5-2.7" fill="none" stroke="#2f6f86" strokeWidth="1" strokeDasharray="1.6 1.4" /><path d="M16 13V8.4" stroke="#16171a" strokeWidth="1.3" strokeLinecap="round" /><circle cx="16" cy="6.2" r="3.4" fill="#d8432b" stroke="#16171a" strokeWidth=".7" /><circle cx="14.9" cy="5.1" r="1" fill="#fff" opacity=".7" /></>,
  anime: <><path d="M12 1.5l2.6 4.4 5-1.8-.7 5.1 4.6 2.1-3.9 3.5 2.7 4.4-5.1.4-.2 5.1-4.4-2.6-3.3 3.8-1.8-4.8-5 .8 1.2-5L1 12.6l4.4-2.5-2-4.7 5 .6z" fill="#fff6e6" stroke="#0e0c1c" strokeWidth="1.2" strokeLinejoin="round" /><path d="M12 7.5c2 2.6 3.2 4.6 3.2 6.4a3.2 3.2 0 0 1-6.4 0c0-1.8 1.2-3.8 3.2-6.4z" fill="#ff3b4a" stroke="#0e0c1c" strokeWidth="1" /></>,
  hits: <><circle cx="12" cy="12" r="10.5" fill="#241036" /><circle cx="12" cy="12" r="7.5" fill="none" stroke="#4a2166" strokeWidth="1" /><circle cx="12" cy="12" r="3.2" fill="#ff4f8b" /><path d="M12 1.5v4M12 18.5v4" stroke="#ffd166" strokeWidth="1.6" strokeLinecap="round" /><path d="M17 4.5l2-2M19.5 7l2-.6" stroke="#ffd166" strokeWidth="1.2" strokeLinecap="round" /></>,
  deepcut: <><circle cx="12" cy="12" r="10.5" fill="#141016" /><circle cx="12" cy="12" r="8" fill="none" stroke="#3a3040" strokeWidth=".8" /><circle cx="12" cy="12" r="6" fill="none" stroke="#3a3040" strokeWidth=".8" /><circle cx="12" cy="12" r="3.6" fill="#f2b632" /><circle cx="12" cy="12" r="1" fill="#141016" /><path d="M19.5 2.5l-5.5 7" stroke="#e8577a" strokeWidth="1.8" strokeLinecap="round" /></>,
  populous: <><circle cx="12" cy="12" r="10.5" fill="#0d2a33" /><rect x="5" y="5" width="14" height="14" rx="1.5" fill="#e9dcc0" /><path d="M7.5 16.5h2.4v-5H7.5zM10.8 16.5h2.4V7.5h-2.4zM14.1 16.5h2.4v-3.4h-2.4z" fill="#0d2a33" /><path d="M6.5 17.6h11" stroke="#e8643c" strokeWidth="1.4" strokeLinecap="round" /></>,
};
function Motif({ id }) {
  return <svg className="hub-motif" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">{MOTIFS[id]}</svg>;
}

// The arrow, drawn in the same stroke as the table glyphs.
export function Arrow({ back = false }) {
  return (
    <svg className="arrow" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style={back ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BackToHub() {
  return <a className="back-to-hub" href="./"><Arrow back /> Game Night</a>;
}

// Six flap cells for a game code. The real input sits over the cells, so typing, pasting and the phone's keyboard
// all work; each letter flips into its cell.
export function CodeEntry({ id, value, onChange, describedBy, autoFocus = false }) {
  return (
    <div className={"code-entry" + (value.length >= 6 ? " is-full" : "")} style={{ "--at": Math.min(value.length, 5) }}>
      <input
        id={id}
        aria-describedby={describedBy}
        value={value}
        maxLength="6"
        autoFocus={autoFocus}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck="false"
        enterKeyHint="go"
        onChange={(e) => onChange(e.target.value.toUpperCase().replace(/\s+/g, ""))}
      />
      <Flap text={value} cells={6} />
      <span className="code-at" aria-hidden="true" />
    </div>
  );
}

// Under the board: key in a code and join.
function JoinBox() {
  const [code, setCode] = useState("");
  const go = (event) => {
    event.preventDefault();
    if (code.trim()) location.assign(`?join=${encodeURIComponent(code.trim())}`);
  };
  return (
    <form className="hub-join" onSubmit={go}>
      <p className="hub-join-note" id="hub-code-note"><b>Joining a game?</b> Scan the QR code on the main screen, or key in its code.</p>
      <label className="sr-only" htmlFor="hub-code">Game code</label>
      <CodeEntry id="hub-code" value={code} onChange={setCode} describedBy="hub-code-note" />
      <button className="primary" disabled={!code.trim()}>Join</button>
    </form>
  );
}

export default function Hub() {
  return (
    <main className="hub">
      <header className="hub-head">
        <h1 id="hub-title" className="sr-only">Game Night</h1>
        <Brand text="GAME NIGHT" className="hub-title" intro />
        <p className="hub-tagline">Party games for a TV and everyone’s phones</p>
      </header>
      <section className="hub-board" aria-labelledby="hub-board-title">
        <h2 id="hub-board-title" className="sr-only">Host a game on this screen</h2>
        <ul className="hub-rows" style={{ "--half": Math.ceil(GAMES.length / 2) }}>
          {GAMES.map((game) => (
            <li key={game.id}>
              <a className={`hub-row row--${game.id}`} href={`?host&game=${game.id}`} aria-label={`Set up ${game.name}, ${game.tag}`}>
                <Motif id={game.id} />
                <Flap className="hub-name" text={game.name} cells={17} />
                <span className="hub-count">{game.tag}</span>
                <span className="hub-go"><span className="hub-go-text">Set up</span><Arrow /></span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <JoinBox />
      <section className="instruction-card" aria-labelledby="how-title">
        <div>
          <h2 id="how-title">How to play</h2>
          <ol>
            <li><span><b>Open Game Night on the screen everyone can see</b> — a TV, a laptop or a projector — and set up a game.</span></li>
            <li><span><b>Everyone joins on their phone</b> by scanning the QR code in the lobby, or keying in its code here. No app, no account.</span></li>
            <li><span><b>Play with a host or without one.</b> A host runs the game from the controller on their phone; without one, the game runs itself.</span></li>
          </ol>
        </div>
        <div>
          <h2>The games</h2>
          <dl>
            {GAMES.map((game) => (
              <div key={game.id} className={`row--${game.id}`}>
                <dt>{game.name}</dt>
                <dd>{game.blurb}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </main>
  );
}
