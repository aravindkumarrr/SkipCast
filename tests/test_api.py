import asyncio
from threading import Event
from time import monotonic, sleep

from fastapi.testclient import TestClient

from backend import db
from backend.detection import pipeline
from backend.main import app
from backend.models import Segment, TranscriptLine

VID = "M7lc1UVf-VE"


def wait_for(client, stage):
    deadline = monotonic() + 3
    while monotonic() < deadline:
        body = client.get(f"/api/video/{VID}/analysis").json()
        if body["stage"] == stage:
            return body
        sleep(.02)
    raise AssertionError(body)


def test_analysis_shows_sponsorblock_before_captions(monkeypatch):
    ready = Event()

    async def sponsors(vid):
        return [Segment(id="fixture-marker", start=12, end=26, category="sponsor", confidence=.95, source="sponsorblock", reason="community")]

    async def captions(vid, language, refresh):
        while not ready.is_set():
            await asyncio.sleep(.01)
        return [TranscriptLine(start=12,duration=7,text="This episode is brought to you by Acme."),TranscriptLine(start=19,duration=7,text="Use promo code BIRDS for 20% off.")]

    monkeypatch.setattr(pipeline,"lookup",sponsors)
    monkeypatch.setattr(pipeline,"transcript",captions)
    with TestClient(app) as client:
        path = f"/api/video/{VID}"
        assert client.post(path+"/analysis").status_code == 200
        early = wait_for(client,"transcript")
        assert not early["transcript"]
        assert early["segments"][0]["id"] == "fixture-marker"
        ready.set()
        final = wait_for(client,"done")
        assert final["segments"][0]["confidence"] == 1
        assert final["transcript"]
        hidden = client.put(path+"/overrides",json=[{"target":"fixture-marker","segment":None}]).json()
        assert not hidden["segments"]
    with TestClient(app) as client:
        again = client.post(f"/api/video/{VID}/analysis").json()
        assert again["stage"] == "done"
        assert again["overrides"][0]["target"] == "fixture-marker"


def test_local_keys_queue_and_history():
    video = {"id":VID,"title":"Episode","thumbnail":"https://i.ytimg.com/vi/M7lc1UVf-VE/hqdefault.jpg"}
    with TestClient(app) as client:
        assert client.get("/api/health").json()["ok"]
        assert client.get("/api/settings",headers={"Origin":"https://elsewhere.example"}).status_code == 403
        assert client.put("/api/keys/groq",json={"key":"secret-for-groq-6789"}).json() == {"groq":"6789"}
        assert db.get("keys","groq") == "secret-for-groq-6789"
        assert "secret-for-groq" not in client.get("/api/keys").text
        secret = "long-secret-" * 250
        assert secret not in client.put("/api/keys/groq",json={"key":secret}).text
        assert client.delete("/api/keys/groq").json() == {}
        assert client.put("/api/queue",json=[{"id":"first","video":video}]).json()[0]["video"]["id"] == VID
        assert client.get("/api/queue").json()[0]["id"] == "first"
        assert client.put("/api/history",json={"video":video,"position":26}).json()["position"] == 26
        assert client.get("/api/history").json()[0]["watched_at"] > 0
        assert client.post("/api/history/delete",json=[VID]).json() == []
