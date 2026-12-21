export const teams = ["Kochi Tides", "Jaipur Blaze"];
export const players = [
  "Dev Nair,Arun Roy,Neil Das,Ravi Lal,Vinay Sen,Adil Shah,Kiran Paul,Rishi Bose,Jay Patil,Manu Jain,Ishan Gill",
  "Kabir Rao,Ved Singh,Yash Ali,Om Patel,Sam Malik,Ajay Rana,Harsh Dev,Parth Rai,Sunny Kapoor,Aman Khan,Nikhil Dutt",
].map((t) => t.split(","));
export const buckets = ["0-5", "6-10", "11+"] as const;
export function award(total: number, pick: string) {
  return [10, 3, 0][
    Math.abs(
      (total <= 5 ? 0 : total <= 10 ? 1 : 2) -
        buckets.indexOf(pick as (typeof buckets)[number]),
    )
  ];
}
export function start(innings = 1, target = 0, result = "") {
  return {
    innings,
    fixture: Math.ceil(innings / 2),
    team: (innings - 1) % 2,
    target,
    result,
    runs: 0,
    wickets: 0,
    extras: 0,
    legalBalls: 0,
    overs: "0.0",
    rate: "0.00",
    striker: 0,
    partner: 1,
    overRuns: 0,
    events: 0,
    ended: false,
  };
}
export type Score = ReturnType<typeof start>;
export function next(s: Score) {
  if (!s.ended) return s;
  return s.team === 0
    ? start(s.innings + 1, s.runs + 1)
    : start(s.innings + 1, 0, s.result);
}
export function open(s: Score) {
  const a = next(s);
  const over = Math.floor(a.legalBalls / 6) + (a.events ? 2 : 1);
  return over <= 5 ? { innings: a.innings, over, fixture: a.fixture } : null;
}
const outcomes = [
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  2,
  2,
  3,
  4,
  4,
  6,
  "W",
  "Wd",
  "Nb",
] as const;
export function sampleOutcome() {
  return outcomes[Math.floor(Math.random() * outcomes.length)];
}

// Only the caller samples randomness and the clock. Replaying the same
// inputs always produces the same event without mutating the prior score.
export function bowl(
  prev: Score,
  seq: number,
  outcome: (typeof outcomes)[number],
  time = 0,
) {
  const s = { ...next(prev) };
  const over = Math.floor(s.legalBalls / 6) + 1;
  const [striker, nonStriker, bowler] = [
    players[s.team][s.striker],
    players[s.team][s.partner],
    players[1 - s.team][11 - over],
  ];
  const batRuns = typeof outcome === "number" ? outcome : 0;
  const legal = outcome !== "Wd" && outcome !== "Nb",
    wicket = outcome === "W",
    extraRuns = Number(!legal);
  const number = (s.legalBalls % 6) + 1;
  if (!s.events) s.overRuns = 0;
  s.events++;
  s.runs += batRuns + extraRuns;
  s.overRuns += batRuns + extraRuns;
  s.extras += extraRuns;
  if (legal) s.legalBalls++;
  if (wicket) s.striker = ++s.wickets + 1;
  const complete = legal && number === 6;
  if (complete) s.events = 0;
  if (Boolean(batRuns % 2) !== complete)
    [s.striker, s.partner] = [s.partner, s.striker];
  s.overs = Math.floor(s.legalBalls / 6) + "." + (s.legalBalls % 6);
  s.rate = s.legalBalls ? ((6 * s.runs) / s.legalBalls).toFixed(2) : "0.00";
  s.ended =
    s.legalBalls === 30 ||
    s.wickets === 10 ||
    Boolean(s.target && s.runs >= s.target);
  if (s.ended && s.team)
    s.result =
      s.runs === s.target - 1
        ? "Match tied"
        : teams[Number(s.runs >= s.target)] + " won";
  const detail = wicket
    ? "OUT — bowled"
    : !legal
      ? (outcome === "Wd" ? "Wide" : "No-ball") + " • 1 extra"
      : batRuns === 0
        ? "Dot ball"
        : batRuns === 4
          ? "FOUR"
          : batRuns === 6
            ? "SIX"
            : batRuns + " run" + (batRuns === 1 ? "" : "s");
  return {
    type: "ball" as const,
    seq,
    time,
    innings: s.innings,
    fixture: s.fixture,
    over,
    number,
    striker,
    nonStriker,
    bowler,
    batRuns,
    extraRuns,
    extraType: legal ? null : outcome,
    legal,
    wicket,
    outcome,
    complete,
    score: s,
    open: open(s),
    detail,
    line: bowler + " to " + striker + " — " + detail,
    source: "fallback",
  };
}
export type Ball = ReturnType<typeof bowl>;
export type Snapshot = {
  id: string;
  teams: string[];
  score: Score;
  lastSeq: number;
  open: ReturnType<typeof open>;
  balls: Ball[];
  updated: number;
};
