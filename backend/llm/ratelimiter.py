import asyncio
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import math
import re
import time

from .. import db
from ..models import LLMLimitsProfile


class PriorityChanged(Exception):
    pass


class BudgetError(Exception):
    pass


class BudgetExhausted(BudgetError):
    def __init__(self, reset_at):
        super().__init__("Daily Groq budget used up.")
        self.reset_at = reset_at


@dataclass(frozen=True)
class Reservation:
    id: int
    input: int
    output: int


@dataclass
class Hint:
    remaining: int
    reset: float


def reset_window(now, reset):
    dt = datetime.fromtimestamp(now, timezone.utc)
    hour, minute = map(int, reset.split(":"))
    start = dt.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if start > dt:
        start -= timedelta(days=1)
    return start.timestamp(), (start + timedelta(days=1)).timestamp()


def reset_seconds(value, now):
    if not value:
        return None
    try:
        number = float(value)
        if not math.isfinite(number):
            return None
        return max(0, number - now if number > 1_000_000_000 else number)
    except ValueError:
        pass
    units = {"ms": .001, "s": 1, "m": 60, "h": 3600, "d": 86400}
    matches = re.findall(r"(\d+(?:\.\d+)?)(ms|s|m|h|d)", value.strip())
    if matches and "".join(amount + unit for amount, unit in matches) == value.strip():
        return sum(float(amount) * units[unit] for amount, unit in matches)
    try:
        return max(0, parsedate_to_datetime(value).timestamp() - now)
    except (ValueError, OverflowError, TypeError):
        return None


