# Web UI: daily chat with a calendar

Status: approved with approach 2 (2026-12-22)

## Intent
A simple browser chat for the journal, like most AI chat apps, where the calendar is the main way
to see and revisit days. Saving is the user's decision, never the app's.

**Goals** (from the user)
- A simple chat page with a Save button at the top right.
- One chat per calendar day. Opening a day shows that day's chat history.
- A full-month calendar, presented as the main feature, with each day's tags highlighted and a
  switch that also shows the people from that day.
- The entry and the extractors run only when the user clicks Save. Other chats are marked unsaved
  in the calendar.
- Lists of all people and all entries, tucked away in a sidebar.
- Light, warm, modern, minimal.

**Non-goals:** accounts, access from other devices, dark mode, several chats per day, editing or
deleting entries/people/memories in the browser, week/month summaries (all still in the CLI).

**Anti-goals:** writing an entry the user didn't ask for; losing chat history or an old entry;
any request leaving the machine (no CDN fonts or scripts).

## Approaches
1. Plain HTML/CSS/JS + FastAPI. One command, no build step. More hand-written page code.
2. **React + Vite + FastAPI (chosen by the user).** Easier to grow to many screens; adds Node and a
   build step.
3. Streamlit/Chainlit. Fastest chat box; works against a custom calendar and look.

## Screens
**Chat (opens on today)**
```
[=] [Calendar]        Tuesday, 22 December         Unsaved [ Save ]

   Hi! How was your day?
                              ( Long one, but the demo went well. )
   What made the demo go well?

   ( Write about your day...                                    ^ )
```
- Replies stream in. Status lines ("Searching your journal...") show faintly while waiting.
- An empty day shows a greeting and a "Guided check-in" button.
- Save is active only when there is unsaved chat. After saving, a small card shows the summary,
  tags and the save notice, so a bad extraction gets noticed.
- "Remember this?" proposals show as a card with Yes/No for each. The composer and Save wait for the answer.

**Calendar.** One click on the Calendar button changes the whole page into a full-month calendar (not a
popup or side panel). Every day up to today is clickable and changes the page back to that day's chat.
```
[=]  <  December 2026  >   [Today]              Show people ( o)
Mon        Tue        Wed        Thu        Fri        Sat        Sun
21         22 today   23         24 ...
[work]     o Unsaved
[family]
Maya, Dev
```
- Monday first, matching the app's weeks. The whole month is visible without scrolling on a laptop.
- Tags are coloured chips; a tag always has the same colour. Three show, then "+2".
- "Show people" adds names under the tags. The choice is remembered in the browser.
- Clicking a day opens its chat. Future days are disabled.
- **Save all (added 2026-12-22)** appears when the month on screen has unsaved chats, with their count. It
  saves them one at a time, oldest first, shows progress and can be stopped after the current day. A day
  that fails is named and stays unsaved.
- Day states: empty; **unsaved** (chat, never saved); **saved** (tags); **unsaved changes** (saved,
  then chatted more: keeps its tags and gets the unsaved mark). Marks use text as well as colour.

**Sidebar (hidden, opened by [=])** is a menu. Each item opens as a full page (changed 2026-12-22 from two
tabs inside the sidebar). For now:
- People: name, relation, facts, last mentioned. Expanding one lists their days; a day opens its chat.
- Entries: newest first, with date, mood, summary and tags. Clicking one opens that day.

**Settings (added 2026-12-22):** the logo sits in the bottom left corner of every page and opens a small
panel: text size, "Show people on the calendar", and which model and folder are in use (read-only).

**Look:** cream background, white surfaces, soft terracotta accent, muted warm chip colours, system
fonts, rounded corners. Usable by keyboard and at phone width (calendar cells shrink to dots).

## Behaviour changes in the agent
- **The check-in no longer saves itself.** After the fourth answer the router sets `mode` to chat, routes
  to `chat_agent` for a normal reply, and sets a notice that the check-in is done and can be saved.
  This applies to the CLI too, where `/save` and the question on exit remain explicit choices.
- Extract, save and extractors otherwise stay as they are, reached only through the save route.
- The simulation eval must send `/save` after the last check-in reply; graph tests change to match.
  New simulation results aren't directly comparable with old ones.

## Backend
`diary web [--port 8765]` starts uvicorn on 127.0.0.1, serves the built `frontend/dist`, and opens the
browser. If there is no build it says how to make one. In development, `npm run dev` proxies `/api` to it. The context setup now in
`cli/app.py` moves to a shared function used by both CLI and web.

| Endpoint | Purpose |
|---|---|
| `GET /api/calendar?month=YYYY-MM` | per day: state, tags, people |
| `GET /api/days/{date}` | messages, state, entry, pending proposals, can_retry, read_only |
| `POST /api/days/{date}/messages` | send text; streams the reply |
| `POST /api/days/{date}/save` | extract, save, run extractors; streams status |
| `POST /api/days/{date}/confirm` | list of yes/no for the pending proposals; streams |
| `POST /api/days/{date}/retry` | re-run a reply that failed |
| `GET /api/people`, `GET /api/entries` | sidebar lists |

- Streams are newline-delimited JSON: `status`, `token`, `error`, then `done` with the day's new state.
- The day comes from the URL, is used as both thread_id and `DiaryContext.day`, and can't be in the future.
  Looking at a day creates nothing; the first message does.
- "Unsaved" is `len(messages) > saved_count` in that day's checkpoint. No new table. A failed
  extraction leaves the day unsaved.
- Tool messages and empty tool-call messages are left out of the history sent to the page.
- Typing `/save` in the browser doesn't save; it points to the button.

## Edge cases
- **Entry with no stored chat** (saved before M3): show the entry's transcript read-only. Chatting there
  and saving would replace the old entry with only the new messages.
- **One turn at a time** across the app (one local model); a second gets 409 and the page says it's busy.
  Calendar and lists stay usable, reading through their own connections.
- **Tab closed mid-reply:** the turn finishes in a worker thread and is there on return.
- **Ollama down:** a clear error. Retry resumes only a failed `chat_agent` or `checkin` step, never a
  save. A failed save is retried with Save.
- **Past midnight:** the page stays on the day it was opened for.
- **Safety:** unknown Host headers are rejected, POST bodies must be JSON, and all text is
  inserted as text, never HTML.
- Using the CLI and web on the same day at the same moment is not supported.

## "People that day"
The app records people *mentioned* in a day's saved entry, not whether they met. The switch shows
those names, so an unsaved day has none.

## Testing
- pytest with the existing fakes: every endpoint, day states, check-in doesn't save, extractors run only
  on save, read-only old days, future dates, busy turn, retry never saves.
- A browser run on scratch data (`DIARY_DATA_DIR`), never `data/`: chat, save, re-save, calendar, people
  switch, sidebar, narrow width.
- The simulation eval once with Ollama, to check the changed check-in path.

## Left to the builder
Exact colours, spacing, animation, file split within `frontend/` and `api/`, and wording of notices.
README, PLAN and NOTES get updated with the change.
