# REST API

Base address: `http://127.0.0.1:5177`. Bodies and answers are JSON. Errors come back as `{ "error": "..." }` with a 4xx status.

From the same machine no authentication is needed. Through a public address every request needs `Authorization: Bearer <token>` (see [REMOTE.md](REMOTE.md)).

## Projects

| | |
|---|---|
| `GET /api/projects` | List |
| `POST /api/projects` | Create. Body: `{ name, width?, height?, fps?, layout?, starterId?, templateId?, brandId? }` (see Templates) |
| `GET /api/projects/:id` | The full project |
| `GET /api/projects/:id/summary` | A compact timeline, the best starting point for an agent |
| `PUT /api/projects/:id` | Replace the timeline (what the editor does when it saves) |
| `DELETE /api/projects/:id` | Delete |

## Media

| | |
|---|---|
| `POST /api/projects/:id/assets` | Upload, multipart field `files` (one request: over a Cloudflare tunnel, 100 MB at most; use the resumable upload below for larger files) |
| `POST /api/projects/:id/uploads` | `{ name, size }`: start a resumable upload. Returns `{ uploadId, chunkSize, received }` |
| `GET /api/uploads` | `{ videos, unfinished }`: videos already in the studio, each once, and uploads that were cut off |
| `GET /api/library` | The media library: every file that was sent up, also after its project is gone (`{ items }`, with `assetId`, `kind`, `name`, `duration`, `thumb`) |
| `DELETE /api/library/:id` | Take a file off the library. The file itself is deleted only when no project uses it |
| `POST /api/projects/:id/assets/reuse` | `{ assetId }` of the library (or `{ projectId, assetId }`): the same file in this project, with no upload |
| `PUT /api/uploads/:uid?offset=N` | Raw bytes of the next piece (at most `chunkSize`, 8 MB). `N` must equal what already arrived, or the answer is 409 |
| `GET /api/uploads/:uid` | `{ received, size }`: where to continue after a dropped connection |
| `POST /api/uploads/:uid/complete` | Import the finished file; returns the asset. `DELETE /api/uploads/:uid` cancels |
| `POST /api/projects/:id/assets/import` | `{ path }`: use a file already on the machine |
| `POST /api/projects/:id/assets/import-url` | `{ url, addToTimeline?, broll?, start? }`: download a file from a public link. Returns a job |
| `GET /api/projects/:id/assets/:assetId/file` | The media file (supports ranges) |
| `GET /api/projects/:id/assets/:assetId/thumb/:i` | Filmstrip picture |
| `GET /api/projects/:id/assets/:assetId/peaks` | Waveform, 50 peaks per second |

## Edit operations

`POST /api/projects/:id/ops` runs one operation, `{ "op": "...", "args": { ... } }`, or several in order, `{ "ops": [ ... ] }`. A batch is all or nothing: if one operation fails, none is saved.

| op | args |
|---|---|
| `set_project` | `name?`, `width?`, `height?`, `fps?` |
| `add_track` | `kind` (`video`, `audio`, `text`, `caption`), `name?` |
| `remove_track` | `trackId` |
| `update_track` | `trackId`, `patch` (`name`, `muted`, `hidden`, `index` to move the layer) |
| `move_track` | `trackId`, `index` (0 = the top layer) |
| `add_clip` | `assetId`, `start?`, `trackId?`, `broll?`, `in?`, `duration?` |
| `add_text` | `text`, `preset?`, `start`, `duration?`, `style?`, `transform?` |
| `update_clip` | `clipId`, `patch` (see below) |
| `add_zoom` | `clipId`, `start?`, `end?`, `scale?` (1.5), `x?`, `y?` (the point to zoom towards), `ramp?` (0.6 s), `ease?` |
| `set_keyframe` | `clipId`, `time`, `transform?` (`x`, `y`, `scale`, `rotation`, `opacity`), `ease?` (`linear`, `ease-in`, `ease-out`, `ease-in-out`, `hold`) |
| `remove_keyframes` | `clipId`, `time?` (without it, every keyframe of the clip) |
| `move_clip` | `clipId`, `start`, `trackId?` |
| `trim_clip` | `clipId`, `edge` (`start` or `end`), `time`, `push?` (what follows moves along, captions and sounds too, instead of stopping the edge), `ripple?`, `linked?` |
| `split` | `time`, `clipId?` (without it, every clip under that time) |
| `delete_clips` | `clipIds`, `ripple?` (default true) |
| `cut_range` | `start`, `end`, `trackIds?` |
| `duplicate_clip` | `clipId` |
| `set_caption_style` | `preset?`, `style?`, `transform?` |
| `add_caption` | `start`, `text`, `duration?` |
| `merge_captions` | `clipId` (joined with the next caption) |
| `replace_in_captions` | `find`, `replace` |
| `remove_asset` | `assetId` |

