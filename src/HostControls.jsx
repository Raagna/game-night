import React, { useEffect, useRef, useState } from "react";
import { socket } from "./shared";
import { QRCode, useJoinBase } from "./JoinQR";

// "Host controls" on the TV: a QR code the host scans to run the game from their phone, or this computer's window.
// The TV is in full view of the players, so the code never carries the host key: it carries a pairing token the
// server lets work once, for two minutes (host:pair). The dialog fetches a new one before it runs out, and closes
// itself once a phone has paired.
export default function HostControls({ code, className = "controller-link", label = "Host controls", who = "host" }) {
  const dialog = useRef(null), base = useJoinBase();
  const [open, setOpen] = useState(false), [pair, setPair] = useState(null), [error, setError] = useState(""), [paired, setPaired] = useState(false);
  useEffect(() => {
    if (!open) return;
    let refresh, closeAfter, live = true;
    const fetchPair = () => socket.timeout(6000).emit("host:pair", { code, hostToken: sessionStorage.hostToken }, (err, r) => {
      if (!live) return;
      if (err || !r?.ok) { setPair(null); setError("Couldn’t get a code from the game server. Check the connection and try again."); return; }
      setError(""); setPair(r.pairToken);
      refresh = setTimeout(fetchPair, Math.max(10000, r.expiresIn - 15000));
    });
    const onPaired = (data) => {
      if (data?.code !== code) return;
      setPaired(true); setPair(null); clearTimeout(refresh);
      closeAfter = setTimeout(() => dialog.current?.close(), 2500);
    };
    setPaired(false); setPair(null); setError(""); fetchPair();
    socket.on("host:paired", onPaired);
    return () => { live = false; clearTimeout(refresh); clearTimeout(closeAfter); socket.off("host:paired", onPaired); };
  }, [open, code]);
  const openOnComputer = () => { sessionStorage.hostCode = code; window.open("?controller", "_blank"); dialog.current?.close(); };
  return (
    <>
      <a className={className} href="?controller" onClick={(event) => { event.preventDefault(); dialog.current?.showModal(); setOpen(true); }}>
        {label}
      </a>
      <dialog ref={dialog} className="confirm confirm-dialog host-pair" aria-labelledby="host-pair-title" onClose={() => setOpen(false)}>
        <h2 id="host-pair-title">{label}</h2>
        {paired ? (
          <p role="status">Your phone is the {who}’s controller now.</p>
        ) : (
          <>
            <p>Scan this with the {who}’s phone to run the game from it. The code works once and changes every two minutes, so it’s safe to show here.</p>
            <figure className="qr-card">
              {pair ? <QRCode value={`${base}?controller#pair=${code}.${pair}`} label={`QR code that opens the ${who}’s controller on a phone`} /> : <div className="qr qr-waiting" aria-hidden="true" />}
              <figcaption>{pair ? "Scan with your phone" : "Getting a code…"}</figcaption>
            </figure>
            {error && <p className="notice" role="alert">{error}</p>}
          </>
        )}
        <div className="confirm-buttons">
          <button className="secondary" onClick={openOnComputer}>Open on this computer</button>
          <button className="primary" onClick={() => dialog.current?.close()}>{paired ? "Done" : "Close"}</button>
        </div>
      </dialog>
    </>
  );
}
