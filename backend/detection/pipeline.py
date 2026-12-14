import asyncio
from contextlib import suppress
from dataclasses import dataclass, field
import time

from .. import db
from ..llm.analysis import analyze as analyze_llm
from ..models import Analysis, Override, Segment, Settings, TranscriptLine
from ..sponsorblock import lookup
from ..transcripts import TranscriptError, transcript
from .heuristics import scan
from .merge import apply_overrides, merge

LEASE = 95


@dataclass
class Job:
    vid: str
    state: Analysis = field(default_factory=Analysis)
    raw: list[Segment] = field(default_factory=list)
    last_seen: float = field(default_factory=time.monotonic)
    playhead: float = 0
    task: asyncio.Task | None = None
    paused: bool = False
    restart_on_resume: bool = False
    priority_event: asyncio.Event = field(default_factory=asyncio.Event)
    resume: asyncio.Event = field(default_factory=asyncio.Event)
    llm_task: asyncio.Task | None = None

    def renew(self):
        self.last_seen = time.monotonic()

    def update_playhead(self, position):
        if position - self.playhead > 7 or self.playhead - position > 1:
            self.priority_event.set()
            self.priority_event = asyncio.Event()
        self.playhead = position

    def render(self):
        settings = Settings.model_validate(db.get("settings", "current", {}))
        meta = db.get("video", self.vid, {})
        segments = merge(self.raw, confidence=settings.confidence, padding=settings.padding, duration=meta.get("duration"))
        overrides = [Override.model_validate(row) for row in db.get("overrides", self.vid, [])]
        segments = apply_overrides(segments, overrides)
        return self.state.model_copy(update={"segments": segments, "overrides": overrides, "skip_llm": db.get("skip_llm", self.vid, False)})

    def save(self):
        db.put("analysis", self.vid, {"raw": [s.model_dump() for s in self.raw], "state": self.state.model_dump(exclude={"segments", "overrides", "transcript"})})

    def status(self, stage, message):
        self.state.stage, self.state.message = stage, message


jobs: dict[str, Job] = {}


def settings():
    return Settings.model_validate(db.get("settings", "current", {}))


def get_job(vid):
    if vid in jobs:
        return jobs[vid]
    cached = db.get("analysis", vid)
    lines = db.get("transcript", vid + ":manual", db.get("transcript", f"{vid}:{settings().language}", []))
    job = Job(vid)
    if cached:
        job.raw = [Segment.model_validate(row) for row in cached["raw"]]
        job.state = Analysis.model_validate(cached["state"])
    job.state.transcript = [TranscriptLine.model_validate(line) for line in lines]
    jobs[vid] = job
    return job


async def sponsor_rows(vid, refresh):
    cached = db.get("sponsorblock", vid)
    if cached is not None and not refresh:
        return [Segment.model_validate(row) for row in cached], ""
    try:
        rows = await lookup(vid)
        db.put("sponsorblock", vid, [row.model_dump() for row in rows])
        return rows, ""
    except Exception:
        return [Segment.model_validate(row) for row in cached or []], "SponsorBlock is temporarily unavailable. "


async def process(job, refresh):
    current = settings()
    job.status("sponsorblock", "Checking SponsorBlock and fetching captions…")
    captions = asyncio.create_task(transcript(job.vid, current.language, refresh))
    try:
        sponsors, notice = await sponsor_rows(job.vid, refresh)
        job.raw = sponsors
        job.status("transcript", notice + "Fetching transcript…")
        try:
            job.state.transcript = await captions
            job.state.transcript_error = ""
        except TranscriptError as exc:
            job.state.transcript_error = str(exc)
            job.state.transcript = []
        job.status("heuristics", "Scanning transcript for sponsor reads and channel promotions…")
        await asyncio.sleep(0)
        job.raw.extend(await asyncio.to_thread(scan, job.state.transcript))
        job.status("done", notice + ("Analysis complete · SponsorBlock and transcript scan." if job.state.transcript else "Analysis complete · SponsorBlock only."))
        key = db.get("keys", "groq")
        if not key or not job.state.transcript or db.get("skip_llm", job.vid, False):
            job.state.message += " " + ("Groq key not configured." if not key else "Groq skipped for this video." if db.get("skip_llm", job.vid, False) else "Groq needs a transcript.")
            job.save()
            return
        job.state.reset_at = None
        job.status("llm", "Preparing Groq analysis…")
        job.save()
        while True:
            if job.paused:
                if job.state.stage != "paused":
                    job.status("paused", "Analysis paused. The timeline keeps the segments found so far.")
                await job.resume.wait()
            if db.get("skip_llm", job.vid, False):
                job.status("done", "Groq skipped for this video.")
                break
            job.llm_task = asyncio.create_task(analyze_llm(job, current, key))
            try:
                message = await job.llm_task
                if "after three rate limits" in message:
                    job.paused = True
                    job.resume.clear()
                    job.status("paused", message)
                    job.save()
                    continue
                job.status("done", notice + message)
                break
            except asyncio.CancelledError:
                if asyncio.current_task().cancelling():
                    raise
                continue
        job.state.reset_at = None
        job.save()
    except asyncio.CancelledError:
        if not job.paused:
            job.status("idle", "Analysis stopped.")
        raise
    except Exception:
        job.status("idle", "Analysis interrupted. Select Re-analyze to try again.")
    finally:
        if not captions.done():
            captions.cancel()
        with suppress(asyncio.CancelledError, TranscriptError):
            await captions


async def leased(job, refresh):
    worker = asyncio.create_task(process(job, refresh))
    try:
        while not worker.done():
            if time.monotonic() - job.last_seen > LEASE:
                return
            await asyncio.wait({worker}, timeout=1)
        await worker
    finally:
        if not worker.done():
            worker.cancel()
            with suppress(asyncio.CancelledError):
                await worker


def start(job, refresh=False, restart=False):
    job.renew()
    active = job.task and not job.task.done()
    if not (refresh or restart) and (active or job.state.stage == "done"):
        return
    previous = job.task
    job.status("sponsorblock", "Checking SponsorBlock…")
    job.paused = False
    job.restart_on_resume = False
    job.resume.set()

    async def replace():
        if previous and not previous.done():
            previous.cancel()
            with suppress(asyncio.CancelledError):
                await previous
        await leased(job, refresh)

    job.task = asyncio.create_task(replace())


async def shutdown():
    active = [job.task for job in jobs.values() if job.task and not job.task.done()]
    for task in active:
        task.cancel()
    await asyncio.gather(*active, return_exceptions=True)
    jobs.clear()
