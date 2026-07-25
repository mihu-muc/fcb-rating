"use client";

import { useEffect, useMemo, useState } from "react";

type Player = { id: string; name: string; number: number; position: string; color: string };
type Standing = Player & { average: number | null; votes: number };
type MatchState = {
  match: { id: string; team: string; opponent: string; score: string; date: string };
  players: Player[];
  standings: Standing[];
  submitted: string[];
  total: number;
  complete: boolean;
};

const FALLBACK: MatchState = {
  match: { id: "kabine-77", team: "SV Nord", opponent: "FC Viktoria", score: "3 : 1", date: "HEUTE · 17:30" },
  players: [
    { id: "p1", name: "Ben", number: 1, position: "TW", color: "#f4b942" },
    { id: "p2", name: "Luca", number: 4, position: "IV", color: "#ff775f" },
    { id: "p3", name: "Noah", number: 6, position: "ZM", color: "#9c7cff" },
    { id: "p4", name: "Elias", number: 7, position: "RA", color: "#55b8ff" },
    { id: "p5", name: "Finn", number: 9, position: "ST", color: "#65db8f" },
    { id: "p6", name: "Oskar", number: 10, position: "OM", color: "#ff8fbd" },
    { id: "p7", name: "Mats", number: 11, position: "LA", color: "#ff9d55" },
    { id: "p8", name: "Leo", number: 18, position: "RV", color: "#63d9d2" },
  ],
  standings: [],
  submitted: [],
  total: 8,
  complete: false,
};

const oneDecimal = (value: number) => value.toFixed(1).replace(".", ",");

function PlayerAvatar({ player, small = false }: { player: Player; small?: boolean }) {
  return (
    <div className={small ? "avatar avatarSmall" : "avatar"} style={{ "--avatar": player.color } as React.CSSProperties}>
      <span>{player.number}</span>
    </div>
  );
}

