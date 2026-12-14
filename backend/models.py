from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

Category = Literal["sponsor", "segue", "self_promo_cta", "intro_outro_filler"]
Behavior = Literal["skip", "show", "ignore"]
VideoId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{11}$")]
Limit = Annotated[int, Field(ge=1)]


class Segment(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    category: Category
    confidence: float = Field(ge=0, le=1)
    source: Literal["sponsorblock", "heuristic", "llm", "manual"]
    reason: str
    id: str = ""

    @model_validator(mode="after")
    def check_bounds(self):
        if self.end <= self.start:
            raise ValueError("End must be after start")
        return self


class TranscriptLine(BaseModel):
    text: str
    start: float = Field(ge=0)
    duration: float = Field(ge=0)


class VideoMeta(BaseModel):
    id: VideoId
    title: str
    channel: str = ""
    description: str = ""
    thumbnail: str
    duration: float | None = None
    notice: str = ""


class HistoryItem(BaseModel):
    video: VideoMeta
    position: float = Field(ge=0)
    watched_at: float = 0


class QueueItem(BaseModel):
    id: str
    video: VideoMeta


class LLMLimitsProfile(BaseModel):
    rpm: Limit | None = None
    rpd: Limit | None = None
    tpm: Limit | None = None
    tpd: Limit | None = None
    input_tpm: Limit | None = None
    output_tpm: Limit | None = None
    margin: float = Field(default=20, ge=0, lt=100)
    concurrency: int = Field(default=1, ge=1, le=8)
    max_tokens: int = Field(default=400, ge=32, le=4096)
    chunk_tokens: int = Field(default=1800, ge=500, le=16000)
    reset_utc: str = Field(default="00:00", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")


class Settings(BaseModel):
    behavior: dict[Category, Behavior] = {
        "sponsor": "skip", "segue": "skip", "self_promo_cta": "skip", "intro_outro_filler": "ignore",
    }
    confidence: float = Field(default=.63, ge=0, le=1)
    padding: float = Field(default=.5, ge=-10, le=10)
    mode: Literal["auto", "prompt"] = "auto"
    step: float = Field(default=10, gt=0, le=600)
    speed: float = Field(default=1, ge=.25, le=2)
    quality: str = "default"
    captions: bool = False
    language: str = Field(default="en", pattern=r"^[A-Za-z0-9-]{1,16}$")
    caption_size: int = Field(default=22, ge=12, le=60)
    caption_background: float = Field(default=.8, ge=0, le=1)
    full_transcript: bool = False
    model: str = Field(default="openai/gpt-oss-20b", min_length=1, max_length=120)
    profiles: dict[str, LLMLimitsProfile] = {}
    shortcuts: dict[str, list[str]] = {}


class Override(BaseModel):
    target: str | None = None
    segment: Segment | None = None


class Analysis(BaseModel):
    stage: str = "idle"
    message: str = ""
    segments: list[Segment] = []
    transcript: list[TranscriptLine] = []
    transcript_error: str = ""
    overrides: list[Override] = []
    skip_llm: bool = False
    reset_at: float | None = None


class AnalysisControl(BaseModel):
    paused: bool | None = None
    playhead: float = Field(default=0, ge=0)


class KeyUpdate(BaseModel):
    key: str = Field(max_length=1024)


class ManualTranscript(BaseModel):
    text: str = Field(max_length=2000000)
