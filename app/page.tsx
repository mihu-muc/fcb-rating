"use client";

import QRCode from "qrcode";
import { FormEvent, useEffect, useMemo, useState } from "react";

type Player = { id: string; name: string; number: number; position: string; color: string };
type Standing = Player & { average: number | null; votes: number };
type MatchState = {
  match: { code: string; team: string; opponent: string; score: string; date: string };
  players: Player[];
  standings: Standing[];
  submitted: number;
  total: number;
  complete: boolean;
  hasSubmitted: boolean;
};
type Invite = { code: string; adminKey: string; players: Array<Player & { pin: string }> };
type Screen = "home" | "create" | "invite" | "join" | "select" | "rate" | "live";

const formatScore = (value: number) => value.toFixed(1).replace(".", ",");
const cleanCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

function PlayerAvatar({ player, small = false }: { player: Player; small?: boolean }) {
  return <div className={`avatar${small ? " avatarSmall" : ""}`} style={{ "--avatar": player.color } as React.CSSProperties}><span>{player.number}</span></div>;
}

export default function Home() {
  const [screen, setScreen] = useState<Screen>("home");
  const [code, setCode] = useState("");
  const [data, setData] = useState<MatchState | null>(null);
  const [me, setMe] = useState<Player | null>(null);
  const [token, setToken] = useState("");
  const [pin, setPin] = useState("");
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [invite, setInvite] = useState<Invite | null>(null);
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ team: "", opponent: "", home: "", away: "", date: "", roster: "" });

  const loadMatch = async (gameCode = code, authToken = token) => {
    if (!gameCode) return null;
    const response = await fetch(`/api/match?code=${encodeURIComponent(gameCode)}${authToken ? `&token=${encodeURIComponent(authToken)}` : ""}`, { cache: "no-store" });
    if (!response.ok) return null;
    const next: MatchState = await response.json();
    setData(next);
    return next;
  };

  useEffect(() => {
    const game = cleanCode(new URLSearchParams(window.location.search).get("game") ?? "");
    if (game) {
      setCode(game);
      const saved = window.localStorage.getItem(`kabinencheck:${game}`);
      if (saved) {
        try {
          const session = JSON.parse(saved) as { token: string; player: Player };
          setToken(session.token); setMe(session.player);
          loadMatch(game, session.token).then((match) => setScreen(match?.hasSubmitted ? "live" : "rate"));
          return;
        } catch { /* invalid local session */ }
      }
      loadMatch(game).then((match) => setScreen(match ? "select" : "join"));
    }
  }, []);

  useEffect(() => {
    if (screen !== "live" || !code || !token) return;
    const timer = window.setInterval(() => loadMatch(code, token), 2500);
    return () => window.clearInterval(timer);
  }, [screen, code, token]);

  const others = useMemo(() => data?.players.filter((player) => player.id !== me?.id) ?? [], [data, me]);
  const ready = others.length > 0 && others.every((player) => ratings[player.id] !== undefined);
  const progress = data ? Math.round((data.submitted / data.total) * 100) : 0;

  const joinGame = async (event?: FormEvent) => {
    event?.preventDefault();
    setBusy(true); setMessage("");
    try {
      const match = await loadMatch(code);
      if (!match) throw new Error("Spielcode nicht gefunden.");
      setScreen("select");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Spiel konnte nicht geladen werden.");
    } finally { setBusy(false); }
  };

  const unlockPlayer = async () => {
    if (!me || pin.length !== 4) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, playerId: me.id, pin }) });
      const result = await response.json() as { token?: string; state?: MatchState; error?: string };
      if (!response.ok || !result.token || !result.state) throw new Error(result.error ?? "PIN ungültig.");
      setToken(result.token); setData(result.state);
      window.localStorage.setItem(`kabinencheck:${code}`, JSON.stringify({ token: result.token, player: me }));
      setRatings({}); setPin(""); setScreen(result.state.hasSubmitted ? "live" : "rate");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Zugang nicht möglich.");
    } finally { setBusy(false); }
  };

  const createGame = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setMessage("");
    const names = form.roster.split("\n").map((name) => name.trim()).filter(Boolean);
    try {
      if (names.length < 3) throw new Error("Bitte mindestens drei Spieler eintragen.");
      const response = await fetch("/api/games", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ team: form.team, opponent: form.opponent, score: `${form.home || "0"} : ${form.away || "0"}`, date: form.date, roster: names }),
      });
      const result = await response.json() as Invite & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Spiel konnte nicht erstellt werden.");
      setInvite(result); setCode(result.code);
      const url = `${window.location.origin}${window.location.pathname}?game=${result.code}`;
      setQr(await QRCode.toDataURL(url, { width: 480, margin: 2, color: { dark: "#10140f", light: "#f7f8f2" } }));
      setScreen("invite");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Bitte Eingaben prüfen.");
    } finally { setBusy(false); }
  };

  const submitRatings = async () => {
    if (!ready || !token) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/rate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, token, ratings }) });
      const result = await response.json() as MatchState & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Bewertung konnte nicht gespeichert werden.");
      setData(result); setScreen("live"); window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Bitte erneut versuchen.");
    } finally { setBusy(false); }
  };

  const reset = () => {
    setScreen("home"); setData(null); setMe(null); setToken(""); setCode(""); setPin(""); setMessage("");
    window.history.replaceState({}, "", window.location.pathname);
  };

  return (
    <main>
      <header className="topbar">
        <button className="brand" onClick={reset} aria-label="Zur Startseite"><span className="brandMark">K</span><span>KABINEN<br />CHECK</span></button>
        <div className="livePill"><i /> FAIR PLAY</div>
      </header>

      {screen === "home" && <section className="landing content">
        <div className="ballMark">87</div>
        <div className="eyebrow">NACH DEM SPIEL IST VOR DEM CHECK</div>
        <h1>Wie stark war<br />euer Spiel?</h1>
        <p className="lead">Anonym bewerten. Ehrlich besser werden. Ohne Anmeldung, direkt in der Kabine.</p>
        <button className="primary wide" onClick={() => setScreen("create")}>＋ Spiel erstellen</button>
        <button className="secondary wide" onClick={() => setScreen("join")}>Mit Spielcode beitreten</button>
        <div className="featureStrip"><span><b>0,0–10,0</b> faire Noten</span><span><b>LIVE</b> nach Abgabe</span><span><b>PIN</b> geschützt</span></div>
      </section>}

      {screen === "create" && <section className="content">
        <button className="back" onClick={reset}>← Zurück</button>
        <div className="eyebrow">FÜR TRAINER & KAPITÄNE</div>
        <h1>Neues Spiel anlegen</h1>
        <p className="lead">Nach dem Erstellen erhältst du einen Spielcode, QR-Code und persönliche Spieler-PINs.</p>
        <form className="setupForm" onSubmit={createGame}>
          <label>Eigene Mannschaft<input required value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })} placeholder="z. B. SV Nord" /></label>
          <label>Gegner<input required value={form.opponent} onChange={(e) => setForm({ ...form, opponent: e.target.value })} placeholder="z. B. FC Viktoria" /></label>
          <div className="formRow"><label>Eigene Tore<input inputMode="numeric" value={form.home} onChange={(e) => setForm({ ...form, home: e.target.value.replace(/\D/g, "").slice(0, 2) })} placeholder="3" /></label><span>:</span><label>Gegentore<input inputMode="numeric" value={form.away} onChange={(e) => setForm({ ...form, away: e.target.value.replace(/\D/g, "").slice(0, 2) })} placeholder="1" /></label></div>
          <label>Spieldatum<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label>Kader <small>Ein Name pro Zeile</small><textarea required rows={8} value={form.roster} onChange={(e) => setForm({ ...form, roster: e.target.value })} placeholder={"Ben\nLuca\nNoah\nElias\nFinn\nOskar"} /></label>
          {message && <p className="formError">{message}</p>}
          <button className="primary wide" disabled={busy}>{busy ? "Wird erstellt …" : "Spiel erstellen →"}</button>
        </form>
      </section>}

      {screen === "invite" && invite && <section className="content inviteScreen">
        <div className="successCheck">✓</div>
        <div className="eyebrow">SPIEL IST BEREIT</div>
        <h1>Ab in die Kabine.</h1>
        <p className="lead">QR-Code zeigen oder Spielcode teilen. Danach bekommt jeder Spieler seine persönliche PIN.</p>
        <div className="codeCard"><span>SPIELCODE</span><strong>{invite.code}</strong></div>
        {qr && <img className="qr" src={qr} alt={`QR-Code zum Spiel ${invite.code}`} />}
        <button className="secondary wide" onClick={() => navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}?game=${invite.code}`)}>Einladungslink kopieren</button>
        <div className="pinSheet"><div className="pinHead"><span>SPIELER</span><span>PERSÖNLICHE PIN</span></div>{invite.players.map((player) => <div className="pinRow" key={player.id}><span><PlayerAvatar player={player} small />{player.name}</span><strong>{player.pin}</strong></div>)}</div>
        <p className="securityNote">Jede PIN kann nur auf einem Gerät aktiviert werden. Teile sie ausschließlich mit der richtigen Person.</p>
      </section>}

      {screen === "join" && <section className="content joinScreen">
        <button className="back" onClick={reset}>← Zurück</button>
        <div className="eyebrow">OHNE REGISTRIERUNG</div><h1>Spiel beitreten</h1>
        <p className="lead">Gib den sechsstelligen Code aus eurer Kabine ein.</p>
        <form onSubmit={joinGame}><input className="codeInput" value={code} onChange={(e) => setCode(cleanCode(e.target.value))} placeholder="ABC123" aria-label="Spielcode" autoCapitalize="characters" /><button className="primary wide" disabled={code.length !== 6 || busy}>{busy ? "Suche …" : "Spiel finden →"}</button></form>
        {message && <p className="formError">{message}</p>}
      </section>}

      {data && ["select", "rate", "live"].includes(screen) && <MatchHero data={data} />}

      {screen === "select" && data && <section className="content">
        <div className="eyebrow">SCHRITT 1 VON 2</div><h1>Wer bist du?</h1>
        <p className="lead">Wähle deinen Namen und aktiviere deinen persönlichen Zugang.</p>
        <div className="playerGrid">{data.players.map((player) => <button className={`playerCard${me?.id === player.id ? " selected" : ""}`} key={player.id} onClick={() => { setMe(player); setPin(""); setMessage(""); }}><PlayerAvatar player={player} /><span className="playerName">{player.name}</span><span className="position">#{player.number}</span></button>)}</div>
        {me && <div className="pinGate"><div><b>Hallo {me.name}!</b><span>Deine persönliche 4-stellige PIN</span></div><input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="••••" aria-label="Persönliche PIN" /><button className="primary wide" disabled={pin.length !== 4 || busy} onClick={unlockPlayer}>{busy ? "Prüfe …" : "Zugang aktivieren →"}</button>{message && <p className="formError">{message}</p>}</div>}
      </section>}

      {screen === "rate" && data && me && <section className="content rateContent">
        <div className="lockedHint">🔒 Zwischenstand bis zu deiner Abgabe gesperrt</div>
        <div className="eyebrow">SCHRITT 2 VON 2</div><h1>Dein Check, {me.name}.</h1>
        <p className="lead">Bewerte alle Mitspieler. Deine Einzelnoten bleiben anonym.</p>
        <div className="ratingList">{others.map((player) => { const value = ratings[player.id] ?? 5; return <article className="ratingCard" key={player.id}><div className="ratingHead"><div className="identity"><PlayerAvatar player={player} small /><div><b>{player.name}</b><span>#{player.number}</span></div></div><output className={ratings[player.id] === undefined ? "score unset" : "score"}>{ratings[player.id] === undefined ? "–" : formatScore(value)}</output></div><input aria-label={`${player.name} bewerten`} type="range" min="0" max="10" step="0.1" value={value} onChange={(e) => setRatings((current) => ({ ...current, [player.id]: Number(e.target.value) }))} style={{ "--fill": `${value * 10}%` } as React.CSSProperties} /><div className="scale"><span>0,0</span><span>5,0</span><span>10,0</span></div></article>; })}</div>
        {message && <p className="formError">{message}</p>}
        <div className="stickySubmit"><span>{Object.keys(ratings).length} / {others.length} bewertet</span><button onClick={submitRatings} disabled={!ready || busy}>{busy ? "Wird gesendet …" : "Bewertung abgeben →"}</button></div>
      </section>}

      {screen === "live" && data && <section className="content liveContent">
        <div className="resultTitle"><div><div className="eyebrow">{data.complete ? "ENDERGEBNIS" : "LIVE-ZWISCHENSTAND"}</div><h1>{data.complete ? "Abpfiff. Das Ergebnis steht." : "Deine Stimme zählt."}</h1></div><div className="pulse"><i /> LIVE</div></div>
        <p className="lead">Danke für deine Bewertung. Erst jetzt ist der aktuelle Stand für dich sichtbar.</p>
        <div className="progressCard"><div><span>ABGEGEBEN</span><b>{data.submitted} von {data.total}</b></div><div className="progress"><i style={{ width: `${progress}%` }} /></div><small>{progress}% komplett</small></div>
        <div className="standings">{data.standings.map((player, index) => <article className="standing" key={player.id}><span className={`rank rank${index + 1}`}>{index + 1}</span><PlayerAvatar player={player} small /><div className="standingName"><b>{player.name}</b><span>{player.votes} {player.votes === 1 ? "Stimme" : "Stimmen"}</span></div><strong>{player.average === null || player.votes < 3 ? "–" : formatScore(player.average)}</strong></article>)}</div>
        {!data.complete && <p className="waiting">Noten erscheinen ab 3 Stimmen. Die Rangliste aktualisiert sich automatisch.</p>}
      </section>}
    </main>
  );
}

function MatchHero({ data }: { data: MatchState }) {
  return <section className="matchHero"><p>{data.match.date || "SPIELTAG"}</p><div className="scoreRow"><div><b>{data.match.team.slice(0, 2).toUpperCase()}</b><span>{data.match.team}</span></div><strong>{data.match.score}</strong><div><b className="away">{data.match.opponent.slice(0, 2).toUpperCase()}</b><span>{data.match.opponent}</span></div></div><div className="matchCode">SPIELCODE <strong>#{data.match.code}</strong></div></section>;
}
