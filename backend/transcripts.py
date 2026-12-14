import asyncio
import re
import time

import requests
from youtube_transcript_api import YouTubeTranscriptApi

from . import db
from .models import TranscriptLine

_lock = asyncio.Lock()
_last_request = 0.0
TIMESTAMP = re.compile(r"^\s*\[?(?:(\d+):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\]?\s*[-–]?\s*(.*)$")
ERRORS = {
    "TranscriptsDisabled": "The creator disabled transcripts for this video.",
    "NoTranscriptFound": "No captions were found for this video.",
    "IpBlocked": "YouTube temporarily blocked transcript requests from this connection.",
    "RequestBlocked": "YouTube temporarily blocked transcript requests from this connection.",
    "VideoUnavailable": "YouTube reports that the video is unavailable.",
    "AgeRestricted": "YouTube requires sign-in for this transcript.",
}


class TranscriptError(Exception):
    pass


class TimedSession(requests.Session):
    def request(self, *args, **kwargs):
        kwargs.setdefault("timeout", 8)
        return super().request(*args, **kwargs)


def _fetch(vid, language):
    with TimedSession() as session:
        available = list(YouTubeTranscriptApi(http_client=session).list(vid))
        if not available:
            raise TranscriptError("No captions were found for this video.")
        chosen = min(available, key=lambda track: (track.language_code != language, track.language_code.split("-")[0] != language.split("-")[0], track.is_generated))
        return [TranscriptLine(text=line.text, start=line.start, duration=line.duration) for line in chosen.fetch()]


async def transcript(vid, language, refresh=False):
    global _last_request
    manual = db.get("transcript", vid + ":manual")
    key = vid + ":" + language
    cached = db.get("transcript", key)
    if manual is not None or (cached is not None and not refresh):
        return [TranscriptLine.model_validate(line) for line in (manual if manual is not None else cached)]
    async with _lock:
        cached = db.get("transcript", key)
        if cached is not None and not refresh:
            return [TranscriptLine.model_validate(line) for line in cached]
        for attempt in range(2):
            await asyncio.sleep(max(0, 1.2 - (time.monotonic() - _last_request)) + attempt * 2)
            task = asyncio.create_task(asyncio.to_thread(_fetch, vid, language))
            try:
                lines = await asyncio.shield(task)
                db.put("transcript", key, [line.model_dump() for line in lines])
                return lines
            except asyncio.CancelledError:
                # Keep the request serialized until the blocking HTTP client exits.
                try:
                    await task
                except Exception:
                    pass
                raise
            except TranscriptError:
                raise
            except Exception as exc:
                name = type(exc).__name__
                if attempt or name in {"TranscriptsDisabled", "NoTranscriptFound", "VideoUnavailable", "AgeRestricted", "IpBlocked", "RequestBlocked"}:
                    raise TranscriptError(ERRORS.get(name, "Could not fetch captions. Check your connection or paste a transcript.")) from None
            finally:
                _last_request = time.monotonic()
    raise TranscriptError("Captions are unavailable.")


def parse_manual(value):
    rows = []
    current = None
    for line in value.splitlines():
        line = line.strip()
        if not line:
            continue
        match = TIMESTAMP.fullmatch(line)
        if match:
            hours, minutes, seconds, fraction, text = match.groups()
            current = int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds) + float("0." + (fraction or "0"))
            rows.append((current, text.strip()))
        elif rows and not rows[-1][1]:
            rows[-1] = (rows[-1][0], line)
        else:
            current = 0 if current is None else current + 5
            rows.append((current, line))
    ordered = sorted((position, text) for position, text in rows if text)
    return [TranscriptLine(text=text, start=position, duration=max(.2, ordered[index + 1][0] - position) if index + 1 < len(ordered) else 5) for index, (position, text) in enumerate(ordered)]

