import { createServer } from "node:http";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { Agent, fetch as undiciFetch } from "undici";
import { attachHouseRoom } from "./server/house-room.mjs";
import { getHouseStatusLive } from "./server/house-status.mjs";
import {
  buildSeedKoyroHtml,
  loadBoardSnapshot,
} from "./server/board-snapshot.mjs";
import { getRealityTallyBoard } from "./server/realitytally.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DIST = join(__dirname, "dist");
const DATA_DIR = join(__dirname, "data");
const PORT = Number(process.env.PORT) || 8080;
const KOYRO_ORIGIN = "https://koyro.in";
const SEASON_PATH = "/shows/bigg-boss/season-20";

/** Longer connect timeout — Railway↔koyro.in often exceeds undici's 10s default. */
const koyroAgent = new Agent({
  connect: { timeout: 45_000, rejectUnauthorized: true },
  headersTimeout: 60_000,
  bodyTimeout: 60_000,
  keepAliveTimeout: 30_000,
  connections: 4,
});

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/** Simple in-memory rate limit for KOYRO proxy (per IP). */
const hits = new Map();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;

/** Fan love/hate vibes — in-memory (resets on redeploy). */
const vibes = { love: Object.create(null), hate: Object.create(null) };
const vibeHits = new Map();
const VIBE_RATE_MAX = 40;
const ALLOWED_HANDLES = new Set([
  "@arishfakhan138",
  "@officialkanikamann",
  "@aamrapali1101",
  "@scoutop",
  "@yung_dsa",
  "@nakul_dhull",
  "@mahhivij",
  "@qazitouqeer_official",
  "@mcmary.kom",
  "@fun.with.gullu.g",
  "@uditisinghh",
  "@lovegillkalakaar",
  "@isharikhi",
  "@aasifkhan_1",
  "@gandhi_aman_",
  "@rohedkhan__",
  "@rhititiwari",
  "@abhinetamanishgoel",
]);

function clientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length) return xf.split(",")[0].trim();
  return req.socket.remoteAddress || "unknown";
}

function allowRate(map, ip, max) {
  const now = Date.now();
  const row = map.get(ip) || { count: 0, reset: now + RATE_WINDOW_MS };
  if (now > row.reset) {
    row.count = 0;
    row.reset = now + RATE_WINDOW_MS;
  }
  row.count += 1;
  map.set(ip, row);
  return row.count <= max;
}

function allowProxy(ip) {
  return allowRate(hits, ip, RATE_MAX);
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return null;
  return JSON.parse(raw);
}

async function handleVibes(req, res) {
  if (req.method === "GET") {
    json(res, 200, vibes);
    return;
  }
  if (req.method === "POST") {
    const ip = clientIp(req);
    if (!allowRate(vibeHits, ip, VIBE_RATE_MAX)) {
      json(res, 429, { error: "Too many vibes. Try again shortly." });
      return;
    }
    try {
      const body = await readBody(req);
      const handle = typeof body?.handle === "string" ? body.handle.trim() : "";
      const type = body?.type === "hate" ? "hate" : body?.type === "love" ? "love" : null;
      if (!type || !handle || !ALLOWED_HANDLES.has(handle)) {
        json(res, 400, { error: "Invalid vibe" });
        return;
      }
      vibes[type][handle] = (vibes[type][handle] || 0) + 1;
      json(res, 200, vibes);
    } catch {
      json(res, 400, { error: "Bad JSON" });
    }
    return;
  }
  json(res, 405, { error: "Method not allowed" });
}

/** Season HTML cache — memory + disk so cold starts / DNS blips don't blank the board. */
const koyroPageCache = new Map();
const KOYRO_FRESH_MS = 5 * 60 * 1000;
const KOYRO_RETRY_BASE_MS = 5 * 60 * 1000;
const KOYRO_RETRY_MAX_MS = 60 * 60 * 1000;
const KOYRO_DISK = join(DATA_DIR, "koyro-season-20.html");
const KOYRO_DISK_META = join(DATA_DIR, "koyro-season-20.meta.json");
let koyroRefreshInFlight = null;
let koyroFailStreak = 0;
let koyroNextAttemptAt = 0;
let koyroLastLoggedFail = "";

