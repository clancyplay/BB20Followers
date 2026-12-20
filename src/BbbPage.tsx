import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { scoreHouse, BBB_WEIGHTS, type BbbRow } from "./bbb";
import { avatarUrl, fmt, type Contestant } from "./data";
import { refreshBoard } from "./koyro";
import "./App.css";
import "./bbb.css";

function tierClass(tier: BbbRow["tier"]) {
  if (tier === "Exit watch") return "tier-exit";
  if (tier === "Exposed") return "tier-exposed";
  if (tier === "Contested") return "tier-contested";
  return "tier-shielded";
}

export function BbbStrip({ rows }: { rows: BbbRow[] }) {
  const top = rows[0];
  if (!top) return null;
  const rest = rows.slice(1, 4);
  return (
    <section className="bbb-strip" aria-label="Next upcoming eviction">
      <div className="bbb-strip-head">
        <div>
          <p className="bbb-kicker">BBB Score</p>
          <h2>Next upcoming eviction</h2>
        </div>
        <Link className="bbb-more" to="/bbb">
          How this score works →
        </Link>
      </div>
      <Link className="bbb-feature" to="/bbb">
        <img className="bbb-face" src={avatarUrl(top.handle)} alt="" />
        <div>
          <strong>{top.name}</strong>
          <p>
            Most likely next · {top.tier} · week {fmt(top.weekGain)}
          </p>
        </div>
        <div className="bbb-score">
          {top.score.toFixed(0)}
          <small>BBB</small>
        </div>
      </Link>
      <div className="bbb-minis">
        {rest.map((row) => (
          <Link className="bbb-mini" to="/bbb" key={row.handle}>
            <img className="bbb-face sm" src={avatarUrl(row.handle)} alt="" />
            <div>
              <strong>{row.name.split(" ")[0]}</strong>
              <span>#{row.rank}</span>
            </div>
            <em>{row.score.toFixed(0)}</em>
          </Link>
        ))}
      </div>
    </section>
  );
}

const PART_LABELS: { key: keyof BbbRow["parts"]; label: string }[] = [
  { key: "week", label: "Week drag" },
  { key: "day", label: "Today drag" },
  { key: "intake", label: "Intake" },
  { key: "cooling", label: "Cooling" },
  { key: "shield", label: "Name shield" },
  { key: "confirm", label: "Confirmed" },
];

