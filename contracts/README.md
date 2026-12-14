# SkipCast API contracts

FastAPI generates the executable OpenAPI contract at /openapi.json from the typed route and model declarations. The URL and storage contracts below apply throughout the app.

| Method | Path | Request | Response |
| --- | --- | --- | --- |
| GET | /api/video?url=… | YouTube URL or ID | VideoMeta |
| GET | /api/video/{id}/analysis | | Analysis |
| POST | /api/video/{id}/analysis?refresh=false | | Analysis |
| PUT | /api/video/{id}/control | AnalysisControl | Analysis |
| PUT | /api/video/{id}/transcript | ManualTranscript | Analysis |
| PUT | /api/video/{id}/overrides | Override[] | Analysis |
| PUT | /api/video/{id}/skip-llm | boolean | Analysis |
| GET, PUT | /api/settings | Settings (PUT) | Settings |
| GET, PUT | /api/queue | QueueItem[] (PUT) | QueueItem[] |
| GET, PUT | /api/history | HistoryItem (PUT) | HistoryItem[] or HistoryItem |
| POST | /api/history/delete | video IDs | HistoryItem[] |
| GET | /api/keys | | masked key suffixes |
| PUT, DELETE | /api/keys/{provider} | KeyUpdate (PUT) | masked key suffixes |
| POST | /api/keys/{provider}/test | | test result |
| GET | /api/llm/models | | model IDs |
| GET | /api/llm/usage | | Usage |

Times are seconds. Video positions are relative to playback; dates and reset times are Unix timestamps. The SQLite cache table keys records by namespace and ID. Namespaces include settings, keys, video, transcript, analysis, overrides, skip_llm, chunk, history, and queue. The usage ledger is indexed by model and timestamp. All routes are same-origin and only served on loopback.