`update_clip` patch fields: `start`, `duration`, `in`, `speed`, `volume`, `muted`, `text`, `transform { x, y, scale, rotation, opacity }`, `fx { brightness, contrast, saturation, blur }`, `tin` / `tout` `{ type, duration }`, `style { ... }`.

A clip may also carry `keyframes`: a list of `{ t, x, y, scale, rotation, opacity, ease }` with `t` in seconds from the start of the clip. While a clip has keyframes they replace its `transform`; `ease` shapes the move that arrives at that keyframe. `update_clip` accepts a whole `keyframes` list in its patch (an empty list removes the motion).

Transition types: `none`, `fade`, `dip`, `flash`, `blur`, `zoom`, `zoom-out`, `spin`, `slide-left`, `slide-right`, `slide-up`, `slide-down`, `wipe-left`, `wipe-right`, `wipe-up`, `wipe-down`.

```bash
curl -X POST http://127.0.0.1:5177/api/projects/<id>/ops -H "content-type: application/json" -d '{"op":"cut_range","args":{"start":12.4,"end":15.1}}'
```

## Automatic edit and covers

| Route | What it does |
|---|---|
| `POST /api/projects/:id/pro/auto` | The one-button edit. `{ context?, dest?: reel\|story\|tiktok\|shorts\|youtube\|linkedin\|x, length? (seconds, 0 = as needed), shapes?: 9:16\|16:9\|both, cover? }`. Returns a job; its result has `projectId` or `run.clips`, `also` (the other shape) and `notes` |
| `GET /api/projects/:id/cover` | The covers of a project, a title taken from its text, and its shape |
| `POST /api/projects/:id/cover` | Make a cover: `{ pre?, main?, shape?, template?: bold\|card\|block\|light, frame? }` (frame 0 = the sharpest). Returns `{ url, shape, pre, main }` |
| `POST /api/projects/:id/cover/title` | Two lines for the title, from what is said in the video |
| `PUT /api/projects/:id/cover/file?shape=` | Upload a finished cover (raw PNG, JPG or WEBP bytes); it is cropped to the shape |
| `POST /api/projects/:id/cover/file` | `{ path, shape? }`: the same from a file on this computer |

## Captions and transcription

| | |
|---|---|
| `POST /api/projects/:id/captions` | Build the caption track. `{ language: he\|en\|auto, translateTo?: he\|en\|es\|fr\|de\|it\|pt\|ru, engine?: auto\|local\|cloud, preset?, maxWords?, maxChars?, force? }`. `language` is the spoken language; `translateTo` translates the captions with the AI agent tab's model. Returns a job |
| `POST /api/projects/:id/captions/translate` | Translate the existing captions, keeping their times. `{ to, keepOriginal?, trackId? }`; `keepOriginal` puts the translation on a new caption layer above the original. Returns a job |
| `GET /api/stock/status` | Stock sources, what each has, and whether its key is set (never the key) |
| `GET /api/stock/search` | `?source=commons\|nasa\|openverse\|pexels\|pixabay&kind=video\|image\|audio&q=&page=` -> `{ items: [{ url, thumb, preview, width, height, duration, license, credit, pageUrl, creator }] }` |
| `GET/POST/DELETE /api/projects/:id/pro/upgrade` | Real footage for a finished video: what was found / find it `{ wish?, drawings? }` (a job) / take it out |
| `POST /api/projects/:id/pro/anim` | A ready animation: `{ kind, look?, behind?, ...its words, start?, seconds?, color?, place?, sounds?, replace? }` (a job). Kinds and fields: [PRO.md](PRO.md) |
| `DELETE /api/projects/:id/pro/anim/:clipId` | Takes it out, with its sounds |
| `POST /api/projects/:id/pro/upgrade/apply` | `{ ids? }` puts the chosen moments in, all when left out |
| `GET /api/pro/results/inspire` | Channels that inspire, what is taking off, and the ideas; `/flag` gives the one for the home screen |
| `POST /api/pro/results/inspire/channels` | `{ link, note? }`; `PUT` and `DELETE .../channels/:id` |
| `POST /api/pro/results/inspire/videos/:id/ours` | `{ lang }` writes an original version |
| `PUT /api/stock/keys` | `{ pexelsKey?, pixabayKey? }`; stored on this machine |
| `POST /api/projects/:id/assets/import-url` | Also takes `overlay: true` (add as an overlay) and `source: { name, url, license, credit }` (kept with the asset) |
| `GET /api/caption-languages` | The languages captions can be translated into |
| `GET /api/projects/:id/captions` | `[{ id, start, end, text }]` |
| `POST /api/projects/:id/captions/import` | `{ text, replace? }`: the content of an `.srt`, `.vtt` or `.sbv` (YouTube) file becomes captions |
| `GET /api/projects/:id/captions.srt` | Subtitle file |
| `POST /api/projects/:id/timeline-transcript` | `{ language, engine? }`. Job result: lines with timeline times |
| `POST /api/projects/:id/transcribe` | `{ assetId, language, engine?, force? }`. Job result: word timings of one source file |
| `GET /api/settings`, `PUT /api/settings` | Transcription engine and provider. The API key can be written, never read |

