import asyncio

from backend.detection.pipeline import Job
from backend.llm import analysis
from backend.llm.groq import ChunkOutputError, RateLimited
from backend.models import LLMLimitsProfile, Segment, Settings, TranscriptLine


def make_job():
    job = Job("M7lc1UVf-VE")
    job.resume.set()
    job.state.transcript = [TranscriptLine(start=4,duration=9,text="This episode is sponsored by Acme.")]
    job.raw = [Segment(start=4,end=13,category="sponsor",confidence=.85,source="heuristic",reason="Sponsor cue")]
    return job


def test_identical_chunk_uses_saved_result(monkeypatch):
    calls = []
    async def classify(provider, system, prompt, low, high):
        calls.append(prompt)
        return [Segment(start=low,end=high,category="sponsor",confidence=.88,source="llm",reason="Paid read")]
    monkeypatch.setattr(analysis,"classify",classify)

    async def scenario():
        settings = Settings(full_transcript=True)
        initial = make_job()
        repeat = make_job()
        assert "complete" in await analysis.analyze(initial,settings,"fake-key")
        assert "complete" in await analysis.analyze(repeat,settings,"fake-key")
        assert len(calls) == 1
        assert repeat.raw[-1].source == "llm"
    asyncio.run(scenario())


def test_three_429s_pause_analysis(monkeypatch):
    calls = []
    async def classify(provider, system, prompt, low, high):
        calls.append(prompt)
        raise RateLimited("test")
    monkeypatch.setattr(analysis,"classify",classify)

    async def scenario():
        job = make_job()
        settings = Settings(model="fake-model",profiles={"fake-model":LLMLimitsProfile()})
        assert "paused after three rate limits" in await analysis.analyze(job,settings,"fake-key")
        assert len(calls) == 3
        assert job.raw[0].source == "heuristic"
    asyncio.run(scenario())


def test_bad_chunk_does_not_stop_later_chunks(monkeypatch):
    async def classify(provider, system, prompt, low, high):
        if low < 100:
            raise ChunkOutputError("Groq rejected the generated JSON (json_validate_failed).")
        return [Segment(start=low, end=high, category="sponsor", confidence=.9, source="llm", reason="Paid read")]

    monkeypatch.setattr(analysis, "classify", classify)

    async def scenario():
        job = make_job()
        job.state.transcript.append(TranscriptLine(start=240, duration=10, text="Use promo code BIRDS."))
        job.raw.append(Segment(start=240, end=250, category="sponsor", confidence=.85, source="heuristic", reason="Promo code"))
        message = await analysis.analyze(job, Settings(), "fake-key")
        assert "1 skipped chunk" in message
        assert "json_validate_failed" in message
        assert any(segment.start == 240 and segment.source == "llm" for segment in job.raw)

    asyncio.run(scenario())
