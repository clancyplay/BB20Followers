/** Live housemate in/out from Wikipedia BB20 status table. */

const WIKI_API =
  "https://en.wikipedia.org/w/api.php?action=parse&page=Bigg_Boss_(Hindi_TV_series)_season_20&prop=wikitext&format=json";

/** Short wiki names → Instagram handles used on the board. */
const NAME_TO_HANDLE = {
  aamrapali: "@aamrapali1101",
  arishfa: "@arishfakhan138",
  gullu: "@fun.with.gullu.g",
  kanika: "@officialkanikamann",
  mahhi: "@mahhivij",
  qazi: "@qazitouqeer_official",
  scout: "@scoutop",
  uditi: "@uditisinghh",
  yung: "@yung_dsa",
  "yung dsa": "@yung_dsa",
  love: "@lovegillkalakaar",
  manish: "@abhinetamanishgoel",
  aasif: "@aasifkhan_1",
  asif: "@aasifkhan_1",
  mary: "@mcmary.kom",
  aman: "@gandhi_aman_",
  nakul: "@nakul_dhull",
  nakull: "@nakul_dhull",
  rhiti: "@rhititiwari",
  isha: "@isharikhi",
  rohed: "@rohedkhan__",
};

let cache = null;
const CACHE_TTL_MS = 60 * 1000;

function stripWiki(s) {
  let t = String(s || "");
  // Nested footnotes first
  t = t.replace(/\{\{efn[\s\S]*?\}\}/gi, " ");
  // Keep useful template labels
  t = t.replace(/\{\{\s*Eliminated\s*\|\s*([^}|]+)\s*(?:\|[^}]*)?\}\}/gi, "$1");
  t = t.replace(/\{\{\s*Quit\s*\|\s*([^}|]+)\s*(?:\|[^}]*)?\}\}/gi, "$1");
  t = t.replace(/\{\{\s*cRemoved\s*\|\s*([^}|]+)\s*(?:\|[^}]*)?\}\}/gi, "$1");
  t = t.replace(/\{\{\s*nowrap\s*\|\s*([^}]+)\}\}/gi, "$1");
  t = t.replace(/\{\{[^}]*\}\}/g, " ");
  t = t.replace(/<\/?[^>]+>/g, " ");
  t = t.replace(/'{2,}/g, "");
  t = t.replace(/\[\[[^\]]*\|([^\]]+)\]\]/g, "$1");
  t = t.replace(/\[\[([^\]]+)\]\]/g, "$1");
  return t.replace(/\s+/g, " ").trim();
}

function dayToWeek(day) {
  if (!day || day < 1) return null;
  return Math.max(1, Math.round(day / 7));
}

/**
 * Day 0 is midnight IST on the 6 Sept 2026 premiere.
 * Wikipedia "Day N" is that many midnights later. The episode announces
 * the exit around 10:00 PM IST the evening before that midnight, so the
 * board flips then — not the next night, and not before the episode.
 */
const PREMIERE_MS = Date.parse("2026-09-06T00:00:00+05:30");
const ANNOUNCE_BEFORE_MIDNIGHT_MS = 2 * 60 * 60 * 1000;

function evictionHasAired(day) {
  if (!day || !Number.isFinite(day)) return true;
  const revealAt =
    PREMIERE_MS + day * 86_400_000 - ANNOUNCE_BEFORE_MIDNIGHT_MS;
  return Date.now() >= revealAt;
}

function forBroadcast(row) {
  if (row.status === "eliminated" && !evictionHasAired(row.exitDay)) {
    return { status: "active" };
  }
  const { exitDay: _exitDay, ...rest } = row;
  return rest;
}

function parseStatusCell(raw, dayExited) {
  const text = stripWiki(raw).toLowerCase();
  const day = dayExited
    ? Number(String(dayExited).match(/(\d+)/)?.[1])
    : null;
  const week = day ? dayToWeek(day) : null;
  const weekBit = week ? `Week ${week}` : day ? `Day ${day}` : null;

  if (/eject|remov/.test(text)) {
    return {
      status: "eliminated",
      exitNote: weekBit
        ? `${weekBit} · Removed`
        : "Removed from house",
    };
  }
  if (/walk|quit/.test(text)) {
    return {
      status: "eliminated",
      exitNote: weekBit ? `${weekBit} · Walked out` : "Walked out",
    };
  }
  if (/evict/.test(text)) {
    return {
      status: "eliminated",
      exitNote: weekBit ? `${weekBit} · Evicted` : "Evicted",
    };
  }
  // Finale placements have left the vote. Empty status can still mean the
  // last two are inside even after Wikipedia fills in the exit day.
  if (/runner/.test(text)) {
    const place = stripWiki(raw).replace(/\s+/g, " ").trim() || "Runner-up";
    return {
      status: "eliminated",
      exitNote: weekBit ? `${weekBit} · ${place}` : place,
    };
  }
  if (/\bwinner\b/.test(text)) {
    return {
      status: "eliminated",
      exitNote: weekBit ? `${weekBit} · Winner` : "Winner",
    };
  }
  // Nominated / House Captain / Finalist / Safe → still inside, vote stays on
  if (
    /nominat|captain|finalist|safe|in the house|present/.test(text) ||
    !text
  ) {
    return { status: "active" };
  }
  // Unknown but has exit day → treat as out
  if (day) {
    return {
      status: "eliminated",
      exitNote: weekBit ? `${weekBit} · Out` : "Out",
    };
  }
  return { status: "active" };
}

