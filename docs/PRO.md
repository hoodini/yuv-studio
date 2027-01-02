# The automatic features (free, in `server/pro` and `src/pro`)

These live in `server/pro/` and `src/pro/` and plug in through `src/proSlot.ts` and the `mcpExtensions` of `server/mcp.ts`. They run on your own computer, so they are free and part of the open-source edition. The folder name is historical: a build without these folders still works, with the plain editor only.

## Publishing center and the Telegram bot (מרכז הפרסום)

Our own publishing, without aggregators: every network is reached directly through the user's own developer app. The verified API details and review gates of each network are in `docs/research/publishing-apis-2026-12.md` (private).

### The one rule
Nothing is published without the user's approval. On approval:
1. the user's choice for this post (accounts, time), when given, wins;
2. otherwise the saved defaults decide: which accounts, and the timing (`asap`, or the next free weekly slot in the user's time zone, one post per account per half hour);
3. otherwise (no default accounts, or timing `ask`) the post waits in `needs-targets` and the user is asked: in the clips screen, the center, or the bot.

### Built for scale (`server/pro/publish/`)
- `store.ts`: SQLite through `node:sqlite` (`data/pro-publish.db`, WAL). Tables: `accounts`, `rules`, `posts`, `deliveries` (one per post and account), `kv`. Every row has an `owner` ("local" today; the signed-in user in the online studio). The exported functions are the whole storage interface, so a Postgres version replaces this file only.
- Secrets: account tokens and app keys are sealed with AES-256-GCM. The key is `PUBLISH_KEY` (base64, 32 bytes) in production, or `data/publish.key` (owner-only) on one computer.
- `engine.ts`: `approve()` applies the rule above. The worker claims due deliveries with one `UPDATE … RETURNING` and a 15-minute lease, so many workers can run, and a crashed worker's delivery is claimed again when its lease ends. It renders each post once (`shorts`, `youtube` or `square` preset; renders one at a time), checks the network's size limit, and publishes. Failures retry after 1, 5, 30 and 120 minutes, up to 5 attempts; a 401 marks the account "connect again". Results go out on `publishEvents`.
- `provider.ts`: one interface per network (`ready`, `connect`, `finish`, `publish`, `limits`). `providers/youtube.ts` (resumable upload) and `providers/x.ts` (OAuth 2.0 PKCE, chunked v2 media upload, `POST /2/tweets`) are built; `providers/test.ts` publishes to `data/publish-test/` to try the whole flow. App keys come from the environment (`YOUTUBE_*` / `GOOGLE_*` / `GOOGLE_PHOTOS_*`, `X_CLIENT_ID` / `X_CLIENT_SECRET`, from Infisical through `scripts/pro/start-studio.ps1`) or are saved, encrypted, in the center. The callback is `/api/pro/publish/callback/<network>` on the address the studio is opened from.

### The Telegram bot (`telegram.ts`)
- The token comes from `TELEGRAM_BOT_TOKEN` (Infisical) or is pasted in the center (checked with Telegram before it is saved, then encrypted).
- Long polling (`getUpdates`), so no public address is needed. Private chats only, and only chats paired with a one-time 6-digit code (10 minutes) from the center: `/start CODE`.
- A video (or a direct link to one) becomes a project, then clips by the bot's defaults (count, length, shape, style: `auto` chooses calm/faithful for Torah and lectures, energetic otherwise). Each clip comes back as a video with its text and three buttons:
  - Approve: `approve()`; with no defaults, it asks which accounts, then now or the next slot.
  - Fix: the next text or voice note (transcribed by the studio) goes to the AI agent on that clip's project (`autoApprove`), and the new version comes back.
  - Drop: cancels the post.
- When a post goes out (or fails for good), every paired chat hears it, with the link.
- Limits of the cloud Bot API: downloads up to 20 MB, uploads up to 50 MB. `TELEGRAM_API_BASE` pointed at a local `telegram-bot-api --local` server raises both to 2 GB, with no code change.

### API
- `GET /api/pro/publish/state`: networks, accounts, rules, next slot, the last 100 posts with their deliveries.
- `POST /api/pro/publish/app/:network {clientId, clientSecret}`; `GET /api/pro/publish/redirect-uri/:network`.
- `GET /api/pro/publish/connect/:network` (popup), then `GET /api/pro/publish/callback/:network`; `DELETE /api/pro/publish/accounts/:id`.
- `PUT /api/pro/publish/rules {accounts, timing, slots:[{day, time}], tz}`.
- `POST /api/pro/publish/posts {projectId, sourceId, title, caption, hashtags, cover}`, then `POST /api/pro/publish/posts/:id/approve {accounts?, at?}`, which answers `{ok, publishAt, accounts, by}` or `{ok: false, needs}`.
- `POST /api/pro/publish/posts/:id/cancel`; `POST /api/pro/publish/deliveries/:id/retry`.
- `GET /api/pro/telegram/state`; `POST /api/pro/telegram/token`; `POST /api/pro/telegram/pair`; `DELETE /api/pro/telegram/chats/:id`; `PUT /api/pro/telegram/defaults`.

### Next
- Instagram and Facebook (Meta app; Facebook Reels schedule natively).
- TikTok (inbox drafts until the audit).
- LinkedIn.
- YouTube native scheduling: upload early with `publishAt`.
- Per-network captions.
- The best time to post, learned from each account's own results.
- WhatsApp after Telegram.

## Results (תוצאות)

`server/pro/results/`, `src/pro/Results.tsx`. What happened to every published video, read from each network's own API with the account's own sign-in, every 6 hours and 20 minutes after a post goes out. Read only.

| Network | What it gives | Needs |
|---|---|---|
| Instagram | Views, reach, likes, comments, saves, shares, average and total watch time, how many skipped in the first 3 seconds. No retention curve. The length is read from the file's header | `instagram_business_manage_insights` (or the account's access token) |
| YouTube | Views, likes, comments, watch time, part watched, new subscribers, retention curve | `youtube.readonly`, `yt-analytics.readonly`, and "YouTube Analytics API" enabled in the Google Cloud project |
| X | Views, likes, replies, reposts, bookmarks of posts the studio published | Off by default: X charges for every read |