## Voice

Text to speech and voice cloning through Cartesia: see [VOICE.md](VOICE.md) for the endpoints.

## Other

| | |
|---|---|
| `POST /api/projects/:id/remove-silences` | `{ thresholdDb?, minSilence?, padding?, dryRun? }` |
| `POST /api/projects/:id/words` | `{ language?, aggressive? }`: a job; its result is `{ words: [{ i, t0, t1, text, filler? }], fillers }` (timeline times) |
| `POST /api/projects/:id/cut-words` | `{ indices, language? }`: a job that cuts those words (indices from `/words`) and the pause after each |
| `POST /api/projects/:id/remove-fillers` | `{ language?, aggressive?, dryRun? }`: a job; cuts hesitations and stutters (and soft fillers with `aggressive`) |
| `POST /api/projects/:id/assets/:aid/enhance-voice` | `{ strength?: 'light' \| 'strong' }`: a job; a cleaned copy of the file replaces it on the timeline |
| `POST /api/projects/:id/clips/:cid/remove-background` | `{ background?: 'none' \| 'blur' \| 'original', text?, quality?: 'quality' \| 'fast' }`: a job; the clip becomes a transparent VP9 WebM; `blur` / `original` put the original on a new layer below, `text` (with `original`) adds a title between them |
| `POST /api/projects/:id/reframe` | `{ width?, height? }` (default 1080x1920): a job; reshapes the project and adds keyframes that follow the face |
| `POST /api/projects/:id/find-shorts` | `{ count?, minSec?, maxSec?, language? }`: a job; uses the AI agent tab's model; result `{ clips: [{ start, end, title, hook, reason }] }` |
| `POST /api/projects/:id/make-short` | `{ start, end, title?, width?, height?, reframe? }`: a job; result `{ projectId, editorUrl }` |
| `POST /api/projects/:id/sfx` | `{ sfx, start, volume? }` |
| `POST /api/projects/:id/export` | `{ quality?: high\|medium\|draft, height?, fps?, start?, end?, filename? }`. Returns a job |
| `GET /api/presets` | Caption styles, title styles, transitions, looks, sounds |
| `GET /api/jobs/:id` | Job state. Add `?wait=1` to hold the request until it finishes (up to 25 s) |
| `GET /api/events` | Server-sent events: `project` (something changed), `job` (progress) and `activity` (what an AI is doing) |
| `POST /api/activity` | `{ projectId, tool, phase: start\|end, ok?, source: agent\|mcp, hint? }`. Announces an AI step to the open editors (glow, guided cursor). The MCP tools send it themselves; `hint` keeps only short strings, numbers and id lists |
| `GET /exports/:file` | A finished export |

## Jobs

Transcription and export run in the background and return a job at once:

```json
{ "id": "j_ab12cd34", "kind": "export", "status": "running", "progress": 0.42, "message": "Encoding" }
```

Poll `GET /api/jobs/:id?wait=1` until `status` is `done` (the outcome is in `result`) or `error`.

## A whole edit from the shell

