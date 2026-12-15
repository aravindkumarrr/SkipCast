![Front Page Screenshot](docs/images/Frontpage.png)

# SkipCast

SkipCast is a localhost player for long YouTube videos. It shows sponsor reads, transitions, creator calls to action, and optional intro/outro segments on the timeline. It can skip them automatically or ask first.

## Start

Install **Python 3.11+** and **Node.js 20+**. From this folder, run:

```sh
python run.py
```

The launcher creates `.venv`, installs the Python requirements, builds the frontend when its build is missing, starts FastAPI on **http://127.0.0.1:8000**, and opens your default browser. The first setup needs internet access to PyPI and npm. Use `Ctrl+C` in the terminal to stop the server or `python run.py --no-browser` to start without opening a tab.

`make start` is equivalent. Use `make dev` or `python run.py --dev` for the Vite frontend at **http://127.0.0.1:5173** and a reloading FastAPI backend. After editing frontend source, run `npm run build` in `frontend/` to update a production build.

For private access from your phone while the computer is off, see the [Cloudflare Free setup](cloud/README.md).

## Watch and edit

1. Paste a YouTube watch, short, Shorts, or live link, or an 11-character video ID.
2. SponsorBlock markers appear as soon as the lookup returns. Caption heuristics then identify more segments, and optional Groq results are added as each chunk finishes.
3. Open **Settings** with the gear or **G** to set each category to Skip, Show only, or Ignore, and to choose Auto-skip or the five-second prompt. A dismissed or expired prompt plays through. **B** skips the current visible segment. Use **Undo** after an automatic skip to play from its start.
4. Open **Edit segments** with **E**. Add a segment at the playhead, drag either edge on the timeline, or focus an edge and use the arrow keys for half-second adjustments. Mark detections as not a skip. The editor can restore suppressed detections, and your edits survive re-analysis.
5. Below the player, search the transcript and click a line to seek. Use **Paste transcript manually** if captions are unavailable or you want to supply your own. Prefer lines like `[03:15] We return to the interview.` or `[01:03:15] We return to the interview.`
6. Use **Q** for the sortable queue, **S** for the sleep timer, **T** for focus mode, **V** for thumbnail-only listening, **C** for captions, and **?** for all bindings. The queue retains entries after playback and advances in their current order. Keyboard reordering uses Space, arrow keys, and Space again.
7. Open **Your library** with **U** to resume a video, filter or select history, and manage keys. Use the checkboxes, drag a rectangle over the rows, Shift-click for a range, or Ctrl/Cmd-click to toggle a row.

![Proof of Concept](docs/images/POC.png)
<sub>Note: The project does not claim ownership of the video, and it was used solely for demonstrating proof of concept. The link to the video is <a href="https://www.youtube.com/watch?v=zoGoRBYKQrg&amp;t=12s">here</a>.</sub>

## Optional provider keys

