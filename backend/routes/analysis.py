from fastapi import Body

from . import router
from .. import db
from ..detection.pipeline import get_job, start
from ..models import Analysis, AnalysisControl, Override, VideoId


@router.get("/video/{vid}/analysis", response_model=Analysis)
async def analysis(vid: VideoId):
    job = get_job(vid)
    job.renew()
    return job.render()


@router.post("/video/{vid}/analysis", response_model=Analysis)
async def analyze(vid: VideoId, refresh: bool = False):
    job = get_job(vid)
    start(job, refresh)
    return job.render()


@router.put("/video/{vid}/control", response_model=Analysis)
async def control(vid: VideoId, control: AnalysisControl):
    job = get_job(vid)
    job.renew()
    job.update_playhead(control.playhead)
    if control.paused is not None:
        job.paused = control.paused
    if control.paused is True:
        job.resume.clear()
        if job.llm_task and not job.llm_task.done():
            job.llm_task.cancel()
        elif job.state.stage in {"sponsorblock", "transcript", "heuristics"}:
            job.restart_on_resume = True
            job.status("paused", "Analysis paused.")
            if job.task and not job.task.done():
                job.task.cancel()
    elif control.paused is False:
        job.resume.set()
        if job.restart_on_resume or job.state.stage == "paused" and (not job.task or job.task.done()):
            start(job, restart=True)
    return job.render()


@router.put("/video/{vid}/overrides", response_model=Analysis)
async def overrides(vid: VideoId, overrides: list[Override]):
    db.put("overrides", vid, [row.model_dump() for row in overrides])
    return get_job(vid).render()


@router.put("/video/{vid}/skip-llm", response_model=Analysis)
async def skip_llm(vid: VideoId, skip: bool = Body()):
    db.put("skip_llm", vid, skip)
    job = get_job(vid)
    if skip and job.llm_task and not job.llm_task.done():
        job.llm_task.cancel()
    elif not skip:
        start(job, refresh=True)
    return job.render()



@router.delete("/video/{vid}/control")
async def release(vid: VideoId):
    job = get_job(vid)
    if job.task and not job.task.done():
        job.task.cancel()
    return {"released": True}