function extractStatusTable(wikitext) {
  const idx = wikitext.search(/housemates\s+status/i);
  if (idx < 0) throw new Error("Wikipedia status section missing");
  const slice = wikitext.slice(idx, idx + 12_000);
  const tableMatch = slice.match(/\{\|[\s\S]*?\n\|\}/);
  if (!tableMatch) throw new Error("Wikipedia status table missing");
  return tableMatch[0];
}

function parseRows(table) {
  const blocks = table.split(/\n\|-/).slice(1);
  const byHandle = {};
  for (const block of blocks) {
    if (/^\s*\|\}/.test(block)) continue;
    const cells = [];
    for (const line of block.split("\n")) {
      const m = line.match(/^(?:!|\|)(.*)$/);
      if (!m) continue;
      let cell = m[1];
      // Drop style=… | payload
      const pipe = cell.indexOf("|");
      if (/style\s*=/i.test(cell) && pipe >= 0) {
        cell = cell.slice(pipe + 1);
      } else if (/^[\s\d]+$/.test(cell.trim()) && cells.length === 0) {
        // Sr. number cell
        cells.push(cell.trim());
        continue;
      }
      cells.push(cell.trim());
    }
    // Expect: Sr, Name, Day entered, Day exited, Status
    if (cells.length < 5) continue;
    const name = stripWiki(cells[1]).split("(")[0].trim();
    if (!name || /^\d+$/.test(name)) continue;
    const key = name.toLowerCase();
    const handle = NAME_TO_HANDLE[key];
    if (!handle) continue;
    const dayExited = stripWiki(cells[3]);
    const statusRaw = cells.slice(4).join(" ");
    const parsed = parseStatusCell(statusRaw, dayExited);
    const exitDay = Number(String(dayExited).match(/(\d+)/)?.[1]);
    byHandle[handle] = {
      ...parsed,
      exitDay: Number.isFinite(exitDay) ? exitDay : null,
    };
  }
  return byHandle;
}

function handleForWikiName(name) {
  const key = stripWiki(name).toLowerCase();
  if (!key) return null;
  if (NAME_TO_HANDLE[key]) return NAME_TO_HANDLE[key];
  const hit = Object.keys(NAME_TO_HANDLE)
    .sort((a, b) => b.length - a.length)
    .find((alias) => key.includes(alias));
  return hit ? NAME_TO_HANDLE[hit] : null;
}

function infoboxField(wikitext, field) {
  const match = wikitext.match(
    new RegExp(`\\|\\s*${field}\\s*=\\s*([^\\n|]*)`, "i")
  );
  return match ? stripWiki(match[1]) : "";
}

/** Wikipedia is still blank right after the finale. Keep polling, and use the announced result until the page catches up. */
const ANNOUNCED_FINALE = {
  winner: "@yung_dsa",
  runnerUp: "@qazitouqeer_official",
};

function applyFinale(rawStatuses, wikitext) {
  const next = { ...rawStatuses };
  const wikiWinner = handleForWikiName(infoboxField(wikitext || "", "winner"));
  const wikiRunner = handleForWikiName(infoboxField(wikitext || "", "runner_up"));
  const tableWinner = Object.entries(next).find(([, row]) =>
    /\bwinner\b/i.test(row.exitNote || "")
  )?.[0];
  const winner = wikiWinner || tableWinner || ANNOUNCED_FINALE.winner;
  const runnerUp = wikiRunner || ANNOUNCED_FINALE.runnerUp;
  if (winner && next[winner]) {
    next[winner] = {
      status: "eliminated",
      exitNote: "Winner",
      exitDay: next[winner].exitDay ?? 105,
    };
  }
  if (runnerUp && runnerUp !== winner && next[runnerUp]) {
    next[runnerUp] = {
      status: "eliminated",
      exitNote: "1st Runner-up",
      exitDay: next[runnerUp].exitDay ?? 105,
    };
  }
  return { raw: next, winner: winner || null, runnerUp: runnerUp || null };
}

function payloadFrom(rawStatuses, fromCache, finale) {
  const statuses = {};
  for (const [handle, row] of Object.entries(rawStatuses)) {
    statuses[handle] = forBroadcast(row);
  }
  const count = Object.keys(statuses).length;
  const inside = Object.values(statuses).filter(
    (s) => s.status === "active"
  ).length;
  const winner = finale?.winner ?? null;
  return {
    statuses,
    inside,
    out: count - inside,
    winner,
    runnerUp: finale?.runnerUp ?? null,
    votingOpen: !winner && inside > 0,
    source: "wikipedia",
    updatedAt: new Date().toISOString(),
    fromCache,
  };
}

export async function getHouseStatusLive() {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) {
    // Re-apply the 10 PM gate on every read so a warm cache still flips on time.
    return payloadFrom(cache.raw, true, cache.finale);
  }

  const res = await fetch(WIKI_API, {
    headers: {
      Accept: "application/json",
      "User-Agent":
        "BB20Followers/1.0 (+https://github.com/clancyplay/BB20Followers)",
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
  const json = await res.json();
  const wikitext = json?.parse?.wikitext?.["*"];
  if (!wikitext) throw new Error("Wikipedia wikitext empty");

  const table = extractStatusTable(wikitext);
  const raw = parseRows(table);
  const count = Object.keys(raw).length;
  if (count < 8) throw new Error(`Only parsed ${count} statuses`);

  const finale = applyFinale(raw, wikitext);
  cache = { at: Date.now(), raw: finale.raw, finale };
  return payloadFrom(finale.raw, false, finale);
}