- **YouTube Data API v3.** Enable the service in [Google Cloud](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and create a key under Credentials, then save it in Your library. With a key, SkipCast requests the title, channel, description, thumbnails, and duration. Without a key, oEmbed supplies title and channel, and the IFrame player supplies duration when it is available. [YouTube videos.list reference](https://developers.google.com/youtube/v3/docs/videos/list)
- **Groq.** Create a key in the [Groq Console](https://console.groq.com/keys), save it in Your library, then open **Settings → LLM budget** and choose a model. Enter your [model limits](https://console.groq.com/settings/limits), save them, and use **Test key and read limits** to inspect the headers from a small completion. Then select **Re-analyze** for the current video. Without a key, SkipCast uses SponsorBlock and the local transcript scan.
- **Groq diagnostics.** In **LLM budget**, use **Refresh models** to check your key’s available models. New installations default to `openai/gpt-oss-20b`. The analysis status distinguishes Groq’s `json_validate_failed` rejection, replies cut off by the output-token cap, and replies that fail SkipCast’s segment validation. If a chunk still fails after a retry, SkipCast continues with the remaining chunks and displays a request ID when available.
- Groq sees timestamped caption excerpts around candidate segments, including 75 seconds of surrounding context on either side where available. **Analyze full transcript** is opt-in. On a daily cap, SkipCast keeps the results it has and resumes after the reset while the video stays open. Pause, switching videos, and closing the tab cancel outstanding analysis work. A short heartbeat lease covers unexpected disconnects.
- Keys and app data are stored in `data/skipcast.db` on your machine. Keys are stored as local plaintext, so protect the file with your OS account permissions. The app returns only the four-character suffix of a saved key, and its reveal button applies to text entered in the current form. Back up the SQLite database through SQLite's backup facility or with the app stopped.

## Defaults and limitations

- Sponsor, segue, and creator calls to action default to Skip. Intro/outro defaults to Ignore. The confidence threshold starts at 63%, padding at half a second, new manual segments at 15 seconds, and the seek step at 10 seconds. Padding can be negative to trim. The three-second cutoff uses the unpadded detection span, with a SponsorBlock exception. Editorial conversations can contain similar phrases, so review the bands if a skip feels wrong.
- Caption language prefers the configured locale and manually created captions within a matching locale, then falls back to a related or available track. Caption size and opacity control the SkipCast overlay. Manual transcripts take precedence. An untimed pasted line starts five seconds after the previous one, and the app estimates its duration from the next timestamp. The transcript library can fail because of caption availability, YouTube changes, regional restrictions, or temporary IP limits. The fetcher spaces requests and caches successful results. [Transcript library documentation](https://github.com/jdepoix/youtube-transcript-api)
- The interface requests the chosen quality on a best-effort basis. YouTube controls effective quality, playback availability, authentication, and ad delivery in the embed. A creator can disable embedding. The player offers **Open on YouTube** in that case. The browser may also require a click to start playback, particularly when advancing the queue. The video-off control covers the iframe with the thumbnail while audio plays. The timer uses wall-clock time, except for **End of video**, which follows the remaining media time. [YouTube IFrame API reference](https://developers.google.com/youtube/iframe_api_reference)
- Groq caps are per model, user-maintained, and can change. Blank caps use provider responses when available. Defaults are one concurrent request, a 20% safety margin, 1,800 input tokens per chunk before adaptation, up to 400 output tokens, and a 00:00 UTC local ledger reset. The model ID is editable. Token estimates use character counts and are reconciled with reported usage. Other clients sharing your quota can still cause a 429. The limiter respects the server delay, shrinks chunks, and pauses after three consecutive rate limits. [Groq rate limits](https://console.groq.com/docs/rate-limits)
- Analysis is scoped to the current video in one active tab. A tab closed during a run releases its job. A later run can use the transcript, SponsorBlock, and chunk caches. Re-analyze refreshes provider captions and SponsorBlock, preserves manual overrides, and reuses identical Groq windows.
- History is saved approximately every five seconds while a video is being watched and on a normal switch or exit. Queue entries, history, and manual segment edits are local to this installation. The launcher uses port 8000 and the dev server uses 5173.

## Structure and checks

Shared contracts are in `backend/models.py` and `frontend/src/types.ts`. The OpenAPI snapshot is in `contracts/openapi.json` and FastAPI serves its live contract at `/openapi.json`. SQLite is defined in `backend/schema.sql`. The frontend action definitions live in `frontend/src/lib/actions.ts`, while the two sample fixtures are in `fixtures/`.

```powershell
.\.venv\Scripts\python.exe -m pytest
cd frontend
npm test
npm run build
```

On macOS or Linux use `.venv/bin/python -m pytest`. The backend tests use an isolated database and fake provider responses for rate limiting and JSON validation. The Vitest suite covers skip-loop prevention, prompt dismissal, and deliberate rewinds.
