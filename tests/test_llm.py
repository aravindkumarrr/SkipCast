import asyncio

import httpx
import pytest

from backend.llm.chunker import AdaptiveSize, candidate_groups, cache_key, priority, render, take
from backend.llm.groq import GroqError, GroqProvider, RateLimited, classify
from backend.llm.ratelimiter import BudgetError, BudgetExhausted, RateLimiter, reset_seconds
from backend.models import LLMLimitsProfile, Segment, TranscriptLine


class Clock:
    def __init__(self):
        self.now = 1000
        self.waits = []

    def time(self):
        return self.now

    async def sleep(self, seconds):
        self.waits.append(seconds)
        self.now += seconds


def simulate(scenario):
    return asyncio.run(scenario())


def limiter(clock, **fields):
    return RateLimiter("test-model", LLMLimitsProfile(margin=0, **fields), clock.time, clock.sleep)


def test_sliding_window_and_daily_persistence():
    async def scenario():
        clock = Clock()
        gate = limiter(clock, rpm=2, tpm=110, rpd=3, tpd=200)
        for _ in range(2):
            reservation = await gate.reserve(20, 35)
            await gate.finish(reservation, {"prompt_tokens":20,"completion_tokens":5,"total_tokens":25})
        assert gate.usage()["tokens_min"] == 50
        reservation = await gate.reserve(30, 25)
        await gate.finish(reservation)
        assert clock.waits == [60]
        assert gate.usage()["tokens_day"] == 105
        reloaded = limiter(clock, rpm=2, tpm=110, rpd=3)
        with pytest.raises(BudgetExhausted) as error:
            await reloaded.reserve(1, 1)
        assert error.value.reset_at == 86400
        clock.now = 86400
        assert reloaded.usage()["requests_day"] == 0
        await reloaded.finish(await reloaded.reserve(1, 1))
    simulate(scenario)


def test_separate_limits_and_custom_reset():
    async def scenario():
        clock = Clock()
        gate = limiter(clock, input_tpm=60, output_tpm=50, tpd=75, reset_utc="00:20")
        await gate.finish(await gate.reserve(40,30))
        with pytest.raises(BudgetExhausted) as error:
            await gate.reserve(4,4)
        assert error.value.reset_at == 1200
        clock.now = 1200
        with pytest.raises(BudgetError,match="OUTPUT_TPM"):
            await gate.reserve(1,51)
    simulate(scenario)


def test_margin_and_impossible_call():
    async def scenario():
        clock = Clock()
        gate = RateLimiter("test-model", LLMLimitsProfile(tpm=100, margin=20), clock.time, clock.sleep)
        with pytest.raises(BudgetError,match="TPM"):
            await gate.reserve(60,21)
        reservation = await gate.reserve(60,20)
        await gate.finish(reservation)
        assert gate.usage()["tokens_min"] == 80
    simulate(scenario)


def test_cancellation_while_waiting_for_slot():
    async def scenario():
        clock = Clock()
        gate = limiter(clock)
        active = await gate.reserve(10,10)
        waiting = asyncio.create_task(gate.reserve(10,10))
        await asyncio.sleep(0)
        assert not waiting.done()
        waiting.cancel()
        with pytest.raises(asyncio.CancelledError):
            await waiting
        await gate.finish(active)
        assert gate.in_flight == 0
        assert gate.usage()["requests_min"] == 1
    simulate(scenario)


def test_groq_headers_with_a_fake_server_and_retry_after():
    async def scenario():
        clock = Clock()
        gate = limiter(clock, concurrency=3)
        times = []

        def fake(request):
            times.append(clock.now)
            assert request.url.host == "api.groq.com"
            assert request.headers["Authorization"] == "Bearer fake-key"
            if len(times) == 1:
                return httpx.Response(429, headers={"Retry-After":"9","X-RateLimit-Remaining-Tokens":"0","X-RateLimit-Reset-Tokens":"3s"})
            body = {"choices":[{"message":{"content":'{"segments":[]}'}}],"usage":{"prompt_tokens":3,"completion_tokens":6,"total_tokens":9}}
            return httpx.Response(200, json=body, headers={"X-RateLimit-Remaining-Requests":"0","X-RateLimit-Reset-Requests":"2m15.25s"})
        async with httpx.AsyncClient(transport=httpx.MockTransport(fake)) as client:
            provider = GroqProvider(client,"fake-key","test-model",gate,jitter=lambda a,b:.25)
            with pytest.raises(RateLimited):
                await provider.complete("demo","test",output=32)
            assert gate.serial
            await provider.complete("demo","test",output=32)
            assert times == [1000,1009.25]
            assert gate.usage()["tokens_min"] == 9
            with pytest.raises(BudgetExhausted) as error:
                await provider.complete("demo","test",output=32)
            assert error.value.reset_at == 1144.5
    simulate(scenario)


