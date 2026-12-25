import { useState } from "react";
import { Radio, Flame, Waves } from "lucide-react";
import { teams, players, type Snapshot, type Ball } from "./cricket.ts";
export const time = (t: number | string) =>
  new Date(t).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
function Chip({ b }: { b: Ball }) {
  return (
    <strong className={"chip c" + b.outcome}>
      {b.outcome === 0 ? "•" : b.outcome}
    </strong>
  );
}
export function Scoreboard({ m, status }: { m: Snapshot; status: string }) {
  const s = m.score,
    a = m.balls.filter((b) => b.innings === s.innings);
  return (
    <section className="hero">
      <div className="stripe">
        <span className={"badge " + (status === "Live" ? "on" : "")}>
          ● {status}
        </span>{" "}
        FIVE5 SERIES <i>/</i> MATCH {s.fixture}{" "}
        <span className="right">{s.team ? "2ND" : "1ST"} INNINGS</span>
      </div>
      {teams.map((name, i) => {
        const last = m.balls.findLast((b) => b.score.team === i)?.score,
          Icon = i ? Flame : Waves;
        return (
          <div key={name} className={"team " + (s.team === i ? "active" : "")}>
            <span className={"crest t" + i}>
              <Icon size={24} strokeWidth={2.7} />
            </span>
            {name}
            {s.team === i && <span className="bat">◢</span>}
            <span className="right">
              {last ? (
                <>
                  <small>({last.overs})</small> {last.runs}/{last.wickets}
                </>
              ) : (
                <small>Yet to bat</small>
              )}
            </span>
          </div>
        );
      })}
      <div className="situation">
        <span>
          {s.ended
            ? s.team
              ? s.result
              : "Jaipur need " + (s.runs + 1) + " to win"
            : s.target
              ? "Target " +
                s.target +
                " · Need " +
                (s.target - s.runs) +
                " off " +
                (30 - s.legalBalls)
              : "Kochi elected to bat"}
        </span>
        <span>
          CRR <b>{s.rate}</b>
        </span>
      </div>
      <div className="recent">
        <span>LAST SIX</span>
        {a.slice(-6).map((b) => (
          <Chip key={b.seq} b={b} />
        ))}
        <small className="right">{m.updated ? time(m.updated) : "—"}</small>
      </div>
    </section>
  );
}
export function Feed({ m, card }: { m: Snapshot; card: boolean }) {
  const [showFirst, selectFirst] = useState(false);
  const first =
    m.score.team === 1
      ? m.balls.findLast((b) => b.score.team === 0)?.score
      : undefined;
  const s = card && showFirst && first ? first : m.score,
    balls = m.balls.filter((b) => b.innings === s.innings),
    last = balls.at(-1);
  const names = card
    ? players[s.team].filter(
        (n, i) =>
          balls.some((b) => b.striker === n || b.nonStriker === n) ||
          i === s.striker ||
          i === s.partner,
      )
    : [players[s.team][s.striker], players[s.team][s.partner]].filter(Boolean);
  return (
    <>
      {card && first && (
        <div className="innings" role="group" aria-label="Scorecard innings">
          {[first, m.score].map((score) => (
            <button
              key={score.innings}
              aria-pressed={s.innings === score.innings}
              onClick={() => selectFirst(score.team === 0)}
            >
              {teams[score.team]}
              <span>
                {score.runs}/{score.wickets} · {score.overs} ov
              </span>
            </button>
          ))}
        </div>
      )}
      <article>
        <table aria-label={teams[s.team] + " batting"}>
          <thead>
            <tr>
              <th>Batting</th>
              {["R", "B", "4s", "6s", "SR"].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {names.map((n) => {
              const a = balls.filter((b) => b.striker === n),
                r = a.reduce((x, b) => x + b.batRuns, 0),
                count = a.filter((b) => b.legal).length;
              return (
                <tr key={n}>
                  <td>
                    {n}
                    {n === players[s.team][s.striker] && !s.ended ? " *" : ""}
                    {a.some((b) => b.wicket) && <small> out</small>}
                  </td>
                  <td>
                    <b>{r}</b>
                  </td>
                  <td>{count}</td>
                  <td>{a.filter((b) => b.batRuns === 4).length}</td>
                  <td>{a.filter((b) => b.batRuns === 6).length}</td>
                  <td>{count ? ((100 * r) / count).toFixed(1) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="sub">
          {s.ended ? "Last bowler" : "Bowling"} <b>{last?.bowler ?? "—"}</b>
          <span className="right">
            Extras <b>{s.extras}</b>
          </span>
        </div>
      </article>
      {card && (
        <article>
          <h2>Over breakdown</h2>
          {Array.from(new Set(balls.map((b) => b.over))).map((o) => {
            const a = balls.filter((b) => b.over === o);
            return (
              <p key={o}>
                Over {o} · {a[0].bowler}{" "}
                <b className="float">{a.at(-1)?.score.overRuns} runs</b>
              </p>
            );
          })}
        </article>
      )}
      {!card && (
        <article>
          <h2>
            <Radio /> Ball by ball <small className="right">Newest first</small>
          </h2>
          {!last && <p>Waiting for the first delivery…</p>}
          {balls.toReversed().map((b) => (
            <div key={b.seq}>
              {(b.complete || b.score.ended) && (
                <div className="sub">
                  {b.complete ? "End of over " + b.over : "End of innings"} ·{" "}
                  {b.score.overRuns} runs this over{" "}
                  <b className="right">
                    {b.score.runs}/{b.score.wickets}
                  </b>
                </div>
              )}
              <div className="delivery">
                <small>
                  {b.over - 1}.{b.number}
                </small>
                <Chip b={b} />
                <div>
                  {b.line}
                  <small>
                    #{b.seq} · {time(b.time)} ·{" "}
                    {b.source === "live"
                      ? "AI"
                      : b.source === "cached"
                        ? "AI phrasing · reused"
                        : b.source === "test"
                          ? "Test model"
                          : "Match data"}
                  </small>
                </div>
              </div>
            </div>
          ))}
        </article>
      )}
    </>
  );
}
