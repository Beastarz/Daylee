// Days are "YYYY-MM-DD" strings everywhere, so no timezone can shift them.
const pad = (n: number) => String(n).padStart(2, "0");

export const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayIso = () => toIso(new Date());

function fromIso(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

export const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && toIso(fromIso(text)) === text;
export const isMonth = (text: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(text);

export const longDay = (day: string) =>
  fromIso(day).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(day.slice(0, 4) === todayIso().slice(0, 4) ? {} : { year: "numeric" }),
  });
export const shortDay = (day: string) =>
  fromIso(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const weekday = (day: string) => fromIso(day).toLocaleDateString("en-GB", { weekday: "long" });
export const monthName = (month: string) =>
  fromIso(`${month}-01`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return toIso(new Date(y!, m! - 1 + by, 1)).slice(0, 7);
}

/** Empty cells before the 1st in a Monday-first grid. */
export const leadingBlanks = (month: string) => (fromIso(`${month}-01`).getDay() + 6) % 7;

/** Which highlighter a tag gets: the same tag always gets the same one. */
export const TAG_COLOURS = 8;
export function tagColour(tag: string): number {
  let hash = 7;
  for (const ch of tag.toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return hash % TAG_COLOURS;
}
