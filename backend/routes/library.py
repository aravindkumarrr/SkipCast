import time
from typing import Literal

import httpx
from fastapi import HTTPException

from . import router
from .llm import test_groq
from .. import db
from ..metadata import MetadataError, youtube_data
from ..models import HistoryItem, KeyUpdate, VideoId

Provider = Literal["youtube", "groq"]


@router.get("/history", response_model=list[HistoryItem])
def history():
    return sorted(db.entries("history"), key=lambda item: item["watched_at"], reverse=True)


@router.put("/history", response_model=HistoryItem)
def record(item: HistoryItem):
    item.watched_at = time.time()
    return db.put("history", item.video.id, item)


@router.post("/history/delete", response_model=list[HistoryItem])
def delete_history(ids: list[VideoId]):
    db.delete("history", ids)
    return history()


@router.get("/keys", response_model=dict[str, str])
def key_suffixes():
    return {provider: value[-4:] if len(value) > 4 else "" for provider in ("youtube", "groq") if (value := db.get("keys", provider))}


@router.put("/keys/{provider}", response_model=dict[str, str])
def save_key(provider: Provider, request: KeyUpdate):
    key = request.key.strip()
    if not key or not key.isascii() or any(character.isspace() or not character.isprintable() for character in key):
        raise HTTPException(422, "Enter a valid API key.")
    db.put("keys", provider, key)
    if provider == "youtube":
        db.delete_namespace("video")
    return key_suffixes()


@router.delete("/keys/{provider}", response_model=dict[str, str])
def remove_key(provider: Provider):
    db.delete("keys", [provider])
    if provider == "youtube":
        db.delete_namespace("video")
    return key_suffixes()


@router.post("/keys/{provider}/test")
async def test_key(provider: Provider):
    key = db.get("keys", provider)
    if not key:
        raise HTTPException(400, "Save a key first.")
    if provider == "youtube":
        async with httpx.AsyncClient(timeout=8) as client:
            try:
                await youtube_data(client, "dQw4w9WgXcQ", key)
            except MetadataError as exc:
                raise HTTPException(400, str(exc)) from None
        return {"message": "YouTube Data API accepted the key.", "headers": {}}
    return await test_groq(model=None)

