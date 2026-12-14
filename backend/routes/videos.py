from fastapi import HTTPException

from . import router
from .. import db
from ..metadata import metadata
from ..detection.pipeline import get_job, start
from ..models import Analysis, ManualTranscript, TranscriptLine, VideoId, VideoMeta
from ..transcripts import TranscriptError, parse_manual, transcript
from ..urls import video_id


@router.get("/video", response_model=VideoMeta)
async def resolve(url: str):
    try:
        vid = video_id(url)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return await metadata(vid)


@router.get("/video/{vid}/transcript", response_model=list[TranscriptLine])
async def captions(vid: VideoId, language: str = "en"):
    try:
        return await transcript(vid, language)
    except TranscriptError as exc:
        raise HTTPException(404, str(exc)) from exc


@router.put("/video/{vid}/transcript", response_model=Analysis)
async def manual_transcript(vid: VideoId, request: ManualTranscript):
    lines = parse_manual(request.text)
    if not lines:
        raise HTTPException(422, "Paste at least one transcript line.")
    db.put("transcript", vid + ":manual", [line.model_dump() for line in lines])
    job = get_job(vid)
    job.state.transcript = lines
    start(job, refresh=True)
    return job.render()

