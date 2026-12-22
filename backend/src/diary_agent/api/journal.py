"""What the web UI can ask of the journal: look at days, and run one turn at a time.

No HTTP here. app.py maps these calls and errors to endpoints.
"""

import queue
import sqlite3
import threading
from calendar import monthrange
from collections.abc import Callable, Iterator
from contextlib import closing
from dataclasses import replace
from datetime import date
from typing import Literal

import httpx
from langchain_core.messages import BaseMessage
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import Command, StateSnapshot

from diary_agent.models.entry import JournalEntry
from diary_agent.repositories import entry_repository as entry_repo
from diary_agent.repositories import people_repository as people_repo
from diary_agent.services.agent.graph import REPLY_NODES, stream_turn, thread_config
from diary_agent.services.agent.state import DiaryContext

TurnKind = Literal["message", "save", "confirm", "retry"]


class BadRequest(Exception):
    """The request can never work (a future day, empty text)."""


class Busy(Exception):
    """The request doesn't fit the current state (another turn is running, a question is open)."""


def _messages(history: list[BaseMessage]) -> list[dict]:
    """What the user saw: no tool results and no empty tool-call messages."""
    roles = {"human": "user", "ai": "assistant"}
    return [{"role": roles[m.type], "text": m.content} for m in history if m.type in roles and m.content]


def _transcript_messages(transcript: str) -> list[dict]:
    """A stored transcript back into bubbles, for display only."""
    out: list[dict] = []
    for line in transcript.splitlines():
        for prefix, role in (("User: ", "user"), ("Assistant: ", "assistant")):
            if line.startswith(prefix):
                out.append({"role": role, "text": line.removeprefix(prefix)})
                break
        else:
            if out:
                out[-1]["text"] += "\n" + line
    return out


def _explain(error: Exception) -> str:
    if isinstance(error, (ConnectionError, httpx.TransportError)):
        return "Can't reach Ollama. Check that it's running, then try again."
    return f"Something went wrong: {error}"


