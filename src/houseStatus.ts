import type { ContestantStatus } from "./data";

/** Fallback in/out map when Wikipedia sync is down. */
export type HouseStatus = {
  status: ContestantStatus;
  exitNote?: string;
  note?: string;
};

export const HOUSE_STATUS: Record<string, HouseStatus> = {
  "@yung_dsa": { status: "eliminated", exitNote: "Winner" },
  "@qazitouqeer_official": {
    status: "eliminated",
    exitNote: "1st Runner-up",
  },

  "@scoutop": { status: "eliminated", exitNote: "Week 15 · 2nd Runner-up" },
  "@fun.with.gullu.g": { status: "eliminated", exitNote: "Week 15 · 3rd Runner-up" },
  "@arishfakhan138": { status: "eliminated", exitNote: "Week 15 · 4th Runner-up" },
  "@aamrapali1101": { status: "eliminated", exitNote: "Week 15 · Evicted" },
  "@officialkanikamann": { status: "eliminated", exitNote: "Week 14 · Evicted" },
  "@mahhivij": { status: "eliminated", exitNote: "Week 13 · Evicted" },
  "@uditisinghh": { status: "eliminated", exitNote: "Week 13 · Evicted" },
  "@lovegillkalakaar": { status: "eliminated", exitNote: "Week 12 · Evicted" },
  "@abhinetamanishgoel": {
    status: "eliminated",
    exitNote: "Week 11 · Walked out",
    note: "Wildcard W5",
  },
  "@aasifkhan_1": { status: "eliminated", exitNote: "Week 8 · Evicted" },
  "@mcmary.kom": { status: "eliminated", exitNote: "Week 7 · Evicted" },
  "@gandhi_aman_": { status: "eliminated", exitNote: "Week 6 · Evicted" },
  "@nakul_dhull": {
    status: "eliminated",
    exitNote: "Week 6 · Removed (violence)",
    note: "Wildcard",
  },
  "@rhititiwari": { status: "eliminated", exitNote: "Week 4 · Evicted" },
  "@isharikhi": { status: "eliminated", exitNote: "Week 3 · Evicted" },
  "@rohedkhan__": { status: "eliminated", exitNote: "Week 2 · Evicted" },
};

function handleKey(handle: string): string {
  return handle.toLowerCase().startsWith("@")
    ? handle.toLowerCase()
    : `@${handle.toLowerCase()}`;
}

/** Live Wikipedia map overlays fallback; never reinstate someone local already marked out if live is missing them. */
export function resolveHouseStatus(
  handle: string,
  live?: Record<string, HouseStatus> | null
): HouseStatus | undefined {
  const key = handleKey(handle);
  const local = HOUSE_STATUS[key];
  const remote = live?.[key];
  if (!remote && !local) return undefined;
  if (!remote) return local;
  if (!local) return remote;

  // Wiki says out → trust it (freshest eviction source)
  if (remote.status === "eliminated") {
    return {
      status: "eliminated",
      exitNote: remote.exitNote ?? local.exitNote,
      note: local.note,
    };
  }

  // Wiki says inside but local already out → keep out (wiki lag guard)
  if (local.status === "eliminated") return local;

  return { status: "active", note: local.note };
}

export function applyHouseStatus<
  T extends {
    handle: string;
    status: ContestantStatus;
    exitNote?: string;
    note?: string;
  },
>(c: T, live?: Record<string, HouseStatus> | null): T {
  const hs = resolveHouseStatus(c.handle, live);
  if (!hs) return c;
  return {
    ...c,
    status: hs.status,
    exitNote: hs.exitNote,
    note: hs.note ?? (hs.status === "eliminated" ? undefined : c.note),
  };
}

export type LiveHouseStatusResponse = {
  statuses: Record<string, HouseStatus>;
  inside: number;
  out: number;
  winner?: string | null;
  runnerUp?: string | null;
  votingOpen?: boolean;
  source: string;
  updatedAt: string;
  fromCache?: boolean;
};

const LIVE_CACHE_KEY = "bb20-house-status-v3";

export function winnerHandle(
  statuses?: Record<string, HouseStatus> | null
): string | null {
  if (!statuses) return null;
  const hit = Object.entries(statuses).find(([, row]) =>
    /\bwinner\b/i.test(row.exitNote || "")
  );
  return hit?.[0] ?? null;
}

export function loadCachedLiveStatus(): Record<string, HouseStatus> | null {
  try {
    const raw = localStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { statuses?: Record<string, HouseStatus> };
    if (!parsed.statuses || Object.keys(parsed.statuses).length < 5) return null;
    return parsed.statuses;
  } catch {
    return null;
  }
}

function saveCachedLiveStatus(body: LiveHouseStatusResponse) {
  try {
    localStorage.setItem(
      LIVE_CACHE_KEY,
      JSON.stringify({
        statuses: body.statuses,
        winner: body.winner ?? winnerHandle(body.statuses),
        votingOpen: body.votingOpen ?? false,
        savedAt: Date.now(),
      })
    );
  } catch {
    /* ignore */
  }
}

export function loadCachedVotingOpen(): boolean {
  try {
    const raw = localStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as {
      statuses?: Record<string, HouseStatus>;
      votingOpen?: boolean;
    };
    if (parsed.votingOpen === true) return true;
    if (winnerHandle(parsed.statuses)) return false;
    return false;
  } catch {
    return false;
  }
}

export async function fetchLiveHouseStatus(
  signal?: AbortSignal
): Promise<Record<string, HouseStatus> | null> {
  const live = await fetchLiveHouse(signal);
  return live?.statuses ?? null;
}

export async function fetchLiveHouse(
  signal?: AbortSignal
): Promise<LiveHouseStatusResponse | null> {
  try {
    const res = await fetch("/api/house-status", {
      signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return cachedHouse();
    const body = (await res.json()) as LiveHouseStatusResponse;
    if (!body?.statuses || Object.keys(body.statuses).length < 5) {
      return cachedHouse();
    }
    const winner = body.winner ?? winnerHandle(body.statuses);
    const normalized = {
      ...body,
      winner,
      votingOpen: body.votingOpen ?? (!winner && body.inside > 0),
    };
    saveCachedLiveStatus(normalized);
    return normalized;
  } catch {
    return cachedHouse();
  }
}

function cachedHouse(): LiveHouseStatusResponse | null {
  const statuses = loadCachedLiveStatus();
  if (!statuses) return null;
  const winner = winnerHandle(statuses);
  return {
    statuses,
    inside: Object.values(statuses).filter((s) => s.status === "active").length,
    out: Object.values(statuses).filter((s) => s.status !== "active").length,
    winner,
    votingOpen: loadCachedVotingOpen(),
    source: "cache",
    updatedAt: "Cached",
  };
}
