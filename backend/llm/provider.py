from dataclasses import dataclass
from typing import Protocol


@dataclass
class Completion:
    text: str
    headers: dict[str, str]
    finish_reason: str | None = None
    request_id: str | None = None


class LLMProvider(Protocol):
    async def complete(self, system: str, prompt: str, *, json_mode: bool = True, output: int | None = None) -> Completion: ...