- **Kept in** `data/pro-results.db` on this computer: the numbers of each video for each day, and the facts of its edit (`edit.ts`: opening words, cuts a minute, captions, B-roll, music) from the project it was published from. A video posted by hand can be linked to its project. The first read takes the last 400 posts, a few minutes. Disconnecting an account deletes its numbers.
- **Findings** (`insights.ts`) split the creator's own videos in two by one choice (open with a question, shorter, asks for a comment, posted in the evening...) and compare the two sides on views, staying past 3 seconds, watch time, saves and shares, and comments. A finding needs at least 8 videos on each side and 20 in all, and must survive a 10% false-discovery rate over all the comparisons made. Views are against the median of the 20 videos before, so growth is not mistaken for a habit; watch time is against videos of about the same length. Videos under a week or under 100 views are left out. When the numbers pull in two directions it is shown as a trade, without advice. It is always "went together", never "caused", and there is no viral score.
- **YouTube's terms:** numbers computed from YouTube data need the developer to accept its [derived metrics terms](https://developers.google.com/youtube/terms/derived-metrics-policy), so YouTube videos are not compared until the user says they did. If the sign-in ends, YouTube's numbers are deleted after 30 days.
- `npm run test:results` checks on made-up accounts that a real difference is found and that luck, growth and length are not.

## Clips ready to post (קליפים מוכנים לפרסום)

A long talking-head video (a Torah class, a lecture, a podcast) becomes short clips that are ready to publish. Open from the projects menu, or from the Smart tab's short-clips section. It works on the open project. The research and product plan behind it are in `docs/research/shorts-2026-12.html` (private).

