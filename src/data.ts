export type ContestantStatus = "active" | "eliminated";

export type Contestant = {
  name: string;
  handle: string;
  followers: number;
  pct24: number;
  pct7: number;
  pct30: number;
  entry: number;
  avatarId: string;
  status: ContestantStatus;
  /** e.g. "Week 2 · Evicted" */
  exitNote?: string;
  note?: string;
};

/** Baselines mirror data/board-snapshot.json — live refresh prefers KOYRO when reachable. */
export const CONTESTANTS: Contestant[] = [
  {
    name: "Arishfa Khan",
    handle: "@arishfakhan138",
    followers: 31_780_000,
    pct24: 0.2,
    pct7: 1.1,
    pct30: 5.1,
    entry: 29_100_000,
    avatarId: "34e2df4c-7fe5-4fc7-9e94-6d04a5254adc",
    status: "active",
  },
  {
    name: "Kanika Mann",
    handle: "@officialkanikamann",
    followers: 7_750_000,
    pct24: 0.0,
    pct7: 0.2,
    pct30: 0.0,
    entry: 7_300_000,
    avatarId: "d4c3e6b4-185f-480d-b081-b10a84e43995",
    status: "active",
  },
  {
    name: "Amrapali Dubey",
    handle: "@aamrapali1101",
    followers: 6_610_000,
    pct24: 0.1,
    pct7: 0.9,
    pct30: 6.7,
    entry: 6_000_000,
    avatarId: "80635d97-8263-4b77-a2c6-e83cf99f19f6",
    status: "active",
  },
  {
    name: "ScoutOP (Tanmay)",
    handle: "@scoutop",
    followers: 6_410_000,
    pct24: 0.2,
    pct7: 1.6,
    pct30: 9.0,
    entry: 4_400_000,
    avatarId: "4dff4fda-6782-4e5b-9b5f-62d504d3cf8d",
    status: "active",
  },
  {
    name: "Yung DSA",
    handle: "@yung_dsa",
    followers: 5_130_000,
    pct24: 1.0,
    pct7: 10.7,
    pct30: 79.8,
    entry: 120_000,
    avatarId: "06ea68d9-40d7-49d2-9f90-68c027f0af45",
    status: "active",
  },
  {
    name: "Qazi Touqeer",
    handle: "@qazitouqeer_official",
    followers: 3_090_000,
    pct24: 0.7,
    pct7: 7.1,
    pct30: 27.8,
    entry: 172_000,
    avatarId: "9ce14673-39bd-4298-83e4-7b4b77d159ac",
    status: "active",
  },
  {
    name: "Mahhi Vij",
    handle: "@mahhivij",
    followers: 2_700_000,
    pct24: 0.2,
    pct7: 5.0,
    pct30: 6.7,
    entry: 2_200_000,
    avatarId: "478eded1-5842-47dd-822c-1c65e96a4a58",
    status: "eliminated",
    exitNote: "Week 13 · Evicted",
  },
  {
    name: "Nakull Dhull",
    handle: "@nakul_dhull",
    followers: 2_520_000,
    pct24: -0.1,
    pct7: -0.3,
    pct30: -1.7,
    entry: 1_200_000,
    avatarId: "18b96210-4be9-4199-95b7-4d51fbb0a21b",
    status: "eliminated",
    exitNote: "Week 6 · Removed (violence)",
    note: "Wildcard",
  },
  {
    name: "Uditi Singh",
    handle: "@uditisinghh",
    followers: 2_440_000,
    pct24: 0.4,
    pct7: 3.7,
    pct30: 33.9,
    entry: 1_000_000,
    avatarId: "fb7e0234-c523-4b0d-b2a3-9b73a2e872a3",
    status: "eliminated",
    exitNote: "Week 13 · Evicted",
  },
  {
    name: "Gullu (Kushal)",
    handle: "@fun.with.gullu.g",
    followers: 2_320_000,
    pct24: 1.1,
    pct7: 4.7,
    pct30: 8.4,
    entry: 1_400_000,
    avatarId: "7dd1ac26-1570-4818-a940-0f96c9ab55bc",
    status: "active",
  },
  {
    name: "Mary Kom",
    handle: "@mcmary.kom",
    followers: 2_200_000,
    pct24: -0.1,
    pct7: -0.1,
    pct30: -0.5,
    entry: 2_000_000,
    avatarId: "761f15c6-117e-40de-97ff-98f039b2a76f",
    status: "eliminated",
    exitNote: "Week 7 · Evicted",
  },
  {
    name: "Love Gill",
    handle: "@lovegillkalakaar",
    followers: 1_650_000,
    pct24: 0.0,
    pct7: 1.0,
    pct30: 9.3,
    entry: 613_000,
    avatarId: "a85ca3b3-602d-4d2b-818c-d1b12c82b382",
    status: "eliminated",
    exitNote: "Week 12 · Evicted",
  },
  {
    name: "Isha Rikhi",
    handle: "@isharikhi",
    followers: 1_270_000,
    pct24: 0.0,
    pct7: 0.0,
    pct30: -0.5,
    entry: 1_100_000,
    avatarId: "90f07122-129e-488a-ad28-f405c3d3c064",
    status: "eliminated",
    exitNote: "Week 3 · Evicted",
  },
  {
    name: "Aasif Khan",
    handle: "@aasifkhan_1",
    followers: 827_000,
    pct24: 0.2,
    pct7: 2.0,
    pct30: 4.3,
    entry: 235_000,
    avatarId: "a729b57f-d560-45c4-ade3-e2e42683797a",
    status: "eliminated",
    exitNote: "Week 8 · Evicted",
  },
  {
    name: "Aman Gandhi",
    handle: "@gandhi_aman_",
    followers: 516_000,
    pct24: 0.1,
    pct7: 1.0,
    pct30: 1.4,
    entry: 428_000,
    avatarId: "ebf1c0f9-6762-4058-98e4-2ca9bc309a0f",
    status: "eliminated",
    exitNote: "Week 6 · Evicted",
  },
  {
    name: "Rohed Khan",
    handle: "@rohedkhan__",
    followers: 222_600,
    pct24: 0.1,
    pct7: 1.4,
    pct30: 7.1,
    entry: 30_700,
    avatarId: "534b503d-7aa1-471d-8998-e7e8a14215de",
    status: "eliminated",
    exitNote: "Week 2 · Evicted",
  },
  {
    name: "Manish Goel",
    handle: "@abhinetamanishgoel",
    followers: 146_500,
    pct24: 0.3,
    pct7: 5.8,
    pct30: 82.8,
    entry: 24_000,
    avatarId: "d5fdecfb-d304-4e27-b0be-f3dc5a4d39fe",
    status: "eliminated",
    exitNote: "Week 11 · Walked out",
    note: "Wildcard W5",
  },
  {
    name: "Rhiti Tiwari",
    handle: "@rhititiwari",
    followers: 126_000,
    pct24: 0.3,
    pct7: 1.8,
    pct30: 2.3,
    entry: 17_200,
    avatarId: "00246a99-89f1-498f-954d-337669ad2c06",
    status: "eliminated",
    exitNote: "Week 4 · Evicted",
  },
];