function loadDiskSeasonCache() {
  try {
    if (!existsSync(KOYRO_DISK)) return null;
    const buf = readFileSync(KOYRO_DISK);
    if (buf.length < 1000) return null;
    let at = Date.now();
    let ct = "text/html; charset=utf-8";
    if (existsSync(KOYRO_DISK_META)) {
      const meta = JSON.parse(readFileSync(KOYRO_DISK_META, "utf8"));
      if (typeof meta.at === "number") at = meta.at;
      if (typeof meta.ct === "string") ct = meta.ct;
    }
    return { buf, ct, at };
  } catch {
    return null;
  }
}

function saveDiskSeasonCache(entry) {
  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(KOYRO_DISK, entry.buf);
    writeFileSync(
      KOYRO_DISK_META,
      JSON.stringify({ at: entry.at, ct: entry.ct })
    );
  } catch (err) {
    console.warn("KOYRO disk cache write failed", err?.message || err);
  }
}

function ensureSeedSeasonCache() {
  const snapshot = loadBoardSnapshot();
  if (!snapshot) return null;
  const html = buildSeedKoyroHtml(snapshot);
  const entry = {
    buf: Buffer.from(html, "utf8"),
    ct: "text/html; charset=utf-8",
    at: 0, // force STALE so we still try live KOYRO when DNS recovers
    seed: true,
  };
  koyroPageCache.set(SEASON_PATH, entry);
  return entry;
}

function getSeasonCache() {
  const key = SEASON_PATH;
  let cached = koyroPageCache.get(key);
  if (!cached) {
    cached = loadDiskSeasonCache();
    if (cached) koyroPageCache.set(key, cached);
  }
  if (!cached) cached = ensureSeedSeasonCache();
  return cached || null;
}

function putSeasonCache(buf, ct) {
  const entry = {
    buf,
    ct: ct || "text/html; charset=utf-8",
    at: Date.now(),
  };
  koyroPageCache.set(SEASON_PATH, entry);
  saveDiskSeasonCache(entry);
  return entry;
}

function serveCachedSeason(res, cached, tag) {
  res.writeHead(200, {
    "Content-Type": cached.ct,
    "Cache-Control": "public, max-age=30",
    "X-Koyro-Cache": tag,
  });
  res.end(cached.buf);
}