### Options (`cleanShortsOptions`)
- **count:** 1-12, or 0 for "as many good ones as there are" (up to 12). The model never pads with weak clips; when it finds fewer, the run says so.
- **maxSec:** 30, 45, 60 or 90. Clips run from `min(20, maxSec/2)` up to `maxSec`.
- **aspect:** 9:16, 16:9 or 1:1.
- **style:** `respectful` (calm zooms ×1.07, clean captions, fading title) or `energetic` (×1.14 zooms, bold captions, a pop on the title).
- **faithful:** each clip is one continuous stretch. It is the default in the calm style. Without it, a core message may be joined from 2-3 ranges, in their original order.
- **Switches:** captions, zoom, tighten (fillers and pauses), title, cover, bumpers (brand intro/outro).
- **focus:** a topic to steer the choice toward.

### Pipeline (`server/pro/shorts.ts`)
1. **Words:** the timeline's words, transcribed once and cached (verbatim, so the fillers are there to cut), split into numbered sentences. A clip may only start and end on these.
2. **Choose:** one text call (effort high) reads the whole talk. It names the topic, then picks clips as sentence-id ranges, each with a title (max 6 words), hook, reason, sources (`refs`, with the line where each is said), a post text and hashtags. Religious content: holy names, verses and sources are kept exactly, and titles stay respectful.
3. **Check:** a second call reads each clip alone, with two lines of context on each side, as a stranger would. It widens a clip by up to 2 lines at either end, or drops it if it starts mid-thought, misses its point, or misrepresents the speaker. A widening past 1.2× the length is ignored. Clips that still run long lose whole lines from their end; overlaps are dropped.
4. **Build, per clip:**
   - a copy of the project cut to the ranges (0.12 s before, 0.3 s after each), so existing edits come along;
   - source labels where they are said;
   - fillers and pauses over 0.65 s cut (`findFillers`, `wordCutRanges`, `cutRanges`);
   - `autoReframe` to the new shape, following the face; with no face, or no OpenCV, `reshapeProject(..., 'fit')` with the blurred backdrop;
   - zooms: every cut alternates wide and close, with a slow push inside each piece; pieces under a second keep the framing before them; applied on top of the face-follow keyframes;
   - captions (`buildCaptions`, 3 words per line in portrait), with the spoken word in the studio's cyan when there is no brand kit;
   - the hook title for the first 2.8 s; a pop sound in the energetic style;
   - optionally the brand intro and outro (`addBrandBumper`).
5. **Package:** the cover is a frame at about 12% into the clip with the title big, rendered by `exportProject` (so Hebrew text is shaped exactly as in exports) and saved as a JPEG in the exports folder. The run (`data/pro-shorts/<project>.json`) keeps every clip's project id, cover, post text, hashtags and where it came from.

A 3-minute test talk made 3 clips in 87 s, and 1 clip in about 70 s. Most of the time is the transcription the first time, then about 15-30 s per clip (face tracking and the cover).

### API
- `POST /api/projects/:id/pro/shorts` with the options above. It returns a job; the result is the run.
- `GET /api/projects/:id/pro/shorts` returns `{ run }`, the last run, without clips deleted since.
- `DELETE /api/projects/:id/pro/shorts/:clipProjectId` deletes that clip's project and removes it from the run.
- Each clip exports like any project (`POST /api/projects/:clip/export {preset}`); the window uses `reels`, `youtube` or `square` by shape.

### Next
- Pick the cover frame from the face's best moment, not a fixed point.
- B-roll, and an optional quote card for the key sentence.
- A dictionary of the user's terms (Hebrew, Aramaic) that corrects the transcription in every clip.
- Publishing and scheduling.
- The phone flow: upload a talk, get the clips.

## Auto reel (סרטון אוטומטי)

You drop in a pile of clips and photos, for example a conference or a day in New York. You get back one fast social edit: each shot lasts 1-2 seconds, and the result is an ordinary project you can keep editing.

**Where to find it**
- On the desktop: the projects menu, then **סרטון אוטומטי / Auto reel**.
- On a phone (`?m=1`): the home screen, **עוד אפשרויות**, then **סרטון מהרבה תמונות וסרטונים**. The phone's file picker opens the gallery and Google Photos.

