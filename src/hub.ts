import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "node:http";
import { history, head, board } from "./db.ts";
import type { Ball } from "./cricket.ts";
export function cursor(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{1,10}$/.test(value) ||
    Number(value) > 2147483647
  )
    throw Object.assign(Error("Invalid cursor"), { status: 400 });
  return Number(value);
}
export async function hub(
  server: Server,
  checkpoint = async (_phase: string) => {},
) {
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
  const peers = new Map<
    WebSocket,
    { seq: number; pending: Ball[] | null; alive: boolean }
  >();
  let delivered = await head(),
    lastDelivery = Date.now(),
    busy = false;
  function send(ws: WebSocket, data: string) {
    if (ws.bufferedAmount > 1024 * 1024) return ws.terminate();
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
  function broadcast(message: unknown) {
    const data = JSON.stringify(message);
    for (const ws of peers.keys()) send(ws, data);
  }
  async function reconcile() {
    if (busy) return;
    busy = true;
    try {
      for (const b of await history(delivered)) {
        const data = JSON.stringify(b);
        for (const [ws, p] of peers) {
          if (p.pending) {
            if (p.pending.length >= 512) ws.terminate();
            else p.pending.push(b);
          } else if (b.seq === p.seq + 1) {
            send(ws, data);
            p.seq = b.seq;
          } else if (b.seq > p.seq) ws.close(1013);
        }
        delivered = b.seq;
        lastDelivery = b.time;
        if (b.complete || b.score.ended)
          broadcast({ type: "leaderboard", rows: await board() });
      }
    } catch {
      console.error("Reconciliation delayed");
    } finally {
      busy = false;
    }
  }
  wss.on("connection", async (ws, req) => {
    ws.on("error", () => ws.terminate());
    try {
      const q = new URL(req.url!, "http://local").searchParams;
      if (q.get("matchId") !== "demo") return ws.close(1008);
      const p = {
        seq: cursor(q.get("since") ?? "0"),
        pending: [] as Ball[] | null,
        alive: true,
      };
      peers.set(ws, p);
      ws.on("close", () => peers.delete(ws)).on("pong", () => {
        p.alive = true;
      });
      await checkpoint("registered");
      const high = await head();
      if (p.seq > high) return ws.close(1008);
      await checkpoint("watermark");
      async function through(h: number) {
        while (p.seq < h && ws.readyState === 1) {
          const rows = await history(p.seq, h);
          if (!rows.length) throw Error("Missing history");
          for (const b of rows) {
            if (b.seq !== p.seq + 1) throw Error("Gap");
            send(ws, JSON.stringify(b));
            p.seq = b.seq;
            if (ws.bufferedAmount > 262144)
              await new Promise<void>((resolve, reject) =>
                ws.ping("", false, (err) => (err ? reject(err) : resolve())),
              );
          }
        }
      }
      await through(high);
      await checkpoint("drain");
      for (const b of p.pending!) {
        if (b.seq > p.seq + 1) await through(b.seq - 1);
        if (b.seq === p.seq + 1) {
          send(ws, JSON.stringify(b));
          p.seq++;
        }
      }
      p.pending = null;
      send(ws, JSON.stringify({ type: "ready", seq: p.seq }));
    } catch {
      ws.close(1008);
    }
  });
  const poll = setInterval(() => {
    if (peers.size) void reconcile();
  }, 250);
  const heartbeat = setInterval(() => {
    for (const [ws, p] of peers) {
      if (!p.alive) ws.terminate();
      else {
        p.alive = false;
        ws.ping();
      }
    }
  }, 15000);
  return {
    hasViewers: () => peers.size > 0,
    sinceDelivery: () => Date.now() - lastDelivery,
    broadcast,
    reconcile,
    close() {
      clearInterval(poll);
      clearInterval(heartbeat);
      for (const ws of peers.keys()) ws.terminate();
      wss.close();
    },
  };
}
