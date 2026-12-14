import asyncio
from datetime import datetime, timezone

import httpx

from .chunker import AdaptiveSize, cache_key, candidate_groups, priority, render, take
from .groq import ChunkOutputError, GroqError, GroqProvider, RateLimited, classify
from .prompts import SYSTEM
from .ratelimiter import BudgetError, BudgetExhausted, PriorityChanged, for_model
from .. import db
from ..models import LLMLimitsProfile, Segment


async def analyze(job, settings, key):
    profile = settings.profiles.get(settings.model, LLMLimitsProfile())
    limiter = for_model(settings.model, profile)
    size = AdaptiveSize(profile, limiter)
    pending = candidate_groups(job.state.transcript, job.raw, settings.full_transcript)
    if not pending:
        return "Groq: no candidate transcript windows."
    completed = 0
    throttled = 0
    skipped_chunks = 0
    last_output_error = ""
    known = set()
    async with httpx.AsyncClient(timeout=45) as client:
        provider = GroqProvider(client, key, settings.model, limiter)

        async def one(chunk, index, total, priority_event):
            text = render(chunk)
            hashed = cache_key(text, settings.model)
            saved = db.get("chunk", hashed)
            if saved is not None:
                return hashed, [Segment.model_validate(row) for row in saved], False
            label = f"Analyzing chunk {index}/{total}"
            provider_for_chunk = GroqProvider(client, key, settings.model, limiter, lambda wait: job.status("llm", f"{label} ({wait})."), priority_event=priority_event)
            provider_for_chunk.json_supported = provider.json_supported
            job.status("llm", label + "…")
            try:
                result = await classify(provider_for_chunk, SYSTEM, text, chunk[0].start, chunk[-1].end)
            finally:
                provider.json_supported = provider.json_supported and provider_for_chunk.json_supported
            db.put("chunk", hashed, [segment.model_dump() for segment in result])
            return hashed, result, True

        running = {}
        try:
            while pending or running:
                await job.resume.wait()
                if db.get("skip_llm", job.vid, False):
                    return "Groq skipped for this video."
                ceiling = 1 if limiter.serial else profile.concurrency
                while pending and len(running) < ceiling and throttled < 3:
                    pending.sort(key=lambda group: priority(group, job.playhead))
                    chosen, rest = take(pending.pop(0), size.target, job.playhead)
                    pending.extend(rest)
                    index = completed + len(running) + 1
                    total = index + len(pending)
                    task = asyncio.create_task(one(chosen, index, total, job.priority_event))
                    running[task] = chosen
                if not running:
                    return "Groq analysis paused after three rate limits. Resume to continue."
                ready, _ = await asyncio.wait(running, return_when=asyncio.FIRST_COMPLETED)
                exhausted_until = None
                for task in ready:
                    group = running.pop(task)
                    try:
                        hashed, result, called = task.result()
                    except BudgetExhausted as exc:
                        pending.append(group)
                        exhausted_until = max(exhausted_until or 0, exc.reset_at)
                    except PriorityChanged:
                        pending.append(group)
                    except RateLimited:
                        throttled += 1
                        size.throttle()
                        pending.append(group)
                    except ChunkOutputError as exc:
                        completed += 1
                        skipped_chunks += 1
                        throttled = 0
                        last_output_error = str(exc)
                        job.status("llm", f"Groq skipped a chunk after retrying. {last_output_error}")
                    else:
                        if hashed not in known:
                            known.add(hashed)
                            seen = {(s.start,s.end,s.category,s.reason) for s in job.raw if s.source == "llm"}
                            job.raw.extend(s for s in result if (s.start,s.end,s.category,s.reason) not in seen)
                        completed += 1
                        if called:
                            throttled = 0
                            size.success()
                        job.save()
                if exhausted_until:
                    pending.extend(running.values())
                    for task in running:
                        task.cancel()
                    await asyncio.gather(*running, return_exceptions=True)
                    running.clear()
                    job.state.reset_at = exhausted_until
                    when = datetime.fromtimestamp(exhausted_until,timezone.utc).strftime("%d %b at %H:%M UTC")
                    job.status("budget", f"LLM budget used up, using heuristics only until {when}.")
                    job.save()
                    await asyncio.sleep(max(0, exhausted_until - limiter.clock()))
                    job.state.reset_at = None
            if skipped_chunks:
                return f"Groq analysis finished with {skipped_chunks} skipped chunk(s) after retrying. {last_output_error}"
            return "Groq analysis complete."
        except (BudgetError, GroqError, ValueError) as exc:
            return str(exc)
        finally:
            for task in running:
                task.cancel()
            await asyncio.gather(*running, return_exceptions=True)