async function fetchKoyroWithRetry(target, accept, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const upstream = await undiciFetch(target, {
        dispatcher: koyroAgent,
        headers: {
          Accept: accept || "*/*",
          "User-Agent":
            "BB20Followers/1.0 (+https://github.com/clancyplay/BB20Followers)",
          "Accept-Language": "en-IN,en;q=0.9",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(90_000),
      });
      return upstream;
    } catch (err) {
      lastErr = err;
      const code = err?.cause?.code || err?.code || "";
      const wait = code === "EAI_AGAIN" ? 1500 * (i + 1) : 600 * (i + 1);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastErr;
}

async function refreshSeasonCache() {
  if (Date.now() < koyroNextAttemptAt) {
    const cached = getSeasonCache();
    if (cached) return cached;
    throw new Error("KOYRO cooling down after DNS failures");
  }
  if (koyroRefreshInFlight) return koyroRefreshInFlight;
  koyroRefreshInFlight = (async () => {
    try {
      const upstream = await fetchKoyroWithRetry(
        `${KOYRO_ORIGIN}${SEASON_PATH}`,
        "text/html"
      );
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (!upstream.ok || buf.length < 1000) {
        throw new Error(`KOYRO upstream ${upstream.status}`);
      }
      const ct =
        upstream.headers.get("content-type") || "text/html; charset=utf-8";
      koyroFailStreak = 0;
      koyroNextAttemptAt = 0;
      koyroLastLoggedFail = "";
      return putSeasonCache(buf, ct);
    } catch (err) {
      koyroFailStreak += 1;
      const delay = Math.min(
        KOYRO_RETRY_MAX_MS,
        KOYRO_RETRY_BASE_MS * 2 ** Math.min(koyroFailStreak - 1, 4)
      );
      koyroNextAttemptAt = Date.now() + delay;
      const msg = shortErr(err);
      if (msg !== koyroLastLoggedFail) {
        console.warn(
          `KOYRO unreachable (${msg}) — serving snapshot, retry in ${Math.round(delay / 60000)}m`
        );
        koyroLastLoggedFail = msg;
      }
      const cached = getSeasonCache();
      if (cached) return cached;
      throw err;
    } finally {
      koyroRefreshInFlight = null;
    }
  })();
  return koyroRefreshInFlight;
}

function shortErr(err) {
  const cause = err?.cause;
  const code = cause?.code || err?.code;
  const msg = cause?.message || err?.message || String(err);
  return code ? `${code}: ${msg}` : msg;
}

async function proxyKoyro(req, res, path) {
  const ip = clientIp(req);
  if (!allowProxy(ip)) {
    res.writeHead(429, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        error: "Too many refresh requests. Try again shortly.",
      })
    );
    return;
  }

  const target = `${KOYRO_ORIGIN}${path}`;
  const cacheKey = path.split("?")[0];
  const isSeasonPage = cacheKey.startsWith(SEASON_PATH);
  const isAvatar = path.includes("/avatar");

  // Season page: prefer cache so clients never wait on koyro DNS/connect flakes
  if (isSeasonPage) {
    const cached = getSeasonCache();
    const age = cached ? Date.now() - cached.at : Infinity;
    if (cached && age < KOYRO_FRESH_MS && !cached.seed) {
      serveCachedSeason(res, cached, "HIT");
      return;
    }
    if (cached) {
      // Stale-while-revalidate: answer now, refresh in background
      serveCachedSeason(res, cached, cached.seed ? "SEED" : "STALE");
      void refreshSeasonCache().catch(() => {
        /* already logged with backoff */
      });
      return;
    }
    try {
      const entry = await refreshSeasonCache();
      serveCachedSeason(res, entry, entry.seed ? "SEED" : "MISS");
      return;
    } catch (err) {
      console.warn("KOYRO proxy error:", shortErr(err));
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error:
            "KOYRO unreachable right now. Showing last saved board if available — try again shortly.",
        })
      );
      return;
    }
  }

  if (isAvatar) {
    if (Date.now() < avatarSkipUntil) {
      serveAvatarPlaceholder(res);
      return;
    }
    try {
      const upstream = await undiciFetch(target, {
        dispatcher: koyroAgent,
        headers: { Accept: "image/*,*/*", "User-Agent": "BB20Followers/1.0" },
        redirect: "follow",
        signal: AbortSignal.timeout(8_000),
      });
      if (!upstream.ok) throw new Error(`avatar HTTP ${upstream.status}`);
      const buf = Buffer.from(await upstream.arrayBuffer());
      avatarSkipUntil = 0;
      avatarFailLogged = false;
      res.writeHead(200, {
        "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
        "Cache-Control": "public, max-age=3600",
        "X-Koyro-Cache": "MISS",
      });
      res.end(buf);
      return;
    } catch (err) {
      avatarSkipUntil = Date.now() + 30 * 60 * 1000;
      if (!avatarFailLogged) {
        console.warn("KOYRO avatars unavailable:", shortErr(err));
        avatarFailLogged = true;
      }
      serveAvatarPlaceholder(res);
      return;
    }
  }

  try {
    const upstream = await fetchKoyroWithRetry(
      target,
      req.headers.accept || "*/*"
    );
    const buf = Buffer.from(await upstream.arrayBuffer());
    const headers = {
      "Cache-Control": isAvatar
        ? "public, max-age=3600"
        : "public, max-age=60",
      "X-Koyro-Cache": "MISS",
    };
    const ct = upstream.headers.get("content-type");
    if (ct) headers["Content-Type"] = ct;

    res.writeHead(upstream.status, headers);
    res.end(buf);
  } catch (err) {
    console.warn("KOYRO proxy error:", shortErr(err));
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        error: isAvatar
          ? "Avatar unavailable"
          : "KOYRO timed out. Try again in a minute.",
      })
    );
  }
}

