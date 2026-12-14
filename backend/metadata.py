import re

import httpx

from . import db
from .models import VideoMeta

DATA_API = "https://www.googleapis.com/youtube/v3/videos"
OEMBED = "https://www.youtube.com/oembed"
DURATION = re.compile(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?")


class MetadataError(Exception):
    pass


async def youtube_data(client, vid, key):
    try:
        response = await client.get(DATA_API, params={"part": "snippet,contentDetails", "id": vid, "key": key})
        if response.status_code in {400, 401, 403}:
            raise MetadataError("YouTube rejected the API key or its quota was exceeded.")
        if not response.is_success:
            raise MetadataError("YouTube Data API is unavailable.")
        return response.json()["items"]
    except (httpx.RequestError, ValueError, KeyError):
        raise MetadataError("Could not reach the YouTube Data API.") from None


async def metadata(vid):
    cached = db.get("video", vid)
    if cached:
        return VideoMeta.model_validate(cached)
    thumb = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    model = VideoMeta(id=vid, title=f"YouTube video {vid}", thumbnail=thumb)
    async with httpx.AsyncClient(timeout=7) as client:
        key = db.get("keys", "youtube")
        if key:
            try:
                items = await youtube_data(client, vid, key)
                if items:
                    snippet = items[0]["snippet"]
                    match = DURATION.fullmatch(items[0]["contentDetails"]["duration"])
                    seconds = sum(int(v or 0) * unit for v, unit in zip(match.groups(), (3600, 60, 1))) if match else None
                    thumbnails = snippet.get("thumbnails", {})
                    thumbnail = next((thumbnails[size]["url"] for size in ("maxres", "standard", "high", "medium", "default") if size in thumbnails), thumb)
                    return db.put("video", vid, VideoMeta(id=vid, title=snippet["title"], channel=snippet.get("channelTitle", ""), description=snippet.get("description", ""), thumbnail=thumbnail, duration=seconds))
            except (MetadataError, KeyError, TypeError) as exc:
                model.notice = str(exc) if isinstance(exc, MetadataError) else "YouTube returned incomplete metadata."
        try:
            response = await client.get(OEMBED, params={"url": f"https://www.youtube.com/watch?v={vid}", "format": "json"})
            response.raise_for_status()
            body = response.json()
            model.title = body["title"]
            model.channel = body.get("author_name", "")
            model.thumbnail = body.get("thumbnail_url", thumb)
            if not key:
                db.put("video", vid, model)
        except (httpx.HTTPError, ValueError, KeyError):
            model.notice = model.notice or "YouTube metadata is unavailable. You can still try playback."
    return model