**Options**
- **Length:** 90 s, 180 s, or "over 180". "Over 180" means as long as the strong material holds up, 3 to 8 minutes.
- **Shape:** 9:16 or 16:9.
- **Narration:** on or off.
  - The voice is your own by default (the voice set in the Voice tab), or a male or female voice from Cartesia.
  - The language is Hebrew or English.
- **Captions** and the **brand kit** (the default kit).
- **Call to action** (optional): "comment the word X and I'll send you Y". X is the word you type, or the AI picks one that fits the topic.
- **Context** (optional): free text about the media.

### Pipeline (`server/pro/reel.ts`)

1. **Analyse.**
   - For each clip, one frame per second of the whole clip (448 px, taken in one ffmpeg pass) goes to the vision model set in the AI agent tab, in windows of 40 frames per call, two calls at a time. Past 30 minutes the gap grows, to keep one clip at 1,800 frames. The model returns moments with a description, a 1-10 score and the subject's position. Moments that neighbouring windows both describe are merged, and the stronger one is kept. A 4-minute clip takes 7 calls and about 25 seconds.
   - Photos are analysed in batches of 12.
   - Clips of 8 s or longer that have sound are transcribed, so a soundbite can be kept with its own audio.
   - Results are cached per asset in `cache/<assetId>/reel-analysis-v1.json`.
2. **Plan.**
   - One text call (effort medium) writes:
     - the hook title;
     - the beats, each with a narration line or an on-screen line plus the moments to show under it;
     - up to 2 soundbites;
     - the call to action.
   - The context and the media are passed to the model as quoted data, not as instructions.
3. **Voice.**
   - Each line is spoken through Cartesia, 2 at a time (the plan's concurrency limit), with retries on a 429.
   - `speak(..., remember: false)` keeps a male or female voice from replacing your default voice.
4. **Assemble.**
   - Each shot is cropped to fill the frame around the subject, with an eased push in or pull out (1.10, or 1.16 for photos).
   - The shots fill each beat to the length of its narration line.
   - Captions: the narration words are timed in proportion to their length. The soundbites keep the transcript's timings.
   - Also added: the hook title over the first 2.65 s, a whoosh on each beat, a pop and a ding.
   - Music: an uploaded audio file becomes the background music, looped and ducked under the narration.
   - When the material is too short for the target length, the edit comes out shorter and says so, instead of repeating shots.

**What it needs:**
- an AI agent provider that can see images (Anthropic, OpenAI, xAI or OpenRouter);
- a Cartesia key, for narration.

**API:** `POST /api/projects/:id/pro/reel` with the options above returns a job. `GET /api/pro` lists the pro features.

### Google Photos (`server/pro/gphotos.ts`, `src/pro/GooglePhotos.tsx`)

Since March 2025 Google lets an app read only what the user picks in Google's own picker (the Picker API). In the auto reel, under the drop area, one button does the next thing needed:

1. **Set up (once):** the form shows the redirect URI for the address you are on. You paste the OAuth client ID and secret. They are saved in `data/pro-gphotos.json` (owner-only), or read from `GOOGLE_PHOTOS_CLIENT_ID` / `GOOGLE_PHOTOS_CLIENT_SECRET`. They are never sent to the browser.
2. **Sign in (once):** a popup goes to Google's consent screen (scope `photospicker.mediaitems.readonly`, offline access). The callback checks a one-use state, stores the refresh token, and closes itself.
3. **Pick:** the studio creates a session and opens `pickerUri/autoclose`: on a computer as a popup window centred over the studio, on a phone in a new tab (or the Google Photos app). Google forbids framing the picker, so it can't be shown inside the page. The browser polls the session until Google says the picking is done, closes the window, and lists the picks (with each one's size and whether Google has finished processing it). You can pick more than once.
4. **Download:** each pick becomes a tile at once, with a sharp thumbnail through `GET .../items/:iid/thumb?s=` (Google's `=wS-hS-c`, sized for the screen's pixel ratio). Two at a time, `import-item` jobs download each one straight from Google into the reel's project, with the bearer token and byte progress. Nothing goes through the phone. Videos come as Google's high-quality transcode (`=dv`, an MP4, not the original file). Photos come as the original with metadata (`=d`, without location). A video Google is still processing fails with a retry. The picked list is cached for 40 minutes (base URLs live 60). When the reel is made, or the dialog is closed, the sessions are deleted at Google.

