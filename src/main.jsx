import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { SERVER, JOIN_URL, socket, CloseIcon, tone, useClueMusic, ClueTimer, ConfirmSubmit, ServerWaking, firstContactMs } from "./shared";
import {
  DIFFICULTIES,
  fallbackQuestions,
  loadPack,
  loadSeason,
  loadSeasonIndex,
  parseJeopardyJson,
  parseKaggleCsv,
  parseSeasonZip,
} from "./questions";
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-semi-condensed/400.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "./styles.css";
import topicList from "./topics.json";
import BoardEditor from "./BoardEditor";
import MyBoards from "./MyBoards";
import { FastMoneyController, FastMoneyDisplay, FastMoneyPlayer } from "./FastMoney";
import { boardToConfig, deleteBoard, fastMoneyFromBoard, hasFinal, loadBoards, newBoard, pickFastMoneyClues, saveBoard } from "./boards";
import Hub, { Arrow, BackToHub, CodeEntry } from "./Hub";
import Flap, { Brand, Money } from "./Flap";
import { repeatHostTap } from "../server/taps.js";
import { LobbyJoin, JoinCorner, Departures, QRCode, useJoinBase } from "./JoinQR";
import { Coach } from "./Tutorial";
import HostControls from "./HostControls";
import { MindsSetup, MindsDisplay, MindsPlayer, MindsController, MindsEnd } from "./minds/GreatMinds";
import { OddSetup, OddDisplay, OddPlayer, OddController, OddEnd } from "./oddone/OddOneOut";
import { SurveySetup, SurveyDisplay, SurveyPlayer, SurveyController, SurveyEnd, SoundToggle } from "./survey/SurveySays";
import { WheelSetup, WheelDisplay, WheelPlayer, WheelController, WheelEnd } from "./wheel/SpinSolve";
import { FibSetup, FibDisplay, FibPlayer, FibController, FibEnd } from "./fib/FibOrFact";
import { PriceSetup, PriceDisplay, PricePlayer, PriceController, PriceEnd } from "./price/PriceCheck";
import { TongueSetup, TongueDisplay, TonguePlayer, TongueController, TongueEnd } from "./tongue/TipOfTheTongue";
import { BudgetSetup, BudgetDisplay, BudgetPlayer, BudgetController, BudgetEnd } from "./budget/WordBudget";
import { HerringSetup, HerringDisplay, HerringPlayer, HerringController, HerringEnd } from "./herring/RedHerring";
import { PinDropSetup, PinDropDisplay, PinDropPlayer, PinDropController, PinDropEnd } from "./pindrop/PinDrop";
import { AnimeSetup, AnimeDisplay, AnimePlayer, AnimeController, AnimeEnd } from "./anime/AnimeClueDrop";
import { HitsSetup, HitsDisplay, HitsPlayer, HitsController, HitsEnd } from "./hits/ShortestClip";
import { PopulousSetup, PopulousDisplay, PopulousPlayer, PopulousController, PopulousEnd } from "./populous/Populous";
import { DeepCutSetup, DeepCutDisplay, DeepCutPlayer, DeepCutController, DeepCutEnd } from "./deepcut/DeepCut";

// rejoinKey: this phone's private key back into its seat (the player ID alone is public; see player:join on the server).
const PLAYER_KEYS = ["playerId", "rejoinKey", "gameCode", "playerName"];
const clearPlayerSession = () => PLAYER_KEYS.forEach((key) => sessionStorage.removeItem(key));
// The room is gone but the player isn't: the join screen keeps their name, so they only type the new code.
const leaveRoomKeepName = () => { const name = sessionStorage.playerName; clearPlayerSession(); if (name) sessionStorage.playerName = name; };
// While a game is on, ask the phone (or TV) not to lock: a locked phone drops off the game, and players who are out
// of a round put their phones down. The lock lapses whenever the page is hidden, so it's asked for again on return.
function useWakeLock(on) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock = null, done = false;
    const ask = () => {
      if (done || lock || document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then((got) => {
        if (done) return got.release().catch(() => {});
        lock = got; got.addEventListener("release", () => { lock = null; });
      }).catch(() => {});
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => { done = true; document.removeEventListener("visibilitychange", ask); lock?.release().catch(() => {}); };
  }, [on]);
}
// A screen that hits a bug while drawing shows this instead of going blank for the rest of the game. Reloading puts
// a phone back in its seat and a TV back on its game (both are kept in sessionStorage).
class ScreenGuard extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error(error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="join">
        <Brand text="GAME NIGHT" />
        <p className="player-status" role="alert">Something went wrong on this screen. Reload it to get back to the game.</p>
        <button className="primary" onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}
let dailyDoubleAudio, dailyDoubleStop;
function playDailyDouble() { try { dailyDoubleAudio ||= new Audio(`${import.meta.env.BASE_URL}audio/daily-double.mp3`); clearTimeout(dailyDoubleStop); dailyDoubleAudio.pause(); dailyDoubleAudio.currentTime=0; dailyDoubleAudio.play().catch(()=>{}); dailyDoubleStop=setTimeout(()=>{ dailyDoubleAudio.pause(); dailyDoubleAudio.currentTime=0 },4000) } catch {} }
const byCategory = (questions) =>
  Object.entries(
    questions
      .filter((q) => q.round !== "Final Jeopardy!")
      .reduce((a, q) => {
        const key = `${q.category}|${q.airDate || "undated"}|${q.round || "Jeopardy!"}`;
        (a[key] ||= []).push(q);
        return a;
      }, {}),
  )
    .filter(([, q]) => q.length >= 5)
    .sort((a, b) =>
      (b[1][0].airDate || "").localeCompare(a[1][0].airDate || ""),
    );
const categoryTitle = (entry) => entry[1][0].category;
const hasBoardValues = (questions, boardIndex) => {
  const step = boardIndex === 0 ? 200 : 400;
  const values = new Set(questions.map((q) => q.value));
  return [1, 2, 3, 4, 5].every((multiplier) => values.has(multiplier * step));
};
const makeCategory = ([, qs], boardIndex) => ({
  name: qs[0].category,
  airDate: qs[0].airDate,
  questions: [...qs]
    .sort((a, b) => (a.value || 0) - (b.value || 0))
    .slice(0, 5)
    .map((q, i) => ({ ...q, value: (i + 1) * (boardIndex === 0 ? 200 : 400) })),
});
const uid = () => Math.random().toString(36).slice(2);
// A score in dollars, with a real minus sign when it's below zero.
const dollars = (score) => (score < 0 ? `−$${Math.abs(score).toLocaleString()}` : `$${score.toLocaleString()}`);
// The practice round's coach (see docs/tutorial.md): what to do at each step, on the TV, the host controller and
// the phones. The steps come from the server (practiceStep in server/index.js).
const nameOf = (game, id) => game.players.find((p) => p.id === id)?.name || "A player";
// The practice clue to play next: $200, then the $400 Daily Double.
const nextPractice = (game) => `$${(game.board?.[0]?.questions.find((q) => !q.used)?.value || 200).toLocaleString()}`;
const dailyMax = (game) => Math.max(5, ...(game.board || []).flatMap((c) => c.questions.map((q) => q.value || 0)));
const JEOPARTY_COACH = {
  pick: {
    tv: ({ game, name }) => game.hostless ? `${name(game.turnPlayerId)} picks a clue on their phone: the ${nextPractice(game)} clue.` : `The host picks a clue by tapping it on this board: the ${nextPractice(game)} clue.`,
    controller: ({ game }) => `Tap the ${nextPractice(game)} clue on the TV board. Its controls show up here.`,
    phone: ({ game, me, name }) => !game.hostless ? "The host picks the clue. Keep your phone ready: it’s your buzzer." : game.turnPlayerId === me ? `Your pick! Tap the ${nextPractice(game)} clue below.` : `${name(game.turnPlayerId)} is picking a clue. Watch the TV.`,
  },
  read: {
    tv: ({ game, name }) => {
      const daily = game.activeQuestion?.dailyDouble, who = name(game.activeQuestion?.dailyPlayerId);
      if (daily) return game.hostless ? `${who} wagered $${game.activeQuestion.dailyWager}. Only their buzzer opens, in 10 seconds.` : `${who} wagered $${game.activeQuestion.dailyWager}. The host reads the clue, then opens ${who}’s buzzer.`;
      return game.hostless ? "Read the clue. Buzzers open in 10 seconds, and a tap before then doesn’t count." : "The host reads the clue out loud, then opens the buzzers.";
    },
    controller: ({ game }) => game.activeQuestion?.dailyDouble ? "Read the clue out loud, then tap Open Daily Double buzzer." : "Read the clue out loud, then tap Open buzzers.",
    phone: ({ game, me }) => game.activeQuestion?.dailyDouble ? (game.activeQuestion.dailyPlayerId === me ? "Read the clue on the TV. Your buzzer lights up when it opens." : "Only the Daily Double player answers this one. Watch the TV.") : game.hostless ? "Read the clue on the TV. Your buzzer lights up when it opens: wait for it." : "Listen to the clue. Your buzzer lights up when the host opens it.",
  },
  buzz: {
    tv: ({ game, name }) => game.activeQuestion?.dailyDouble ? `${name(game.activeQuestion.dailyPlayerId)}’s buzzer is open.` : "Buzzers are open! The first to tap BUZZ gets to answer.",
    controller: "Buzzers are open. Wait for someone to buzz in.",
    phone: ({ game, me }) => game.incorrectPlayerIds?.includes(me) ? "You missed this one, so you’re locked out until the next clue." : game.activeQuestion?.dailyDouble && game.activeQuestion.dailyPlayerId !== me ? "Only the Daily Double player answers this one." : "Your buzzer is live. Tap BUZZ to answer!",
  },
  answer: {
    tv: ({ game, name }) => game.hostless ? `${name(game.answeringPlayerId || game.buzzedPlayer)} buzzed in and has 10 seconds to type a response. “What is…” is optional.` : `${name(game.answeringPlayerId || game.buzzedPlayer)} buzzed in and answers out loud. The host rules on it.`,
    controller: ({ game, name }) => `${name(game.answeringPlayerId || game.buzzedPlayer)} buzzed in. Tap Correct or Incorrect: in a real round that adds or takes away the clue’s value.`,
    phone: ({ game, me, name }) => (game.answeringPlayerId || game.buzzedPlayer) === me ? (game.hostless ? "Type your response. You don’t need “What is…”, and a small typo is fine." : "Say your response out loud. The host rules Correct or Incorrect.") : `${name(game.answeringPlayerId || game.buzzedPlayer)} is answering. ${game.activeQuestion?.dailyDouble ? "On a Daily Double, nobody else gets a turn." : "If they miss, the buzzers open again for everyone else."}`,
  },
  wager: {
    tv: ({ game, name }) => `A Daily Double! Only ${name(game.activeQuestion?.dailyPlayerId)} plays it, and first they wager: $5 up to their score, or up to $${dailyMax(game)} if that’s more.`,
    controller: ({ game, name }) => `${name(game.activeQuestion?.dailyPlayerId)} is choosing a wager on their phone. Then open their buzzer.`,
    phone: ({ game, me, name }) => game.activeQuestion?.dailyPlayerId === me ? `A Daily Double, just for you. Wager $5 to $${dailyMax(game)}: a right answer wins your wager, a miss loses it.` : `${name(game.activeQuestion?.dailyPlayerId)} found the Daily Double. Only they play it, and they’re choosing a wager.`,
  },
  reveal: {
    tv: ({ game }) => game.activeQuestion?.dailyDouble ? "On a Daily Double, you win or lose exactly what you wagered. Here it’s practice, so scores stay at $0." : "A right answer wins the clue’s value and the next pick; a wrong one loses it. Here it’s practice, so scores stay at $0.",
    phone: ({ game }) => game.activeQuestion?.dailyDouble ? "Daily Doubles win or lose exactly the wager. Practice scores stay at $0." : "Right answers win the clue’s value, wrong ones lose it. Practice scores stay at $0.",
  },
  done: {
    tv: ({ game }) => `That’s the practice! Final Jeoparty works like a Daily Double that everyone plays. ${game.hostless ? "Round one starts in a moment." : "The host starts round one."}`,
    controller: "That’s the practice. Tap Start the game when everyone’s ready.",
    phone: ({ game }) => `That’s the practice! ${game.hostless ? "Round one starts in a moment." : "The host starts round one."}`,
    skip: "Start the game",
  },
};
const TOPICS = topicList.map(({ id, label, aliases }) => ({ id, label, names: [label.toLowerCase(), ...aliases] }));
const TOPIC_LABEL = Object.fromEntries(TOPICS.map((topic) => [topic.id, topic.label]));
// Topics a search refers to: "sport" or "sports" means the Sports topic, "movie" means Movies & TV, and so on.
const topicsForQuery = (query) =>
  query.length < 3 ? [] : TOPICS.filter((topic) => topic.names.some((name) => name.startsWith(query))).map((topic) => topic.id);

