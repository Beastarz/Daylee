import { type ReactNode, useEffect, useState } from "react";
import { getEntries, getPeople } from "./api";
import { shortDay } from "./dates";
import { Tag } from "./Tag";

export type PageProps = { refresh: boolean; onDay: (day: string) => void };

/** Loads a list when the page opens, and again when a turn starts or ends (a save can change it). */
function useList<T>(load: () => Promise<T[]>, refresh: boolean) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    load().then(
      (list) => {
        if (!current) return;
        setItems(list);
        setError("");
      },
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [load, refresh]);
  return { items, error };
}

function ListPage({ title, error, none, children }: { title: string; error: string; none: string | false; children: ReactNode }) {
  return (
    <main className="page">
      <div className="page-body">
        <h2>{title}</h2>
        {error && <p className="feedback error">{error}</p>}
        {none ? <p className="none">{none}</p> : <ul className="list">{children}</ul>}
      </div>
    </main>
  );
}

function Entries({ refresh, onDay }: PageProps) {
  const { items, error } = useList(getEntries, refresh);
  return (
    <ListPage title="Entries" error={error} none={items?.length === 0 && "Days you save appear here."}>
      {items?.map((e) => (
        <li key={e.date}>
          <button className="row" onClick={() => onDay(e.date)}>
            <span className="row-head">
              <strong>{shortDay(e.date)}</strong>
              {e.mood !== null && <span className="quiet">Mood {e.mood}/10</span>}
            </span>
            {e.summary}
            <span className="tags">
              {e.tags.map((t) => (
                <Tag key={t} name={t} />
              ))}
            </span>
          </button>
        </li>
      ))}
    </ListPage>
  );
}

function People({ refresh, onDay }: PageProps) {
  const { items, error } = useList(getPeople, refresh);
  return (
    <ListPage title="People" error={error} none={items?.length === 0 && "People you mention appear here after you save a day."}>
      {items?.map((p) => (
        <li key={p.id}>
          <details>
            <summary>
              <strong>{p.name}</strong> <span className="quiet">{p.relation === "other" ? "" : p.relation}</span>
              <span className="quiet block">Last mentioned {shortDay(p.last_seen)}</span>
            </summary>
            {p.facts.length > 0 && <p>{p.facts.join(", ")}</p>}
            {p.mentions.map((m) => (
              <button key={m.date} className="row" onClick={() => onDay(m.date)}>
                <span className="quiet block">{shortDay(m.date)}</span>
                {m.what_happened}
              </button>
            ))}
          </details>
        </li>
      ))}
    </ListPage>
  );
}

/** The sidebar menu. A new page is one more line here: its address, its label and its component. */
export const PAGES = [
  { path: "entries", label: "Entries", Page: Entries },
  { path: "people", label: "People", Page: People },
];
