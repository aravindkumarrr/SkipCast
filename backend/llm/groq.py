import asyncio
from collections.abc import Callable
import math
import random
import re

import httpx
from pydantic import BaseModel, Field, ValidationError, model_validator

from .provider import Completion
from .prompts import RETRY_INSTRUCTION
from .ratelimiter import reset_seconds
from ..models import Category, Segment

BASE = "https://api.groq.com/openai/v1"
GPT_OSS_MODELS = {"openai/gpt-oss-20b", "openai/gpt-oss-120b"}


class GroqError(Exception):
    pass


class RateLimited(GroqError):
    pass


class JsonModeUnsupported(GroqError):
    pass


class IncompleteOutput(GroqError):
    pass


class ChunkOutputError(GroqError):
    pass


def request_reference(value):
    if isinstance(value, str) and re.fullmatch(r"req_[A-Za-z0-9_-]{1,100}", value):
        return f" Request ID: {value}."
    return ""


class Mark(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    category: Category
    confidence: float = Field(ge=0, le=1)
    reason: str = Field(max_length=300)

    @model_validator(mode="after")
    def check_range(self):
        if self.end <= self.start:
            raise ValueError("end must follow start")
        return self


class Marks(BaseModel):
    segments: list[Mark] = Field(max_length=40)


async def models(client, key):
    try:
        response = await client.get(BASE + "/models", headers={"Authorization": "Bearer " + key})
        if not response.is_success:
            raise GroqError("Groq could not list models. Check your key and connection.")
        return sorted({str(row["id"]) for row in response.json()["data"] if row.get("active", True)})
    except (httpx.RequestError, KeyError, TypeError, ValueError):
        raise GroqError("Could not read the Groq model list.") from None


class GroqProvider:
    def __init__(self, client, key, model, limiter, status: Callable[[str], None] = lambda _: None, jitter=random.uniform, priority_event=None):
        self.client, self.key, self.model, self.limiter, self.status, self.jitter = client, key, model, limiter, status, jitter
        self.json_supported = True
        self.priority_event = priority_event

    async def complete(self, system, prompt, *, json_mode=True, output=None):
        limit = output or self.limiter.profile.max_tokens
        estimated = math.ceil((len(system) + len(prompt)) / 4) + 48
        reservation = await self.limiter.reserve(estimated, limit, self.status, self.priority_event)
        headers, usage, retry = {}, None, None
        rejected = False
        try:
            payload = {
                "model": self.model, "messages":[{"role":"system","content":system},{"role":"user","content":prompt}],
                "temperature":0, "max_completion_tokens":limit,
            }
            if self.model in GPT_OSS_MODELS:
                payload["reasoning_effort"] = "low"
            if json_mode and self.json_supported:
                payload["response_format"] = {"type":"json_object"}
            response = await self.client.post(BASE + "/chat/completions", json=payload, headers={"Authorization":"Bearer " + self.key})
            headers = dict(response.headers)
            if response.status_code == 429:
                rejected = True
                delay = reset_seconds(headers.get("retry-after"), self.limiter.clock())
                retry = (delay if delay is not None else 10) + self.jitter(.08, .45)
                raise RateLimited("Groq rate-limited the request.")
            if response.status_code in {401,403}:
                rejected = True
                raise GroqError("Groq rejected the key or model access.")
            if not response.is_success:
                rejected = response.status_code < 500
                details = {}
                if response.status_code == 400:
                    try:
                        details = response.json()
                    except ValueError:
                        pass
                    if not isinstance(details, dict):
                        details = {}
                    error = details.get("error")
                    if isinstance(error, dict):
                        code = error.get("code")
                        reference = request_reference(headers.get("x-request-id") or details.get("request_id"))
                        if code == "json_validate_failed":
                            reported_usage = details.get("usage")
                            usage = reported_usage if isinstance(reported_usage, dict) else None
                            rejected = False
                            raise IncompleteOutput("Groq rejected the generated JSON (json_validate_failed)." + reference)
                        message = str(error.get("message", "")).lower()
                        if "response_format" in payload and (
                            error.get("param") == "response_format"
                            or ("not support" in message and any(word in message for word in ("json", "response_format", "structured")))
                        ):
                            self.json_supported = False
                            raise JsonModeUnsupported("The selected model rejected the requested JSON format." + reference)
                reference = request_reference(headers.get("x-request-id") or details.get("request_id"))
                raise GroqError(f"Groq could not complete analysis (HTTP {response.status_code}). Check the model and key." + reference)
            body = response.json()
            usage = body.get("usage")
            choice = body["choices"][0]
            message = choice["message"]["content"]
            if not isinstance(message,str):
                message = ""
            rate_headers = {key: value for key, value in headers.items() if key.startswith("x-ratelimit-") or key == "retry-after"}
            x_groq = body.get("x_groq")
            request_id = headers.get("x-request-id") or (x_groq.get("id") if isinstance(x_groq, dict) else None)
            return Completion(message, rate_headers, choice.get("finish_reason"), request_id)
        except (httpx.RequestError, KeyError, IndexError, ValueError, TypeError):
            raise GroqError("Groq is unavailable or returned an invalid response.") from None
        finally:
            # A cancelled HTTP request may already have reached Groq, so keep its estimate.
            await asyncio.shield(self.limiter.finish(reservation, usage, headers, rejected, retry))


async def classify(provider, system, prompt, low, high):
    json_mode = True
    failures = []
    for attempt in range(2):
        instruction = system if attempt == 0 else system + RETRY_INSTRUCTION
        reference = ""
        try:
            completion = await provider.complete(instruction, prompt, json_mode=json_mode)
            reference = request_reference(completion.request_id)
            if completion.finish_reason == "length":
                raise IncompleteOutput("Groq hit the output token cap before finishing its reply." + reference)
            text = completion.text.strip()
            if text.startswith("```") and text.endswith("```"):
                text = text.split("\n",1)[-1][:-3].strip()
            marks = Marks.model_validate_json(text)
            return [
                Segment(start=max(low, mark.start), end=min(high, mark.end), category=mark.category, confidence=mark.confidence, reason=mark.reason, source="llm")
                for mark in marks.segments if min(high,mark.end) > max(low,mark.start)
            ]
        except JsonModeUnsupported as exc:
            json_mode = False
            failures.append(str(exc))
        except IncompleteOutput as exc:
            failures.append(str(exc))
        except ValidationError:
            failures.append("The reply did not match SkipCast’s segment format." + reference)
    raise ChunkOutputError(" ".join(dict.fromkeys(failures)))