export default function Home() {
  const [data, setData] = useState<MatchState>(FALLBACK);
  const [me, setMe] = useState<Player | null>(null);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [step, setStep] = useState<"select" | "rate" | "live">("select");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");

  const load = async () => {
    try {
      const response = await fetch("/api/match", { cache: "no-store" });
      if (response.ok) setData(await response.json());
    } catch {
      // The local starter remains usable while its database is connecting.
    }
  };

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 2500);
    return () => window.clearInterval(timer);
  }, []);

  const others = useMemo(() => data.players.filter((player) => player.id !== me?.id), [data.players, me]);
  const ready = others.length > 0 && others.every((player) => ratings[player.id] !== undefined);
  const progress = Math.round((data.submitted.length / data.total) * 100);

  const chooseMe = (player: Player) => {
    setMe(player);
    setRatings({});
    setStep(data.submitted.includes(player.id) ? "live" : "rate");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async () => {
    if (!me || !ready) return;
    setSaving(true);
    try {
      const response = await fetch("/api/rate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ raterId: me.id, ratings }),
      });
      if (!response.ok) throw new Error();
      setData(await response.json());
      setStep("live");
      setToast("Bewertung abgegeben");
      window.setTimeout(() => setToast(""), 2600);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setToast("Das hat noch nicht geklappt. Bitte erneut versuchen.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main>
      <header className="topbar">
        <button className="brand" onClick={() => setStep("select")} aria-label="Zur Spielerauswahl">
          <span className="brandMark">K</span><span>KABINEN<br />CHECK</span>
        </button>
        <div className="livePill"><i /> LIVE</div>
      </header>

      <section className="matchHero">
        <p>{data.match.date}</p>
        <div className="scoreRow">
          <div><b>SV</b><span>{data.match.team}</span></div>
          <strong>{data.match.score}</strong>
          <div><b className="away">FC</b><span>{data.match.opponent}</span></div>
        </div>
        <div className="matchCode">SPIELCODE <strong>#KABINE77</strong></div>
      </section>

      {step === "select" && (
        <section className="content">
          <div className="eyebrow">SCHRITT 1 VON 2</div>
          <h1>Wer bist du?</h1>
          <p className="lead">Wähle deinen Namen. Deine Bewertung bleibt für deine Mitspieler anonym.</p>
          <div className="playerGrid">
            {data.players.map((player) => (
              <button className="playerCard" key={player.id} onClick={() => chooseMe(player)}>
                <PlayerAvatar player={player} />
                <span className="playerName">{player.name}</span>
                <span className="position">#{player.number} · {player.position}</span>
                {data.submitted.includes(player.id) && <span className="doneBadge">✓ Fertig</span>}
              </button>
            ))}
          </div>
          <div className="trust"><span>◉</span><p><b>Fair bleibt fair.</b><br />Eigene Bewertung ausgeschlossen · Ergebnisse ab 3 Stimmen</p></div>
        </section>
      )}

      {step === "rate" && me && (
        <section className="content rateContent">
          <button className="back" onClick={() => setStep("select")}>← Zurück</button>
          <div className="eyebrow">SCHRITT 2 VON 2</div>
          <h1>Dein Check, {me.name}.</h1>
          <p className="lead">Wie war die Leistung deiner Mitspieler? Tippe oder ziehe auf der Skala.</p>
          <div className="ratingList">
            {others.map((player, index) => {
              const value = ratings[player.id] ?? 5;
              return (
                <article className="ratingCard" key={player.id}>
                  <div className="ratingHead">
                    <div className="identity"><PlayerAvatar player={player} small /><div><b>{player.name}</b><span>#{player.number} · {player.position}</span></div></div>
                    <output className={ratings[player.id] === undefined ? "score unset" : "score"}>{ratings[player.id] === undefined ? "–" : oneDecimal(value)}</output>
                  </div>
                  <input
                    aria-label={`${player.name} bewerten`}
                    type="range"
                    min="0"
                    max="10"
                    step="0.1"
                    value={value}
                    onChange={(event) => setRatings((current) => ({ ...current, [player.id]: Number(event.target.value) }))}
                    style={{ "--fill": `${value * 10}%` } as React.CSSProperties}
                  />
                  <div className="scale"><span>0,0</span><span>5,0</span><span>10,0</span></div>
                  {index === 0 && ratings[player.id] === undefined && <button className="tapToStart" onClick={() => setRatings((c) => ({ ...c, [player.id]: 5 }))}>Skala antippen, um zu bewerten</button>}
                </article>
              );
            })}
          </div>
          <div className="stickySubmit">
            <span>{Object.keys(ratings).length} / {others.length} bewertet</span>
            <button onClick={submit} disabled={!ready || saving}>{saving ? "Wird gesendet …" : "Bewertung abgeben →"}</button>
          </div>
        </section>
      )}

      {step === "live" && (
        <section className="content liveContent">
          <div className="resultTitle">
            <div><div className="eyebrow">{data.complete ? "ENDERGEBNIS" : "LIVE-ZWISCHENSTAND"}</div><h1>{data.complete ? "Abpfiff. Das Ergebnis steht." : "Die Kabine stimmt ab."}</h1></div>
            <div className="pulse"><i /> LIVE</div>
          </div>
          <p className="lead">{data.complete ? "Alle Bewertungen wurden abgegeben." : "Die Rangliste aktualisiert sich automatisch, sobald eine neue Bewertung eingeht."}</p>
          <div className="progressCard">
            <div><span>ABGEGEBEN</span><b>{data.submitted.length} von {data.total}</b></div>
            <div className="progress"><i style={{ width: `${progress}%` }} /></div>
            <small>{progress}% komplett</small>
          </div>
          <div className="standings">
            {(data.standings.length ? data.standings : data.players.map((p) => ({ ...p, average: null, votes: 0 }))).map((player, index) => (
              <article className="standing" key={player.id}>
                <span className={`rank rank${index + 1}`}>{index + 1}</span>
                <PlayerAvatar player={player} small />
                <div className="standingName"><b>{player.name}</b><span>{player.position} · {player.votes} {player.votes === 1 ? "Stimme" : "Stimmen"}</span></div>
                <strong>{player.average === null || player.votes < 3 ? "–" : oneDecimal(player.average)}</strong>
              </article>
            ))}
          </div>
          {!data.complete && <p className="waiting">Ergebnisse erscheinen ab 3 Stimmen pro Spieler.</p>}
          <button className="secondary" onClick={() => setStep("select")}>Anderen Spieler wählen</button>
        </section>
      )}

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}
