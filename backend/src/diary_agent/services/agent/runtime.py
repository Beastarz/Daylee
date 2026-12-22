"""Builds the real dependencies (Ollama models, databases) that the CLI and the web UI share."""

from datetime import date

from diary_agent.core.config import settings
from diary_agent.core.llm import get_chat_model
from diary_agent.repositories import entry_repository as entry_repo
from diary_agent.repositories import vector_repository as vector_repo
from diary_agent.services.agent.state import DiaryContext
from diary_agent.services.extraction import build_extractor, get_extraction_model
from diary_agent.services.extractors.run import build_runnables


def build_context(day: date) -> DiaryContext:
    return DiaryContext(
        chat_model=get_chat_model(),
        extractor=build_extractor(get_extraction_model()),
        conn=entry_repo.connect(),
        vectors=vector_repo.open_store(),
        day=day,
        model_name=settings.chat_model,
        extractors=build_runnables(get_extraction_model()),
    )
