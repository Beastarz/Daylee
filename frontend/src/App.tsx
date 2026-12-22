import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type DayView, getDay, startTurn, type TurnAction } from "./api";
import { Calendar } from "./Calendar";
import { Chat } from "./Chat";
import { isDay, isMonth, longDay, shortDay, todayIso } from "./dates";
import { PAGES } from "./pages";
import { loadSettings, storeSettings } from "./settings";
import { SettingsPanel } from "./SettingsPanel";
import { Sidebar } from "./Sidebar";

/** The turn in progress. It belongs to its day, so opening another day never shows its text there. */
export type Turn = { day: string; action: TurnAction; sent: string; status: string; reply: string };
export type Feedback = { tone: "error" | "notice"; text: string };
/** "Save all" on the calendar: which day it is on, out of how many. */
export type SaveAll = { current: number; total: number; stopping: boolean };

// The address holds the view (#/2026-12-22, #/calendar/2026-12 or #/people), so Back and refresh work.
type Route = { view: "chat"; day: string } | { view: "calendar"; month: string } | { view: "page"; path: string };
function readRoute(): Route {
  const [first = "", second = ""] = location.hash.replace(/^#\//, "").split("/");
  if (first === "calendar") return { view: "calendar", month: isMonth(second) ? second : todayIso().slice(0, 7) };
  if (PAGES.some((p) => p.path === first)) return { view: "page", path: first };
  return { view: "chat", day: isDay(first) && first <= todayIso() ? first : todayIso() };
}
const go = (path: string) => {
  location.hash = `/${path}`;
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function App() {
  const [route, setRoute] = useState(readRoute);
  const [days, setDays] = useState<Record<string, DayView>>({});
  const [feedback, setFeedback] = useState<Record<string, Feedback | undefined>>({});
  const [turn, setTurn] = useState<Turn | null>(null);
  const [sidebar, setSidebar] = useState(false);
  const [settings, setSettings] = useState(loadSettings);
  const [saveAll, setSaveAll] = useState<SaveAll | null>(null);
  const [saveAllResult, setSaveAllResult] = useState<Feedback | null>(null);
  const stopSaveAll = useRef(false);
  const inTurn = useRef(false); // set at once, unlike state, so a double click can't start two turns
  const turnCount = useRef(0); // a day loaded before a turn began is out of date

  useLayoutEffect(() => storeSettings(settings), [settings]);
  useEffect(() => {
    const update = () => setRoute(readRoute());
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);

  const day = route.view === "chat" ? route.day : null;
  const view = day ? days[day] : undefined;
  const tell = useCallback((d: string, f?: Feedback) => setFeedback((all) => ({ ...all, [d]: f })), []);

  const load = useCallback(
    async (d: string) => {
      const before = turnCount.current;
      try {
        const fresh = await getDay(d);
        if (turnCount.current === before) setDays((all) => ({ ...all, [d]: fresh }));
      } catch (e) {
        tell(d, { tone: "error", text: message(e) });
      }
    },
    [tell],
  );

  const running = turn !== null;
  useEffect(() => {
    if (day && !running) void load(day);
  }, [day, running, load]);

  // A reply started before a refresh is still being written: look again until it's there.
  const waiting = !running && !!view?.busy;
  useEffect(() => {
    if (!day || !waiting) return;
    const timer = setInterval(() => void load(day), 1500);
    return () => clearInterval(timer);
  }, [day, waiting, load]);

  /** Runs one turn. `accepted` is false if the app refused it, so the chat can give the typed text back. */
  async function run(d: string, action: TurnAction, body: object = {}, sent = ""): Promise<{ accepted: boolean; saved: boolean }> {
    if (inTurn.current) return { accepted: false, saved: false };
    inTurn.current = true;
    turnCount.current++;
    tell(d);
    setTurn({ day: d, action, sent, status: "", reply: "" });
    let accepted = false;
    let updated: DayView | null = null;
    let saved = false;
    try {
      const events = await startTurn(d, action, body);
      accepted = true;
      let failed = false;
      let finished = false;
      for await (const e of events) {
        if (e.type === "done") {
          finished = true;
          updated = e.day;
          saved = action === "save" && !failed && e.day?.status === "saved";
          if (e.notice && !failed) tell(d, { tone: "notice", text: e.notice });
        } else if (e.type === "error") {
          failed = true;
          tell(d, { tone: "error", text: e.text });
        } else if (e.type === "token") setTurn((t) => t && { ...t, status: "", reply: t.reply + e.text });
        else setTurn((t) => t && { ...t, status: e.text });
      }
      if (!finished) throw new Error("The connection to the diary app was lost.");
    } catch (e) {
      tell(d, { tone: "error", text: message(e) });
    } finally {
      inTurn.current = false;
      turnCount.current++;
      // Together, so the finished reply replaces the streamed one without showing twice.
      const fresh = updated;
      if (fresh) setDays((all) => ({ ...all, [d]: fresh }));
      setTurn(null);
    }
    return { accepted, saved };
  }

  /** Saves the given days one after another: there is one local model. A day that fails doesn't stop the rest. */
  async function saveDays(dates: string[]) {
    if (saveAll || inTurn.current) return;
    stopSaveAll.current = false;
    setSaveAllResult(null);
    const failed: string[] = [];
    let done = 0;
    for (const [i, d] of dates.entries()) {
      if (stopSaveAll.current) break;
      setSaveAll({ current: i + 1, total: dates.length, stopping: false });
      if ((await run(d, "save")).saved) done++;
      else failed.push(d);
    }
    setSaveAll(null);
    const savedText = `Saved ${done} ${done === 1 ? "day" : "days"}.`;
    setSaveAllResult(
      failed.length
        ? { tone: "error", text: `${done ? `${savedText} ` : ""}Couldn't save ${failed.map(shortDay).join("; ")}. Open the day to see why.` }
        : { tone: "notice", text: savedText },
    );
  }
  useEffect(() => {
    if (route.view !== "calendar") setSaveAllResult(null); // seen, so it isn't there next time
  }, [route.view]);

  const openPage = (path: string) => {
    setSidebar(false);
    go(path);
  };
  const page = route.view === "page" ? PAGES.find((p) => p.path === route.path) : undefined;
  // Changes whenever a save may have changed the lists, also between two days of a "Save all".
  const refresh = `${running} ${saveAll?.current ?? 0}`;
  const blocked = running || saveAll !== null;
  const canSave = !!view?.unsaved && !blocked && !view.busy && view.proposals.length === 0;
  const saving = turn?.action === "save" && turn.day === day;

  return (
    <div className="app">
      <header className="bar">
        <div className="bar-left">
          <button className="icon-button" onClick={() => setSidebar(true)} aria-label="Menu">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 6h14M3 10h14M3 14h9" />
            </svg>
          </button>
          {route.view !== "calendar" && (
            <button className="nav-button" onClick={() => go(`calendar/${(day ?? todayIso()).slice(0, 7)}`)}>
              Calendar
            </button>
          )}
          {!day && (
            <button className="nav-button" onClick={() => go(todayIso())}>
              Today's chat
            </button>
          )}
        </div>
        <h1 className={day ? "" : "visually-hidden"}>{day ? longDay(day) : (page?.label ?? "Calendar")}</h1>
        <div className="bar-right">
          {day && !view?.read_only && (
            <>
              {view?.unsaved && !saving && <span className="unsaved">{view.status === "changed" ? "Unsaved changes" : "Unsaved"}</span>}
              <button className="primary" disabled={!canSave} onClick={() => void run(day, "save")}>
                {saving ? "Saving…" : view?.status === "saved" ? "Saved" : "Save"}
              </button>
            </>
          )}
        </div>
      </header>
      {page && <page.Page refresh={refresh} onDay={go} />}
      {route.view === "calendar" && (
        <Calendar
          month={route.month}
          refresh={refresh}
          blocked={blocked}
          saveAll={saveAll}
          saveAllResult={saveAllResult}
          onSaveAll={(dates) => void saveDays(dates)}
          onStopSaveAll={() => {
            stopSaveAll.current = true;
            setSaveAll((s) => s && { ...s, stopping: true });
          }}
          people={settings.showPeople}
          onPeople={(showPeople) => setSettings({ ...settings, showPeople })}
          onMonth={(m) => go(`calendar/${m}`)}
          onDay={go}
        />
      )}
      {route.view === "chat" && (
        <Chat
          key={route.day}
          day={route.day}
          view={view}
          turn={turn?.day === route.day ? turn : null}
          blocked={blocked}
          feedback={feedback[route.day]}
          onRun={async (action, body, sent) => (await run(route.day, action, body, sent)).accepted}
        />
      )}
      <SettingsPanel settings={settings} onChange={setSettings} />
      <Sidebar open={sidebar} current={page?.path ?? ""} onClose={() => setSidebar(false)} onPage={openPage} />
    </div>
  );
}
