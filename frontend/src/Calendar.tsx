import { useEffect, useState } from "react";
import { type CalendarDay, type CalendarMonth, getCalendar } from "./api";
import type { Feedback, SaveAll } from "./App";
import { leadingBlanks, longDay, monthName, shiftMonth, todayIso } from "./dates";
import { Switch } from "./Switch";
import { Tag } from "./Tag";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TAGS_SHOWN = 3;
const MARK = { empty: "", saved: "", unsaved: "Unsaved", changed: "Unsaved changes" };

type Props = {
  month: string;
  refresh: string; // a new value reloads the month
  blocked: boolean; // the model is busy with another turn
  saveAll: SaveAll | null;
  saveAllResult: Feedback | null;
  onSaveAll: (days: string[]) => void;
  onStopSaveAll: () => void;
  people: boolean;
  onPeople: (on: boolean) => void;
  onMonth: (month: string) => void;
  onDay: (day: string) => void;
};

export function Calendar({ month, refresh, people, onPeople, onMonth, onDay, ...props }: Props) {
  const { blocked, saveAll, saveAllResult, onSaveAll, onStopSaveAll } = props;
  const [data, setData] = useState<{ month: string; result: CalendarMonth } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    setError("");
    getCalendar(month).then(
      (result) => current && setData({ month, result }),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [month, refresh]);

  const thisMonth = todayIso().slice(0, 7);
  const shown = data?.month === month ? data.result : null;
  // Only the month on screen, so nothing is saved that you can't see. Oldest first, as you lived it.
  const unsaved = shown?.days.filter((d) => MARK[d.status]).map((d) => d.date) ?? [];

  return (
    <main className="calendar">
      <div className="calendar-head">
        <button className="icon-button" aria-label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M12 4l-6 6 6 6" />
          </svg>
        </button>
        <h2 aria-live="polite">{monthName(month)}</h2>
        <button className="icon-button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => onMonth(shiftMonth(month, 1))}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M8 4l6 6-6 6" />
          </svg>
        </button>
        {month !== thisMonth && (
          <button className="nav-button" onClick={() => onMonth(thisMonth)}>
            This month
          </button>
        )}
        <Switch on={people} onChange={onPeople}>
          Show people
        </Switch>
        {saveAll ? (
          <span className="save-all">
            <span className="quiet" role="status">
              Saving {saveAll.current} of {saveAll.total}…
            </span>
            <button className="secondary" disabled={saveAll.stopping} onClick={onStopSaveAll}>
              {saveAll.stopping ? "Stopping…" : "Stop"}
            </button>
          </span>
        ) : (
          unsaved.length > 0 && (
            <button className="primary save-all" disabled={blocked} onClick={() => onSaveAll(unsaved)}>
              Save all ({unsaved.length})
            </button>
          )
        )}
      </div>
      {saveAllResult && (
        <p className={`feedback calendar-feedback ${saveAllResult.tone}`} role="status">
          {saveAllResult.text}
        </p>
      )}
      {error && <p className="feedback error">{error}</p>}
      <div className="weekdays" aria-hidden="true">
        {WEEKDAYS.map((name) => (
          <span key={name}>{name.slice(0, 3)}</span>
        ))}
      </div>
      <div className="month">
        {Array.from({ length: leadingBlanks(month) }, (_, i) => (
          <span key={i} className="blank" />
        ))}
        {shown?.days.map((d) => (
          <DayCell key={d.date} day={d} today={shown.today} people={people} onDay={onDay} />
        ))}
      </div>
    </main>
  );
}

function DayCell({ day, today, people, onDay }: { day: CalendarDay; today: string; people: boolean; onDay: (day: string) => void }) {
  const mark = MARK[day.status];
  const names = people ? day.people : [];
  const hidden = day.tags.length - TAGS_SHOWN;
  const label = [
    longDay(day.date),
    mark,
    day.tags.length && `Tags: ${day.tags.join(", ")}`,
    names.length && `People: ${names.join(", ")}`,
  ];
  return (
    <button
      className={day.date === today ? "day today" : "day"}
      disabled={day.date > today}
      aria-label={label.filter(Boolean).join(". ")}
      aria-current={day.date === today ? "date" : undefined}
      onClick={() => onDay(day.date)}
    >
      <span className="day-top">
        <span className="day-number">{Number(day.date.slice(8))}</span>
        {mark && <span className="unsaved">{mark}</span>}
      </span>
      {day.tags.length > 0 && (
        <span className="tags">
          {day.tags.slice(0, TAGS_SHOWN).map((t) => (
            <Tag key={t} name={t} />
          ))}
          {hidden > 0 && <span className="more">+{hidden}</span>}
        </span>
      )}
      {names.length > 0 && <span className="names">{names.join(", ")}</span>}
    </button>
  );
}
