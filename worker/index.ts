import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env { ASSETS: Fetcher; DB: D1Database; IMAGES: { input(stream: ReadableStream): { transform(options: Record<string, unknown>): { output(options: { format: string; quality: number }): Promise<{ response(): Response }> } } } }
interface ExecutionContext { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void }

const colors = ["#f4b942", "#ff775f", "#9c7cff", "#55b8ff", "#65db8f", "#ff8fbd", "#ff9d55", "#63d9d2"];
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const randomCode = (length: number, alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789") => Array.from(crypto.getRandomValues(new Uint8Array(length)), (value) => alphabet[value % alphabet.length]).join("");

async function ensureDb(db: D1Database) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS games (code TEXT PRIMARY KEY, team TEXT NOT NULL, opponent TEXT NOT NULL, score TEXT NOT NULL, played_at TEXT NOT NULL, admin_key TEXT NOT NULL, created_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, game_code TEXT NOT NULL, name TEXT NOT NULL, number INTEGER NOT NULL, position TEXT NOT NULL DEFAULT '', color TEXT NOT NULL, pin TEXT NOT NULL, access_token TEXT NOT NULL, claimed_at INTEGER)"),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS players_game_pin_idx ON players(game_code, pin)"),
    db.prepare("CREATE INDEX IF NOT EXISTS players_game_idx ON players(game_code)"),
    db.prepare("CREATE TABLE IF NOT EXISTS game_ratings (game_code TEXT NOT NULL, rater_id TEXT NOT NULL, target_id TEXT NOT NULL, score REAL NOT NULL CHECK(score >= 0 AND score <= 10), created_at INTEGER NOT NULL, PRIMARY KEY(game_code, rater_id, target_id))"),
    db.prepare("CREATE INDEX IF NOT EXISTS game_ratings_target_idx ON game_ratings(game_code, target_id)"),
  ]);
}

type PlayerRow = { id: string; name: string; number: number; position: string; color: string; access_token?: string; claimed_at?: number | null; pin?: string };
type GameRow = { code: string; team: string; opponent: string; score: string; played_at: string };

