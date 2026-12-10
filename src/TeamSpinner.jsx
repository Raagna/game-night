// The team spinner for the team games' lobbies (server/teamSpin.js has the rules). On the TV: a wheel of everyone's
// names; each spin lands on one, which flips onto the next team's column on split-flap cells. "Spin all" deals the
// lot at once. Tap two names on different teams to swap them. The host controller shows the same teams and buttons
// without the wheel. Names can be added by hand for people without a phone; they only guess (a phone gives the clues).
//
// The server has already placed each name when the spin starts; the screens hide it from its team until the wheel
// stops. With reduced motion the wheel doesn't turn: the name lands straight away.
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Flap from "./Flap";
import { playPegs, pegTimes, SPIN_EASE } from "./wheel/sounds";
import { playDing } from "./survey/sounds";
import "./teamSpinner.css";

const SPIN_ANIM = 3200; // the wheel's turn; the server lets the next spin go a little sooner (SPIN_MS), so Spin works once it stops
const LANDED_MS = 1600; // the "NAME → TEAM" line stays up this long after the wheel stops
const DEAL_STEP = 110; // Spin all: each name flips onto its team this long after the one before
const reducedMotion = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const onTv = () => document.body.classList.contains("is-tv");
const playerOf = (game, id) => game.players.find((p) => p.id === id);
const nameOf = (game, id) => playerOf(game, id)?.name || "?";
const WHEEL_NAME = 12; // characters of a name that fit on a wedge

// Where the screen is with the latest landing: idle, spinning (the wheel turning to it), landed (the name shown
// going to its team), or dealing (Spin all, names flipping onto their teams one after another). A layout effect, so
// the frame where the new state has arrived but the wheel hasn't started (the name already off the wheel and on its
// team) is never painted.
function useSpinView(spin) {
  const seen = useRef(spin?.last?.seq ?? 0);
  const [view, setView] = useState({ phase: "idle", last: null, dealt: Infinity });
  useLayoutEffect(() => {
    const last = spin?.last;
    if (!last) { setView({ phase: "idle", last: null, dealt: Infinity }); return; }
    if (last.seq <= seen.current) return;
    seen.current = last.seq;
    const timers = [], reduced = reducedMotion();
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    if (last.all) {
      if (reduced) { setView({ phase: "idle", last, dealt: Infinity }); return; }
      setView({ phase: "dealing", last, dealt: 0 });
      last.landed.forEach((_, i) => later(150 + i * DEAL_STEP, () => setView((v) => (v.last === last ? { ...v, dealt: i + 1 } : v))));
      later(150 + last.landed.length * DEAL_STEP + 200, () => setView((v) => (v.last === last ? { phase: "idle", last, dealt: Infinity } : v)));
    } else {
      setView({ phase: reduced ? "landed" : "spinning", last, dealt: Infinity });
      if (!reduced) later(SPIN_ANIM, () => setView((v) => (v.last === last ? { ...v, phase: "landed" } : v)));
      later((reduced ? 0 : SPIN_ANIM) + LANDED_MS, () => setView((v) => (v.last === last ? { ...v, phase: "idle" } : v)));
    }
    return () => timers.forEach(clearTimeout);
  }, [spin?.last?.seq, !!spin?.last]);
  // Names the screens hold back from their teams for now.
  const hidden = new Set();
  if (view.phase === "spinning") hidden.add(view.last.playerId);
  if (view.phase === "dealing") view.last.landed.slice(view.dealt).forEach(({ playerId }) => hidden.add(playerId));
  return { ...view, hidden };
}

// The game as a phone should show it during a spin: a name isn't on its team until the wheel on the TV has landed on it,
// so nobody reads the result off their own phone first.
export function useLanded(game) {
  const { hidden } = useSpinView(game.spin);
  return hidden.size ? { ...game, teams: game.teams.map((team) => ({ ...team, members: team.members.filter((id) => !hidden.has(id)) })) } : game;
}