function startKoyroWarmer() {
  // Board counts come from RealityTally. Keep the seed HTML only so old
  // /koyro season requests still return something without hitting dead DNS.
  getSeasonCache();
}

const AVATAR_SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#1c1a16"/><circle cx="48" cy="38" r="14" fill="#c6f432"/><rect x="24" y="58" width="48" height="22" rx="11" fill="#c6f432"/></svg>`
);
let avatarSkipUntil = 0;
let avatarFailLogged = false;

function serveAvatarPlaceholder(res) {
  res.writeHead(200, {
    "Content-Type": "image/svg+xml",
    "Cache-Control": "public, max-age=300",
    "X-Koyro-Cache": "PLACEHOLDER",
  });
  res.end(AVATAR_SVG);
}

async function handleBoardApi(_req, res) {
  try {
    const live = await getRealityTallyBoard();
    json(res, 200, live);
    return;
  } catch (err) {
    console.warn("RealityTally board failed:", err?.message || err);
  }
  const snapshot = loadBoardSnapshot();
  if (!snapshot) {
    json(res, 404, { error: "No board snapshot" });
    return;
  }
  json(res, 200, {
    contestants: snapshot.contestants,
    updatedAt: snapshot.updatedAt,
    source: "snapshot",
    fromCache: true,
  });
}

function safeStaticPath(urlPath) {
  const clean = decodeURIComponent(urlPath.split("?")[0]);
  const resolved = normalize(join(DIST, clean));
  if (!resolved.startsWith(DIST)) return null;
  return resolved;
}

async function serveStatic(req, res, urlPath) {
  let filePath = safeStaticPath(urlPath === "/" ? "/index.html" : urlPath);
  if (!filePath) {
    res.writeHead(400).end("Bad path");
    return;
  }

  if (!existsSync(filePath)) {
    filePath = join(DIST, "index.html");
  }

  const type = MIME[extname(filePath)] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": type });
  createReadStream(filePath).pipe(res);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);

  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url.pathname.startsWith("/koyro/")) {
    const path = url.pathname.replace(/^\/koyro/, "") + url.search;
    await proxyKoyro(req, res, path);
    return;
  }

  if (url.pathname === "/api/vibes") {
    await handleVibes(req, res);
    return;
  }

  if (url.pathname === "/api/house-status") {
    try {
      const payload = await getHouseStatusLive();
      json(res, 200, payload);
    } catch (err) {
      console.error("house-status error", err);
      json(res, 502, {
        error:
          err instanceof Error
            ? err.message
            : "Could not load live house status",
      });
    }
    return;
  }

  if (url.pathname === "/api/board") {
    await handleBoardApi(req, res);
    return;
  }

  if (url.pathname.startsWith("/api/avatar/")) {
    const handle = decodeURIComponent(
      url.pathname.slice("/api/avatar/".length)
    )
      .replace(/[^a-z0-9._]/gi, "")
      .toLowerCase();
    const cached = join(DATA_DIR, "avatars", `${handle}.jpg`);
    const shipped = join(DIST, "avatars", `${handle}.jpg`);
    const file = existsSync(cached) ? cached : shipped;
    if (handle && existsSync(file)) {
      res.writeHead(200, {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=3600",
      });
      createReadStream(file).pipe(res);
      return;
    }
    serveAvatarPlaceholder(res);
    return;
  }

  await serveStatic(req, res, url.pathname);
});

if (!existsSync(DIST)) {
  console.error("Missing dist/. Run npm run build first.");
  process.exit(1);
}

attachHouseRoom(server);

// Load any previous season snapshot before accepting traffic
getSeasonCache();
startKoyroWarmer();

server.listen(PORT, "0.0.0.0", () => {
  console.log(`BB20Followers listening on :${PORT}`);
});
