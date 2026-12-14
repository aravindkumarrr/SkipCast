import httpx
from fastapi import Body, HTTPException

from . import router
from .. import db
from ..detection.pipeline import settings
from ..llm.groq import GroqError, GroqProvider, models
from ..llm.ratelimiter import BudgetError, BudgetExhausted, for_model
from ..models import LLMLimitsProfile


def saved_key():
    key = db.get("keys", "groq")
    if not key:
        raise HTTPException(400, "Save a Groq key in Your library first.")
    return key


@router.get("/llm/models", response_model=list[str])
async def list_models():
    key = saved_key()
    async with httpx.AsyncClient(timeout=10) as client:
        try:
            return await models(client, key)
        except GroqError as exc:
            raise HTTPException(400, str(exc)) from None


@router.get("/llm/usage")
async def usage(model: str | None = None):
    current = settings()
    selected = model or current.model
    return for_model(selected, current.profiles.get(selected, LLMLimitsProfile())).usage()


@router.post("/llm/test")
async def test_groq(model: str | None = Body(default=None)):
    key = saved_key()
    current = settings()
    selected = model or current.model
    limiter = for_model(selected, current.profiles.get(selected, LLMLimitsProfile()))
    async with httpx.AsyncClient(timeout=10) as client:
        provider = GroqProvider(client, key, selected, limiter)
        try:
            result = await provider.complete("Reply OK.", "OK", json_mode=False, output=32)
        except (GroqError, BudgetError) as exc:
            if isinstance(exc, BudgetExhausted):
                raise HTTPException(429, f"Daily budget used up (reset timestamp {int(exc.reset_at)}).") from None
            raise HTTPException(400, str(exc)) from None
    return {"message": "Groq accepted the key.", "headers": result.headers}