const point = (angle, radius) => [radius * Math.sin((angle * Math.PI) / 180), -radius * Math.cos((angle * Math.PI) / 180)];
// The wheel: one wedge per name, wedge i centred i × (360 / names) degrees clockwise from the pointer at the top.
// A spin turns it a few times round and stops with the landing name under the pointer.
function NameWheel({ game, ids, landing, lit }) {
  const n = Math.max(1, ids.length), size = 360 / n, R = 100;
  // A wheel is drawn afresh whenever its names change (after each landing), so it starts at 0 and turns to the landing
  // it's handed; a screen that loads mid-spin isn't handed one (see useSpinView).
  const rotation = useRef(0), seen = useRef(null);
  const [view, setView] = useState({ angle: 0, ms: 0 });
  useEffect(() => {
    if (!landing || landing.seq === seen.current) return;
    seen.current = landing.seq;
    const index = ids.indexOf(landing.playerId);
    if (index < 0) return;
    const target = -(index + (landing.jitter || 0)) * size, current = rotation.current;
    if (reducedMotion()) { rotation.current = target; setView({ angle: target, ms: 0 }); return; }
    const next = current + 4 * 360 + ((((target - current) % 360) + 360) % 360);
    rotation.current = next;
    setView({ angle: next, ms: SPIN_ANIM });
    if (onTv()) playPegs(pegTimes(next - current, size, SPIN_ANIM));
  }, [landing?.seq]);
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const font = n > 12 ? 7 : n > 8 ? 8.5 : 10;
  return (
    <div className="spin-wheel">
      <svg viewBox="-112 -124 224 236" aria-hidden="true">
        <defs>
          <radialGradient id={`${id}-hub`}><stop offset="0" stopColor="var(--steel-hi)" /><stop offset="1" stopColor="var(--steel-lo)" /></radialGradient>
        </defs>
        <circle r="108" className="spin-rim" />
        <g style={{ transform: `rotate(${view.angle}deg)`, transition: view.ms ? `transform ${view.ms}ms cubic-bezier(${SPIN_EASE.join(", ")})` : "none" }}>
          {ids.length <= 1 ? (
            <circle r={R} className={`spin-wedge is-0${lit && ids[0] === lit ? " is-lit" : ""}`} />
          ) : ids.map((pid, i) => {
            const center = i * size, [x1, y1] = point(center - size / 2, R), [x2, y2] = point(center + size / 2, R);
            return <path key={pid} d={`M0 0 L${x1} ${y1} A${R} ${R} 0 ${size > 180 ? 1 : 0} 1 ${x2} ${y2} Z`} className={`spin-wedge is-${i % 3}${lit === pid ? " is-lit" : ""}`} />;
          })}
          {ids.map((pid, i) => {
            const name = nameOf(game, pid).toUpperCase(), short = name.length > WHEEL_NAME ? `${name.slice(0, WHEEL_NAME - 1)}…` : name;
            return (
              <g key={pid} transform={`rotate(${i * size})`}>
                <text transform={`translate(0 ${-R * 0.56}) rotate(90)`} className={`spin-wedge-text${lit === pid ? " is-lit" : ""}`} fontSize={font} dominantBaseline="middle" textAnchor="middle">{short}</text>
              </g>
            );
          })}
          {ids.length > 1 && ids.map((pid, i) => { const [x, y] = point(i * size - size / 2, 96); return <circle key={pid} cx={x} cy={y} r="1.6" className="spin-peg" />; })}
          <circle r="15" fill={`url(#${id}-hub)`} />
          <circle r="5" className="spin-hub-lamp" />
        </g>
        <path d="M0 -90 L-8 -118 Q0 -123 8 -118 Z" className="spin-pointer" />
      </svg>
    </div>
  );
}

