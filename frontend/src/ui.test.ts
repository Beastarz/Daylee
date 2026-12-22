import { expect, test } from "vitest";
import { readEvents } from "./api";
import { isDay, leadingBlanks, shiftMonth, TAG_COLOURS, tagColour } from "./dates";

test("months start on the right weekday, Monday first", () => {
  expect(leadingBlanks("2026-12")).toBe(1); // Tuesday
  expect(leadingBlanks("2026-06")).toBe(0); // Monday
  expect(leadingBlanks("2026-11")).toBe(6); // Sunday
});

test("month navigation crosses years", () => {
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  expect(shiftMonth("2026-01", -1)).toBe("2025-12");
});

test("only real dates count as days", () => {
  expect(isDay("2026-12-22")).toBe(true);
  expect(isDay("2026-02-30")).toBe(false);
  expect(isDay("calendar")).toBe(false);
});

test("a tag keeps its colour", () => {
  expect(tagColour("Work")).toBe(tagColour("work"));
  for (const tag of ["work", "family", "", "日記"]) expect(tagColour(tag)).toBeLessThan(TAG_COLOURS);
});

test("events survive being split anywhere, even inside a character", async () => {
  const bytes = new TextEncoder().encode('{"type":"token","text":"café"}\n{"type":"token","text":"b"}\n');
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
      c.close();
    },
  });
  const texts = [];
  for await (const e of readEvents(body)) if (e.type === "token") texts.push(e.text);
  expect(texts).toEqual(["café", "b"]);
});