```bash
B=http://127.0.0.1:5177
J='-H content-type:application/json'
P=$(curl -s -X POST $B/api/projects $J -d '{"name":"Talk"}' | jq -r .id)
A=$(curl -s -X POST $B/api/projects/$P/assets/import $J -d '{"path":"C:/Videos/talk.mp4"}' | jq -r .id)
curl -s -X POST $B/api/projects/$P/ops $J -d "{\"ops\":[{\"op\":\"add_clip\",\"args\":{\"assetId\":\"$A\"}},{\"op\":\"cut_range\",\"args\":{\"start\":0,\"end\":2.5}}]}"
JOB=$(curl -s -X POST $B/api/projects/$P/captions $J -d '{"language":"he","preset":"marker"}' | jq -r .id)
until curl -s "$B/api/jobs/$JOB?wait=1" | jq -e '.status != "running"' > /dev/null; do :; done
JOB=$(curl -s -X POST $B/api/projects/$P/export $J -d '{"quality":"high"}' | jq -r .id)
until curl -s "$B/api/jobs/$JOB?wait=1" | jq -e '.status != "running"' > /dev/null; do :; done
curl -s $B/api/jobs/$JOB | jq -r .result.file
```

## Fonts

| Method | Path | Body | What it does |
|---|---|---|---|
| GET | `/api/fonts` | | The fonts you added: family, source (`upload` or `google`), weights |
| POST | `/api/fonts` | multipart `file` (TTF, OTF, WOFF, WOFF2), `family?`, `weight?`, `style?` | Install a font file |
| POST | `/api/fonts/google` | `family` | Download a family from Google Fonts (Hebrew and Latin subsets) and keep it on disk |
| DELETE | `/api/fonts/:family` | | Remove a font |
| GET | `/api/fonts.css` | | One stylesheet with every added font, used by the editor and the export renderer |

`PUT /api/settings` with `defaultFont` sets the font new titles start with.

## Export presets

`POST /api/projects/:id/export` takes `preset` (one of `youtube`, `youtube-4k`, `shorts`, `reels`, `tiktok`, `ig-post`, `square`, `x`, `linkedin`): it sets the output size, frame rate and a bitrate ceiling. When the preset has another shape than the project, `reframe` decides how: `fit` (default) keeps the whole picture over a blurred copy of itself, `fill` crops the middle.

## AI agent

See [AGENT.md](AGENT.md).

## Layers, layouts, logo, audio (operations)

These go through `POST /api/projects/:id/ops` like the others (they are not separate MCP tools):

| op | args | What it does |
|---|---|---|
| `move_clip_to_new_track` | `clipId`, `where` (`above` / `below`), `start?` | Makes a new layer above the top layer (or below the lowest) of the clip's kind and moves the clip onto it |
| `move_clips` | `clipIds`, `by`, `trackId?`, `ripple?` | Moves clips together by `by` seconds, distances kept; on top of other clips they go in between and the rest make room. Returns `{ by, pushed }` |
| `close_gap` | `time?` | Closes the gap at `time` that is empty on every layer; without it, every such gap. Returns `{ removedSeconds }` |
| `move_keyframes` | `keyframes: [{ clipId, time }]`, `by` | Moves keyframes together; `{ movedBy: 0 }` when one would land on another |
| `move_keyframe` | `clipId`, `from`, `to` | Moves one keyframe (timeline times); `{ moved: false }` when another keyframe is already there |
| `set_blend` | `clipId`, `blend` | `normal`, `screen`, `lighten`, `multiply`, `overlay` (video and image clips) |
| `reshape` | `width`, `height`, `mode?` | Change the frame shape and re-fit full-frame video and image clips: `fill` (default, crops) or `fit` |
| `add_overlay` | `assetId`, `start?`, `duration?`, `blend?` | A new top video layer, the clip filling the frame, muted, `screen` by default |
| `insert_clip` | `clipId`, `start`, `trackId?`, `ripple?`, `from?` | Puts a clip in at `start` and moves the clips from there on right to make room (inside another clip: before or after it) |
| `copy_clips` | `clipIds`, `start`, `linked?` | Copies clips to another time with what sits on them; what is there makes room |
| `set_speed` | `clipId`, `speed`, `ripple?` | Changes speed; slower pushes the clips after it right, faster pulls them in |
| `detach_audio` | `clipId` | Puts a video clip's sound on an audio layer as its own clip and mutes the video clip |
| `apply_layout` | `layout` (`single`, `stack`, `side`, `pip`) | Gives the top video layers the layout's slots and fits their clips in |
| `set_watermark` | `assetId`, `corner` (`tl`, `tr`, `bl`, `br`), `size`, `opacity`, `margin`, or `remove: true` | The logo stamped on every frame of the export |

