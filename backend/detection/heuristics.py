import re

from ..models import Segment

RULES = {
    "sponsor": (
        (5, r"\b(?:sponsored by|brought to you by|thanks to .{1,64} for sponsoring)\b", "Explicit sponsor introduction"),
        (4, r"\b(?:use (?:my |our |the )?(?:promo |discount )?code|promo code|discount code)\b", "Promo code"),
        (3, r"\b\d+\s*(?:%|percent)\s*(?:off|discount)\b", "Percentage discount"),
        (2, r"\b(?:free trial|link (?:is )?in the description|first order|sign up today)\b", "Sales call to action"),
    ),
    "segue": (
        (5, r"\b(?:but first[, ]+a word from|back to (?:the show|our conversation|the episode)|before we get back|quick word from|now back to)\b", "Sponsor transition"),
    ),
    "self_promo_cta": (
        (5, r"\b(?:like and subscribe|please subscribe|hit (?:the |that )?(?:like button|bell|subscribe button)|ring (?:the |that )?bell)\b", "Channel call to action"),
        (4, r"\b(?:join (?:our|my|the) (?:patreon|discord)|check out (?:our|my|the) (?:merch|newsletter)|subscribe to (?:the|our|my) (?:channel|newsletter)|support (?:me|us) on patreon)\b", "Creator promotion"),
    ),
    "intro_outro_filler": ((4, r"\b(?:welcome (?:back )?to (?:the|another) (?:show|podcast|episode)|thank(?:s| you) (?:so much )?for (?:watching|listening))\b", "Episode greeting or sign-off"),),
}
COMPILED = {category: [(weight, re.compile(pattern, re.I), label) for weight, pattern, label in rules] for category, rules in RULES.items()}
SENTENCE_END = re.compile(r"[.!?][\"'”’]?$")


def scan(lines):
    lines = sorted(lines, key=lambda line: line.start)
    matches = []
    episode_end = lines[-1].start + lines[-1].duration if lines else 0
    for index, line in enumerate(lines):
        previous = lines[index - 1] if index else line
        following = lines[index + 1] if index + 1 < len(lines) else line
        adjacent = previous is not line and line.start - previous.start - previous.duration <= 1.5
        split = adjacent and not SENTENCE_END.search(previous.text.rstrip())
        own = " ".join(line.text.split())
        window = (" ".join(previous.text.split()) + " " + own) if split else own
        for category, rules in COMPILED.items():
            if category == "intro_outro_filler" and 45 < line.start < episode_end - 45:
                continue
            hits = [(weight, label) for weight, pattern, label in rules if pattern.search(own) or any(hit.end() > len(window) - len(own) for hit in pattern.finditer(window))]
            weight = sum(item[0] for item in hits)
            if category == "sponsor" and 0 < weight < 3:
                near = " ".join(candidate.text for candidate in lines[max(0, index - 2):index + 3] if abs(candidate.start - line.start) <= 20)
                if any(points >= 3 and pattern.search(near) for points, pattern, _ in rules):
                    weight += 2
            if weight < (3 if category == "sponsor" else 4):
                continue
            start = previous.start if split else line.start
            end = line.start + line.duration
            if following is not line and following.start - end <= 1 and not SENTENCE_END.search(own):
                end = following.start + following.duration
            if end > start:
                matches.append(Segment(start=start, end=end, category=category, confidence=min(.94, .48 + weight * .08), source="heuristic", reason="; ".join(label for _, label in hits)))
    return matches

