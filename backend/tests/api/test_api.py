"""The HTTP API over the real graph with fakes. No Ollama."""

import json
import threading
from datetime import date

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda
from langgraph.store.memory import InMemoryStore

from diary_agent.api.app import create_app
from diary_agent.api.journal import Busy, Journal
from diary_agent.models.entry import ExtractedEntry, JournalEntry
from diary_agent.models.person import PersonMention, PersonMentions
from diary_agent.repositories import entry_repository as entry_repo
from diary_agent.repositories import memory_repository as memory_repo
from diary_agent.repositories import vector_repository as vector_repo
from diary_agent.services.agent.graph import build_graph, open_checkpointer
from diary_agent.services.agent.nodes import CHECKIN_TOPICS
from diary_agent.services.agent.state import DiaryContext

TODAY = date(2026, 10, 19)
DAY = "/api/days/2026-10-19"
ENTRY = ExtractedEntry(highlights=["dinner"], challenges=[], gratitude=[], mood_words=[], mood=7,
                       tags=["food", "family"], summary="You ate well.")
MAYA = PersonMention(evidence="Dinner with Maya", name="Maya", relation="friend", facts=[], what_happened="Dinner.")


class Calls:
    """Counts extraction calls and can make the chat model or the extractor fail."""
    extract = 0
    people = 0
    chat_down = False
    extract_down = False
    gate = None  # a threading.Event the chat model waits for


@pytest.fixture
def calls():
    return Calls()


@pytest.fixture
def journal(tmp_path, embeddings, chat_model_cls, calls):
    class Model(chat_model_cls):
        def _generate(self, *args, **kwargs):
            if calls.chat_down:
                raise ConnectionError("refused")
            if calls.gate:
                calls.gate.wait(10)
            return super()._generate(*args, **kwargs)

    def extract(_):
        calls.extract += 1
        if calls.extract_down:
            raise ConnectionError("refused")
        return {"raw": AIMessage(""), "parsed": ENTRY, "parsing_error": None}

    def people(_):
        calls.people += 1
        return {"raw": AIMessage(""), "parsed": PersonMentions(mentions=[MAYA]), "parsing_error": None}

    def connect():
        return entry_repo.connect(tmp_path / "journal.db")

    ctx = DiaryContext(
        chat_model=Model(responses=[AIMessage("reply")]), extractor=RunnableLambda(extract), conn=connect(),
        vectors=vector_repo.open_store(tmp_path / "chroma", embeddings), day=TODAY, model_name="fake",
        extractors={"relationships": RunnableLambda(people)})
    store = InMemoryStore(index={"dims": 11, "embed": embeddings, "fields": ["content"]})
    graph = build_graph(open_checkpointer(tmp_path / "checkpoints.db"), store)
    j = Journal(graph=graph, ctx=ctx, connect=connect, today=lambda: TODAY)
    j.store = store  # for assertions
    return j


@pytest.fixture
def client(journal):
    return TestClient(create_app(journal, dist=None), base_url="http://127.0.0.1")


def stream(response) -> list[dict]:
    assert response.status_code == 200, response.text
    return [json.loads(line) for line in response.text.splitlines()]


def send(client, text, day=DAY):
    return stream(client.post(f"{day}/messages", json={"text": text}))


def save(client, day=DAY):
    return stream(client.post(f"{day}/save", json={}))


def cell(client, day="2026-10-19"):
    data = client.get("/api/calendar", params={"month": day[:7]}).json()
    return next((d for d in data["days"] if d["date"] == day), None)


def test_empty_day_creates_nothing(client):
    view = client.get(DAY).json()
    assert view["status"] == "empty" and view["messages"] == [] and not view["unsaved"]
    assert cell(client)["status"] == "empty"


def test_chat_streams_and_stays_unsaved(client, calls):
    events = send(client, "Dinner with Maya.")
    assert "".join(e["text"] for e in events if e["type"] == "token") == "reply"
    assert events[-1]["type"] == "done"
    assert events[-1]["day"]["messages"] == [{"role": "user", "text": "Dinner with Maya."},
                                             {"role": "assistant", "text": "reply"}]
    assert client.get(DAY).json()["status"] == "unsaved"
    assert cell(client) == {"date": "2026-10-19", "status": "unsaved", "tags": [], "people": []}
    assert calls.extract == calls.people == 0


def test_whole_checkin_never_extracts(client, calls):
    for text in ["/checkin", *("fine" for _ in CHECKIN_TOPICS)]:
        events = send(client, text)
    assert "check-in" in events[-1]["notice"].lower()
    assert client.get(DAY).json()["status"] == "unsaved"
    assert calls.extract == calls.people == 0


def test_save_then_chat_then_save_again(client, calls):
    send(client, "Dinner with Maya.")
    done = save(client)[-1]
    assert done["notice"].startswith("Saved.")
    assert done["day"]["status"] == "saved" and done["day"]["entry"]["tags"] == ["food", "family"]
    assert cell(client) == {"date": "2026-10-19", "status": "saved", "tags": ["food", "family"], "people": ["Maya"]}
    assert calls.extract == calls.people == 1

    send(client, "Then a walk.")
    assert cell(client)["status"] == "changed" and cell(client)["tags"] == ["food", "family"]
    assert calls.extract == 1
    save(client)
    assert cell(client)["status"] == "saved"


def test_days_are_separate_conversations(client):
    send(client, "today")
    send(client, "earlier", "/api/days/2026-10-12")
    assert client.get("/api/days/2026-10-12").json()["messages"][0]["text"] == "earlier"
    assert len(client.get(DAY).json()["messages"]) == 2
    save(client, "/api/days/2026-10-12")
    assert cell(client, "2026-10-12")["status"] == "saved"
    assert cell(client)["status"] == "unsaved"