def test_server_token_window_overrides_local_ledger():
    async def scenario():
        clock = Clock()
        gate = limiter(clock, tpm=2000)
        reservation = await gate.reserve(20,10)
        await gate.finish(reservation, {"prompt_tokens":3,"total_tokens":5}, {"x-ratelimit-remaining-tokens":"5","x-ratelimit-reset-tokens":"1m2.5s"})
        await gate.finish(await gate.reserve(10,10))
        assert clock.waits == [62.5]
    simulate(scenario)


def test_rate_reset_formats():
    assert reset_seconds("1h2m3.2s850ms",0) == pytest.approx(3724.05)
    assert reset_seconds("Thu, 01 Jan 1970 00:00:15 GMT",5) == 10
    assert reset_seconds("unknown",0) is None


def test_malformed_json_is_retried_and_clipped():
    async def scenario():
        import json
        calls = []
        good = '{"segments":[{"start":1,"end":15,"category":"sponsor","confidence":0.9,"reason":"Promo code"}]}'
        def fake(request):
            body = json.loads(request.content)
            calls.append(body)
            content = '{"segments":[{"start":5,"end":1}]}' if len(calls) == 1 else good
            return httpx.Response(200,json={"choices":[{"message":{"content":content}}]})
        clock = Clock()
        async with httpx.AsyncClient(transport=httpx.MockTransport(fake)) as client:
            provider = GroqProvider(client,"fake-key","test-model",limiter(clock))
            rows = await classify(provider,"system","transcript",3,10)
        assert len(calls) == 2 and calls[0]["response_format"] == {"type":"json_object"}
        assert calls[1]["response_format"] == {"type":"json_object"}
        assert calls[0]["messages"][0]["content"] != calls[1]["messages"][0]["content"]
        assert [(row.start,row.end,row.source) for row in rows] == [(3,10,"llm")]
    simulate(scenario)


def test_malformed_json_twice_is_reported():
    async def scenario():
        clock = Clock()
        fake = httpx.MockTransport(lambda request:httpx.Response(200,json={"choices":[{"message":{"content":"no JSON"}}]}))
        async with httpx.AsyncClient(transport=fake) as client:
            with pytest.raises(GroqError,match="segment format"):
                await classify(GroqProvider(client,"fake","test-model",limiter(clock)),"system","text",0,20)
    simulate(scenario)


def test_groq_json_validation_error_retries_with_json_mode_and_redacts_output():
    async def scenario():
        import json

        calls = []
        def fake(request):
            calls.append(json.loads(request.content))
            return httpx.Response(400, json={
                "request_id": "req_test_123",
                "error": {
                    "code": "json_validate_failed",
                    "message": "Failed to validate JSON.",
                    "failed_generation": "private-caption-text",
                },
            })
        gate = limiter(Clock())
        async with httpx.AsyncClient(transport=httpx.MockTransport(fake)) as client:
            provider = GroqProvider(client, "fake-key", "openai/gpt-oss-20b", gate)
            with pytest.raises(GroqError, match="json_validate_failed") as error:
                await classify(provider, "system", "captions", 0, 20)
        assert len(calls) == 2
        assert [call["response_format"] for call in calls] == [{"type": "json_object"}] * 2
        assert all(call["reasoning_effort"] == "low" for call in calls)
        assert "req_test_123" in str(error.value)
        assert "private-caption-text" not in str(error.value)
        assert gate.usage()["tokens_min"] > 0
    simulate(scenario)


def test_output_token_cap_has_its_own_diagnostic():
    async def scenario():
        fake = httpx.MockTransport(lambda request: httpx.Response(200, json={
            "choices": [{"message": {"content": '{"segments":['}, "finish_reason": "length"}],
        }))
        async with httpx.AsyncClient(transport=fake) as client:
            with pytest.raises(GroqError, match="output token cap"):
                await classify(GroqProvider(client, "fake", "test-model", limiter(Clock())), "system", "captions", 0, 20)
    simulate(scenario)


def test_candidate_windows_cache_and_aimd():
    lines = [TranscriptLine(start=i,duration=2,text="Um, Ordinary speech.") for i in range(0,400,10)]
    mark = Segment(start=190,end=200,category="sponsor",source="sponsorblock",reason="community",confidence=.95)
    groups = candidate_groups(lines,[mark],False)
    assert len(groups) == 1
    assert groups[0][0].start == 120 and groups[0][-1].end == 272
    chosen, rest = take(groups[0],305,200)
    text=render(chosen)
    assert "[03:" in text and "Um," not in text
    assert priority(chosen,200) < priority(rest[0],200)
    assert cache_key(text,"a") != cache_key(text,"b")
    clock=Clock()
    guard=limiter(clock,tpm=6000)
    size=AdaptiveSize(guard.profile,guard)
    assert size.target == 1800
    size.throttle()
    assert size.target == 900
    for _ in range(5):
        size.success()
    assert size.target == 990
