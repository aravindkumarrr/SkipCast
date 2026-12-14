from hashlib import sha256

from ..models import Segment

SOURCE_ORDER = {"heuristic": 0, "llm": 1, "sponsorblock": 2, "manual": 3}


def stable_id(category, start):
    return sha256(f"{category}:{round(start, 1)}".encode()).hexdigest()[:18]


def merge(segments, *, confidence=0.0, padding=0, duration=None, minimum=3):
    groups = []
    for segment in sorted(segments, key=lambda s: (s.category, s.start, s.end)):
        group = groups[-1] if groups else None
        gap = 1.5 if group and segment.source == "heuristic" and all(item.source == "heuristic" for item in group) else 0
        if group and segment.category == group[0].category and segment.start <= max(item.end for item in group) + gap:
            group.append(segment)
        else:
            groups.append([segment])

    output = []
    for group in groups:
        sources = {item.source for item in group}
        preferred = max(group, key=lambda item: (SOURCE_ORDER[item.source], item.confidence))
        raw_start = min(item.start for item in group)
        score = min(1, max(item.confidence for item in group) + .06 * (len(sources) - 1))
        start = max(0, raw_start - padding)
        raw_end = max(item.end for item in group)
        end = raw_end + padding
        if duration:
            end = min(end, duration)
        if score < confidence or end <= start or (raw_end - raw_start < minimum and "sponsorblock" not in sources):
            continue
        reason = " · ".join(dict.fromkeys(item.reason for item in group))
        output.append(Segment(start=start, end=end, category=preferred.category, confidence=score, source=preferred.source, reason=reason, id=preferred.id or stable_id(preferred.category, raw_start)))
    return sorted(output, key=lambda segment: (segment.start, segment.end, segment.category))


def apply_overrides(segments, overrides):
    targets = {override.target for override in overrides if override.target}
    manual = [override.segment for override in overrides if override.segment]
    return sorted([segment for segment in segments if segment.id not in targets] + manual, key=lambda segment: segment.start)