def test_future_days_are_refused(client):
    assert client.get("/api/days/2026-10-20").status_code == 400
    assert client.post("/api/days/2026-10-20/messages", json={"text": "hi"}).status_code == 400


@pytest.mark.parametrize("text", ["/save", " /SAVE ", "/summary", "   "])
def test_commands_that_dont_belong_in_the_browser(client, calls, text):
    send(client, "Dinner.")
    assert client.post(f"{DAY}/messages", json={"text": text}).status_code == 400
    assert calls.extract == 0 and len(client.get(DAY).json()["messages"]) == 2


def test_nothing_to_save_is_refused(client, calls):
    assert client.post(f"{DAY}/save", json={}).status_code == 400
    assert calls.extract == 0


def test_entry_without_chat_history_is_read_only(client, journal):
    old = JournalEntry(**ENTRY.model_dump(), entry_date=date(2026, 9, 1), model="m", prompt_version="1",
                       transcript="User: Hello\nsecond line\nAssistant: Hi there")
    entry_repo.save_entry(journal.ctx.conn, old)
    view = client.get("/api/days/2026-09-01").json()
    assert view["read_only"] and view["status"] == "saved"
    assert view["messages"] == [{"role": "user", "text": "Hello\nsecond line"},
                                {"role": "assistant", "text": "Hi there"}]
    assert client.post("/api/days/2026-09-01/messages", json={"text": "x"}).status_code == 409


def test_retry_after_model_failure_never_saves(client, calls):
    calls.chat_down = True
    events = send(client, "Dinner.")
    assert "Ollama" in next(e["text"] for e in events if e["type"] == "error")
    view = events[-1]["day"]
    assert view["can_retry"] and [m["role"] for m in view["messages"]] == ["user"]
    calls.chat_down = False
    done = stream(client.post(f"{DAY}/retry", json={}))[-1]
    assert [m["role"] for m in done["day"]["messages"]] == ["user", "assistant"]
    assert not done["day"]["can_retry"]
    assert client.post(f"{DAY}/retry", json={}).status_code == 409
    assert calls.extract == 0


def test_failed_save_stays_unsaved_and_is_not_retryable(client, calls):
    send(client, "Dinner.")
    calls.extract_down = True
    events = save(client)
    assert any(e["type"] == "error" for e in events)
    assert events[-1]["day"]["status"] == "unsaved" and not events[-1]["day"]["can_retry"]
    calls.extract_down = False
    assert save(client)[-1]["day"]["status"] == "saved"


def test_memory_proposal_waits_for_an_answer(client, journal):
    call = AIMessage("", tool_calls=[{"name": "remember_fact", "id": "c1",
                                      "args": {"content": "Training to run a marathon", "kind": "goal"}}])
    journal.ctx.chat_model.responses = [call, AIMessage("Got it.")]
    view = send(client, "Remember that I'm training to run a marathon.")[-1]["day"]
    assert [p["content"] for p in view["proposals"]] == ["Training to run a marathon"]
    assert client.post(f"{DAY}/messages", json={"text": "hi"}).status_code == 409
    assert client.post(f"{DAY}/save", json={}).status_code == 409
    assert client.post(f"{DAY}/confirm", json={"answers": []}).status_code == 400
    done = stream(client.post(f"{DAY}/confirm", json={"answers": [True]}))[-1]
    assert done["day"]["proposals"] == [] and done["day"]["messages"][-1]["text"] == "Got it."
    assert [m.content for m in memory_repo.list_memories(journal.store)] == ["Training to run a marathon"]
    assert client.post(f"{DAY}/confirm", json={"answers": [True]}).status_code == 409


def test_one_turn_at_a_time_and_it_finishes_without_a_reader(client, journal, calls):
    calls.gate = threading.Event()
    events = journal.start(TODAY, "message", "hello")  # nobody reads this: a closed tab
    with pytest.raises(Busy):
        journal.start(date(2026, 10, 12), "message", "x")
    assert client.post(f"{DAY}/messages", json={"text": "x"}).status_code == 409
    view = client.get(DAY).json()  # reads still work
    assert view["busy"] and not view["can_retry"]
    calls.gate.set()
    journal.wait(10)
    assert [m["role"] for m in client.get(DAY).json()["messages"]] == ["user", "assistant"]
    assert list(events)[-1]["type"] == "done"


def test_sidebar_lists(client):
    send(client, "Dinner with Maya.")
    save(client)
    [person] = client.get("/api/people").json()
    assert person["name"] == "Maya" and person["mentions"] == [{"date": "2026-10-19", "what_happened": "Dinner."}]
    [entry] = client.get("/api/entries").json()
    assert entry == {"date": "2026-10-19", "mood": 7, "summary": "You ate well.", "tags": ["food", "family"]}


def test_about_names_the_model_and_folder(client):
    about = client.get("/api/about").json()
    assert about["model"] == "fake" and about["data_dir"]


def test_calendar_month(client):
    data = client.get("/api/calendar", params={"month": "2026-10"}).json()
    assert data["today"] == "2026-10-19" and len(data["days"]) == 31
    assert client.get("/api/calendar", params={"month": "2026-13"}).status_code == 400


def test_other_sites_cannot_reach_the_journal(client):
    assert client.get(DAY, headers={"host": "evil.example"}).status_code == 400
    assert client.post(f"{DAY}/save", content="{}", headers={"content-type": "text/plain"}).status_code == 415


def test_serves_the_built_page(journal, tmp_path):
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist" / "index.html").write_text("<p>app</p>")
    c = TestClient(create_app(journal, dist=tmp_path / "dist"), base_url="http://localhost")
    assert "app" in c.get("/").text and "default-src 'self'" in c.get("/").headers["content-security-policy"]