class RateLimiter:
    def __init__(self, model, profile=None, clock=time.time, sleep=asyncio.sleep):
        self.model = model
        self.profile = profile or LLMLimitsProfile()
        self.clock, self.sleep = clock, sleep
        self.lock = asyncio.Lock()
        self.changed = asyncio.Event()
        self.in_flight = 0
        self.hints = {}
        self.retry_at = 0.0
        self.serial = False

    def limit(self, key):
        raw = getattr(self.profile, key)
        return math.floor(raw * (1 - self.profile.margin / 100)) if raw else None

    def records(self, connection, start):
        return connection.execute("SELECT timestamp,input,output FROM usage WHERE model=? AND timestamp>? ORDER BY timestamp", (self.model, start)).fetchall()

    def usage(self):
        now = self.clock()
        start, end = reset_window(now, self.profile.reset_utc)
        with db.connect() as connection:
            rows = self.records(connection, min(start - .000001, now - 60))
        minute = [row for row in rows if row["timestamp"] > now - 60]
        day = [row for row in rows if row["timestamp"] >= start]
        return {"requests_min":len(minute), "tokens_min":sum(r["input"] + r["output"] for r in minute), "tokens_day":sum(r["input"] + r["output"] for r in day), "requests_day":len(day), "reset_at":max(end, self.hints.get("requests", Hint(0, 0)).reset if self.hints.get("requests", Hint(1, 0)).remaining == 0 else 0)}

    def _admit(self, tokens_in, tokens_out, now):
        start, reset = reset_window(now, self.profile.reset_utc)
        total = tokens_in + tokens_out
        with db.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute("DELETE FROM usage WHERE timestamp < ?", (now - 172800,))
            rows = self.records(connection, min(start - .000001, now - 60))
            minute = [row for row in rows if row["timestamp"] > now - 60]
            day = [row for row in rows if row["timestamp"] >= start]
            for name, consumed, cost in (("rpd", len(day), 1), ("tpd", sum(r["input"] + r["output"] for r in day), total)):
                limit = self.limit(name)
                if limit is not None and cost > limit:
                    raise BudgetError(f"This call exceeds the configured {name.upper()} budget. Lower output/chunk tokens or adjust the limit.")
                if limit is not None and consumed + cost > limit:
                    raise BudgetExhausted(reset)
            requests = self.hints.get("requests")
            if requests and requests.reset > now and requests.remaining < 1:
                raise BudgetExhausted(requests.reset)
            waits = [max(0, self.retry_at - now)]
            server = self.hints.get("tokens")
            if server and server.reset > now and server.remaining < total:
                waits.append(server.reset - now)
            for name, cost, count in (
                ("rpm", 1, lambda row: 1),
                ("tpm", total, lambda row: row["input"] + row["output"]),
                ("input_tpm", tokens_in, lambda row: row["input"]),
                ("output_tpm", tokens_out, lambda row: row["output"]),
            ):
                limit = self.limit(name)
                if limit is None:
                    continue
                if cost > limit:
                    raise BudgetError(f"This call exceeds the configured {name.upper()} window. Lower output/chunk tokens or adjust the limit.")
                overflow = sum(count(row) for row in minute) + cost - limit
                if overflow > 0:
                    for row in minute:
                        overflow -= count(row)
                        if overflow <= 0:
                            waits.append(row["timestamp"] + 60 - now)
                            break
            wait = max(waits)
            if wait > 0:
                return wait, None
            ceiling = 1 if self.serial else self.profile.concurrency
            if self.in_flight >= ceiling:
                return None, None
            cur = connection.execute("INSERT INTO usage(model,timestamp,input,output) VALUES (?,?,?,?)", (self.model, now, tokens_in, tokens_out))
            for key, cost in (("requests", 1), ("tokens", total)):
                hint = self.hints.get(key)
                if hint and hint.reset > now:
                    hint.remaining = max(0, hint.remaining - cost)
            self.in_flight += 1
            return 0, Reservation(cur.lastrowid, tokens_in, tokens_out)

    async def reserve(self, tokens_in, tokens_out, status=lambda _: None, priority_event=None):
        while True:
            async with self.lock:
                if priority_event and priority_event.is_set():
                    raise PriorityChanged()
                wait, reservation = self._admit(tokens_in, tokens_out, self.clock())
                if reservation:
                    return reservation
                changed = self.changed
            timers = [asyncio.create_task(changed.wait())]
            if wait is None:
                status("waiting for a Groq request slot")
            else:
                status(f"waiting {math.ceil(wait)}s for token window")
                timers.append(asyncio.create_task(self.sleep(max(.01, wait))))
            if priority_event:
                timers.append(asyncio.create_task(priority_event.wait()))
            try:
                await asyncio.wait(timers, return_when=asyncio.FIRST_COMPLETED)
            finally:
                for task in timers:
                    task.cancel()
                await asyncio.gather(*timers, return_exceptions=True)

    async def finish(self, reservation, usage=None, headers=None, rejected=False, retry_after=None):
        async with self.lock:
            try:
                now = self.clock()
                headers = headers or {}
                if usage is not None or rejected:
                    actual_in = int((usage or {}).get("prompt_tokens", 0 if rejected else reservation.input))
                    actual_out = int((usage or {}).get("completion_tokens", 0 if rejected else reservation.output))
                    total = int((usage or {}).get("total_tokens", actual_in + actual_out))
                    actual_in = max(0, min(total, actual_in))
                    with db.connect() as connection:
                        connection.execute("UPDATE usage SET input=?,output=? WHERE id=?", (actual_in, max(0, total - actual_in), reservation.id))
                for key, fallback in (("requests", reset_window(now, self.profile.reset_utc)[1]-now), ("tokens", 60)):
                    try:
                        remaining = max(0, int(headers[f"x-ratelimit-remaining-{key}"]))
                    except (KeyError, ValueError):
                        continue
                    delay = reset_seconds(headers.get(f"x-ratelimit-reset-{key}"), now)
                    reset = now + (fallback if delay is None else max(delay, .01))
                    old = self.hints.get(key)
                    if old and old.reset > now and old.remaining <= remaining:
                        if old.remaining == 0 and remaining == 0:
                            old.reset = max(old.reset, reset)
                    else:
                        self.hints[key] = Hint(remaining, reset)
                if retry_after is not None:
                    self.serial = True
                    self.retry_at = max(self.retry_at, now + retry_after)
            finally:
                self.in_flight -= 1
                self.changed.set()
                self.changed = asyncio.Event()


limiters: dict[str, RateLimiter] = {}


def for_model(model, profile):
    limiter = limiters.setdefault(model, RateLimiter(model, profile))
    limiter.profile = profile
    return limiter
