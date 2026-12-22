export type Status = "empty" | "unsaved" | "saved" | "changed";
export type Message = { role: "user" | "assistant"; text: string };
export type Proposal = { kind: string; content: string; replaces: string | null };
export type DayView = {
  date: string;
  status: Status;
  unsaved: boolean;
  busy: boolean;
  read_only: boolean;
  can_retry: boolean;
  messages: Message[];
  entry: { mood: number | null; summary: string; tags: string[] } | null;
  proposals: Proposal[];
};
export type CalendarDay = { date: string; status: Status; tags: string[]; people: string[] };
export type CalendarMonth = { today: string; days: CalendarDay[] };
export type Person = {
  id: string;
  name: string;
  relation: string;
  facts: string[];
  last_seen: string;
  mentions: { date: string; what_happened: string }[];
};
export type Entry = { date: string; mood: number | null; summary: string; tags: string[] };
export type About = { model: string; data_dir: string };
export type TurnEvent =
  | { type: "status" | "token" | "error"; text: string }
  | { type: "done"; notice: string | null; day: DayView | null };

const UNREACHABLE = "Can't reach the diary app. Check that 'diary web' is still running.";

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new Error(UNREACHABLE);
  }
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new Error(typeof body?.detail === "string" ? body.detail : `The diary app answered with an error (${response.status}).`);
}

const get = async <T>(path: string): Promise<T> => (await request(path)).json();

export const getDay = (day: string) => get<DayView>(`/days/${day}`);
export const getCalendar = (month: string) => get<CalendarMonth>(`/calendar?month=${month}`);
export const getPeople = () => get<Person[]>("/people");
export const getEntries = () => get<Entry[]>("/entries");
export const getAbout = () => get<About>("/about");

/** One JSON object per line; a line can arrive split across chunks. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<TurnEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = done ? "" : lines.pop()!;
    for (const line of lines) if (line.trim()) yield JSON.parse(line);
    if (done) return;
  }
}

export type TurnAction = "messages" | "save" | "confirm" | "retry";

/** Resolves once the app has accepted the turn; throws if it refused. */
export async function startTurn(day: string, action: TurnAction, body: object = {}) {
  const response = await request(`/days/${day}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return readEvents(response.body!);
}
