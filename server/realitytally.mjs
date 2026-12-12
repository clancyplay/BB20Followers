import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBoardSnapshot } from "./board-snapshot.mjs";

const AVATAR_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "data",
  "avatars"
);

const ORIGIN = "https://realitytally.com";
const SEASON_URL = `${ORIGIN}/bigg-boss/season-20/`;
const UA = "BB20Followers/1.0 (+https://github.com/clancyplay/BB20Followers)";

const FALLBACK_SLUGS = [
  "arishfa-khan",
  "kanika-mann",
  "amrapali-dubey",
  "scout-op",
  "yung-dsa",
  "qazi-touqeer",
  "gullu",
  "mahhi-vij",
  "nakul-dhull",
  "uditi-singh",
  "mary-kom",
  "love-gill",
  "isha-rikhi",
  "aasif-khan",
  "aman-gandhi",
  "rohed-khan",
  "rhiti-tiwari",
  "manish-goel",
];

let cache = null;
const CACHE_TTL_MS = 10 * 60 * 1000;
let inFlight = null;

function parseCompact(raw) {
  const s = String(raw).replace(/,/g, "").trim();
  const m = s.match(/^([+-]?[\d.]+)\s*([KMB])?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  const unit = (m[2] || "").toUpperCase();
  const mul = unit === "B" ? 1e9 : unit === "M" ? 1e6 : unit === "K" ? 1e3 : 1;
  return Math.round(n * mul);
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");
}

function parseHistory(html) {
  const rows = [];
  const re =
    /<td[^>]*>\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s*<\/td>\s*<td[^>]*>\s*([\d,]+)\s*<\/td>/g;
  let m;
  while ((m = re.exec(html))) {
    const followers = Number(m[2].replace(/,/g, ""));
    if (!Number.isFinite(followers)) continue;
    rows.push({ date: m[1], followers });
  }
  return rows;
}

function parsePhotoUrl(html) {
  const re =
    /class="([^"]*\bav\b[^"]*)"(?:\s+style="--s:(\d+)px")?[\s\S]{0,500}?<img[^>]+src="(https:\/\/scontent[^"]+)"/gi;
  let best = null;
  let bestSize = -1;
  let m;
  while ((m = re.exec(html))) {
    const cls = m[1];
    if (!/\blive\b/.test(cls) && !/\bring\b/.test(cls)) continue;
    const size = Number(m[2] || 0);
    if (size >= bestSize) {
      bestSize = size;
      best = m[3].replace(/&amp;/g, "&");
    }
  }
  return best;
}

async function cacheProfilePhoto(handle, url) {
  if (!url || !handle) return;
  const file = join(AVATAR_DIR, `${handle.replace(/^@/, "").toLowerCase()}.jpg`);
  try {
    if (existsSync(file)) {
      const age = Date.now() - statSync(file).mtimeMs;
      if (age < 6 * 60 * 60 * 1000) return;
    }
  } catch {
    /* refetch */
  }
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; BB20Followers/1.0; +https://github.com/clancyplay/BB20Followers)",
        Referer: "https://www.instagram.com/",
        Accept: "image/avif,image/webp,image/*,*/*",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 2_000) return;
    mkdirSync(AVATAR_DIR, { recursive: true });
    writeFileSync(file, buf);
  } catch (err) {
    console.warn(`avatar ${handle}:`, err?.message || err);
  }
}

function parsePerson(html, slug) {
  const text = stripTags(html);
  const faq = text.match(
    /([A-Za-z][A-Za-z0-9 .'\-]{1,48}?)\s*\(@([a-z0-9._]+)\)\s+has\s+([\d,]+)\s+Instagram followers/i
  );
  if (!faq) return null;
  const followers = Number(faq[3].replace(/,/g, ""));
  if (!Number.isFinite(followers) || followers < 1000) return null;

  const week = text.match(/([+\-−]?\d+(?:\.\d+)?)%\s+in the last 7 days/i);
  const asOf = text.match(/as of\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i);
  const history = parseHistory(html);
  let pct24 = 0;
  if (history.length >= 2 && history[1].followers > 0) {
    pct24 =
      ((history[0].followers - history[1].followers) / history[1].followers) *
      100;
  }

  return {
    slug,
    name: faq[1].trim(),
    handle: `@${faq[2].toLowerCase()}`,
    followers: history[0]?.followers || followers,
    pct24: Math.round(pct24 * 100) / 100,
    pct7: week ? Number(week[1].replace("−", "-")) : null,
    asOf: asOf?.[1] || history[0]?.date || null,
    photoUrl: parsePhotoUrl(html),
  };
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: {
      Accept: "text/html",
      "User-Agent": UA,
      "Accept-Language": "en-IN,en;q=0.9",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return res.text();
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker())
  );
  return out;
}

async function listSlugs() {
  try {
    const html = await fetchText(SEASON_URL);
    const slugs = [
      ...new Set(
        [...html.matchAll(/\/people\/([a-z0-9-]+)\//g)].map((m) => m[1])
      ),
    ];
    if (slugs.length >= 8) return slugs;
  } catch (err) {
    console.warn("RealityTally season index failed:", err?.message || err);
  }
  return FALLBACK_SLUGS;
}

function mergeWithSnapshot(people) {
  const snapshot = loadBoardSnapshot();
  const byHandle = new Map(
    (snapshot?.contestants || []).map((c) => [c.handle.toLowerCase(), c])
  );
  const seen = new Set();
  const contestants = [];

  for (const person of people) {
    if (!person) continue;
    const base = byHandle.get(person.handle);
    seen.add(person.handle);
    contestants.push({
      name: person.name || base?.name,
      handle: person.handle,
      followers: person.followers,
      pct24: person.pct24,
      pct7: person.pct7 ?? base?.pct7 ?? 0,
      pct30: base?.pct30 ?? 0,
      entry: base?.entry ?? person.followers,
      avatarId: base?.avatarId || "",
      note: base?.note,
    });
  }

  // Keep roster rows RealityTally didn't return this round
  for (const row of snapshot?.contestants || []) {
    const handle = row.handle.toLowerCase();
    if (!seen.has(handle)) contestants.push(row);
  }

  const dates = people.map((p) => p?.asOf).filter(Boolean);
  const updatedAt = dates[0]
    ? `${dates[0]} · RealityTally`
    : new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  return {
    contestants,
    updatedAt,
    source: "realitytally",
    fromCache: false,
  };
}

async function loadLive() {
  const slugs = await listSlugs();
  const pages = await mapPool(slugs, 4, async (slug) => {
    try {
      const html = await fetchText(`${ORIGIN}/people/${slug}/`);
      const person = parsePerson(html, slug);
      if (person) await cacheProfilePhoto(person.handle, person.photoUrl);
      return person;
    } catch (err) {
      console.warn(`RealityTally ${slug}:`, err?.message || err);
      return null;
    }
  });
  const parsed = pages.filter(Boolean);
  if (parsed.length < 8) {
    throw new Error(`RealityTally parsed only ${parsed.length} profiles`);
  }
  return mergeWithSnapshot(parsed);
}

export async function getRealityTallyBoard() {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return { ...cache.payload, fromCache: true };
  }
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const payload = await loadLive();
      cache = { at: Date.now(), payload };
      return payload;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