### Narration: generated, or recorded by you

- **The check:** choosing narration with a generated voice calls `GET /api/pro/reel/voice-check?voice=&lang=` at once. Cartesia has no API for the remaining balance (its usage API reports spending only), so the studio asks for one short word of speech (`probeSpeech`, a couple of credits). The answer is ok, or `nokey`, `novoice`, `credits` or `error`; clear answers are cached for 10 minutes. With no credits or no key, the window turns narration off by itself, says why, links to Cartesia's subscription page, and offers **I'll record it**.
- **I'll record it** (`narration.voice: 'record'`): the AI writes the narration lines as usual, but no speech is generated. Each line gets the time it takes to say it at a relaxed pace, and the shots fill that time. The lines go on a hidden caption track named **Script**, one caption per line, for the voice-over recorder's teleprompter. Captions come from the script until a recording replaces them.
- **Out of credits in the middle:** the reel does not fail; it switches to the record mode and says so in its notes.

### Voice-over recorder (`src/pro/VoiceOver.tsx`)

"Record voice-over" sits at the top of the narration tab and under **...** in an open video on the phone. It records the mic while the video plays (a 3-2-1 countdown; from the playhead or the start; the video muted or at 20%), with a teleprompter that reads the **Script** track live (else the first visible caption track): the current line large with its words lighting up, a progress bar, the next line dimmed. Pause/Resume (Space), Re-record, Discard, Stop & save. The take becomes a mono WAV in the browser, uploads in chunks and lands as an audio clip on a **Voice over** track in one undoable edit: older voice-over in the range is cut out, generated Narration clips in the range are muted. "Update the captions from my recording" transcribes the take and replaces the captions in its range (never the Script). The reel puts Script below the visible captions, so "the caption track" (regenerate, style) never means the script.

### Google Photos in the editor (`src/pro/GooglePhotosImport.tsx`)

The same picker in the media tab (under "Upload files") imports straight into the open project, two at a time, with the same tiles and live card; the media list updates as each lands. On the phone, "Bring from Google Photos" (under "More options") makes a project, imports the picks, puts them on the timeline in order and opens it (cancel deletes the empty project).

### Drafts, time and errors

- What was uploaded is a draft (`localStorage` keeps the project id). Closing the window keeps it; the next time, the window offers to continue it (the media come back as uploaded tiles) or start over (the draft project is deleted).
- Before starting, the window says how long a reel usually takes (from the counts, the length and the narration); while uploading and building, it shows the time left at the pace so far.
- `post()` and `waitJob()` ride out a studio restart or a dropped connection (a job for up to ~2 minutes). An HTML page instead of data, for example Cloudflare's page while the studio restarts, is reported in words. Errors show with a plain sentence, the technical detail, Copy and Try again.

### The media tray and the wait (`src/pro/ReelMedia.tsx`, `src/pro/ReelEngine.tsx`)

- What is coming in right now shows large, each picture in a neon border that fills with its progress, and the card's own border shows the whole tray's progress.

- The reel's project is made with the first picked item, so local files upload at once too (one file at a time, each in 4 parallel pieces). Removing a tile aborts its upload or takes the asset out of the project (`DELETE /api/projects/:id/pro/reel/assets/:aid`). The shape is set when the reel starts (`POST /api/projects/:id/pro/reel/shape`), and the brand kit is applied then. Closing the dialog before making the reel asks, then deletes the draft project.
- A local video's tile is its first frame, grabbed once into a JPEG (720 px on the long side).
- The wait is one canvas drawn with requestAnimationFrame: the user's own thumbnails, a neon engine with two wings whose beat follows the stage, and a phone that fills with cuts. The stage comes from the job's progress (analyse < 0.555, story, narration from 0.6, assembly from 0.86). It costs about 0.3 ms a frame; it slows down under `prefers-reduced-motion`.