// The teams being spun into, as columns of flap names. Tap a name, then one on another team, to swap them.
function TeamColumns({ game, spin, hidden, selected, onPick, teamTag, compact }) {
  // The spin's teams, and any made since for someone who joined once the wheel was empty.
  const spun = spin?.teamIds || [], teamIds = [...spun, ...game.teams.filter((t) => !spun.includes(t.id) && t.members.length).map((t) => t.id)];
  return (
    <div className={`spin-teams${compact ? " is-compact" : ""}`} style={{ "--teams": teamIds.length }}>
      {teamIds.map((teamId) => {
        const team = game.teams.find((t) => t.id === teamId);
        if (!team) return null;
        const members = team.members.filter((id) => !hidden.has(id));
        return (
          <section key={teamId} className="spin-team" aria-label={team.name}>
            <h3>{teamTag?.(team)}<span>{team.name}</span></h3>
            <ul>
              {members.map((id) => {
                const p = playerOf(game, id), picked = selected === id;
                return (
                  <li key={id}>
                    <button type="button" className={`spin-name${picked ? " is-picked" : ""}${p?.noPhone ? " is-nophone" : ""}`} aria-pressed={picked} onClick={() => onPick(id)}
                      aria-label={`${nameOf(game, id)}${p?.noPhone ? " (no phone)" : ""}${picked ? ": picked, tap a name on another team to swap" : ": tap to swap with someone"}`}>
                      <Flap text={nameOf(game, id)} intro={!compact} />
                      {p?.noPhone && <small>No phone</small>}
                    </button>
                  </li>
                );
              })}
              {!members.length && <li className="spin-empty" aria-hidden="true">— — —</li>}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

// aim: how the game spins its teams ("Teams of two, a three when odd"). teamTag(team): the game's team badge.
// place: "tv" shows the wheel; "controller" shows only the teams and buttons.
export function TeamSpinner({ game, onAction, aim, teamTag, place = "tv", max }) {
  const spin = game.spin, tv = place === "tv";
  const view = useSpinView(spin);
  const [selected, setSelected] = useState(null);
  const landed = view.phase === "landed" && view.last && !view.last.all ? view.last : null;
  useEffect(() => { if (landed && onTv()) playDing(12); }, [landed?.seq]);
  useEffect(() => { if (selected && !playerOf(game, selected)) setSelected(null); }, [game.players]);
  if (!spin) return null;
  const pick = (id) => {
    if (!selected || selected === id) return setSelected(selected === id ? null : id);
    const same = game.teams.find((t) => t.members.includes(id))?.members.includes(selected);
    if (same) return setSelected(id);
    onAction("swapPlayers", { a: selected, b: id });
    setSelected(null);
  };
  const turning = view.phase === "spinning", left = spin.pool.length;
  // While it turns the wheel still holds the name it's landing on; after, only the names still to place.
  const ids = turning || landed ? spin.wheel : spin.pool;
  const teamName = (id) => game.teams.find((t) => t.id === id)?.name || "";
  const nextTeam = spin.teamIds[spin.next];
  return (
    <section className={`spinner is-${place}`} aria-label="Team spinner">
      <p className="spin-aim">{aim}{left ? ` · ${left} to place` : " · everyone has a team · tap a name, then one on another team, to swap them"}</p>
      <div className="spin-body">
        {tv && (
          <div className="spin-stage">
            {ids.length ? <NameWheel key={ids.join(",")} game={game} ids={ids} landing={turning ? view.last : null} lit={landed?.playerId} />
              : <div className="spin-wheel is-empty"><p>Everyone<br />has a team</p></div>}
            <p className="spin-landing" aria-live="polite">
              {landed ? <><Flap text={nameOf(game, landed.playerId)} /><span className="spin-arrow" aria-hidden="true">→</span><Flap text={teamName(landed.teamId)} /></>
                : turning ? <span className="spin-hint">Spinning…</span>
                : left ? <span className="spin-hint">Next name goes to {teamName(nextTeam)}</span> : null}
            </p>
          </div>
        )}
        {!tv && <p className="spin-landing is-small" aria-live="polite">{landed ? `${nameOf(game, landed.playerId)} → ${teamName(landed.teamId)}` : turning ? "Spinning…" : left ? `Next name goes to ${teamName(nextTeam)}` : null}</p>}
        <TeamColumns game={game} spin={spin} hidden={view.hidden} selected={selected} onPick={pick} teamTag={teamTag} compact={!tv} />
      </div>
      <div className="spin-buttons">
        {left ? (
          <>
            <button className="primary" disabled={turning} onClick={() => onAction("spinNext")}>{turning ? "Spinning…" : "Spin"}</button>
            <button className="secondary" disabled={turning} onClick={() => onAction("spinAll")}>Spin all</button>
          </>
        ) : (
          <>
            <button className="secondary" disabled={view.phase === "dealing"} onClick={() => onAction("spinStart")}>Spin again</button>
            <button className="primary" onClick={() => onAction("spinClose")}>Done</button>
          </>
        )}
        <AddName game={game} onAction={onAction} max={max} />
      </div>
    </section>
  );
}

// A name added by hand for someone without a phone. During a spin it goes onto the wheel.
function AddName({ game, onAction, max }) {
  const [name, setName] = useState("");
  const full = game.players.length >= max;
  const add = (e) => { e.preventDefault(); if (!name.trim() || full) return; onAction("addName", { name: name.trim() }); setName(""); };
  return (
    <form className="spin-add" onSubmit={add}>
      <input aria-label="Add a name for someone without a phone" placeholder={full ? "The game is full" : "Add someone without a phone"} maxLength="20" value={name} onChange={(e) => setName(e.target.value)} disabled={full} />
      <button className="secondary" disabled={!name.trim() || full}>Add</button>
    </form>
  );
}

// The lobby's way in: Spin for teams, and names added by hand for people without a phone (with a way to take them
// off again). While the spinner is up it has its own Add field, so this steps aside.
// hint: the lobby's line on how teams form, set at the start of the row. chips: list the hand-added names with a
// remove button (the controller; the TV lobbies put that button on each name's own row instead, with RemoveName).
export function SpinLobbyTools({ game, onAction, max, hint, chips = false }) {
  const added = game.players.filter((p) => p.noPhone);
  if (game.spin) return null;
  return (
    <div className="spin-tools">
      {hint && <p className="spin-hint-line">{hint}</p>}
      <button className="primary spin-open" disabled={!game.players.length} onClick={() => onAction("spinStart")}><WheelIcon />Spin for teams</button>
      <AddName game={game} onAction={onAction} max={max} />
      {chips && added.length > 0 && (
        <ul className="spin-added" aria-label="Added by hand (no phone: they guess, and a teammate with a phone gives the clues)" title="No phone: they guess, and a teammate with a phone gives the clues">
          {added.map((p) => (
            <li key={p.id}><span>{p.name}</span><button type="button" className="spin-remove" onClick={() => onAction("removeName", { playerId: p.id })} aria-label={`Remove ${p.name}`}>×</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The × on a hand-added name's row in a TV lobby.
export const RemoveName = ({ player, onAction }) => (
  <button type="button" className="spin-remove is-inline" onClick={() => onAction("removeName", { playerId: player.id })} aria-label={`Remove ${player.name}`} title={`Remove ${player.name}`}>×</button>
);

const WheelIcon = () => (
  <svg className="spin-icon" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="13" r="8.5" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M12 13V4.5M12 13l7.4 4.2M12 13l-7.4 4.2" stroke="currentColor" strokeWidth="1.8" />
    <path d="M9.5 1.5h5L12 5z" fill="currentColor" />
  </svg>
);

// A team counts its phones and the names added by hand; it needs two, one of them a phone to give the clues.
export const teamReady = (game, team) => {
  const players = team.members.map((id) => playerOf(game, id)).filter(Boolean);
  return players.filter((p) => p.connected || p.noPhone).length >= 2 && players.some((p) => p.connected);
};
