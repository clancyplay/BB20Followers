import type { ContestantStatus } from "./data";

/** Canonical in/out status — update here when Weekend Ka Vaar results drop. */
export type HouseStatus = {
  status: ContestantStatus;
  exitNote?: string;
  note?: string;
};

export const HOUSE_STATUS: Record<string, HouseStatus> = {
  "@arishfakhan138": { status: "active" },
  "@officialkanikamann": { status: "active" },
  "@aamrapali1101": { status: "active" },
  "@scoutop": { status: "active" },
  "@yung_dsa": { status: "active" },
  "@fun.with.gullu.g": { status: "active" },
  "@qazitouqeer_official": { status: "active" },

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

export function applyHouseStatus<
  T extends {
    handle: string;
    status: ContestantStatus;
    exitNote?: string;
    note?: string;
  },
>(c: T): T {
  const key = c.handle.toLowerCase().startsWith("@")
    ? c.handle.toLowerCase()
    : `@${c.handle.toLowerCase()}`;
  const hs = HOUSE_STATUS[key];
  if (!hs) return c;
  return {
    ...c,
    status: hs.status,
    exitNote: hs.exitNote,
    note: hs.note ?? (hs.status === "eliminated" ? undefined : c.note),
  };
}
