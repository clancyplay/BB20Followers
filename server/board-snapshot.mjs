import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_PATH = join(__dirname, "..", "data", "board-snapshot.json");

export function loadBoardSnapshot() {
  if (!existsSync(SNAPSHOT_PATH)) return null;
  const raw = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8"));
  if (!Array.isArray(raw?.contestants) || raw.contestants.length < 5) return null;
  return raw;
}

/** Minimal HTML shaped like KOYRO's Next payload so the existing client parser works. */
export function buildSeedKoyroHtml(snapshot) {
  const rows = snapshot.contestants.map((c) => {
    const handle = String(c.handle || "").replace(/^@/, "");
    return {
      contestant: {
        name: c.name,
        instagramHandle: handle,
        id: c.avatarId || "",
      },
      currentInstagram: c.followers,
      igGrowth24h: { percentage: c.pct24 ?? 0 },
      igGrowth7d: { percentage: c.pct7 ?? 0 },
      igGrowth30d: { percentage: c.pct30 ?? 0 },
      lastUpdated: snapshot.updatedAt || new Date().toISOString(),
    };
  });

  const json = JSON.stringify(rows);
  const escaped = json.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const marker = `\\"initialAnalytics\\":${escaped}`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><title>BB20 seed board</title></head>
<body>
<!-- Offline seed used when koyro.in DNS/authority is unreachable -->
<script type="application/json" id="bb20-seed">${json.replace(/</g, "\\u003c")}</script>
${marker}
</body>
</html>`;
}