function Setup({ onCreate }) {
  const [mode, setMode] = useState("archive"),
    [boards, setBoards] = useState(loadBoards),
    [selectedId, setSelectedId] = useState(null),
    [editing, setEditing] = useState(null),
    [storageOk, setStorageOk] = useState(true),
    [includeFinal, setIncludeFinal] = useState(true),
    [practice, setPractice] = useState(true),
    [fastMoney, setFastMoney] = useState(false),
    [status, setStatus] = useState("");
  const [questions, setQuestions] = useState(fallbackQuestions),
    [search, setSearch] = useState(""),
    [board, setBoard] = useState(0),
    [picked, setPicked] = useState([[], []]),
    [final, setFinal] = useState(null),
    [hostless, setHostless] = useState(false),
    [notice, setNotice] = useState(""),
    [seasons, setSeasons] = useState([]),
    [source, setSource] = useState(""),
    [loading, setLoading] = useState(true),
    [topic, setTopic] = useState(null),
    [difficulty, setDifficulty] = useState("classic"),
    [visibleCount, setVisibleCount] = useState(60);
  // Only the newest load counts, so a slow season or pack that arrives late doesn't replace the one picked after it.
  const latestLoad = useRef(0), lastSeason = useRef(null);
  const show = async (key, load) => {
    const ticket = ++latestLoad.current;
    setSource(key);
    setLoading(true);
    setNotice("");
    try {
      const loaded = await load();
      if (ticket === latestLoad.current) setQuestions(loaded);
    } catch (err) {
      if (ticket === latestLoad.current) setNotice(err.message);
    } finally {
      if (ticket === latestLoad.current) setLoading(false);
    }
  };
  const showSeason = (season) => { lastSeason.current = Number(season); return show(String(season), () => loadSeason(Number(season))); };
  // Easy and Hard are packs from every season; Classic goes back to the season that was showing. Categories already
  // picked stay on the board, so a game can mix levels.
  const chooseDifficulty = (id) => {
    if (id === difficulty) return;
    setDifficulty(id);
    setFinal(null);
    if (id !== "classic") return show(id, () => loadPack(id));
    const season = lastSeason.current ?? seasons[0]?.season;
    if (season != null) return showSeason(season);
    latestLoad.current++; setSource(""); setQuestions(fallbackQuestions); setLoading(false);
  };
  useEffect(() => {
    loadSeasonIndex()
      // If Easy or Hard was picked while the index loaded, that pack stays; Classic opens on the newest season.
      .then((list) => { setSeasons(list); if (list.length && !latestLoad.current) return showSeason(list[0].season); if (!latestLoad.current) setLoading(false); })
      .catch((err) => { if (latestLoad.current) return; setLoading(false); setNotice(`${err.message} You can still import a file.`); });
  }, []);
  const allCategories = useMemo(() => byCategory(questions), [questions]);
  const hasTopics = useMemo(() => questions.some((q) => q.topics?.length), [questions]);
  const query = search.trim().toLowerCase();
  const queryTopics = useMemo(() => topicsForQuery(query), [query]);
  const categories = useMemo(() => {
    const nameMatches = [], topicMatches = [];
    for (const entry of allCategories) {
      const first = entry[1][0];
      if (first.round !== (board === 0 ? "Jeopardy!" : "Double Jeopardy!") || !hasBoardValues(entry[1], board)) continue;
      if (topic && !first.topics?.includes(topic)) continue;
      if (!query || first.category.toLowerCase().includes(query)) nameMatches.push(entry);
      else if (first.topics?.some((id) => queryTopics.includes(id))) topicMatches.push(entry);
    }
    return [...nameMatches, ...topicMatches];
  }, [allCategories, board, topic, query, queryTopics]);
  const select = (entry) =>
    setPicked((p) =>
      p.map((b, i) =>
        i === board
          ? b.some((x) => x[0] === entry[0])
            ? b.filter((x) => x[0] !== entry[0])
            : b.length < 6 &&
                !b.some((x) => categoryTitle(x) === categoryTitle(entry))
              ? [...b, entry]
              : b
          : b,
      ),
    );
  const randomize = () =>
    setPicked((p) =>
      p.map((b, i) =>
        i === board
          ? (() => {
              const pool = categories
                .filter(
                  (e) => !b.some((x) => categoryTitle(x) === categoryTitle(e)),
                )
                .sort(() => Math.random() - 0.5);
              return [...b, ...pool.slice(0, 6 - b.length)];
            })()
          : b,
      ),
    );
  useEffect(() => setVisibleCount(60), [search, questions, board, topic]);
  const chosenBoard = boards.find((b) => b.id === selectedId);
  const randomArchiveFinal = () => {
    const pool = questions.filter((q) => q.round === "Final Jeopardy!");
    return pool[Math.floor(Math.random() * pool.length)] || null;
  };
  const start = () => {
    setNotice("");
    let config;
    if (mode === "archive") {
      if (picked[0].length !== 6 || picked[1].length !== 6) return setNotice("Choose six categories for each round.");
      config = { boards: picked.map((b, boardIndex) => b.map((entry) => makeCategory(entry, boardIndex))), roundNames: ["Jeoparty!", "Double Jeoparty!"] };
    } else {
      if (!chosenBoard) return setNotice("Pick one of your boards, or make a new one.");
      config = boardToConfig(chosenBoard);
    }
    let finalClue = null;
    if (includeFinal) {
      finalClue = mode === "archive" ? final || randomArchiveFinal() : hasFinal(chosenBoard) ? chosenBoard.final : randomArchiveFinal();
      if (!finalClue) return setNotice("There’s no Final Jeoparty clue to use. Add one to the board, or turn Final Jeoparty off.");
    }
    let fastMoneyConfig = null;
    if (fastMoney) {
      const own = mode === "custom" ? fastMoneyFromBoard(chosenBoard) : [];
      const clues = [...own, ...pickFastMoneyClues(questions)].slice(0, 5);
      if (!clues.length) return setNotice("Fast Money needs clues. Add some to the board, or wait for the archive to load.");
      fastMoneyConfig = { clues };
    }
    onCreate({ ...config, final: finalClue, fastMoney: fastMoneyConfig, hostless, tutorial: practice }, setNotice);
  };
  const saveEdited = (board) => {
    const result = saveBoard(boards, board);
    setBoards(result.boards); setStorageOk(result.stored); setSelectedId(board.id); setEditing(null); setMode("custom"); setNotice("");
    setStatus(result.stored ? `Saved “${board.title}”.` : `“${board.title}” is ready for this session, but this browser won’t keep it. Export it to save a copy.`);
  };
  const removeBoard = (id) => {
    const result = deleteBoard(boards, id);
    setBoards(result.boards); setStorageOk(result.stored); if (selectedId === id) setSelectedId(null); setStatus("Board deleted.");
  };
  if (editing)
    return (
      <main className="setup table-jeopardy">
        <BackToHub />
        <Brand text="JEOPARTY!" />
        <section className="setup-card">
          <BoardEditor initial={editing.board} notes={editing.notes} onSave={saveEdited} onCancel={() => setEditing(null)} />
        </section>
      </main>
    );
  return (
    <main className="setup table-jeopardy">
      <BackToHub />
      <Brand text="JEOPARTY!" />
      <section className="setup-card">
        <div className="setup-top">
          <div>
            <h1>Build your game board</h1>
            <p className="muted">
              {mode === "archive"
                ? "Every season of the show is built in. Pick six categories per round, or fill the rest randomly."
                : "Play a board you made yourself or imported. Boards are saved in this browser."}
            </p>
          </div>
          {mode === "archive" && <label className="upload">
            Import questions (JSON, CSV or season ZIP)
            <input
              type="file"
              accept=".json,.csv,.zip"
              onChange={async (e) => {
                try {
                  const file = e.target.files[0];
                  setNotice(`Loading ${file.name}…`);
                  const q = file.name.endsWith(".zip")
                    ? await parseSeasonZip(file)
                    : file.name.endsWith(".json")
                      ? parseJeopardyJson(await file.text())
                      : parseKaggleCsv(await file.text());
                  latestLoad.current++; // a season or pack still loading doesn't replace the file
                  setQuestions(q);
                  setPicked([[], []]);
                  setFinal(null);
                  setDifficulty("classic");
                  setSource("import");
                  setLoading(false);
                  setNotice(`${q.length.toLocaleString()} clues loaded from ${file.name}.`);
                } catch (err) {
                  setNotice(err.message);
                }
              }}
            />
          </label>}
        </div>
        <div className="mode-switch" role="tablist" aria-label="Where the clues come from">
          <button role="tab" aria-selected={mode === "archive"} onClick={() => { setMode("archive"); setStatus(""); }}>Archive categories</button>
          <button role="tab" aria-selected={mode === "custom"} onClick={() => { setMode("custom"); setStatus(""); }}>
            My boards{boards.length ? ` (${boards.length})` : ""}
          </button>
        </div>
        {mode === "custom" ? (
          <MyBoards
            boards={boards}
            selectedId={selectedId}
            storageOk={storageOk}
            onSelect={setSelectedId}
            onNew={() => setEditing({ board: newBoard(), notes: "" })}
            onEdit={(board) => setEditing({ board, notes: "" })}
            onDelete={removeBoard}
            onImported={(board, notes) => setEditing({ board, notes })}
          />
        ) : <>
        <div className="tabs">
          <button
            className={board === 0 ? "active" : ""}
            onClick={() => setBoard(0)}
          >
            Jeoparty · {picked[0].length}/6
          </button>
          <button
            className={board === 1 ? "active" : ""}
            onClick={() => setBoard(1)}
          >
            Double Jeoparty · {picked[1].length}/6
          </button>
          <button className="randomize" onClick={randomize}>
            Fill remaining randomly
          </button>
        </div>
        <div className="builder">
          <div>
            <div className="jp-difficulty">
              <div className="jp-levels" role="radiogroup" aria-label="Difficulty">
                {DIFFICULTIES.map(({ id, label }) => (
                  <button key={id} role="radio" aria-checked={difficulty === id} onClick={() => chooseDifficulty(id)}>{label}</button>
                ))}
              </div>
              <p className="muted">{DIFFICULTIES.find((level) => level.id === difficulty).note}</p>
            </div>
            <div className="archive-controls">
              <input
                className="search"
                type="search"
                aria-label="Search categories or topics"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search categories or topics, e.g. sports"
              />
              {(difficulty === "classic" || source === "import") && <select
                aria-label="Question set"
                value={source}
                disabled={loading}
                onChange={(e) => showSeason(e.target.value)}
              >
                {source === "import" && <option value="import">Imported file</option>}
                {!seasons.length && source !== "import" && <option value="">Built-in questions</option>}
                {seasons.map((s) => (
                  <option key={s.season} value={s.season}>
                    Season {s.season} ({s.from.slice(0, 4)}–{s.to.slice(2, 4)})
                  </option>
                ))}
              </select>}
            </div>
            {hasTopics && (
              <div className="topic-chips" role="group" aria-label="Filter by topic">
                <button aria-pressed={topic === null} onClick={() => setTopic(null)}>All topics</button>
                {TOPICS.map((t) => (
                  <button key={t.id} aria-pressed={topic === t.id} onClick={() => setTopic(topic === t.id ? null : t.id)}>
                    {t.label}
                  </button>
                ))}
              </div>
            )}
            {query && queryTopics.length > 0 && (
              <p className="search-hint">
                Showing names with “{search.trim()}” plus categories about {queryTopics.map((id) => TOPIC_LABEL[id]).join(", ")}
              </p>
            )}
            <div
              className="category-list"
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollTop + el.clientHeight >= el.scrollHeight - 30)
                  setVisibleCount((n) => Math.min(n + 60, categories.length));
              }}
            >
              {loading && <div className="load-more">Loading questions…</div>}
              {!loading && !categories.length && <div className="load-more">No categories match.</div>}
              {!loading && categories.slice(0, visibleCount).map((entry) => (
                <button
                  key={entry[0]}
                  className={
                    picked[board].some((x) => x[0] === entry[0]) ? "chosen" : ""
                  }
                  onClick={() => select(entry)}
                >
                  <span>{categoryTitle(entry)}</span>
                  <small>
                    {entry[1][0].airDate || "Undated"}
                    {entry[1][0].tag ? ` · ${entry[1][0].tag}` : ""}
                    {entry[1][0].topics?.length ? ` · ${entry[1][0].topics.slice(0, 2).map((id) => TOPIC_LABEL[id]).join(", ")}` : ""}
                  </small>
                </button>
              ))}
              {!loading && visibleCount < categories.length && (
                <div className="load-more">Scroll for more categories…</div>
              )}
            </div>
          </div>
          <div className="selected">
            <h2>{board === 0 ? "Jeoparty round" : "Double Jeoparty round"}</h2>
            {picked[board].map((x) => (
              <div className="pill" key={x[0]}>
                <span>{categoryTitle(x)} <small>{x[1][0].airDate}</small></span>
                <button aria-label={`Remove ${categoryTitle(x)}`} onClick={() => select(x)}><CloseIcon /></button>
              </div>
            ))}
            {Array.from({ length: 6 - picked[board].length }).map((_, i) => (
              <div className="empty" key={i}>
                Choose a category
              </div>
            ))}
          </div>
        </div>
        </>}
        <section className="game-options" aria-labelledby="game-options-title">
          <h2 id="game-options-title">Game options</h2>
          <label className="game-mode"><input type="checkbox" checked={hostless} onChange={(event) => setHostless(event.target.checked)} /> <span><b>Play without a host</b><small>Players select clues, buzz automatically, and type their own responses.</small></span></label>
          <label className="game-mode"><input type="checkbox" checked={practice} onChange={(event) => setPractice(event.target.checked)} /> <span><b>Practice round first</b><small>Two practice clues before round one, with tips on the TV and every phone: buzzing in, answering and wagering on a Daily Double. Nothing scores. {hostless ? "Players can vote to skip it." : "The host can skip it."}</small></span></label>
          <label className="game-mode"><input type="checkbox" checked={includeFinal} onChange={(event) => setIncludeFinal(event.target.checked)} /> <span><b>Final Jeoparty</b><small>
            {mode === "archive" ? "One last wagered clue after the final round." : chosenBoard && !hasFinal(chosenBoard) ? "This board has no Final clue, so a random archive one is used." : "Uses the board’s own Final Jeoparty clue."}
          </small></span></label>
          {includeFinal && mode === "archive" && (
            <label className="field option-field">
              <span>Final Jeoparty clue</span>
              <select value={final?.id || ""} onChange={(e) => setFinal(questions.find((q) => q.id === e.target.value) || null)}>
                <option value="">Random Final Jeoparty clue</option>
                {questions
                  .filter((q) => q.round === "Final Jeopardy!")
                  .map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.airDate} · {q.category}: {q.question.slice(0, 52)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label className="game-mode"><input type="checkbox" checked={fastMoney} onChange={(event) => setFastMoney(event.target.checked)} /> <span><b>Fast Money finale</b><small>The top two players race the clock through the same five quick clues: $1,000 per right answer, and a $5,000 bonus each if they get 8 of 10 between them.</small></span></label>
        </section>
        <div className="final-row">
          <p className="muted start-summary">
            {mode === "custom" ? (chosenBoard ? `Playing “${chosenBoard.title || "Untitled board"}”` : "No board chosen yet") : `${picked[0].length + picked[1].length} of 12 categories chosen`}
          </p>
          <button className="primary" onClick={start}>
            Create lobby
          </button>
        </div>
        {notice && <p className="notice" role="alert">{notice}</p>}
        {status && !notice && <p className="status-line" role="status">{status}</p>}
      </section>
    </main>
  );
}

function Scores({ players, turnPlayerId }) {
  if (!players.length) return null;
  return (
    <ul className="scores">
      {players.map((p) => (
        <li key={p.id} className={(p.id === turnPlayerId ? "is-turn " : "") + (p.connected ? "" : "is-away")}>
          <span className={"podium-score" + (p.score < 0 ? " is-negative" : "")}>{dollars(p.score)}</span>
          <b>{p.name}</b>
          {!p.connected && <small>Reconnecting…</small>}
        </li>
      ))}
    </ul>
  );
}
// What comes after the current board: the next round, Final Jeoparty, Fast Money, or nothing (the game ends).
const nextStage = (game) =>
  game.boardIndex < (game.boardCount || 2) - 1 ? game.roundNames?.[game.boardIndex + 1] || "the next round"
    : game.final ? "Final Jeoparty" : game.hasFastMoney ? "Fast Money" : null;
const formatBuzzTime = (milliseconds) => `${(Math.max(0, milliseconds || 0) / 1000).toFixed(3)}s`;
function Display({ game, host = false, onAction }) {
  const q = game.activeQuestion?.question;
  const buzzed = game.players.find((p) => p.id === game.buzzedPlayer);
  const chooser = game.players.find((p) => p.id === game.turnPlayerId);
  const boardDone = game.board?.every((c) => c.questions.every((q) => q.used));
  const dailyPending = game.activeQuestion?.dailyDouble && !game.activeQuestion.dailyReady;
  useClueMusic(Boolean((game.activeQuestion && game.buzzerOpen) || game.fastMoney?.phase === "playing"));
  const next = nextStage(game);
  useEffect(() => {
    if (game.lastEvent?.type === "reveal") tone(1047, .55, "sine", .16);
    if (game.lastEvent?.type === "daily") playDailyDouble();
  }, [game.lastEvent?.at]);
  return (
    <main className="display table-jeopardy">
      <SoundToggle />
      <header className="display-bar">
        <Brand text="JEOPARTY!" />
        {game.status !== "lobby" && <JoinCorner code={game.code} />}
        <ClueTimer deadline={game.status === "fastmoney" ? game.fastMoney?.deadline : game.activeQuestion ? game.answerDeadline || game.clueDeadline || game.preBuzzDeadline || game.turnDeadline || game.finalDeadline : game.turnDeadline} serverNow={game.serverNow} frozenMs={game.clockPaused ? game.pausedRemaining : null} />
      </header>
      <Coach game={game} coach={JEOPARTY_COACH} place="tv" />
      {game.status === "lobby" ? (
        <div className="lobby">
          <h1>Join the game</h1>
          <LobbyJoin code={game.code} />
          <Departures
            head={["Player", "Status"]}
            rows={game.players.map((p) => ({ key: p.id, state: p.connected ? "ready" : "away", label: `${p.name}, ${p.connected ? "ready" : "reconnecting"}`, cells: [p.name, p.connected ? "Ready" : "Away"] }))}
            openCells={game.players.length < 6 ? ["— — —", "Waiting"] : null}
          />
          {host && (
            <button className="primary" onClick={() => onAction("start")}>
              Start game
            </button>
          )}
        </div>
      ) : game.status === "fastmoney" ? (
        <FastMoneyDisplay game={game} host={host} onAction={onAction} />
      ) : game.activeQuestion ? (
        <div className="clue-screen">
          <p className="clue-meta">
            {dailyPending ? <span className="daily-banner">Daily Double</span> : <><span className="clue-category">{q.category}</span><span className="clue-value">{q.value ? `$${q.value.toLocaleString()}` : "Final Jeoparty"}</span></>}
          </p>
          <h1>{dailyPending ? "Wager required" : q.question}</h1>
          {game.status === "final" && !game.hostless && <FinalReveals game={game} />}
          {game.reveal && <div className="answer" role="status">{q.answer}</div>}
          {game.clockPaused && <p className="paused-note">Clock paused while {game.status === "final" ? "a player confirms" : `${buzzed?.name || "the player"} confirms`} their answer</p>}
          {buzzed && <div className="buzzed">{game.activeQuestion.dailyDouble ? `${buzzed.name} buzzed in` : `${buzzed.name} buzzed in at ${formatBuzzTime(game.buzzedAtMs)}`}</div>}
        </div>
      ) : game.status === "final" ? (
        <div className="clue-screen">
          <p className="clue-meta"><span className="clue-value">Final Jeoparty</span></p>
          <h1>Ready for the final clue</h1>
        </div>
      ) : (
        <>
          <h2 className="round-title">
            {game.tutorial ? "Practice round" : game.roundNames?.[game.boardIndex] || (game.boardIndex === 0 ? "Jeoparty!" : "Double Jeoparty!")}
          </h2>
          <div className="board" style={{ "--cols": game.board.length, "--rows": Math.max(1, ...game.board.map((c) => c.questions.length)), "--cols-small": Math.min(3, game.board.length) }}>
            {game.board.map((c, ci) => (
              <div className="column" key={ci}>
                <div className="cat"><span>{c.name}</span></div>
                {c.questions.map((q, qi) => (
                  <button
                    disabled={q.used || !host || game.hostless}
                    onClick={() =>
                      onAction("select", {
                        categoryIndex: ci,
                        questionIndex: qi,
                      })
                    }
                    key={q.id}
                    className={q.used ? "used" : ""}
                    aria-label={q.used ? `${c.name} $${q.value}, already played` : `${c.name} for $${q.value}`}
                  >
                    {q.used ? "" : <span className="value">${q.value.toLocaleString()}</span>}
                  </button>
                ))}
              </div>
            ))}
          </div>
          {chooser && game.tutorial?.step !== "done" && <p className="turn-note">{chooser.name} picks the next clue</p>}
          {host && boardDone && !game.tutorial && (
            <div className="host-bottom">
              <button className="primary" onClick={() => onAction("nextBoard")}>
                {next ? `Start ${next}` : "Finish game"}
              </button>
            </div>
          )}
        </>
      )}
      {game.status !== "lobby" && <Scores players={game.players} turnPlayerId={game.status === "fastmoney" ? game.fastMoney?.activePlayerId : game.activeQuestion ? null : game.turnPlayerId} />}
      {host && game.hostless && game.players.length > 0 && <HostTools game={game} onAction={onAction} />}
    </main>
  );
}
// Final Jeoparty with a host: each response appears on the main screen as the host reveals it.
function FinalReveals({ game }) {
  const shown = game.finalResponses.filter((r) => r.revealed);
  if (!game.finalTimeUp) return null;
  if (!shown.length) return <p className="final-reveal-note">{game.finalResponses.length ? "Time’s up! Let’s see the responses…" : "Time’s up!"}</p>;
  return (
    <ul className="final-reveals" aria-live="polite">
      {shown.map((r) => (
        <li key={r.playerId}>
          <span className="final-reveal-name">{game.players.find((p) => p.id === r.playerId)?.name || "Player"}</span>
          <span className="final-reveal-response">{r.response}</span>
          <span className="final-reveal-wager">Wager ${r.wager.toLocaleString()}</span>
        </li>
      ))}
    </ul>
  );
}
function HostTools({ game, onAction }) {
  const [amount, setAmount] = useState("100");
  const step = Math.max(1, Math.trunc(Number(amount) || 0));
  return (
    <details className="host-tools">
      <summary>Host tools</summary>
      <label className="inline-field">Adjust scores by <input aria-label="Score adjustment amount" type="number" min="1" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <ul>
        {game.players.map((player) => (
          <li key={player.id}>
            <span>{player.name}</span>
            <button className="chip-btn add" aria-label={`Add $${step} to ${player.name}`} onClick={() => onAction("adjustScore", { playerId: player.id, amount: step })}>+${step}</button>
            <button className="chip-btn subtract" aria-label={`Subtract $${step} from ${player.name}`} onClick={() => onAction("adjustScore", { playerId: player.id, amount: -step })}>−${step}</button>
            <button className="chip-btn danger" onClick={() => onAction("kickPlayer", { playerId: player.id })}>Kick</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
function ControllerPlayerTools({ player, onAction }) {
  const [name, setName] = useState(player.name), [amount, setAmount] = useState("100");
  useEffect(() => setName(player.name), [player.name]);
  const scoreAmount = Math.max(1, Math.trunc(Number(amount) || 0));
  return <div className="controller-player-tools">
    <div className="player-line">
      <input aria-label={`${player.name} name`} value={name} maxLength="20" onChange={(event) => setName(event.target.value)} onBlur={() => name.trim() && name.trim() !== player.name && onAction("renamePlayer", { playerId: player.id, name })} />
      <Money value={dollars(player.score)} />
    </div>
    <div className="score-adjustment">
      <input aria-label={`Amount to adjust ${player.name}'s score by`} type="number" min="1" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} />
      <button className="chip-btn add" onClick={() => onAction("adjustScore", { playerId: player.id, amount: scoreAmount })}>+${scoreAmount}</button>
      <button className="chip-btn subtract" onClick={() => onAction("adjustScore", { playerId: player.id, amount: -scoreAmount })}>−${scoreAmount}</button>
      <button className="chip-btn danger" onClick={() => onAction("kickPlayer", { playerId: player.id })}>Kick</button>
    </div>
  </div>;
}
function Controller({ game, onAction }) {
  const buzzed = game.players.find((p) => p.id === game.buzzedPlayer),
    finalMode = game.status === "final", next = nextStage(game);
  if (game.status === "fastmoney")
    return (
      <main className="controller table-jeopardy">
        <header className="controller-bar">
          <Brand text="JEOPARTY!" />
          <Flap className="code-chip" text={game.code} label={`Game code ${game.code}`} />
        </header>
        <FastMoneyController game={game} onAction={onAction} />
      </main>
    );
  return (
    <main className="controller table-jeopardy">
      <header className="controller-bar">
        <Brand text="JEOPARTY!" />
        <Flap className="code-chip" text={game.code} label={`Game code ${game.code}`} />
      </header>
      <Coach game={game} coach={JEOPARTY_COACH} place="controller" />
      <h1>
        {finalMode
          ? "Final Jeoparty"
          : game.activeQuestion
            ? "Clue controls"
            : "Board controls"}
      </h1>
      {finalMode ? (
        <>
          <FinalControls game={game} onAction={onAction} />
          <button className="close" onClick={() => onAction("close")}>
            {game.hasFastMoney ? "Go to Fast Money" : "Finish game"}
          </button>
        </>
      ) : game.activeQuestion ? (
        <>
          {game.activeQuestion.dailyDouble && <p className="status-note">Daily Double · {game.activeQuestion.dailyReady ? `wager $${game.activeQuestion.dailyWager}` : "waiting for the wager"}</p>}
          <div className="controller-answer">
            <span>Correct response</span>
            {game.activeQuestion.question.answer}
          </div>
          <button
            className={"wide " + (game.buzzerOpen ? "on" : "")}
            disabled={game.activeQuestion.dailyDouble && !game.activeQuestion.dailyReady}
            onClick={() => onAction("buzzer", { open: !game.buzzerOpen })}
          >
            {game.buzzerOpen ? "Buzzers open · tap to close" : game.activeQuestion.dailyDouble ? "Open Daily Double buzzer" : "Open buzzers"}
          </button>
          {buzzed && (
            <div className="judgement">
              <h2>{buzzed.name} buzzed in</h2>
              <div className="verdict">
                <button
                  onClick={() =>
                    onAction("score", {
                      playerId: buzzed.id,
                      amount: game.activeQuestion.question.value || 1000,
                    })
                  }
                >
                  Correct +${game.activeQuestion.question.value || 1000}
                </button>
                <button
                  onClick={() =>
                    onAction("score", {
                      playerId: buzzed.id,
                      amount: -(game.activeQuestion.question.value || 1000),
                    })
                  }
                >
                  Incorrect −${game.activeQuestion.question.value || 1000}
                </button>
              </div>
            </div>
          )}
          <SkipTally game={game} />
          <button className="close" onClick={() => onAction("timeoutClue")}>
            Reveal answer and return to board
          </button>
        </>
      ) : (
        <p className="muted">
          Pick a clue on the shared display, then control it here.
        </p>
      )}
      {game.status === "playing" && !game.tutorial && (
        <button className="skip-controller" onClick={() => onAction("nextBoard")}>
          {next ? `Skip to ${next}` : "End the game now"}
        </button>
      )}
      <section className="controller-players">
        <h2>Players</h2>
        <p className="muted">Rename, adjust a score, or remove a player.</p>
        {game.players.map((player) => <ControllerPlayerTools key={player.id} player={player} onAction={onAction} />)}
      </section>
    </main>
  );
}
// Host's Final Jeoparty controls: while the clock runs, players write. Once time is up the host reveals
// every response (each one appears on the main screen) and only then can reveal the correct answer.
function FinalControls({ game, onAction }) {
  const responses = game.finalResponses, revealedCount = responses.filter((r) => r.revealed).length;
  const allRevealed = revealedCount === responses.length, timeUp = game.finalTimeUp;
  return (
    <>
      {!timeUp ? (
        <>
          <p className="status-note">Players are writing their responses · {responses.length} locked in</p>
          <button className="wide" onClick={() => onAction("finalStop")}>Stop the clock now</button>
        </>
      ) : (
        <p className="status-note">
          {game.reveal ? "Correct answer is on the main screen." : allRevealed ? "Every response is revealed. Reveal the correct answer when you’re ready." : `Time’s up. Reveal each player’s response first (${revealedCount} of ${responses.length} shown).`}
        </p>
      )}
      <button className={"wide" + (game.reveal ? " on" : "")} disabled={!game.reveal && !(timeUp && allRevealed)} onClick={() => onAction("reveal")}>
        {game.reveal ? "Hide final answer" : "Reveal final answer"}
      </button>
      <div className="controller-answer">
        <span>Correct response</span>
        {game.activeQuestion?.question?.answer}
      </div>
      {game.players.map((p) => {
        const r = responses.find((x) => x.playerId === p.id);
        return (
          <div className="judgement" key={p.id}>
            <h2>
              {p.name} <small>{r ? (r.revealed ? "Shown on screen" : "Submitted") : timeUp ? "No response" : "Waiting"}</small>
            </h2>
            {r && (
              <>
                <p>Wager: <b>${r.wager}</b></p>
                <button className="wide" disabled={!timeUp || (r.revealed && game.reveal)} onClick={() => onAction("revealFinalPlayer", { playerId: p.id })}>
                  {r.revealed ? "Hide response" : "Reveal response on screen"}
                </button>
                {r.revealed && <p className="final-response">{r.response}</p>}
                {game.activeQuestion?.judged?.includes(p.id) ? <p className="muted">Judged · use the player tools below to fix a score</p> : (
                  <div className="verdict">
                    <button disabled={!timeUp} onClick={() => onAction("score", { playerId: p.id, amount: r.wager })}>Correct +${r.wager}</button>
                    <button disabled={!timeUp} onClick={() => onAction("score", { playerId: p.id, amount: -r.wager })}>Incorrect −${r.wager}</button>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </>
  );
}
function FinalPlayer({ game, playerId, p }) {
  const [wager, setWager] = useState(""),
    [response, setResponse] = useState(""),
    [error, setError] = useState(""),
    [confirming, setConfirming] = useState(false);
  const submitted = game.finalResponses.find((x) => x.playerId === playerId);
  if (submitted && game.hostless && game.reveal)
    return <div className="status-card"><p>The answer was <b>{game.activeQuestion?.question?.answer}</b></p><p className={submitted.correct ? "final-correct" : "final-incorrect"}>{submitted.correct ? `Correct! +$${submitted.wager}` : `Incorrect. −$${submitted.wager}`}</p></div>;
  if (submitted)
    return (
      <p className="status-card">
        Response locked in · wager ${submitted.wager}
        {!game.hostless && game.finalTimeUp && <><br />{submitted.revealed ? "Your response is on the main screen." : "Waiting for the host to reveal responses."}</>}
      </p>
    );
  // After the two above: someone who wagered everything and missed is at $0 by now, but they did play.
  if (p.score < 1)
    return <p className="status-card">You need a positive score to play Final Jeoparty.</p>;
  if (game.finalTimeUp || game.reveal)
    return <p className="status-card">Time’s up! No response was locked in.</p>;
  const hold = (on) => socket.emit("player:holdClock", { code: game.code, playerId, hold: on });
  const ask = () => {
    if (!response.trim()) return setError("Type your response first.");
    setError(""); setConfirming(true); hold(true);
  };
  const cancel = () => { setConfirming(false); hold(false); };
  const submit = () =>
    socket.emit(
      "player:finalSubmit",
      { code: game.code, playerId, wager, response },
      (r) => { if (!r.ok) { setError(r.error); cancel(); } },
    );
  return (
    <div className="final-form">
      <label className="field">
        <span>Wager ($0 to ${Math.max(0, p.score).toLocaleString()})</span>
        <input
          type="number"
          inputMode="numeric"
          min="0"
          max={Math.max(0, p.score)}
          placeholder="0"
          value={wager}
          onChange={(e) => setWager(e.target.value)}
        />
      </label>
      <label className="field">
        <span>Your response</span>
        <textarea
          value={response}
          onChange={(e) => setResponse(e.target.value)}
          placeholder="Type your response"
        />
      </label>
      <button className="primary" onClick={ask}>
        Lock in response
      </button>
      {error && <p className="notice">{error}</p>}
      {confirming && <ConfirmSubmit game={game} playerId={playerId} answer={response} onConfirm={submit} onCancel={cancel} />}
    </div>
  );
}
// The wager starts blank, with the minimum as a placeholder: typing 100 after a filled-in "5" made it 5100, which
// the server takes as the most they can wager.
function DailyWager({ game, playerId, player }) {
  const [wager,setWager]=useState(""); const max=Math.max(player.score,...(game.board||[]).flatMap((c)=>c.questions.map((q)=>q.value||0)),5)
  if(game.activeQuestion.judged?.includes(playerId) || game.reveal) return <><p className="status-card">Answer locked in</p><p className="player-status">{game.reveal ? "Answer revealed" : "Waiting for the ruling"}</p></>
  if(game.activeQuestion.dailyReady) return <><p className="status-card">Wager locked: ${game.activeQuestion.dailyWager.toLocaleString()}</p><p className="player-status">{game.buzzedPlayer ? "You buzzed in." : game.buzzerOpen ? "Buzz in!" : game.hostless ? "Your buzzer opens in 10 seconds." : "Waiting for the host to open your buzzer."}</p><button className={"buzzer " + (game.buzzerOpen ? "ready" : "")} disabled={!!game.buzzedPlayer || !game.buzzerOpen} onClick={()=>socket.emit("player:buzz",{code:game.code,playerId})}>BUZZ!</button></>
  return <div className="final-form"><p className="daily-title">Daily Double!</p><label className="field"><span>Wager ($5 to ${max.toLocaleString()})</span><input type="number" inputMode="numeric" min="5" max={max} placeholder="5" value={wager} onChange={e=>setWager(e.target.value)}/></label><button className="primary" onClick={()=>socket.emit("player:dailyWager",{code:game.code,playerId,wager})}>Lock wager</button></div>
}
function HostlessBoard({ game, playerId }) {
  const chooser=game.players.find((player)=>player.id===game.turnPlayerId), canSelect=chooser?.id===playerId;
  return <div className="hostless-board"><p className={"player-status" + (canSelect ? " is-you" : "")}>{canSelect ? "Your turn — pick a clue" : `${chooser?.name || "Another player"} is picking a clue`}</p><div className="board" style={{ "--cols-small": Math.min(3, game.board.length) }}>{game.board.map((category,categoryIndex)=><div className="column" key={categoryIndex}><div className="cat"><span>{category.name}</span></div>{category.questions.map((question,questionIndex)=><button key={question.id} disabled={question.used || !canSelect} className={question.used ? "used" : ""} aria-label={question.used ? `${category.name} $${question.value}, already played` : `${category.name} for $${question.value}`} onClick={()=>socket.emit("player:select",{code:game.code,playerId,categoryIndex,questionIndex})}>{question.used ? "" : <span className="value">${question.value.toLocaleString()}</span>}</button>)}</div>)}</div></div>
}
function HostlessAnswer({ game, playerId }) {
  const [response,setResponse]=useState(""), [confirming,setConfirming]=useState(false), [sent,setSent]=useState(false);
  const hold=(on)=>socket.emit("player:holdClock",{code:game.code,playerId,hold:on});
  const ask=()=>{ if(confirming || sent) return; setConfirming(true); hold(true); };
  const cancel=()=>{ setConfirming(false); hold(false); };
  // One answer per clue: the server ignores any more, and the button stops offering them.
  const send=()=>{ if(sent) return; setSent(true); setConfirming(false); socket.emit("player:answer",{code:game.code,playerId,response}); };
  if(sent) return <><p className="status-card">Answer locked in</p><p className="player-status">Checking your response…</p></>;
  return <div className="final-form">
    <label className="field"><span>You buzzed in — type your response</span><input autoFocus={!confirming} autoComplete="off" autoCapitalize="off" enterKeyHint="send" value={response} onChange={(event)=>setResponse(event.target.value)} placeholder="Your response" onKeyDown={(event)=>{ if(event.key==='Enter'){ event.preventDefault(); ask(); } }}/></label>
    <button className="primary" onClick={ask}>Submit response</button>
    {confirming && <ConfirmSubmit game={game} playerId={playerId} answer={response} onConfirm={send} onCancel={cancel} />}
  </div>
}
function Player({ game, playerId }) {
  const p = game.players.find((p) => p.id === playerId);
  const buzzed = game.players.find((p) => p.id === game.buzzedPlayer),
    hasTurn = game.answeringPlayerId === playerId,
    chooser = game.players.find((p) => p.id === game.turnPlayerId),
    judged = !!game.activeQuestion?.judged?.includes(playerId),
    lockedOut = game.incorrectPlayerIds?.includes(playerId) || (judged && !game.reveal);
  const signal = game.lastEvent?.playerId === playerId ? game.lastEvent.type : "";
  const personalBuzzTime = game.buzzTimes?.[playerId];
  const canRecordBuzz = !game.activeQuestion?.dailyDouble && game.buzzInputDeadline > game.serverNow && personalBuzzTime == null && !lockedOut;
  const [showPersonalBuzzTime, setShowPersonalBuzzTime] = useState(false);
  useClueMusic(game.buzzerOpen || game.status === "final" || game.fastMoney?.phase === "playing");
  useEffect(() => {
    if (personalBuzzTime == null) { setShowPersonalBuzzTime(false); return; }
    setShowPersonalBuzzTime(true);
    const timeout = setTimeout(() => setShowPersonalBuzzTime(false), 5000);
    return () => clearTimeout(timeout);
  }, [personalBuzzTime]);
  useEffect(() => { if(signal === "correct") tone(880,.28); if(signal === "incorrect") tone(150,.35); if(signal === "daily") playDailyDouble(); if(game.lastEvent?.type === "reveal") tone(1047,.55,"sine",.16); }, [game.lastEvent?.at]);
  if (!p) return <main className="player table-jeopardy"><p className="status-card">You’re no longer in this game.</p></main>;
  const clue = game.activeQuestion && !game.activeQuestion.final ? game.activeQuestion.question : null;
  return (
    <main className={`player table-jeopardy ${signal === "correct" ? "signal-correct" : signal === "incorrect" ? "signal-incorrect" : ""}`}>
      <header className="player-bar">
        <Brand text="JEOPARTY!" />
        <span className="player-name">{p.name}</span>
      </header>
      <div className={"player-score" + (p.score < 0 ? " is-negative" : "")}>{dollars(p.score)}</div>
      <Coach game={game} coach={JEOPARTY_COACH} place="phone" playerId={playerId} />
      {clue && !game.activeQuestion.dailyDouble && <p className="player-clue-meta">{clue.category} · ${clue.value?.toLocaleString()}</p>}
      {game.status === "lobby" ? (
        <p className="player-status">{game.hostless ? "Waiting for the game to start…" : "Waiting for the host to start…"}</p>
      ) : game.status === "fastmoney" ? (
        <FastMoneyPlayer game={game} playerId={playerId} />
      ) : game.status === "final" ? (
        <FinalPlayer game={game} playerId={playerId} p={p} />
      ) : game.tutorial?.step === "done" ? null : !game.activeQuestion && game.hostless ? <HostlessBoard game={game} playerId={playerId} /> : !game.activeQuestion ? (
        <p className="player-status">
          {chooser ? (chooser.id === playerId ? "Your turn to pick a clue" : `${chooser.name} is picking a clue`) : "Waiting for the first turn…"}
        </p>
      ) : game.hostless && hasTurn ? <HostlessAnswer game={game} playerId={playerId} /> : game.activeQuestion?.dailyDouble ? (
        game.activeQuestion.dailyPlayerId===playerId ? <DailyWager game={game} playerId={playerId} player={p}/> : <p className="player-status">A Daily Double is in play.</p>
      ) : (
        <>
          <p className="player-status">
            {game.reveal
              ? "Answer revealed"
              : showPersonalBuzzTime
              ? `You buzzed in at ${formatBuzzTime(personalBuzzTime)}`
              : lockedOut
              ? "Locked out — wait for the next clue"
              : buzzed
                  ? buzzed.id === playerId
                    ? "Waiting for the host to judge"
                    : `${buzzed.name} buzzed in at ${formatBuzzTime(game.buzzedAtMs)}`
                  : game.buzzerOpen
                    ? "Buzz in!"
                    : game.hostless
                      ? "Buzzers open in 10 seconds"
                      : "Wait for the host to open buzzers"}
          </p>
          <button
            className={"buzzer " + (game.buzzerOpen ? "ready" : "")}
            disabled={lockedOut || judged || game.reveal || (!game.buzzerOpen && !canRecordBuzz)}
            onClick={() => { tone(420,.1,"square"); socket.emit("player:buzz", { code: game.code, playerId }); }}
          >
            BUZZ!
          </button>
        </>
      )}
      {game.status === "playing" && !game.tutorial && <SkipVote game={game} playerId={playerId} />}
    </main>
  );
}
function SkipTally({ game }) {
  const votes = game.skipVotes || [];
  if (game.activeQuestion?.dailyDouble || game.reveal || !votes.length) return null;
  const needed = game.players.filter((player) => player.connected && !game.incorrectPlayerIds?.includes(player.id));
  const count = needed.filter((player) => votes.includes(player.id)).length;
  return <p className="status-note">{count} of {needed.length} players voted to skip this clue. It skips when everyone votes.</p>;
}
function SkipVote({ game, playerId }) {
  const active = game.activeQuestion;
  // A player who missed the clue has no say in skipping it, so they get no button.
  if (!active || active.final || active.dailyDouble || game.reveal || game.incorrectPlayerIds?.includes(playerId)) return null;
  const votes = game.skipVotes || [];
  const needed = game.players.filter((player) => player.connected && !game.incorrectPlayerIds?.includes(player.id));
  const voted = votes.includes(playerId);
  const count = needed.filter((player) => votes.includes(player.id)).length;
  return (
    <div className="skip-vote">
      <button className={"skip-button" + (voted ? " voted" : "")} aria-pressed={voted} onClick={() => socket.emit("player:skip", { code: game.code, playerId })}>
        {voted ? "Undo skip" : "Skip clue"}
      </button>
      <small>{count} of {needed.length} want to skip{voted && count < needed.length ? " · waiting for everyone" : ""}</small>
    </div>
  );
}
// Opened from a QR code (?join=CODE), the code is already filled in and only the name is asked for.
function Join({ onJoined, initialError, presetCode = "" }) {
  const [code, setCode] = useState(presetCode),
    [editCode, setEditCode] = useState(!presetCode),
    [name, setName] = useState(sessionStorage.playerName || ""),
    [error, setError] = useState(initialError || ""),
    [busy, setBusy] = useState(false);
  const join = (event) => {
    event.preventDefault();
    tone(1,.01,"sine",.001); setBusy(true); setError("");
    socket.timeout(firstContactMs(8000)).emit("player:join", { code: code.trim(), name, returningPlayerId: sessionStorage.playerId, rejoinKey: sessionStorage.rejoinKey }, (err, r) => {
      setBusy(false);
      if (err) return setError("Couldn’t reach the game server. Check your connection and try again.");
      if (r.ok) { sessionStorage.rejoinKey = r.rejoinKey; return onJoined(r.game, r.playerId); }
      setError(r.error === "Game not found" ? `There’s no game with the code ${code.trim() || "—"}. Check the code on the main screen.` : r.error);
      if (r.error === "Game not found") setEditCode(true);
    });
  };
  return (
    <main className="join">
      <Brand text="GAME NIGHT" />
      <h1>{editCode ? "Join a game" : "What’s your name?"}</h1>
      <form onSubmit={join}>
        {!editCode && (
          <p className="join-code-line">
            Joining game <Flap className="code-chip" text={code} label={`code ${code}`} />
            <button type="button" className="link-btn" onClick={() => setEditCode(true)}>Different code?</button>
          </p>
        )}
        {editCode && <div className="field">
          <label className="label" htmlFor="join-code">Game code</label>
          <CodeEntry id="join-code" value={code} onChange={setCode} autoFocus={!presetCode} />
        </div>}
        <label className="field">
          <span>Your name</span>
          <input
            autoFocus={!editCode}
            enterKeyHint="go"
            value={name}
            maxLength="20"
            autoComplete="nickname"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button className="primary" disabled={busy}>
          {busy ? "Joining…" : "Join game"}
        </button>
      </form>
      {error && <p className="notice" role="alert">{error}</p>}
      <p className="muted">Jeoparty! takes up to 6 players, Spin &amp; Solve 6 (or 12 in teams), Fib or Fact and Price Check 8, Pin Drop, Anime Clue Drop and Shortest Clip 10, Survey Says!, Tip of the Tongue, Red Herring, Great Minds, Odd One Out, Populous and Deep Cut 12, and Word Budget 16. You can join after a game starts, except in Red Herring and Odd One Out, where everyone is dealt in at the start.</p>
      <a className="back-link" href="./"><Arrow back /> Game Night</a>
    </main>
  );
}
function EndGame({ game, host, display = false }) {
  const ranked=[...game.players].sort((a,b)=>b.score-a.score), top=ranked.slice(0,3), rest=ranked.slice(3);
  const place=(p)=>1+ranked.filter((q)=>q.score>p.score).length; // tied scores share a place
  const title=!ranked.length ? "Final standings" : ranked[1]?.score===ranked[0].score ? "It’s a tie!" : `${ranked[0].name} wins!`;
  return (
    <main className="end table-jeopardy">
      {display && <SoundToggle />}
      <Brand text="JEOPARTY!" />
      <h1><Flap text={title} wrap intro /></h1>
      <ol className="podium">{top.map((p)=><li className={`place place-${place(p)}`} key={p.id}><span className="rank">{place(p)}</span><b>{p.name}</b><Flap className="money" text={dollars(p.score)} intro /></li>)}</ol>
      {rest.length>0&&<ol className="remaining-players" start="4">{rest.map((p)=><li key={p.id} style={{ counterSet: `rank ${place(p)}` }}><span>{p.name}</span><Money value={dollars(p.score)} /></li>)}</ol>}
      {host ? (
        <button className="primary" onClick={() => { sessionStorage.removeItem("displayCode"); location.assign("./"); }}>
          New game
        </button>
      ) : (
        <div className="player-end"><p>Thanks for playing!</p><button className="primary" onClick={()=>{clearPlayerSession();location.assign("./")}}>Join another game</button></div>
      )}
    </main>
  );
}
// ---------- Back to settings ----------
const CLOSED_MESSAGE = "That game was closed to change the settings. Scan the new QR code, or enter the new code to join again.";
const KICKED_MESSAGE = "You were removed from that game. To play again, enter its code with a new name.";
// The server closes a room nobody has played in for hours (reason "idle"; ROOM_IDLE_MS in server/index.js).
const IDLE_MESSAGE = "That game was closed after hours without play. Ask the host to start a new one, then enter its code.";
const closedMessage = (reason) => (reason === "idle" ? IDLE_MESSAGE : CLOSED_MESSAGE);
// A screen reconnects and its room is gone without having been closed: the game server restarted (an update, or
// Render putting it to sleep) and games live only in its memory. Each screen says so and what to do next.
const RESTART_MESSAGE = "The game server restarted, so that game was lost. When the host starts a new lobby, join with its new code.";
const RESTART_NOTE_TV = "The game server restarted, so that game was lost. Your settings are still here: create a new lobby, and everyone joins with its new code.";
const RESTART_NOTE_CONTROLLER = "The game server restarted, so that game was lost. Create a new lobby on the TV, then open the host controller from it.";
const controllerClosedNote = (reason) => reason === "idle"
  ? "That game was closed after hours without play. Start a new lobby on the TV, then open the host controller from it."
  : "That game was closed to change the settings. Open the host controller again from the new lobby on the TV.";
let pairingNow = false; // a phone is trading the TV's one-time QR code for the host key (host:join)
const PAIR_USED = "That QR code has already been used or has run out. On the TV, press “Host controls” for a fresh one and scan it again.";
const NO_HOST_KEY = "Only the host’s screens can run a game. On the TV, press “Host controls” and scan its QR code with your phone, or scan “Use your phone as the controller” on a controller that’s already open.";
// Back to the game's settings, from the lobby or after starting by mistake. It ends this room: every phone is sent
// back to the join screen, and creating the lobby again makes a new room with a new code.
function BackToSettings({ game, place, onClosed }) {
  const dialog = useRef(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const players = game.players.length;
  const close = () => {
    setBusy(true); setError("");
    socket.timeout(6000).emit("host:close", { code: game.code }, (err, r) => {
      setBusy(false);
      if (err || !r?.ok) { setError("Couldn’t reach the game server. Check the connection and try again."); if (!dialog.current?.open) dialog.current?.showModal(); return; }
      dialog.current?.close();
      onClosed();
    });
  };
  // An empty lobby goes straight back; anything else asks first.
  const ask = () => (players || game.status !== "lobby" ? dialog.current?.showModal() : close());
  const what = game.status === "lobby" ? "This closes the lobby" : game.status === "complete" ? "This closes the finished game" : "This ends the game in progress";
  const who = !players ? "" : ` and sends ${players === 1 ? "the player" : players === 2 ? "both players" : `all ${players} players`} back to the join screen`;
  return (
    <>
      <button className={`back-to-settings is-${place}`} disabled={busy} onClick={ask}><Arrow back /> Back to settings</button>
      <dialog ref={dialog} className="confirm confirm-dialog" aria-labelledby="back-to-settings-title">
        <h2 id="back-to-settings-title">Go back to the settings?</h2>
        <p>{what}{who}. When you create the lobby again, it gets a new code and QR code.</p>
        {error && <p className="notice" role="alert">{error}</p>}
        <div className="confirm-buttons">
          <button className="secondary" onClick={() => dialog.current.close()}>{game.status === "playing" ? "Keep playing" : "Stay here"}</button>
          <button className="primary" disabled={busy} onClick={close}>{busy ? "Closing…" : "End it and go back"}</button>
        </div>
      </dialog>
    </>
  );
}
// The host controller on the host's phone: a QR code with the room code and the host's key. It's only on the
// controller, never on the TV the players can see, and stays folded until the host opens it.
function ControllerOnPhone({ code }) {
  const base = useJoinBase(), token = sessionStorage.hostToken;
  if (!token) return null;
  return (
    <details className="controller-phone">
      {/* Styled as the Back to settings button above it, so each game's controller colours it the same way. */}
      <summary className="back-to-settings is-controller">Use your phone as the controller</summary>
      <figure className="qr-card">
        <QRCode value={`${base}?controller#key=${code}.${token}`} label="QR code that opens this host controller on a phone" />
        <figcaption>Scan with your phone</figcaption>
        <p>Only the host should scan this. Any phone that does can run the game.</p>
      </figure>
    </details>
  );
}
const SETUPS = { jeopardy: Setup, survey: SurveySetup, wheel: WheelSetup, fib: FibSetup, price: PriceSetup, tongue: TongueSetup, budget: BudgetSetup, herring: HerringSetup, minds: MindsSetup, oddone: OddSetup, pindrop: PinDropSetup, anime: AnimeSetup, hits: HitsSetup, populous: PopulousSetup, deepcut: DeepCutSetup };

function App() {
  const params = new URLSearchParams(location.search),
    host = params.has("host"),
    controller = params.has("controller"),
    joining = params.has("join"),
    joinCode = (params.get("join") || "").trim().toUpperCase().slice(0, 6);
  // Choosing a game to set up starts fresh, rather than reopening a game this tab hosted earlier.
  if (host && params.has("game")) sessionStorage.removeItem("displayCode");
  // A QR code for a different game replaces this phone's saved session instead of reconnecting to the old one.
  if (joinCode && sessionStorage.gameCode && sessionStorage.gameCode !== joinCode) clearPlayerSession();
  // The host controller's "on your phone" QR code carries the room and the host's key after the #, which never
  // reaches a server. Keep them for this tab and take them out of the address bar.
  const handedKey = controller && location.hash.match(/^#key=([A-Z0-9]+)\.([\w-]+)$/);
  if (handedKey) { sessionStorage.hostCode = handedKey[1]; sessionStorage.hostToken = handedKey[2]; history.replaceState({}, "", "?controller"); }
  // The TV's "Host controls" QR code carries a one-time pairing token instead, traded for the key on host:join.
  const pairing = controller && location.hash.match(/^#pair=([A-Z0-9]+)\.([\w-]+)$/);
  if (pairing) { sessionStorage.hostCode = pairing[1]; sessionStorage.pairToken = pairing[2]; sessionStorage.removeItem("hostToken"); history.replaceState({}, "", "?controller"); }
  // Scanning again while the controller is already open in this tab only changes the #, which doesn't reload the page.
  useEffect(() => {
    if (!controller) return;
    const rescan = () => { if (/^#(key|pair)=/.test(location.hash)) location.reload(); };
    window.addEventListener("hashchange", rescan);
    return () => window.removeEventListener("hashchange", rescan);
  }, [controller]);
  const [game, setGame] = useState(null),
    [playerId, setPlayerId] = useState(sessionStorage.playerId),
    [connected, setConnected] = useState(socket.connected),
    [joinError, setJoinError] = useState(""),
    [controllerNote, setControllerNote] = useState(""),
    [tvNote, setTvNote] = useState(""),
    // The game this TV is set up for. Its setup screen stays mounted (hidden) during the game, so going back to
    // the settings finds every choice as the host left it.
    [pick, setPick] = useState(() => (host ? params.get("game") : null)),
    [restoring, setRestoring] = useState(() =>
      host ? Boolean(sessionStorage.displayCode) : controller ? true : Boolean(sessionStorage.playerId && sessionStorage.gameCode));
  const gameCode = useRef(null), gameKind = useRef(null), lastFail = useRef(null), hostTaps = useRef({});
  gameCode.current = game?.code;
  gameKind.current = game ? game.kind || "jeopardy" : gameKind.current;
  useWakeLock(!!game && game.status !== "complete");
  // The host closed the room (from this screen or the other host screen).
  const roomClosed = useRef(null);
  roomClosed.current = (reason) => {
    if (host) {
      sessionStorage.removeItem("displayCode");
      lastFail.current?.(""); // the setup's "Creating…" button is ready again
      setPick((current) => current || gameKind.current);
      setGame(null);
    } else if (controller) {
      sessionStorage.removeItem("hostCode");
      setControllerNote(controllerClosedNote(reason));
      setGame(null);
    } else {
      leaveRoomKeepName(); setPlayerId(undefined); setGame(null);
      setJoinError(closedMessage(reason));
      history.replaceState({}, "", location.pathname);
    }
  };
  useEffect(() => { document.body.classList.toggle("is-tv", host && !!game); }, [host, !!game]);
  useEffect(() => {
    // Re-attach this device to its game whenever the connection is (re)established or the page wakes up.
    // Phones drop the socket when locked or backgrounded; without this they stop receiving updates.
    const resync = () => {
      if (host || controller) {
        // The room code alone isn't enough: the server only lets a screen run the game with the host's key, which
        // the TV got from host:create and the controller got from the TV (a copy of its sessionStorage, or ControllerOnPhone).
        const code = gameCode.current || (host ? sessionStorage.displayCode : sessionStorage.hostCode), hostToken = sessionStorage.hostToken;
        const pairToken = !host && !hostToken ? sessionStorage.pairToken : undefined;
        // Loading the page fires both pageshow and connect: a one-time pairing token must only go out once.
        if (pairToken && pairingNow) return;
        if (!code || !(hostToken || pairToken)) {
          if (controller) setControllerNote(NO_HOST_KEY);
          return setRestoring(false);
        }
        if (pairToken) pairingNow = true;
        socket.timeout(5000).emit("host:join", { code, display: host, hostToken, pairToken }, (err, r) => {
          if (pairToken) pairingNow = false;
          if (err) return socket.disconnect().connect();
          if (pairToken) sessionStorage.removeItem("pairToken"); // it works once either way
          if (r.ok) { if (r.hostToken) sessionStorage.hostToken = r.hostToken; setGame(r.game); }
          else if (controller && r.denied && pairToken) setControllerNote(PAIR_USED);
          else if (host) { sessionStorage.removeItem("displayCode"); lastFail.current?.(""); setGame(null); if (!r.closed) setTvNote(RESTART_NOTE_TV); else if (r.reason === "idle") setTvNote(IDLE_MESSAGE); }
          else if (r.closed) { sessionStorage.removeItem("hostCode"); setControllerNote(controllerClosedNote(r.reason)); }
          else if (r.denied) setControllerNote(NO_HOST_KEY);
          else { sessionStorage.removeItem("hostCode"); setControllerNote(RESTART_NOTE_CONTROLLER); }
          setRestoring(false);
        });
        return;
      }
      const id = sessionStorage.playerId, code = sessionStorage.gameCode;
      if (!id || !code) return setRestoring(false);
      socket.timeout(5000).emit("player:join", { code, returningPlayerId: id, rejoinKey: sessionStorage.rejoinKey }, (err, r) => {
        if (err) return socket.disconnect().connect();
        if (r.ok && r.rejoined) { setPlayerId(r.playerId); setGame(r.game); }
        else {
          leaveRoomKeepName(); setPlayerId(undefined); setGame(null);
          setJoinError(r.closed ? closedMessage(r.reason) : RESTART_MESSAGE);
        }
        setRestoring(false);
      });
    };
    const onConnect = () => { setConnected(true); resync(); };
    const onDisconnect = () => setConnected(false);
    const wake = () => {
      if (document.visibilityState === "hidden") return;
      if (!socket.connected) socket.connect(); else resync();
    };
    // Removed from the room (Host tools' Kick or Remove): say so on the join screen, rather than going quietly home.
    const kicked = () => {
      clearPlayerSession(); setPlayerId(undefined); setGame(null);
      setJoinError(KICKED_MESSAGE);
      history.replaceState({}, "", location.pathname);
    };
    const closed = (info) => roomClosed.current(info?.reason);
    socket.on("game:update", setGame);
    socket.on("player:kicked", kicked);
    socket.on("game:closed", closed);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("pageshow", wake);
    window.addEventListener("online", wake);
    document.addEventListener("resume", wake);
    if (socket.connected) onConnect();
    return () => {
      socket.off("game:update", setGame); socket.off("player:kicked", kicked); socket.off("game:closed", closed);
      socket.off("connect", onConnect); socket.off("disconnect", onDisconnect);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("pageshow", wake);
      window.removeEventListener("online", wake);
      document.removeEventListener("resume", wake);
    };
  }, []);
  const action = (action, payload = {}) => {
    // A double tap on a ruling sends it once (the server ignores repeats too; see server/taps.js), and each ruling
    // carries the turn it was meant for, so the server can ignore one sent from an out-of-date screen.
    if (repeatHostTap(hostTaps.current, action, payload, Date.now())) return;
    socket.emit("host:action", { code: game.code, action, payload: game.rulingTurn != null ? { ...payload, turn: game.rulingTurn } : payload });
  };
  const banner = game && !connected && <div className="connection-banner" role="status">Reconnecting…</div>;
  const create = (config, fail) => {
    lastFail.current = fail;
    socket.timeout(firstContactMs(10000)).emit("host:create", config, (err, r) => {
      if (err) return fail("Couldn’t reach the game server. Check your connection and try again.");
      if (!r?.ok) return fail(r?.error || "Couldn’t create the game.");
      sessionStorage.displayCode = r.code; sessionStorage.hostToken = r.hostToken;
      setTvNote(""); setGame(r.game);
      history.replaceState({}, "", "?host");
    });
  };
  const HostSetup = host && SETUPS[pick];
  // Always the first child, so the setup keeps its state while hidden behind the game.
  const setupSlot = HostSetup ? <div hidden={!!game || restoring}><HostSetup onCreate={create} /></div> : null;
  const dock = game && (host || controller) && <>
    <BackToSettings game={game} place={host ? "tv" : "controller"} onClosed={() => roomClosed.current()} />
    {controller && <ControllerOnPhone code={game.code} />}
  </>;
  const note = host && !game && !restoring && tvNote && (
    <div className="connection-banner server-note" role="status">{tvNote}<button type="button" onClick={() => setTvNote("")}>OK</button></div>
  );
  return <>{!game && <ServerWaking />}{note}{setupSlot}{dock}<ScreenGuard>{renderScreen()}</ScreenGuard></>;

  function renderScreen() {
  if (!game) {
    if (restoring || controller)
      return <main className="join"><Brand text="GAME NIGHT" />{controllerNote && !restoring && <p className="player-status" role="status">{controllerNote}</p>}{controller && !restoring ? <button className="primary" onClick={() => location.reload()}>Try again</button> : <p className="player-status">Reconnecting to your game…</p>}</main>;
    if (host) return HostSetup ? null : <Hub />;
    if (!joining && !joinError) return <Hub />;
    return (
      <Join
        initialError={joinError}
        presetCode={joinCode}
        onJoined={(g, p) => {
          sessionStorage.playerId = p;
          sessionStorage.gameCode = g.code;
          sessionStorage.playerName = g.players.find((player) => player.id === p)?.name || "";
          setPlayerId(p);
          setGame(g);
          history.replaceState({}, "", location.pathname);
        }}
      />
    );
  }
  if (game.kind === "anime") {
    if (game.status === "complete") return <>{banner}<AnimeEnd game={game} host={host || controller} display={host} onAction={action} playerId={playerId} /></>;
    if (controller) return <>{banner}<AnimeController game={game} onAction={action} /></>;
    if (host) return <>{banner}<AnimeDisplay game={game} onAction={action} /></>;
    return <>{banner}<AnimePlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "hits") {
    if (game.status === "complete") return <>{banner}<HitsEnd game={game} host={host || controller} display={host} onAction={action} playerId={playerId} /></>;
    if (controller) return <>{banner}<HitsController game={game} onAction={action} /></>;
    if (host) return <>{banner}<HitsDisplay game={game} onAction={action} /></>;
    return <>{banner}<HitsPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "populous") {
    if (game.status === "complete") return <>{banner}<PopulousEnd game={game} host={host || controller} display={host} onAction={action} playerId={playerId} /></>;
    if (controller) return <>{banner}<PopulousController game={game} onAction={action} /></>;
    if (host) return <>{banner}<PopulousDisplay game={game} onAction={action} /></>;
    return <>{banner}<PopulousPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "deepcut") {
    if (game.status === "complete") return <>{banner}<DeepCutEnd game={game} host={host || controller} display={host} onAction={action} playerId={playerId} /></>;
    if (controller) return <>{banner}<DeepCutController game={game} onAction={action} /></>;
    if (host) return <>{banner}<DeepCutDisplay game={game} onAction={action} /></>;
    return <>{banner}<DeepCutPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "oddone") {
    if (game.status === "complete") return <>{banner}<OddEnd game={game} host={host || controller} display={host} onAction={action} playerId={playerId} /></>;
    if (controller) return <>{banner}<OddController game={game} onAction={action} /></>;
    if (host) return <>{banner}<OddDisplay game={game} onAction={action} /></>;
    return <>{banner}<OddPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "minds") {
    if (game.status === "complete") return <>{banner}<MindsEnd game={game} host={host || controller} display={host} onAction={action} playerId={playerId} /></>;
    if (controller) return <>{banner}<MindsController game={game} onAction={action} /></>;
    if (host) return <>{banner}<MindsDisplay game={game} onAction={action} /></>;
    return <>{banner}<MindsPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "survey") {
    if (game.status === "complete") return <>{banner}<SurveyEnd game={game} host={host || controller} display={host} onAction={action} /></>;
    if (controller) return <>{banner}<SurveyController game={game} onAction={action} /></>;
    if (host) return <>{banner}<SurveyDisplay game={game} onAction={action} /></>;
    return <>{banner}<SurveyPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "wheel") {
    if (game.status === "complete") return <>{banner}<WheelEnd game={game} host={host || controller} display={host} onAction={action} /></>;
    if (controller) return <>{banner}<WheelController game={game} onAction={action} /></>;
    if (host) return <>{banner}<WheelDisplay game={game} onAction={action} /></>;
    return <>{banner}<WheelPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "fib") {
    if (game.status === "complete") return <>{banner}<FibEnd game={game} host={host || controller} display={host} onAction={action} /></>;
    if (controller) return <>{banner}<FibController game={game} onAction={action} /></>;
    if (host) return <>{banner}<FibDisplay game={game} onAction={action} /></>;
    return <>{banner}<FibPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "price") {
    if (game.status === "complete") return <>{banner}<PriceEnd game={game} host={host || controller} display={host} onAction={action} /></>;
    if (controller) return <>{banner}<PriceController game={game} onAction={action} /></>;
    if (host) return <>{banner}<PriceDisplay game={game} onAction={action} /></>;
    return <>{banner}<PricePlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "tongue") {
    if (game.status === "complete") return <>{banner}<TongueEnd game={game} host={host || controller} display={host} onAction={action} /></>;
    if (controller) return <>{banner}<TongueController game={game} onAction={action} /></>;
    if (host) return <>{banner}<TongueDisplay game={game} onAction={action} /></>;
    return <>{banner}<TonguePlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "budget") {
    if (game.status === "complete") return <>{banner}<BudgetEnd game={game} host={host || controller} display={host} onAction={action} /></>;
    if (controller) return <>{banner}<BudgetController game={game} onAction={action} /></>;
    if (host) return <>{banner}<BudgetDisplay game={game} onAction={action} /></>;
    return <>{banner}<BudgetPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "herring") {
    if (game.status === "complete") return <>{banner}<HerringEnd game={game} host={host || controller} display={host} onAction={action} /></>;
    if (controller) return <>{banner}<HerringController game={game} onAction={action} /></>;
    if (host) return <>{banner}<HerringDisplay game={game} onAction={action} /></>;
    return <>{banner}<HerringPlayer game={game} playerId={playerId} /></>;
  }
  if (game.kind === "pindrop") {
    if (game.status === "complete") return <>{banner}<PinDropEnd game={game} host={host || controller} display={host} onAction={action} /></>;
    if (controller) return <>{banner}<PinDropController game={game} onAction={action} /></>;
    if (host) return <>{banner}<PinDropDisplay game={game} onAction={action} /></>;
    return <>{banner}<PinDropPlayer game={game} playerId={playerId} /></>;
  }
  if (game.status === "complete")
    return <>{banner}<EndGame game={game} host={host || controller} display={host} /></>;
  if (controller) return <>{banner}<Controller game={game} onAction={action} /></>;
  if (host)
    return (
      <>
        {banner}
        <Display game={game} host onAction={action} />
        {!game.hostless && <HostControls code={game.code} />}
      </>
    );
  return <>{banner}<Player game={game} playerId={playerId} /></>;
  }
}
createRoot(document.getElementById("root")).render(<App />);