class Journal:
    def __init__(
        self,
        graph: CompiledStateGraph,
        ctx: DiaryContext,
        connect: Callable[[], sqlite3.Connection] = entry_repo.connect,
        today: Callable[[], date] = date.today,
    ):
        self.graph = graph
        self.ctx = ctx  # ctx.conn belongs to the running turn; reads open their own with connect()
        self.connect = connect
        self.today = today
        self._turn = threading.Lock()  # one local model, and one writer on ctx.conn
        self._busy_day: date | None = None
        self._worker: threading.Thread | None = None

    # --- reading -----------------------------------------------------------------------

    def _snapshot(self, day: date) -> StateSnapshot:
        return self.graph.get_state(thread_config(day))

    @staticmethod
    def _status(snapshot: StateSnapshot, entry: JournalEntry | None) -> str:
        messages = snapshot.values.get("messages", [])
        if entry is None:
            return "unsaved" if messages else "empty"
        return "changed" if len(messages) > snapshot.values.get("saved_count", 0) else "saved"

    def _check_day(self, day: date) -> None:
        if day > self.today():
            raise BadRequest("That day hasn't happened yet.")

    def day_view(self, day: date) -> dict:
        return self._view(day, busy=self._busy_day == day)

    def _view(self, day: date, busy: bool) -> dict:
        self._check_day(day)
        with closing(self.connect()) as conn:
            entry = entry_repo.get_entry(conn, day)
        snapshot = self._snapshot(day)
        history = snapshot.values.get("messages", [])
        status = self._status(snapshot, entry)
        read_only = entry is not None and not history
        proposals = snapshot.interrupts[0].value["proposals"] if snapshot.interrupts else []
        return {
            "date": day.isoformat(),
            "status": status,
            "unsaved": status in ("unsaved", "changed"),
            "busy": busy,
            # Saved before chats were kept: chatting here would replace the entry with only the new messages.
            "read_only": read_only,
            "can_retry": not busy and self._reply_failed(snapshot),
            "messages": _transcript_messages(entry.transcript) if read_only else _messages(history),
            "entry": entry.model_dump(mode="json", include={"mood", "summary", "tags"}) if entry else None,
            "proposals": [{"kind": p["memory"]["kind"], "content": p["memory"]["content"],
                           "replaces": p["replaces"] if p["action"] == "update" else None} for p in proposals],
        }

    @staticmethod
    def _reply_failed(snapshot: StateSnapshot) -> bool:
        """The last turn stopped before a reply node finished. Never true for a failed save,
        so a retry can't write an entry."""
        return not snapshot.interrupts and bool(snapshot.next) and set(snapshot.next) <= REPLY_NODES

    def calendar(self, year: int, month: int) -> dict:
        start, end = date(year, month, 1), date(year, month, monthrange(year, month)[1])
        with closing(self.connect()) as conn:
            entries = {e.entry_date: e for e in entry_repo.list_entries(conn, start=start, end=end)}
            names = people_repo.names_between(conn, start, end)
        days = []
        for n in range(1, end.day + 1):
            day = date(year, month, n)
            entry = entries.get(day)
            days.append({"date": day.isoformat(), "status": self._status(self._snapshot(day), entry),
                         "tags": entry.tags if entry else [], "people": names.get(day, [])})
        return {"today": self.today().isoformat(), "days": days}

    def people(self) -> list[dict]:
        with closing(self.connect()) as conn:
            return [{**p.model_dump(mode="json", include={"id", "name", "relation", "facts", "last_seen"}),
                     "mentions": [{"date": m.entry_date.isoformat(), "what_happened": m.what_happened}
                                  for m in people_repo.mentions_for(conn, p.id)]}
                    for p in people_repo.list_people(conn)]

    def entries(self) -> list[dict]:
        with closing(self.connect()) as conn:
            return [{"date": e.entry_date.isoformat(), "mood": e.mood, "summary": e.summary, "tags": e.tags}
                    for e in entry_repo.list_entries(conn)]

    # --- turns -------------------------------------------------------------------------

    def start(self, day: date, kind: TurnKind, value: str | list[bool] | None = None) -> Iterator[dict]:
        """Start one turn and return its events. Raises before anything runs if it isn't allowed.
        The turn runs in its own thread, so it finishes even if nobody reads the events."""
        self._check_day(day)
        if not self._turn.acquire(blocking=False):
            raise Busy("Still working on the last message. Try again in a moment.")
        try:
            graph_input = self._graph_input(day, kind, value)
            self._busy_day = day
            events: queue.Queue[dict | None] = queue.Queue()
            self._worker = threading.Thread(target=self._run, args=(day, graph_input, events), daemon=True)
            self._worker.start()
        except BaseException:
            self._busy_day = None
            self._turn.release()
            raise
        return iter(events.get, None)

    def wait(self, timeout: float | None = None) -> None:
        if self._worker:
            self._worker.join(timeout)

    def _graph_input(self, day: date, kind: TurnKind, value: str | list[bool] | None) -> dict | Command | None:
        view = self._view(day, busy=False)
        if view["read_only"]:
            raise Busy("This day was saved before chats were kept, so it can only be read.")
        if kind == "confirm":
            if not view["proposals"]:
                raise Busy("There's nothing to confirm.")
            if len(value) != len(view["proposals"]):
                raise BadRequest("Answer every question.")
            return Command(resume=value)
        if view["proposals"]:
            raise Busy("Answer the \"Remember this?\" question first.")
        if kind == "retry":
            if not view["can_retry"]:
                raise Busy("There's nothing to retry.")
            return None  # None = continue the thread from the step that failed
        if kind == "save":
            if not view["unsaved"]:
                raise BadRequest("There's nothing new to save.")
            return {"user_input": "/save"}
        text = value.strip()
        if not text:
            raise BadRequest("Write something first.")
        if text.lower() == "/save":
            raise BadRequest("Use the Save button to save this day.")
        if text.lower() == "/summary":
            raise BadRequest("Summaries run in the terminal: 'diary summary --week' or '--month'.")
        return {"user_input": text}

    def _run(self, day: date, graph_input: dict | Command | None, events: queue.Queue) -> None:
        notice, view = None, None
        try:
            config, ctx = thread_config(day), replace(self.ctx, day=day)
            for kind, text in stream_turn(self.graph, graph_input, config, ctx):
                events.put({"type": kind, "text": text})
            notice = self._snapshot(day).values.get("notice")
        except Exception as e:  # noqa: BLE001 - the page is the error channel
            events.put({"type": "error", "text": _explain(e)})
        try:
            view = self._view(day, busy=False)
        except Exception as e:  # noqa: BLE001
            events.put({"type": "error", "text": _explain(e)})
        finally:
            # Released before "done", so the page can send the next turn as soon as it reads it.
            self._busy_day = None
            self._turn.release()
            events.put({"type": "done", "notice": notice, "day": view})
            events.put(None)
