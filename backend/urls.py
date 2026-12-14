import re
from urllib.parse import parse_qs, urlsplit

VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}\Z")
YOUTUBE = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}


def video_id(value: str) -> str:
    value = value.strip()
    if VIDEO_ID.fullmatch(value):
        return value
    try:
        url = urlsplit(value if "://" in value else "https://" + value)
        path = url.path.strip("/").split("/")
        candidate = ""
        if url.scheme in {"https", "http"} and not url.username and not url.password:
            if url.hostname == "youtu.be" and len(path) == 1:
                candidate = path[0]
            elif url.hostname in YOUTUBE:
                if path == ["watch"]:
                    candidate = parse_qs(url.query).get("v", [""])[0]
                elif len(path) == 2 and path[0] in {"shorts", "live", "embed"}:
                    candidate = path[1]
        if VIDEO_ID.fullmatch(candidate):
            return candidate
    except ValueError:
        pass
    raise ValueError("Paste a YouTube watch link, short link, or 11-character video ID.")
