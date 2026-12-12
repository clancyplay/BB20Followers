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
const KOYRO_DISK = join(DATA_DIR, "koyro-season-20.html");
const KOYRO_DISK_META = join(DATA_DIR, "koyro-season-20.meta.json");
let koyroRefreshInFlight = null;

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

function getSeasonCache() {
  const key = SEASON_PATH;
  let cached = koyroPageCache.get(key);
  if (!cached) {
    cached = loadDiskSeasonCache();
    if (cached) koyroPageCache.set(key, cached);
  }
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
      return putSeasonCache(buf, ct);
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
    if (cached && age < KOYRO_FRESH_MS) {
      serveCachedSeason(res, cached, "HIT");
      return;
    }
    if (cached) {
      // Stale-while-revalidate: answer now, refresh in background
      serveCachedSeason(res, cached, "STALE");
      void refreshSeasonCache().catch((err) => {
        console.warn("KOYRO background refresh failed:", shortErr(err));
      });
      return;
    }
    try {
      const entry = await refreshSeasonCache();
      serveCachedSeason(res, entry, "MISS");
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
  // Warm once on boot, then every 5 minutes so STALE is rare
  void refreshSeasonCache().catch((err) => {
    console.warn("KOYRO warm-up failed:", shortErr(err));
  });
  setInterval(() => {
    void refreshSeasonCache().catch((err) => {
      console.warn("KOYRO warm refresh failed:", shortErr(err));
    });
  }, KOYRO_FRESH_MS).unref?.();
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