export default function BbbPage() {
  const [rows, setRows] = useState<BbbRow[]>([]);
  const [updatedAt, setUpdatedAt] = useState("…");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const load = () => {
      refreshBoard(ctrl.signal)
        .then((result) => {
          setRows(scoreHouse(result.contestants as Contestant[]));
          setUpdatedAt(result.updatedAt);
          setError(null);
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return;
          setError(err instanceof Error ? err.message : "Could not load BBB Score");
        });
    };
    load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 5 * 60 * 1000);
    return () => {
      ctrl.abort();
      window.clearInterval(id);
    };
  }, []);

  const top = rows[0];

  return (
    <div className="page bbb-page">
      <div className="atmosphere" aria-hidden="true">
        <div className="orb orb-a" />
        <div className="orb orb-b" />
        <div className="scanlines" />
      </div>
      <Link className="bbb-back" to="/">
        ← Follower board
      </Link>
      <header className="bbb-page-head">
        <div>
          <p className="bbb-kicker">BBB Score · house-relative</p>
          <h1>Next upcoming eviction</h1>
        </div>
        <span className="data-stamp">Updated · {updatedAt}</span>
      </header>
      <p className="bbb-lead">
        Next upcoming eviction, scored only against housemates still inside.
        Higher BBB means more eviction pressure from public Instagram telemetry.
        The channel does not publish vote totals, so this is the same kind of
        relative read a desk uses before Weekend Ka Vaar: pace, real people
        added, and whether the account is cooling.
      </p>

      {error ? <p className="bbb-lead">{error}</p> : null}

      {top ? (
        <article className="bbb-hero-card">
          <img className="bbb-face" src={avatarUrl(top.handle)} alt="" />
          <div>
            <span className={`bbb-tier ${tierClass(top.tier)}`}>{top.tier}</span>
            <h2 style={{ margin: "0 0 4px", fontSize: 28 }}>{top.name}</h2>
            <p className="bbb-lead" style={{ margin: 0 }}>
              BBB {top.score.toFixed(1)} · week {fmt(top.weekGain)} ·{" "}
              {top.pct7 > 0 ? "+" : ""}
              {top.pct7.toFixed(1)}% in 7 days
            </p>
          </div>
        </article>
      ) : null}

      <div className="bbb-ladder">
        {rows.map((row) => (
          <article className="bbb-row" key={row.handle}>
            <div className="bbb-rank">{row.rank}</div>
            <img className="bbb-face sm" src={avatarUrl(row.handle)} alt="" />
            <div>
              <h3>
                {row.name}{" "}
                <span className={`bbb-tier ${tierClass(row.tier)}`}>{row.tier}</span>
              </h3>
              <div className="handle">
                {row.handle} · BBB {row.score.toFixed(1)} · week {fmt(row.weekGain)}
              </div>
              <div className="bbb-meter" aria-hidden="true">
                <span style={{ width: `${Math.min(100, row.score)}%` }} />
              </div>
              <ul className="bbb-parts">
                {PART_LABELS.map((part) => (
                  <li key={part.key}>
                    {part.label}
                    <b>{row.parts[part.key].toFixed(1)}</b>
                  </li>
                ))}
              </ul>
            </div>
          </article>
        ))}
      </div>

      <section className="bbb-method" aria-labelledby="bbb-method-title">
        <h2 id="bbb-method-title">How BBB is calculated</h2>
        <p>
          Every number is scaled inside the current house, from the weakest to
          the strongest that week. A quiet million-follower account can outrank
          a small account that is still adding people. Points add up to the BBB
          Score. Only contestants still inside are scored. When someone leaves,
          the scale recenters on whoever remains.
        </p>
        <ul className="bbb-weights">
          <li>
            <strong>
              Week drag <span>{BBB_WEIGHTS.week}</span>
            </strong>
            <p>
              Seven-day follower growth, inverted. The slowest week in the house
              takes the full {BBB_WEIGHTS.week} points.
            </p>
          </li>
          <li>
            <strong>
              Today drag <span>{BBB_WEIGHTS.day}</span>
            </strong>
            <p>
              Last 24 hours, same house scale. Catches a sudden stall after an
              episode.
            </p>
          </li>
          <li>
            <strong>
              Intake <span>{BBB_WEIGHTS.intake}</span>
            </strong>
            <p>
              Absolute followers added in 7 days, not the percent. Percent
              flatters small accounts. Intake counts people.
            </p>
          </li>
          <li>
            <strong>
              Cooling <span>{BBB_WEIGHTS.cooling}</span>
            </strong>
            <p>
              Today’s pace minus the week’s average day. A week that looked fine
              but is now slowing picks up pressure. That second derivative is
              the check desks use after a spike.
            </p>
          </li>
          <li>
            <strong>
              Name shield <span>{BBB_WEIGHTS.shield}</span>
            </strong>
            <p>
              Log of total followers, inverted. A widely known name gets a small
              default-vote cushion. It is capped so fame alone cannot hide a
              dead week.
            </p>
          </li>
          <li>
            <strong>
              Confirmed weak <span>{BBB_WEIGHTS.confirm}</span>
            </strong>
            <p>
              Full points only when both the week and the day sit at or below
              the house median. One noisy day does not convict anyone.
            </p>
          </li>
        </ul>
        <p>
          Tiers: 72+ Exit watch, 54–71 Exposed, 36–53 Contested, below 36
          Shielded. Photos are public Instagram portraits cached on this server,
          refreshed with the follower read. BBB is a social-pressure model, not
          a Hotstar vote count and not a prediction the show is obliged to
          follow.
        </p>
      </section>
    </div>
  );
}
