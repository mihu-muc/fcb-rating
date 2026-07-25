import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const players = [
  { id: "p1", name: "Ben", number: 1, position: "TW", color: "#f4b942" },
  { id: "p2", name: "Luca", number: 4, position: "IV", color: "#ff775f" },
  { id: "p3", name: "Noah", number: 6, position: "ZM", color: "#9c7cff" },
  { id: "p4", name: "Elias", number: 7, position: "RA", color: "#55b8ff" },
  { id: "p5", name: "Finn", number: 9, position: "ST", color: "#65db8f" },
  { id: "p6", name: "Oskar", number: 10, position: "OM", color: "#ff8fbd" },
  { id: "p7", name: "Mats", number: 11, position: "LA", color: "#ff9d55" },
  { id: "p8", name: "Leo", number: 18, position: "RV", color: "#63d9d2" },
];

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

async function ensureDb(db: D1Database) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS ratings (rater_id TEXT NOT NULL, target_id TEXT NOT NULL, score REAL NOT NULL CHECK(score >= 0 AND score <= 10), created_at INTEGER NOT NULL, PRIMARY KEY(rater_id, target_id))"),
    db.prepare("CREATE INDEX IF NOT EXISTS ratings_target_idx ON ratings(target_id)"),
  ]);
}

async function state(db: D1Database) {
  await ensureDb(db);
  const ratingRows = await db.prepare("SELECT target_id, ROUND(AVG(score), 2) AS average, COUNT(*) AS votes FROM ratings GROUP BY target_id").all<{ target_id: string; average: number; votes: number }>();
  const submittedRows = await db.prepare("SELECT DISTINCT rater_id FROM ratings").all<{ rater_id: string }>();
  const values = new Map(ratingRows.results.map((row) => [row.target_id, row]));
  const standings = players.map((player) => ({
    ...player,
    average: values.get(player.id)?.average ?? null,
    votes: values.get(player.id)?.votes ?? 0,
  })).sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
  const submitted = submittedRows.results.map((row) => row.rater_id);
  return {
    match: { id: "kabine-77", team: "SV Nord", opponent: "FC Viktoria", score: "3 : 1", date: "HEUTE · 17:30" },
    players,
    standings,
    submitted,
    total: players.length,
    complete: submitted.length === players.length,
  };
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/match" && request.method === "GET") return json(await state(env.DB));

    if (url.pathname === "/api/rate" && request.method === "POST") {
      await ensureDb(env.DB);
      const body = await request.json() as { raterId?: string; ratings?: Record<string, number> };
      if (!body.raterId || !players.some((player) => player.id === body.raterId) || !body.ratings) return json({ error: "Ungültige Bewertung" }, 400);
      const expected = players.filter((player) => player.id !== body.raterId).map((player) => player.id);
      if (!expected.every((id) => Number.isFinite(body.ratings?.[id]) && body.ratings[id] >= 0 && body.ratings[id] <= 10)) return json({ error: "Bitte alle Mitspieler bewerten" }, 400);
      const already = await env.DB.prepare("SELECT 1 FROM ratings WHERE rater_id = ? LIMIT 1").bind(body.raterId).first();
      if (already) return json({ error: "Bereits abgestimmt" }, 409);
      await env.DB.batch(expected.map((targetId) => env.DB.prepare("INSERT INTO ratings (rater_id, target_id, score, created_at) VALUES (?, ?, ?, ?)").bind(body.raterId, targetId, Math.round(body.ratings![targetId] * 10) / 10, Date.now())));
      return json(await state(env.DB));
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }
    return handler.fetch(request, env, ctx);
  },
};

export default worker;
