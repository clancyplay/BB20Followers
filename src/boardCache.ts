import type { Contestant } from "./data";

const KEY = "bb20-board-cache-v1";

export type BoardCache = {
  contestants: Contestant[];
  updatedAt: string;
  savedAt: number;
};

export function loadBoardCache(): BoardCache | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BoardCache;
    if (!Array.isArray(parsed.contestants) || parsed.contestants.length < 5)
      return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveBoardCache(contestants: Contestant[], updatedAt: string) {
  const payload: BoardCache = {
    contestants,
    updatedAt,
    savedAt: Date.now(),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(payload));
  } catch {
    /* quota / private mode */
  }
}
