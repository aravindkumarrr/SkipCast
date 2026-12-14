from dataclasses import dataclass
from hashlib import sha256
import math
import re

from .prompts import PROMPT_VERSION, RETRY_INSTRUCTION, SYSTEM

FILLER = re.compile(r"\b(?:um+|uh+|erm+|hmm+)\b[, ]*", re.I)
PAUSE = 1.25
CONTEXT = 75
OVERHEAD = math.ceil(len(SYSTEM + RETRY_INSTRUCTION) / 4) + 48


@dataclass(frozen=True)
class Sentence:
    start: float
    end: float
    text: str


def timestamp(seconds):
    minutes, seconds = divmod(int(seconds), 60)
    return f"{minutes:02d}:{seconds:02d}"


def sentences(lines):
    buffer = None
    for line in lines:
        text = " ".join(FILLER.sub("", line.text).split())
        if not text:
            continue
        if buffer and line.start - buffer.end < PAUSE and not re.search(r"[.?!][\"'”’]?$", buffer.text) and len(buffer.text) + len(text) <= 360:
            buffer = Sentence(buffer.start, line.start + line.duration, buffer.text + " " + text)
        else:
            if buffer:
                yield buffer
            buffer = Sentence(line.start, line.start + line.duration, text)
    if buffer:
        yield buffer


def candidate_groups(lines, segments, full):
    timed = list(sentences(lines))
    if full:
        return [timed] if timed else []
    ranges = []
    for segment in sorted(segments, key=lambda s: s.start):
        start, end = max(0, segment.start - CONTEXT), segment.end + CONTEXT
        if ranges and start <= ranges[-1][1]:
            ranges[-1] = (ranges[-1][0], max(end, ranges[-1][1]))
        else:
            ranges.append((start, end))
    return [group for start, end in ranges if (group := [s for s in timed if s.start < end and s.end > start])]


def priority(group, playhead):
    start, end = group[0].start, group[-1].end
    return (end <= playhead, max(start - playhead, playhead - end, 0), start)


def render(group):
    return "\n".join(f"[{timestamp(s.start)}] {s.text}" for s in group) + f"\n[{timestamp(math.ceil(group[-1].end))}]"


def estimate(text):
    return math.ceil(len(text) / 4) + OVERHEAD


def take(group, cap, playhead):
    if estimate(render(group)) <= cap:
        return group, []
    index = min(range(len(group)), key=lambda pos: (group[pos].end <= playhead, abs(group[pos].start - playhead))) if group[0].start < playhead < group[-1].end else 0
    end = index + 1
    while end < len(group) and estimate(render(group[index:end+1])) <= cap:
        end += 1
    chosen = group[index:end]
    if estimate(render(chosen)) > cap:
        s = chosen[0]
        trim = max(0, (cap - OVERHEAD) * 4 - 27)
        if trim < 12:
            raise ValueError("The configured token window is too small for the analysis prompt.")
        chosen = [Sentence(s.start, s.end, s.text[:trim])]
    return chosen, [part for part in (group[:index], group[end:]) if part]


def cache_key(text, model):
    return sha256("\0".join((PROMPT_VERSION, model, text)).encode()).hexdigest()


class AdaptiveSize:
    def __init__(self, profile, limiter):
        ceilings = [profile.chunk_tokens]
        if profile.tpm is not None:
            ceilings.extend([int(profile.tpm * .5) - profile.max_tokens, limiter.limit("tpm") - profile.max_tokens])
        if profile.input_tpm is not None:
            ceilings.append(limiter.limit("input_tpm"))
        if profile.tpd is not None:
            ceilings.append(limiter.limit("tpd") - profile.max_tokens)
        self.cap = min(ceilings)
        self.target = self.cap
        self.successes = 0

    def throttle(self):
        self.target = min(self.cap, max(500, self.target // 2))
        self.successes = 0

    def success(self):
        self.successes += 1
        if self.successes == 5:
            self.target = min(self.cap, max(self.target + 1, int(self.target * 1.1)))
            self.successes = 0

