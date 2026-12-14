import json
from pathlib import Path

import pytest

from backend.detection.heuristics import scan
from backend.detection.merge import apply_overrides, merge
from backend.models import Override, Segment, TranscriptLine
from backend.transcripts import parse_manual
from backend.urls import video_id

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures"
VID = "dQw4w9WgXcQ"


@pytest.mark.parametrize("url", [
    VID, f" https://youtube.com/watch?v={VID}&t=10 ", f"youtu.be/{VID}?si=test",
    f"https://www.youtube.com/shorts/{VID}", f"https://m.youtube.com/live/{VID}",
])
def test_urls(url):
    assert video_id(url) == VID


@pytest.mark.parametrize("url", [f"https://fake.example/watch?v={VID}", f"https://youtube.com.fake.example/shorts/{VID}", "https://youtu.be/abc", "file:///etc/passwd"])
def test_invalid_urls(url):
    with pytest.raises(ValueError):
        video_id(url)


def test_heuristic_fixture():
    lines = [TranscriptLine.model_validate(row) for row in json.loads((FIXTURE / "transcript.json").read_text())]
    known = Segment.model_validate_json(json.dumps(json.loads((FIXTURE / "segments.json").read_text())[0]))
    segments = merge(scan(lines), confidence=.63)
    assert any(segment.category == known.category and segment.start <= known.start and segment.end >= known.end for segment in segments)
    assert any(segment.category == "segue" and segment.start == 8 for segment in segments)
    assert any(segment.category == "self_promo_cta" and segment.start == 42 for segment in segments)
    assert not any(segment.start <= 34 < segment.end for segment in segments)


def mark(start, end, source="heuristic", confidence=.7, id=""):
    return Segment(start=start, end=end, category="sponsor", source=source, confidence=confidence, reason=source, id=id)


def test_assent_padding_minimum_and_overrides():
    segments = merge([mark(0, 2, "sponsorblock", .8, "community"), mark(1, 6), mark(18, 19), mark(22, 23, "sponsorblock", .8, "short")], padding=.5)
    assert [(row.start, row.end) for row in segments] == [(0,6.5),(21.5,23.5)]
    assert segments[0].confidence == pytest.approx(.86)
    assert segments[0].id == "community"
    replacement = mark(1, 4, "manual", 1, "replacement")
    assert apply_overrides(segments, [Override(target="community", segment=replacement), Override(target="short")]) == [replacement]


def test_manual_transcript():
    lines = parse_manual("[00:05] A\n00:12\nB\nC\n[01:02:00.500] D")
    assert [item.start for item in lines] == [5,12,17,3720.5]
    assert lines[0].duration == 7
    assert lines[1].text == "B"