`update_clip` takes `fadeIn` and `fadeOut` (audio fades, seconds).

`POST /api/projects` takes `width` and `height` (the size then stays, whatever video comes first), `layout`, `starterId` (a ready-made template, with `lang: "he" | "en"` for its placeholder titles) or `templateId`, and `brandId` (a kit id, or `"default"`).

## Templates

| Method | Path | Body | What it does |
|---|---|---|---|
| GET | `/api/starters` | | The ready-made templates: `youtube`, `reel`, `podcast`, `tutorial`, `feed` |
| GET | `/api/templates` | | Saved templates |
| POST | `/api/templates` | `projectId`, `name` | Save a project's canvas, layers, layout, titles, logo and brand as a template |
| DELETE | `/api/templates/:id` | | Delete a template |

## Brand kits

| Method | Path | Body | What it does |
|---|---|---|---|
| GET | `/api/brands` | | The kits, the default first |
| POST | `/api/brands` | `name`, `colors: { primary, accent, light, dark }`, `fonts: { heading, body }`, `captionPreset`, `cta`, `logoCorner`, `logoSize`, `logoOpacity`, `isDefault`, `logoFrom: { projectId, assetId }` | Create a kit. The first one is the default. A font that is not installed is fetched from Google Fonts |
| PUT | `/api/brands/:id` | the same, any of them | Change a kit |
| DELETE | `/api/brands/:id` | | Delete a kit (projects styled with it stay as they are) |
| PUT | `/api/brands/:id/logo` | the image itself, `Content-Type: image/png`, `image/jpeg` or `image/webp` | Set the logo (up to 15 MB) |
| DELETE | `/api/brands/:id/logo` | | Remove the logo |
| POST | `/api/projects/:id/brand` | `brandId?` (default kit), `logo?: false`, or `remove: true` | Put a kit on the project: captions and titles take its colours and fonts, the logo goes in its corner, new titles and captions follow it |
| POST | `/api/projects/:id/bumper` | `kind: "intro" \| "outro"`, `duration?`, `text?` | Add the brand's intro card (the edit moves later) or outro card |

The operations behind them, for `/ops`: `set_brand_style` (`brand`, or `remove: true`; no logo) and `add_bumper` (`kind`, `backgroundAssetId`, `logoAssetId?`, `duration?`, `text?`).

Exports run one at a time; several at once wait in a queue. Each file is named after the project, the preset and the time, and never replaces an earlier one.

## Who may call what

- `GET /api/me`: `{ owner, name, remote, signedIn }`.
- `GET /api/ready`: `{ ai, transcription, checking, voice }`, what is connected.
- `GET /api/members`, `POST /api/members` `{ name, email?, brandId? }` (returns the code once), `POST /api/members/:id/renew`, `DELETE /api/members/:id`, `PUT /api/projects/:id/owner` `{ member: id | null }`: the owner only.
- A customer reaches the routes listed in `server/who.ts`, and only for their own projects (404 for any other).

## Updates and save points

The owner only.

| Method | Path | Body | What it does |
|---|---|---|---|
| GET | `/api/update` | | `version`, `available` (`version`, `notes`, `blocked?`, `files?`), `settings`, `ready` (it can restart itself), `last` (how the last one went), `saves` |
| POST | `/api/update/check` | | Ask GitHub now; answers like the one above |
| POST | `/api/update/install` | | Save, download and install. The studio goes down and comes back; meanwhile `/api/health` answers 503 with `{ updating: true, phase }`. 409 when something is being made, or changed files are in the way |
| PUT | `/api/update/settings` | `check?`, `autoUpdate?`, `autoSave?` | What happens by itself |
| POST | `/api/update/saves` | `label?` | Make a save point |
| POST | `/api/update/saves/:id/restore` | `projects?: true` | Go back to its version, and to its projects when asked. Where you are is saved first |
| DELETE | `/api/update/saves/:id` | | Delete a save point |

`/api/health` also gives `started`, the time this run began: when it changes, the studio restarted.