**Safety:** the token goes only to `*.googleusercontent.com` over https, and the picker address must be on `google.com`.

**Setup in Google Cloud:**
1. Create a project.
2. Enable **Photos Picker API**.
3. Set up the OAuth consent screen: External, Testing, and add yourself as a test user.
4. Create an OAuth client of type **Web application**. Add the redirect URIs:
   - `https://<your studio's address>/api/pro/gphotos/callback` (when the studio is reached through a tunnel);
   - `http://127.0.0.1:5177/api/pro/gphotos/callback`.

While the app is in Google's *Testing* status, its refresh tokens expire after 7 days, so you sign in again weekly. Selling the paid edition to other users needs Google's OAuth verification.

**API:**
- `GET /api/pro/gphotos/status`
- `POST /api/pro/gphotos/config`
- `GET /api/pro/gphotos/connect` and `/callback`
- `POST /api/pro/gphotos/disconnect`
- `POST /api/pro/gphotos/sessions`
- `GET /api/pro/gphotos/sessions/:sid`
- `GET /api/pro/gphotos/sessions/:sid/items`, which returns the count and each item.
- `GET /api/pro/gphotos/sessions/:sid/items/:iid/thumb?s=480`, an image.
- `DELETE /api/pro/gphotos/sessions/:sid`
- `POST /api/projects/:id/pro/gphotos/import-item { sessionId, itemId }`, which returns a job (its result is `{ asset }`).
- `POST /api/projects/:id/pro/gphotos/import { sessionId }`, which imports the whole session as one job.

## Saved editing concepts (`server/pro/concepts.ts`, `src/pro/Concepts.tsx`)

"Edit my Torah talks like this one." A concept is learned from a finished edit and repeated on the next video of the same kind.

- **What it holds:** steps (what to do, in order, in plain words) and rules (standing preferences), carried out by the AI agent; and a look applied directly, without the model: the frame (fit with a blurred background, or fill), the main captions' style and position, the brand kit and the watermark image (copied into `data/pro-concepts/<id>/`). Stored in `data/pro-concepts/concepts.json`.
- **Learning it:** the agent now writes what the user asked and every edit it made to `data/agent-log/<projectId>.jsonl` (the conversation itself is in memory and lost on a restart). "Save this video's editing as a concept" sends that log, a summary of the finished project and its look to the model, which writes a general concept (no times, ids or text that belong to one video), in the user's language. The user reads it, fixes it in plain words and saves. A project with no log is learned from the finished project alone.
- **Applying it:** the look is applied first (`phase: 'before'`), then the agent gets the concept's steps and rules as one message with `autoApprove` (the user asked for the whole run in advance, so the plan rules don't stop it), and when the run ends the caption style and position are applied (`phase: 'after'`).
- **Keeping it current:** after a concept ran, a correction the user gives the agent is offered back ("Update the concept?"); the model folds it into the steps or rules.
- **The agent:** MCP tools `list_concepts`, `apply_concept`, `apply_concept_captions`, `save_concept` and `learn_into_concept`, registered through `mcpExtensions` in `server/mcp.ts`.

**API:** `GET /api/pro/concepts`, `POST /api/projects/:id/pro/concepts/draft`, `POST /api/pro/concepts`, `PUT` / `DELETE /api/pro/concepts/:cid`, `POST /api/pro/concepts/:cid/learn {instruction}`, `POST /api/projects/:id/pro/concepts/:cid/apply {phase, lang}`, which returns `{applied, prompt}`.

## Depth titles: behind and in front of the speaker (`server/pro/depth.ts`, `src/pro/TextDepth.tsx`, `src/pro/DepthTitles.tsx`)