const HANDLE_BY_AVATAR = new Map(
  CONTESTANTS.map((c) => [c.avatarId, c.handle.replace(/^@/, "").toLowerCase()])
);

/** Shipped portraits in /avatars so every device gets them, not only this machine's cache. */
export function avatarUrl(idOrHandle: string): string {
  const raw = idOrHandle.replace(/^@/, "");
  const handle = (HANDLE_BY_AVATAR.get(idOrHandle) || raw).toLowerCase();
  return `/avatars/${encodeURIComponent(handle)}.jpg`;
}

export function periodGain(current: number, pct: number): number {
  if (pct === 0) return 0;
  const previous = current / (1 + pct / 100);
  return Math.round(current - previous);
}

export function sinceEntryPct(followers: number, entry: number): number {
  if (!entry) return 0;
  return ((followers - entry) / entry) * 100;
}

export function fmt(n: number): string {
  const abs = Math.abs(n);
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  if (abs >= 1_000_000) {
    const v = abs / 1_000_000;
    return `${sign}${v >= 10 ? v.toFixed(1) : v.toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    const v = abs / 1_000;
    return `${sign}${v >= 100 ? Math.round(v) : v.toFixed(1)}K`;
  }
  return `${sign}${abs}`;
}

export function fmtTotal(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function fmtPct(n: number): string {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}${Math.abs(n).toFixed(1)}%`;
}
