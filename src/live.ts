import { useEffect, useState } from "react";
import type { Ball, Snapshot } from "./cricket.ts";
export type Fan = { id: number; name: string };
type Message = { id: number; name: string; text: string; sent: string };
type Pick = {
  bucket: string;
  points: number | null;
  total: number | null;
  void: boolean;
  innings: number;
  over: number;
};
type Summary = { innings: number; source: string; lines: string[] };
export const room = "/matches/demo";
let token = "";
export function session(t: string) {
  token = t;
}
export async function api(path: string, body?: unknown) {
  const r = await fetch("/api" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const data = await r.json();
  if (!r.ok)
    throw Error(
      data.error +
        (r.headers.has("Retry-After")
          ? " Wait " + r.headers.get("Retry-After") + "s."
          : ""),
    );
  return data;
}
const key = "krik.public.v1";
function cached(): Snapshot | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return;
  }
}
export function useLive(fan?: Fan) {
  const [match, set] = useState(cached),
    [status, state] = useState("Connecting"),
    [chat, messages] = useState<Message[]>([]),
    [ranks, board] = useState<(Fan & { fan: number; points: number })[]>([]),
    [picks, my] = useState<Pick[]>([]),
    [summary, recap] = useState<Summary>(),
    [info, config] = useState<{ mode: string; vapid: string }>();
  const refresh = () =>
    fan
      ? api(room + "/predictions")
          .then(my)
          .catch(() => {})
      : my([]);
  const add = (list: Message[]) =>
    messages((old) =>
      Array.from(new Map([...old, ...list].map((x) => [x.id, x])).values())
        .sort((a, b) => a.id - b.id)
        .slice(-50),
    );
  useEffect(() => {
    let current = cached(),
      ws: WebSocket | undefined,
      closed = false,
      tries = 0,
      timer: number,
      ready = false,
      lastActivity = 0;
    function save(m: Snapshot) {
      current = m;
      set(m);
      try {
        localStorage.setItem(key, JSON.stringify(m));
      } catch {
        /* private storage may be unavailable */
      }
    }
    function retry() {
      if (closed) return;
      if (!ready && current) save(current);
      ready = false;
      // A broken network can delay the browser's close event for many seconds.
      // Detach the old socket so late messages cannot affect its replacement.
      const previous = ws;
      ws = undefined;
      previous?.close();
      state(navigator.onLine ? "Catching up" : "Offline");
      clearTimeout(timer);
      if (!navigator.onLine) return;
      timer = window.setTimeout(
        connect,
        Math.min(8000, 500 * 2 ** tries++) + Math.random() * 300,
      );
    }
    async function sync(sock: WebSocket) {
      const [a, b, c, d, [m]] = await Promise.all([
        api(room + "/chat"),
        api(room + "/leaderboard"),
        api(room + "/summary"),
        api("/status"),
        api("/matches"),
      ]);
      if (closed || sock !== ws) return;
      add(a);
      board(b);
      recap(c);
      config(d);
      refresh();
      if (current && current.lastSeq === m.lastSeq) save(m);
    }
    async function connect() {
      if (closed) return;
      try {
        if (!current) {
          const [m] = await api("/matches");
          if (closed) return;
          save(m);
        }
        const sock = (ws = new WebSocket(
          (location.protocol === "https:" ? "wss" : "ws") +
            "://" +
            location.host +
            "/ws?matchId=demo&since=" +
            current!.lastSeq,
        ));
        let replayed = 0;
        lastActivity = Date.now();
        sock.onclose = (e) => {
          if (sock !== ws) return;
          if (e.code === 1008) current = undefined;
          retry();
        };
        sock.onmessage = (e) => {
          if (closed || sock !== ws || !current) return;
          const msg = JSON.parse(e.data);
          if (msg.type === "ball") {
            const b: Ball = msg;
            if (b.seq <= current.lastSeq) return;
            if (b.seq !== current.lastSeq + 1) return retry();
            lastActivity = Date.now();
            // Apply every replay frame in memory. Rendering and serializing an
            // entire scorecard per missed ball can freeze a returning tab.
            current = {
              ...current,
              open: b.open,
              lastSeq: b.seq,
              score: b.score,
              updated: b.time,
              balls: [
                ...current.balls.filter((x) => x.fixture === b.fixture),
                b,
              ],
            };
            if (ready || ++replayed % 256 === 0) save(current);
            if (ready) {
              state(Date.now() - b.time < 6500 ? "Live" : "Catching up");
              if (b.complete || b.score.ended) refresh();
            }
          } else if (msg.type === "ready") {
            if (msg.seq !== current.lastSeq) return retry();
            if (replayed) save(current);
            lastActivity = Date.now();
            ready = true;
            tries = 0;
            state(Date.now() - current.updated < 6500 ? "Live" : "Catching up");
            sync(sock).catch(() => {
              if (sock === ws) retry();
            });
          } else if (msg.type === "chat") add([msg.msg]);
          else if (msg.type === "leaderboard") board(msg.rows);
          else if (msg.type === "summary") recap(msg.summary);
          else if (
            msg.type === "commentary" &&
            current.balls.some((b) => b.seq === msg.ballSeq)
          )
            save({
              ...current,
              balls: current.balls.map((b) =>
                b.seq === msg.ballSeq
                  ? { ...b, line: msg.line, source: msg.source }
                  : b,
              ),
            });
        };
      } catch {
        retry();
      }
    }
    const offline = () => retry();
    const online = () => {
      clearTimeout(timer);
      ws?.close();
      ready = false;
      void connect();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    const watch = setInterval(() => {
      // Use local receipt time, not the difference between two device clocks.
      if (ws && Date.now() - lastActivity > (ready ? 6500 : 12000)) retry();
    }, 1000);
    void connect();
    return () => {
      closed = true;
      ws?.close();
      clearInterval(watch);
      clearTimeout(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [fan]);
  return { match, status, chat, ranks, picks, summary, info, refresh, add };
}