Titles that play behind the person (the head covers part of the words) or in front of them, the HyperFrames look. Built on what the public studio already has: the speaker's cut-out (`removeBackground` with `background: 'original'`: a transparent copy of the clip on its layer, the untouched original on a new layer right below) and text tracks drawn between video layers (`textBands` in `shared/renderText.ts`, the same in the stage and the export). No renderer change was needed.

- **Behind / in front, per title:** the inspector's text section has a "Depth" switch. Behind moves the title to a text layer between the cut-out and the original ("Behind the speaker", made when none is free); in front moves it to a text layer above every video layer ("In front"). When the video clip under the title has no cut-out yet, the background removal runs first as a job with progress, then the title is placed. A behind title is kept inside the cut-out clip's time (past it, the next clip on the speaker's layer is opaque and would hide it). An emptied "Behind the speaker" / "In front" layer is removed.
- **Auto depth titles:** a Smart tab card. The timeline is transcribed (shared cache with captions), the model from the AI agent tab picks 4-8 key phrases (1-4 words, copied as spoken) and each is matched back to its words (one-letter Hebrew prefixes and small re-spellings tolerated; a phrase not found in the speech is dropped), so a title appears when it is said (from 0.12 s before, for 1.6-3.2 s, never two at once). They alternate, starting behind; a phrase over something that is not the speaker goes in front. Behind: the big preset (`title` for Hebrew, Karantina; `display` for Latin, Anton) sized to about 88% of the width, placed where the speaker's head rises into it: the cut-out's alpha is read (48 px wide, `libvpx-vp9` decodes the alpha) a moment after the title comes in, and the band of rows in the upper half the person fills about a third of, with the head entering from below, wins (no silhouette: y 0.30, 0.27 in vertical); rising or popping in, fading out, with a slow 7% push. In front: a dark pill (`subtitle` preset), low (y 0.72, 0.66 in vertical) so the face stays clear, sliding or popping in, popping out, with a small sideways drift. With a brand kit on the project its colours and fonts are kept; only size, place and motion are set. The cut-outs the behind titles need are made first; if the background removal can't run (no Python / ONNX Runtime), the job fails before anything is added.
- **Shared rules:** `src/pro/depthCore.ts` (pure: where the cut-out is at a time, which clip would be cut out, a title's depth, which layer a title goes on), used by the server and the inspector.
- **The agent:** MCP tools `set_text_depth {projectId, clipId, depth: behind|front, quality?}` and `add_depth_titles {projectId, count?, language?, quality?}`, registered through `mcpExtensions`. They are edits, so the agent's plan / approval rules apply to them like to any edit.

**API:** `POST /api/projects/:id/pro/depth/:clipId {depth, quality?}` and `POST /api/projects/:id/pro/depth-titles {count?, language?, quality?}`, both return a job; the second's result is `{titles: [{clipId, text, start, end, depth}], behind, front, cutOut}`.

### Words that land (`shared/wordEffect.ts`, `server/pro/wordEffect.ts`, `src/pro/WordEffect.tsx`)

The words a speaker builds up to land one by one in metal when they are said, melt into a line, and the last one bursts out of it. At the top of the title panel; no AI model and no cost.

- **One drawing for both:** `drawWordEffect(ctx, t, spec, W, H)` is a pure function of time. The panel plays it live; the server sends its text into the sealed page of `motion.ts` (`drawFrames`), draws it frame by frame and encodes a VP9 WebM with alpha (`data/media/words-<hash>.webm`, reused for the same words, times and colours). It must stay self-contained: nothing from outside the function.
- **Plan (`planWords`):** 1-6 words of up to 24 letters, within 12 s. The last is the peak; a connector right before it (ובעיקר, אבל, but...) is drawn small and white. The peak holds 1.2-1.75 s, by when the next caption comes. Hebrew in Karantina, right to left; Latin and digits in Anton. A row that is too long becomes two.
- **Colour (`metal`):** gold, silver, or shades mixed from one colour. Default: the brand's main colour, else gold.
- **Place:** under the captions' line when they step aside, clear of them when they stay; moved sideways away from a corner logo. It does not look for the face: check, and move the clip if needed.
- **Captions and sounds:** captions between the first and last chosen words are taken out, the next one waits for the peak to leave; the originals are kept on the asset (`Asset.words`), so removing the effect puts them back. Deleting the clip like any clip does not (undo does). Three existing sounds, optional.
- **In the automatic edits (`server/pro/landing.ts`):** one text call reads the captions word by word and points, by number, at a build-up that ends in a point. The code then checks it: score 9 or more, 2-6 items (3 or more in a calm talk, where a pair is often a quotation), within 9 s, mostly shown, no bare "not", no repeated word, nothing over the hook, sources, graphics or end card. One per video, two over 75 s, often none. Chosen before the graphics (they keep clear of it), drawn last (the logo is in place). A failure leaves the edit without it. `taste.landing: false` turns it off; so does `fx: 'off'`. In a story from many clips it needs spoken narration or soundbites with captions. Test: `npm run test:landing`.
- **API:** `POST /api/projects/:id/pro/words-effect {words: [{text, t0?, t1?}] | [text], after?, color?, place?, hideCaptions?, sounds?, replace?}` returns a job (`{clipId, start, end, words, captionsReplaced}`); without times the words are found in the captions. `DELETE /api/projects/:id/pro/words-effect/:clipId`. MCP: `add_word_effect`, `remove_word_effect`. Test: `npm run test:words`.

### Ready animations (`shared/anim.ts`, `server/pro/anim.ts`, `src/pro/Anims.tsx`)

Eight kinds: `title`, `counter`, `part`, `bars`, `versus`, `checklist`, `name`, `quote`, each in five looks: `giant`, `paper`, `blocks`, `sport`, `hand` (`shared/looks/`, shared helpers in `shared/animKit.ts`). Free, no AI model, no outside library. The rules of the looks: [animations.md](animations.md).

- **One drawing for both,** as in words that land: `drawAnim(ctx, t, dur, spec, look, colors, W)` is a pure function of time. The kit and each look must stay self-contained: their source goes into the sealed page (`animCode`). The panel plays it live; the server draws it in the sealed page and encodes a WebM with alpha (`data/media/anim-<hash>.webm`, reused for the same input). Change `VERSION` in `server/pro/anim.ts` when the drawing changes. `cleanAnim` is the only way in: it checks and trims every field.
- **Place (`layAnim`):** tries places and sizes and takes the cheapest by what it would cover: faces (`detectFaces`, only ones that stay about where they are), captions, titles, logos, other animations and writing burned into the footage (`server/burned.py`). Without Python and OpenCV no faces and no burned writing are known.
- **Behind the speaker** (`behind`): `ensureCutouts` cuts the speaker out of the clips in that stretch, and the animation goes on a track right below the cut-out. The words shrink to the room above the head.
- **Edges:** a look may draw outside its box while it enters and leaves, so the canvas is larger than the box (`animBox`).
- **Changing one** (`replace`) keeps its start, position and width unless `place` changed. What was written is on the asset (`Asset.anim`), with its sound clips, so they leave together.
- **In the automatic edits (`server/pro/animPick.ts`):** one text call points at a moment; `cleanPicks` then refuses a number that was not said in that stretch, a text whose words were mostly not said, a score under 8, and anything over the hook, sources, graphics or end card. Often none. The preference is `anims` (on by default).
- **API:** `POST /api/projects/:id/pro/anim {kind, look?, behind?, hot?, ...fields, start?, seconds?, color?, place?, sounds?, replace?}` returns a job (`{clipId, start, end, kind, x, y}`). `DELETE /api/projects/:id/pro/anim/:clipId`. MCP: `add_animation`, `remove_animation`. Test: `npm run test:anim`.

## Later

- **Comment automation.** Sending the promised file to whoever comments the word happens outside the video, for example with ManyChat or Meta's API.
