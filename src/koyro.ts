import { CONTESTANTS, type Contestant } from "./data";
import {
  applyHouseStatus,
  fetchLiveHouse,
  fetchLiveHouseStatus,
  type HouseStatus,
} from "./houseStatus";

type Growth = {
  absolute?: number;
  percentage?: number;
};

type KoyroRow = {
  contestant?: {
    name?: string;
    instagramHandle?: string;
    id?: string;
  };
  currentInstagram?: number;
  igGrowth24h?: Growth;
  igGrowth7d?: Growth;
  igGrowth30d?: Growth;
  lastUpdated?: string;
};

function findEscapedArray(html: string, key: string): string {
  const marker = `\\"${key}\\":[`;
  const start = html.indexOf(marker);
  if (start < 0) throw new Error("KOYRO payload not found");

  const from = start + `\\"${key}\\":`.length;
  let depth = 0;
  let end = -1;
  for (let i = from; i < html.length; i++) {
    const ch = html[i];
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  if (end < 0) throw new Error("KOYRO payload incomplete");
  return html.slice(from, end);
}

function unescapeNextPayload(raw: string): string {
  return raw
    .replace(/\$undefined/g, "null")
    .replace(/\\"/g, '"')
    .replace(/\\n/g, "\n")
    .replace(/\\u0026/g, "&")
    .replace(/\\\\/g, "\\");
}

function extractInitialAnalytics(html: string): KoyroRow[] {
  const escaped = findEscapedArray(html, "initialAnalytics");
  let jsonText = unescapeNextPayload(escaped);
  jsonText = jsonText.replace(/"\$[^"]*"/g, "null");

  const parsed = JSON.parse(jsonText) as KoyroRow[];
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("KOYRO returned empty rankings");
  }
  return parsed;
}

function mergeWithBaselines(
  rows: KoyroRow[],
  liveStatus?: Record<string, HouseStatus> | null
): Contestant[] {
  const byHandle = new Map(
    CONTESTANTS.map((c) => [c.handle.replace(/^@/, "").toLowerCase(), c])
  );

  const merged: Contestant[] = [];
  for (const row of rows) {
    const handleRaw = row.contestant?.instagramHandle?.toLowerCase();
    if (!handleRaw || row.currentInstagram == null) continue;
    const base = byHandle.get(handleRaw);
    const followers = Math.round(row.currentInstagram);

    const next: Contestant = base
      ? {
          ...base,
          name: row.contestant?.name ?? base.name,
          handle: `@${handleRaw}`,
          followers,
          pct24: Number(row.igGrowth24h?.percentage ?? base.pct24),
          pct7: Number(row.igGrowth7d?.percentage ?? base.pct7),
          pct30: Number(row.igGrowth30d?.percentage ?? base.pct30),
          avatarId: row.contestant?.id ?? base.avatarId,
        }
      : {
          name: row.contestant?.name ?? handleRaw,
          handle: `@${handleRaw}`,
          followers,
          pct24: Number(row.igGrowth24h?.percentage ?? 0),
          pct7: Number(row.igGrowth7d?.percentage ?? 0),
          pct30: Number(row.igGrowth30d?.percentage ?? 0),
          entry: followers,
          avatarId: row.contestant?.id ?? "",
          status: "active",
          note: "New on KOYRO",
        };

    merged.push(applyHouseStatus(next, liveStatus));
  }

  if (merged.length < 8) {
    throw new Error(`Only matched ${merged.length} contestants`);
  }

  // Keep known housemates missing from this KOYRO snapshot (still show with last baseline counts)
  const seen = new Set(merged.map((m) => m.handle.toLowerCase()));
  for (const c of CONTESTANTS) {
    if (!seen.has(c.handle.toLowerCase())) {
      merged.push(applyHouseStatus({ ...c }, liveStatus));
    }
  }
  return merged;
}

export type RefreshResult = {
  contestants: Contestant[];
  updatedAt: string;
  fromCache?: boolean;
  source?: string;
  votingOpen: boolean;
  winner: string | null;
};

function formatUpdatedAt(raw: string | undefined): string {
  if (!raw) {
    return new Date().toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    });
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

export async function refreshFromKoyro(
  signal?: AbortSignal
): Promise<RefreshResult> {
  const [koyroRes, liveStatus] = await Promise.all([
    fetch("/koyro/shows/bigg-boss/season-20", {
      signal,
      headers: { Accept: "text/html" },
    }),
    fetchLiveHouseStatus(signal),
  ]);
  const res = koyroRes;
  if (!res.ok) {
    let detail = `KOYRO HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) detail = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  const html = await res.text();
  if (html.trimStart().startsWith("{")) {
    const body = JSON.parse(html) as { error?: string };
    throw new Error(body.error || "KOYRO unavailable");
  }
  const rows = extractInitialAnalytics(html);
  const contestants = mergeWithBaselines(rows, liveStatus);
  const updatedAt = formatUpdatedAt(
    rows.find((r) => r.lastUpdated)?.lastUpdated
  );
  const cacheHdr = (res.headers.get("x-koyro-cache") || "").toUpperCase();
  const fromCache =
    cacheHdr === "HIT" || cacheHdr === "STALE" || cacheHdr === "SEED";
  return {
    contestants,
    updatedAt,
    fromCache,
    votingOpen: false,
    winner: null,
  };
}

/** Fallback when koyro.in DNS is dead — server seed snapshot. */
export async function refreshFromSnapshot(
  signal?: AbortSignal
): Promise<RefreshResult> {
  const [boardRes, liveStatus] = await Promise.all([
    fetch("/api/board", { signal, headers: { Accept: "application/json" } }),
    fetchLiveHouse(signal),
  ]);
  if (!boardRes.ok) throw new Error(`Board snapshot HTTP ${boardRes.status}`);
  const body = (await boardRes.json()) as {
    contestants?: Array<{
      name: string;
      handle: string;
      followers: number;
      pct24: number;
      pct7: number;
      pct30: number;
      entry: number;
      avatarId: string;
      note?: string;
    }>;
    updatedAt?: string;
    source?: string;
    fromCache?: boolean;
  };
  if (!Array.isArray(body.contestants) || body.contestants.length < 5) {
    throw new Error("Board snapshot empty");
  }

  const byHandle = new Map(
    CONTESTANTS.map((c) => [c.handle.toLowerCase(), c])
  );
  const contestants = body.contestants.map((row) => {
    const handle = row.handle.toLowerCase().startsWith("@")
      ? row.handle.toLowerCase()
      : `@${row.handle.toLowerCase()}`;
    const base = byHandle.get(handle);
    const next: Contestant = {
      name: row.name || base?.name || handle,
      handle,
      followers: Math.round(row.followers),
      pct24: Number(row.pct24 ?? base?.pct24 ?? 0),
      pct7: Number(row.pct7 ?? base?.pct7 ?? 0),
      pct30: Number(row.pct30 ?? base?.pct30 ?? 0),
      entry: Number(row.entry ?? base?.entry ?? row.followers),
      avatarId: row.avatarId || base?.avatarId || "",
      status: base?.status ?? "active",
      note: row.note ?? base?.note,
      exitNote: base?.exitNote,
    };
    return applyHouseStatus(next, liveStatus?.statuses);
  });

  return {
    contestants,
    updatedAt: body.updatedAt || "Snapshot",
    fromCache: body.source !== "realitytally",
    source: body.source,
    votingOpen: liveStatus?.votingOpen ?? false,
    winner: liveStatus?.winner ?? null,
  };
}

/** Live counts come from RealityTally. /api/board falls back to the last snapshot. */
export async function refreshBoard(signal?: AbortSignal): Promise<RefreshResult> {
  return refreshFromSnapshot(signal);
}