async function getState(db: D1Database, code: string, token = "") {
  await ensureDb(db);
  const game = await db.prepare("SELECT code, team, opponent, score, played_at FROM games WHERE code = ?").bind(code).first<GameRow>();
  if (!game) return null;
  const playerRows = await db.prepare("SELECT id, name, number, position, color, access_token, claimed_at FROM players WHERE game_code = ? ORDER BY number").bind(code).all<PlayerRow>();
  const me = token ? playerRows.results.find((player) => player.access_token === token && player.claimed_at) : undefined;
  const hasSubmitted = me ? Boolean(await db.prepare("SELECT 1 FROM game_ratings WHERE game_code = ? AND rater_id = ? LIMIT 1").bind(code, me.id).first()) : false;
  const submittedRow = await db.prepare("SELECT COUNT(DISTINCT rater_id) AS count FROM game_ratings WHERE game_code = ?").bind(code).first<{ count: number }>();
  const submitted = submittedRow?.count ?? 0;
  let standings: Array<PlayerRow & { average: number | null; votes: number }> = [];
  if (hasSubmitted) {
    const ratingRows = await db.prepare("SELECT target_id, ROUND(AVG(score), 2) AS average, COUNT(*) AS votes FROM game_ratings WHERE game_code = ? GROUP BY target_id").bind(code).all<{ target_id: string; average: number; votes: number }>();
    const byPlayer = new Map(ratingRows.results.map((row) => [row.target_id, row]));
    standings = playerRows.results.map((player) => ({ id: player.id, name: player.name, number: player.number, position: player.position, color: player.color, average: byPlayer.get(player.id)?.average ?? null, votes: byPlayer.get(player.id)?.votes ?? 0 })).sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
  }
  return {
    match: { code: game.code, team: game.team, opponent: game.opponent, score: game.score, date: game.played_at },
    players: playerRows.results.map(({ id, name, number, position, color }) => ({ id, name, number, position, color })),
    standings, submitted, total: playerRows.results.length, complete: submitted === playerRows.results.length, hasSubmitted,
  };
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/games" && request.method === "POST") {
      await ensureDb(env.DB);
      const body = await request.json() as { team?: string; opponent?: string; score?: string; date?: string; roster?: string[] };
      const roster = body.roster?.map((name) => name.trim()).filter(Boolean).slice(0, 30) ?? [];
      if (!body.team?.trim() || !body.opponent?.trim() || !body.date || roster.length < 3) return json({ error: "Bitte Spiel und mindestens drei Spieler vollständig angeben." }, 400);
      let code = randomCode(6);
      while (await env.DB.prepare("SELECT 1 FROM games WHERE code = ?").bind(code).first()) code = randomCode(6);
      const adminKey = crypto.randomUUID();
      const pins = new Set<string>();
      const playerRecords = roster.map((name, index) => {
        let pin = randomCode(4, "23456789");
        while (pins.has(pin)) pin = randomCode(4, "23456789");
        pins.add(pin);
        return { id: crypto.randomUUID(), name: name.slice(0, 40), number: index + 1, position: "", color: colors[index % colors.length], pin, token: crypto.randomUUID() };
      });
      await env.DB.batch([
        env.DB.prepare("INSERT INTO games (code, team, opponent, score, played_at, admin_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(code, body.team.trim().slice(0, 60), body.opponent.trim().slice(0, 60), body.score?.slice(0, 12) || "0 : 0", body.date, adminKey, Date.now()),
        ...playerRecords.map((player) => env.DB.prepare("INSERT INTO players (id, game_code, name, number, position, color, pin, access_token, claimed_at) VALUES (?, ?, ?, ?, '', ?, ?, ?, NULL)").bind(player.id, code, player.name, player.number, player.color, player.pin, player.token)),
      ]);
      return json({ code, adminKey, players: playerRecords.map(({ token: _token, ...player }) => player) }, 201);
    }

    if (url.pathname === "/api/match" && request.method === "GET") {
      const code = (url.searchParams.get("code") ?? "").toUpperCase();
      const state = await getState(env.DB, code, url.searchParams.get("token") ?? "");
      return state ? json(state) : json({ error: "Spiel nicht gefunden." }, 404);
    }

    if (url.pathname === "/api/join" && request.method === "POST") {
      await ensureDb(env.DB);
      const body = await request.json() as { code?: string; playerId?: string; pin?: string };
      const code = body.code?.toUpperCase() ?? "";
      const player = await env.DB.prepare("SELECT id, name, number, position, color, pin, access_token, claimed_at FROM players WHERE game_code = ? AND id = ?").bind(code, body.playerId ?? "").first<PlayerRow>();
      if (!player || player.pin !== body.pin) return json({ error: "Diese PIN ist nicht korrekt." }, 403);
      if (player.claimed_at) return json({ error: "Diese PIN wurde bereits auf einem anderen Gerät aktiviert." }, 409);
      await env.DB.prepare("UPDATE players SET claimed_at = ? WHERE id = ? AND claimed_at IS NULL").bind(Date.now(), player.id).run();
      return json({ token: player.access_token, state: await getState(env.DB, code, player.access_token) });
    }

    if (url.pathname === "/api/rate" && request.method === "POST") {
      await ensureDb(env.DB);
      const body = await request.json() as { code?: string; token?: string; ratings?: Record<string, number> };
      const code = body.code?.toUpperCase() ?? "";
      const rater = await env.DB.prepare("SELECT id FROM players WHERE game_code = ? AND access_token = ? AND claimed_at IS NOT NULL").bind(code, body.token ?? "").first<{ id: string }>();
      if (!rater || !body.ratings) return json({ error: "Dein Zugang ist nicht gültig." }, 403);
      if (await env.DB.prepare("SELECT 1 FROM game_ratings WHERE game_code = ? AND rater_id = ? LIMIT 1").bind(code, rater.id).first()) return json({ error: "Du hast bereits abgestimmt." }, 409);
      const targets = await env.DB.prepare("SELECT id FROM players WHERE game_code = ? AND id != ?").bind(code, rater.id).all<{ id: string }>();
      if (!targets.results.every(({ id }) => Number.isFinite(body.ratings?.[id]) && body.ratings![id] >= 0 && body.ratings![id] <= 10)) return json({ error: "Bitte alle Mitspieler bewerten." }, 400);
      await env.DB.batch(targets.results.map(({ id }) => env.DB.prepare("INSERT INTO game_ratings (game_code, rater_id, target_id, score, created_at) VALUES (?, ?, ?, ?, ?)").bind(code, rater.id, id, Math.round(body.ratings![id] * 10) / 10, Date.now())));
      return json(await getState(env.DB, code, body.token));
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, { fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))), transformImage: async (body, { width, format, quality }) => (await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality })).response() }, allowedWidths);
    }
    return handler.fetch(request, env, ctx);
  },
};
export default worker;
