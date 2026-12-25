import { createRoot } from "react-dom/client";
import { useState, useRef, useEffect, type FormEvent } from "react";
import {
  Activity,
  ChartNoAxesColumn,
  Target,
  MessagesSquare,
  Sparkles,
  Send,
  Mic,
  Bell,
  UserRound,
  Trophy,
  X,
} from "lucide-react";
import { buckets } from "./cricket.ts";
import { api, room, useLive, session, type Fan } from "./live.ts";
import "./style.css";
const tabs = ["Live", "Scorecard", "Predict", "Chat", "Ask"];
const icons = [Activity, ChartNoAxesColumn, Target, MessagesSquare, Sparkles];
import { time, Scoreboard, Feed } from "./Score.tsx";
function App() {
  const [fan, login] = useState<Fan>(),
    {
      match: m,
      status,
      chat,
      ranks,
      picks,
      summary,
      info,
      refresh,
      add,
    } = useLive(fan);
  const [tab, select] = useState(0),
    [panel, side] = useState(2),
    [signup, join] = useState(false),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [question, setQuestion] = useState(""),
    [answer, respond] = useState<{ text: string; innings: number }>(),
    [message, write] = useState(""),
    [notice, tell] = useState("");
  const modal = useRef<HTMLDialogElement>(null),
    questionVersion = useRef(0),
    log = useRef<HTMLDivElement>(null),
    follow = useRef(true);
  function ask(value: string) {
    questionVersion.current++;
    setQuestion(value);
    respond(undefined);
  }
  useEffect(() => {
    if (log.current && follow.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [chat, panel, tab]);
  function go(i: number) {
    select(i);
    if (i > 1) side(i);
    warn("");
    window.scrollTo(0, 0);
  }
  async function run(fn: () => Promise<void>) {
    warn("");
    wait(true);
    try {
      await fn();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function auth(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    void run(async () => {
      const r = await api("/auth/" + (signup ? "signup" : "login"), data);
      session(r.token);
      login(r.user);
      modal.current?.close();
    });
  }
  async function alerts() {
    if (!info?.vapid || !("PushManager" in window))
      throw Error("Wicket alerts unavailable here.");
    const manager = (await navigator.serviceWorker.ready).pushManager,
      old = await manager.getSubscription();
    if (old) {
      await api(room + "/push", { endpoint: old.endpoint });
      await old.unsubscribe();
      tell("Alerts off");
    } else {
      const sub = await manager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: info.vapid,
      });
      await api(room + "/push", sub);
      tell("Wicket alerts on");
    }
  }
  function voice() {
    const Speech =
      Reflect.get(window, "SpeechRecognition") ||
      Reflect.get(window, "webkitSpeechRecognition");
    if (!Speech) return warn("Voice unavailable. Type your question instead.");
    const mic = new Speech();
    mic.onresult = (e: { results: { transcript: string }[][] }) => {
      ask(e.results[0][0].transcript);
      warn("");
    };
    mic.onerror = () => warn("Microphone unavailable. Type instead.");
    warn("Listening…");
    try {
      mic.start();
    } catch {
      warn("Microphone unavailable. Type instead.");
    }
  }
  if (!m)
    return (
      <main>
        <h1>Krikbuzz Live</h1>
        <p>{status} · Waiting for the match…</p>
        <button onClick={() => location.reload()}>Retry</button>
      </main>
    );
  const locked = status !== "Live" || busy,
    target = m.open,
    pick = picks.find(
      (p) => p.innings === target?.innings && p.over === target?.over,
    );
  const sign = () => modal.current?.showModal();
  const nav = (start: number, end: number) =>
    tabs.slice(start, end).map((t, j) => {
      const i = j + start,
        Icon = icons[i];
      return (
        <button
          key={t}
          aria-pressed={(start === 2 ? panel : tab) === i}
          onClick={() => go(i)}
        >
          <Icon size={18} />
          {t}
        </button>
      );
    });
  return (
    <>
      <header>
        <div className="wrap">
          <img width="32" src="/icon.svg" alt="" />
          <h1>
            Krikbuzz <em>Live</em>
          </h1>
          <button
            aria-label="Toggle wicket alerts"
            className="right"
            onClick={() => run(alerts)}
          >
            <Bell size={19} />
          </button>
          <button
            onClick={() =>
              fan ? (session(""), login(undefined), location.reload()) : sign()
            }
          >
            <UserRound size={16} />
            {fan ? fan.name + " · Exit" : "Sign in"}
          </button>
        </div>
      </header>
      <main>
        {(notice || (error && !modal.current?.open)) && (
          <button
            className="toast"
            role="status"
            onClick={() => {
              warn("");
              tell("");
            }}
          >
            {error || notice} ×
          </button>
        )}
        <Scoreboard m={m} status={status} />
        <nav className="mobile">{nav(0, 5)}</nav>
        <div className="columns">
          <section className={tab > 1 ? "hide" : ""}>
            <nav className="desktop">{nav(0, 2)}</nav>
            <Feed key={m.score.fixture} m={m} card={tab === 1} />
          </section>
          <aside className={tab < 2 ? "hide" : ""}>
            <nav className="desktop">{nav(2, 5)}</nav>
            {panel === 2 && (
              <>
                <article className="predict">
                  <h2>
                    <Target /> Predict the over
                  </h2>
                  {target ? (
                    <>
                      <small>
                        INNINGS {((target.innings - 1) % 2) + 1} · OVER{" "}
                        {target.over}
                      </small>
                      <h3>How many runs this over?</h3>
                      <div className="choices">
                        {buckets.map((bucket) => (
                          <button
                            key={bucket}
                            disabled={locked || !!pick}
                            className={pick?.bucket === bucket ? "picked" : ""}
                            onClick={() =>
                              fan
                                ? run(async () => {
                                    await api(room + "/predictions", {
                                      ...target,
                                      bucket,
                                    });
                                    await refresh();
                                  })
                                : sign()
                            }
                          >
                            {bucket}
                            <small>runs</small>
                          </button>
                        ))}
                      </div>
                      <p>
                        {pick
                          ? "Pick locked · " + pick.bucket
                          : fan
                            ? "Locks at the first delivery."
                            : "Sign in to lock your pick."}
                      </p>
                    </>
                  ) : (
                    <p>
                      Final over underway. Picks reopen at the innings break.
                    </p>
                  )}
                  <div className="sub">
                    Exact <b>+10</b> · Adjacent <b>+3</b>
                  </div>
                  {picks.slice(0, 3).map((p) => (
                    <p key={p.innings + ":" + p.over}>
                      Inn. {((p.innings - 1) % 2) + 1} · Ov. {p.over} ·{" "}
                      {p.bucket}{" "}
                      <b className="float">
                        {p.void
                          ? "Void"
                          : p.points === null
                            ? "Locked"
                            : p.total + " runs · +" + p.points + " pts"}
                      </b>
                    </p>
                  ))}
                </article>
                <article>
                  <h2>
                    <Trophy /> Leaderboard
                  </h2>
                  {!ranks.length && (
                    <p>First points land at the end of an over.</p>
                  )}
                  {ranks.slice(0, 10).map((r, i) => (
                    <p key={r.fan}>
                      {i + 1}.　{r.name}
                      {r.fan === fan?.id ? " (you)" : ""}
                      <b className="float">{r.points} pts</b>
                    </p>
                  ))}
                </article>
              </>
            )}
            {panel === 3 && (
              <article>
                <h2>
                  <MessagesSquare /> Fan chat
                </h2>
                <div
                  className="log"
                  ref={log}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    follow.current =
                      el.scrollHeight - el.scrollTop - el.clientHeight < 32;
                  }}
                >
                  {info?.mode === "off" ? (
                    <p>
                      Chat is read-only while moderation is offline. You can
                      still ask about the match or make a prediction.
                    </p>
                  ) : (
                    !chat.length && (
                      <p>No messages yet. Start the conversation.</p>
                    )
                  )}
                  {chat.map((x) => (
                    <p key={x.id}>
                      <b>{x.name}</b> <small>{time(x.sent)}</small>
                      <br />
                      {x.text}
                    </p>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!fan) return sign();
                    void run(async () => {
                      add([await api(room + "/chat", { text: message })]);
                      write("");
                      follow.current = true;
                    });
                  }}
                >
                  <input
                    aria-label="Message"
                    disabled={info?.mode === "off"}
                    placeholder={
                      info?.mode === "off"
                        ? "Chat paused"
                        : "Join the conversation"
                    }
                    required
                    value={message}
                    maxLength={280}
                    onChange={(e) => write(e.target.value)}
                  />
                  <button
                    aria-label="Send message"
                    disabled={locked || info?.mode === "off"}
                  >
                    <Send size={18} />
                  </button>
                </form>
                <p>Moderated · 5 messages per 10 seconds</p>
                {info?.mode === "live" && (
                  <p>
                    Gemini checks messages before they appear here. Avoid
                    sharing personal details.
                  </p>
                )}
              </article>
            )}
            {panel === 4 && (
              <article>
                <h2>
                  <Sparkles /> Ask the match
                </h2>
                <p>
                  Answers from this innings, ball by ball.{" "}
                  {info?.mode === "live" &&
                    "Questions go to Gemini. Keep personal details out."}
                </p>
                {[
                  "Who is the top scorer?",
                  "What’s the run rate?",
                  "How many boundaries?",
                ].map((q) => (
                  <button className="suggest" key={q} onClick={() => ask(q)}>
                    {q}
                  </button>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const version = questionVersion.current;
                    respond(undefined);
                    void run(async () => {
                      const result = await api(room + "/ask", { question });
                      if (questionVersion.current === version)
                        respond({
                          text: result.answer,
                          innings: m.score.innings,
                        });
                    });
                  }}
                >
                  <input
                    required
                    maxLength={240}
                    aria-label="Question"
                    placeholder="Ask a question"
                    value={question}
                    onChange={(e) => ask(e.target.value)}
                  />
                  <button
                    aria-label="Voice input"
                    type="button"
                    onClick={voice}
                  >
                    <Mic size={17} />
                  </button>
                  <button aria-label="Ask question" disabled={locked}>
                    <Send size={17} />
                  </button>
                </form>
                {answer && answer.innings === m.score.innings && (
                  <p className="answer" role="status">
                    {answer.text}
                  </p>
                )}
              </article>
            )}
            {summary && (
              <article>
                <h2>
                  Innings recap{" "}
                  <small className="right">
                    {summary.source === "live" ? "AI" : summary.source}
                  </small>
                </h2>
                {summary.lines.map((x) => (
                  <p key={x}>• {x}</p>
                ))}
              </article>
            )}
          </aside>
        </div>
        <footer>
          FIVE5 · Simulated cricket　/　
          {info?.mode === "live"
            ? "Gemini"
            : info?.mode === "test"
              ? "Test model · local demo"
              : "Data mode · chat unavailable"}
        </footer>
      </main>
      <dialog ref={modal} onClose={() => warn("")}>
        <h2>
          {signup ? "Create account" : "Sign in"}
          <button
            className="right"
            onClick={() => modal.current?.close()}
            aria-label="Close"
          >
            <X />
          </button>
        </h2>
        <form onSubmit={auth}>
          {signup && (
            <input
              aria-label="Name"
              name="name"
              placeholder="Display name"
              required
              maxLength={30}
            />
          )}
          <input
            name="email"
            type="email"
            aria-label="Email"
            placeholder="Email"
            required
          />
          <input
            name="password"
            type="password"
            aria-label="Password"
            placeholder="Password · 8+ characters"
            minLength={8}
            required
          />
          {error && modal.current?.open && <p role="alert">{error}</p>}
          <button disabled={busy}>{signup ? "Join now" : "Continue"}</button>
          <button
            type="button"
            onClick={() => {
              join(!signup);
              warn("");
            }}
          >
            {signup ? "Already registered? Sign in" : "Create a fan account"}
          </button>
        </form>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  void navigator.serviceWorker.register("/sw.js");
