import { periodGain, type ContestantStatus } from "./data";

/** BiggBossBuxx — eviction pressure inside the current house. Higher = closer to the door. */
export const BBB_WEIGHTS = {
  week: 28,
  day: 14,
  intake: 18,
  cooling: 16,
  shield: 14,
  confirm: 10,
} as const;

export type BbbInput = {
  name: string;
  handle: string;
  followers: number;
  pct24: number;
  pct7: number;
  status: ContestantStatus;
};

export type BbbParts = {
  week: number;
  day: number;
  intake: number;
  cooling: number;
  shield: number;
  confirm: number;
};

export type BbbTier = "Exit watch" | "Exposed" | "Contested" | "Shielded";

export type BbbRow = BbbInput & {
  score: number;
  rank: number;
  tier: BbbTier;
  weekGain: number;
  parts: BbbParts;
};

function unit(values: number[]) {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo;
  return (v: number) => (span < 1e-9 ? 0.5 : (v - lo) / span);
}

function median(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function tierFor(score: number): BbbTier {
  if (score >= 72) return "Exit watch";
  if (score >= 54) return "Exposed";
  if (score >= 36) return "Contested";
  return "Shielded";
}

export function scoreHouse(list: BbbInput[]): BbbRow[] {
  const house = list.filter((c) => c.status === "active" && c.followers > 0);
  if (house.length === 0) return [];

  const weekGain = house.map((c) => periodGain(c.followers, c.pct7));
  const accel = house.map((c) => c.pct24 - c.pct7 / 7);
  const logReach = house.map((c) => Math.log10(Math.max(c.followers, 10)));

  const nWeek = unit(house.map((c) => c.pct7));
  const nDay = unit(house.map((c) => c.pct24));
  const nIntake = unit(weekGain);
  const nAccel = unit(accel);
  const nReach = unit(logReach);
  const medWeek = median(house.map((c) => c.pct7));
  const medDay = median(house.map((c) => c.pct24));

  const rows = house.map((c, i) => {
    const week = (1 - nWeek(c.pct7)) * BBB_WEIGHTS.week;
    const day = (1 - nDay(c.pct24)) * BBB_WEIGHTS.day;
    const intake = (1 - nIntake(weekGain[i])) * BBB_WEIGHTS.intake;
    const cooling = (1 - nAccel(accel[i])) * BBB_WEIGHTS.cooling;
    const shield = (1 - nReach(logReach[i])) * BBB_WEIGHTS.shield;
    const confirm =
      (c.pct7 <= medWeek && c.pct24 <= medDay ? 1 : 0) * BBB_WEIGHTS.confirm;
    const parts = {
      week: round1(week),
      day: round1(day),
      intake: round1(intake),
      cooling: round1(cooling),
      shield: round1(shield),
      confirm: round1(confirm),
    };
    const score = round1(week + day + intake + cooling + shield + confirm);
    return {
      ...c,
      weekGain: weekGain[i],
      score,
      rank: 0,
      tier: tierFor(score),
      parts,
    };
  });

  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });
  return rows;
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
