# What's new

## 0.28.0 · 2027-01-01

**Animations with character**

- **Five looks** (`shared/looks/`, `shared/animKit.ts`) replace the first design, which looked like every other template: `giant` (bare poster type), `paper` (cut and torn paper), `blocks` (solid 3D blocks), `sport` (slanted boards) and `hand` (drawn with a marker). Each has its own type, colours and way of moving. Why they look as they do: [docs/animations.md](docs/animations.md). A brand's colour replaces a look's main colour.
- **Two more animations:** `title` (a sentence that lands large, one word in colour) and `part` (so many out of so many). Eight in all, each in every look.
- **Behind the speaker** (`behind`): the speaker is cut out on your computer and the words stand behind them. The first time in a video takes minutes.
- **Writing in the footage is not covered** (`server/burned.py`): burned-in captions and news straps are found and avoided. Needs Python with OpenCV, like finding faces; without it nothing is found and the rest works.
- **The panel** plays the animations over a picture from your own video, and lets you choose the word that stands out.
- **The automatic edit** chooses one look for the video by its tone.
- **Each one builds to its point:** in a chart the longest bar grows last, alone; a comparison strikes the old fact out and then marks the new one, which is as large as the names; the last tick of a list is the big one; in a quote only the line that matters is marked.
- Real motion blur, 60 frames a second in a 60 fps project, and frames drawn on several pages at once.
- **For agents:** `add_animation` takes `look`, `behind`, `hot`, `n` and `of`.
- Animations made with 0.27.0 stay as they are until they are changed.
- New fonts, all under the Open Font License: Frank Ruhl Libre, Gveret Levin.

## 0.27.0 · 2027-01-01

**Ready animations**

- **Six animations** (`shared/anim.ts`, `server/pro/anim.ts`, `src/pro/Anims.tsx`): a number that counts, a growing bar chart, two things side by side, a ticked list, name and role, and a quote written word by word. Choose one, write the words, watch it move in the panel, and add it at the playhead. Hebrew runs right to left. Words, colour, place and time can be changed later, and the animation stays where you dragged it. Free: drawn on your computer, with no AI model and no outside library.
- **It looks before it lands:** faces, captions, titles, logos and other animations at that moment are avoided. When there is no free place at all, it takes the one that covers least.
- **In the automatic edit** (`server/pro/animPick.ts`): one animation, two in a long video, when a number, a list or a comparison is said. Code checks the choice against the transcript: a number that was not said is never shown, and a list is ticked when each line is said. Turn it off in the preferences (`anims`).
- **Phone:** in the three dots above a video.
- **For agents:** `add_animation`, `remove_animation`; `POST /api/projects/:id/pro/anim`.
- Fixed: an AI answer with something after its JSON no longer loses the words that land or the animation (`firstJson`).
- `npm run test:anim`.

## 0.26.1 · 2026-12-31

**Captions from YouTube**

- **SBV subtitle files** (`parseSubtitles` in `shared/ops.ts`), the format YouTube Studio downloads: accepted by the upload button, by dropping the file on the window alone or with the video, by `POST /api/projects/:id/captions/import` and by the MCP tool `import_captions`. Before, only SRT and WebVTT were read and an SBV file was turned away. Asked for by a user.
- `npm run test:subs` covers it.

## 0.26.0 · 2026-12-31

**Real footage for a finished video, and channels that inspire**

- **Upgrade a finished video** (`server/pro/upgrade.ts`, `server/pro/footage.ts`, `src/pro/Upgrade.tsx`): the studio listens to the video and looks at it, decides where the viewer misses the real thing, searches for it, and lays it over the line that speaks of it. It works on filmed videos and on animations. Drawings made in code can fill a line that has no footage. The sound, the length and the video under it are untouched, you choose what goes in, and one press takes everything out. What could not be found is listed, never replaced by something similar.
- **Burned-in subtitles** that new footage covers are written again over that part only.
- **Only footage that may be used:** public domain, CC0, CC BY and the free stock licences. Share-alike, non-commercial and unknown licences are left out of automatic use. The source and the credit line stay with each file.
- **Wikimedia Commons, NASA and iNaturalist** in the free footage tab (`server/stock.ts`): real video and photos with no key, and photos of animals and plants. Wikimedia allows few requests a minute, so answers are kept for a day and automatic work waits as long as it asks.
- **A video that explains, from an idea** (`server/pro/explain.ts`): ask how or why something works and the studio reads the encyclopedia's articles, writes one idea in a sentence, and gives every sentence a picture: real footage where the thing can be filmed, an animation drawn in code where no camera can go. A number that is not in the sources is not said. Before, such a request came out as a tour of the subject that explained nothing.
- Other videos from an idea look for real footage of the thing itself when official films are missing or few (`evidence` in `footage.ts`).
- **Inspiration channels** (`server/pro/results/inspire.ts`, `src/pro/Inspire.tsx`): add YouTube channels you love by a link to the channel or to any video. The studio reads their public feed and compares each video with that channel's own middle video. One that is far above it, and still growing, raises a flag on the home screen with one question. "Make our own" writes an original script with what to show and what to check first; a copy of the title is turned away. "Make the video" starts the edit.
- The AI reads titles, descriptions and cover pictures, not the videos themselves, and the screen says so. YouTube only: Instagram and TikTok do not let the channels of others be read.
- **Phone:** both are there, in the menu and in the three dots above a video.
- **For agents:** `find_real_footage`, `place_real_footage`, `inspiration_channels`, `inspired_video_idea`; `search_stock` takes `commons`, `nasa` and `inaturalist`.
- `npm run test:upgrade`, `npm run test:explain`, `npm run test:inspire`.

## 0.25.0 · 2026-12-30

**One video for every place, light and clothes, and a menu on the phone**

- **Several places at once** (`shared/destinations.ts`, `src/components/DestPick.tsx`): the places are ticked, not chosen one at a time. Places of one shape share a video and get a file each; both shapes give two versions. One length for all, by the shortest maximum.
- **More places after the edit** (`src/components/Versions.tsx`, `server/pro/variant.ts`): tick YouTube on a finished Reel and a wide version is made, with the cuts, captions, titles, music and effects kept. Versions know each other (`twin`), one button makes the other one again after changes (it asks first, because hand changes there are replaced), and all the files are saved together. Nothing is deleted by unticking a place.
- **Framed for people:** in a wide version, tall footage with a face in it stays whole over a blurred copy of itself; before, silent shots were cropped through the head. Words that stand one above the other keep their distance (`spaceTexts`).
- **AI edits of the footage** (`server/pro/aiEdit.ts`, `src/pro/AiEdit.tsx`): light, a top, trousers, the background, or your own words. It runs through the Higgsfield CLI you are signed in to, with your own credits; the studio holds no key. The model follows the source frame by frame, so lips stay with the voice. Parts of up to 14.5 seconds, only what the video shows, four at a time. The price comes first, the original sound is put back, and the original footage is one press away. Owner only.
- **Phone:** a menu button on every screen (`src/mobile/Nav.tsx`). Choosing a place of another shape while saving used to reshape the open video; now it makes a version.
- **For agents:** `get_versions`, `set_destinations`, `refresh_version`, `plan_ai_edit`, `ai_edit_footage`, `undo_ai_edit` (134 MCP tools); `edit_for_me` takes `dests`. `GET/POST /api/projects/:id/versions`, `POST .../versions/refresh`, `GET/POST/DELETE .../pro/ai-edit`.
- `npm run test:places`.

## 0.24.0 · 2026-12-30

**No repeats, no flashes, made for where it goes, with a cover**

- **Nothing is shown twice** (`shared/ledger.ts`, `server/pro/reel.ts`): the automatic edit keeps a ledger of the seconds of every file it has shown and never picks them again; before, one comparison repeated 110 of 226 seconds. Every clip with a sharp moment gets a place. When nothing new is left the video is shorter, and a note says so. `checkTimeline` reports repeated seconds and unused files.
- **A long line of narration gets several shots:** more than 3.2 seconds, or a clip with no unseen part that long, is shared by unseen parts of the clips that may stand for it. One shot used to be stretched over it and start again from seconds already shown.
- **Black parts of official footage are left out** (`blackParts`): trailers open, end and breathe in black, which looked like a black flash in the edit. Only in fetched footage; a dark moment you filmed stays.
- **No flashes:** the white flash between beats is gone (a sound stays). Holes shorter than a frame and a half between shots are closed in every automatic edit and export (`sealGaps`). In the player the last picture stays up until the next video has one (`src/components/Stage.tsx`).
- **Where it goes, chosen first** (`shared/destinations.ts`, `src/components/DestPick.tsx`): Reel, Story, TikTok, Shorts, YouTube, LinkedIn or X, with the usual lengths of each, remembered for the next video. A length written in the request counts too. The networks change their limits; the ones used were checked on 30.12.2026.
- **The length is kept** (`fitPlan`): a plan that runs over is written again once, then shortened, before anything is recorded. The pace of each voice is measured and remembered (`data/voice-pace.json`), and a narration that still runs long is sped up by at most 12%. A narration the creator records is planned at their own, relaxed pace (40 seconds asked once came out as 73).
- **A comparison shares scarce footage** (`shareFootage`): when a product has less footage than it is spoken of, each of its lines opens on a new shot and goes on with its key words, huge, on a moving backdrop in the brand's colours. Before, the same few seconds came round again.
- Lengths from 10 seconds to 15 minutes, or as needed.
- **The file fits:** each preset knows the biggest file its network takes, sets its bitrate by the length, and encodes again if it is still too big. The result says when the video is too long there. New presets: `story` and `linkedin-wide`.
- **Both shapes** (`server/pro/variant.ts`): `shapes: "both"` gives the same edit in 9:16 and 16:9 as two projects, each shot framed again around what matters in it.
- **Covers** (`server/pro/cover.ts`, `src/components/Cover.tsx`): a sharp frame of the footage, a two-line title, the brand's colours and logo, four looks, 9:16 or 16:9. No image model or key is needed. A ready request for an image model of your own, and a place to bring the picture back. The automatic clips use the same covers. The button is in the save window from the start.
- **For agents:** `make_cover` and `set_cover` (128 MCP tools); `edit_for_me` takes `dest`, `length`, `shapes` and `cover`. `GET/POST /api/projects/:id/cover`, `POST .../cover/title`, `PUT .../cover/file`.
- **Phone:** one row of player controls, one page that scrolls, an error that is one card. Fixed: a blank button beside the request box, and a full screen button on iPhones, which have no full screen for a page.
- **Safe with files from outside:** a cover brought in is read only when its first bytes are a real PNG, JPG or WEBP, and `set_cover` takes a file path only from an agent on the computer itself.
- `npm run test:goal`, `npm run test:cover-safety`.

## 0.23.0 · 2026-12-30

**The shape you asked for, and your request goes to any agent**

- **Tall or wide, chosen in the open** (`src/components/ShapePick.tsx`) in the new video window and in "Edit for me", remembered for the next video. Before, the first file decided silently.
- **The words count** (`shared/shape.ts`): "9:16", "for Reels", "not 16:9" in a request move the choice. The server, `edit_for_me`, `make_video` and `auto_edit` read them too when no `aspect` is sent.
- One wide video among tall ones no longer makes the result wide: only footage that is all wide does.
- **Fixed, changing the frame shape** (`reshapeProject` in `shared/ops.ts`): shots with keyframes were skipped, so a 16:9 edit turned to 9:16 kept a band in the middle or a crop far too tight. Every full-frame shot is now fitted again around what matters in it, and its zoom keeps its strength. Pictures in a corner stay. Automatic edits save that point on each clip (`focus`). Filling the frame is the default; "fit" is one press away.
- **Copy for Claude or another agent** (`src/components/CopyForAgent.tsx`): the request with the video's name and id, ready to paste. With no AI connected it is the main button; after a failure the words go back in the box. `POST /api/projects/:id/handoff` takes `agent: "any"` with `how: "copy"`.
- **Fixed, cut off:** the AI panel on a low screen, the scenes' words, the list of tools, the name of the video.
- `npm run test:shape`.

## 0.22.0 · 2026-12-30

**What to post next, from what worked for you**

- **A new tab in Results: "What to post next"** (`server/pro/results/next.ts`, `src/pro/NextUp.tsx`), also from the home screen and the phone. The studio reads what each published video was about and how it was told, compares every subject with the creator's own usual, and proposes up to six ideas: a title, the first sentence, how to film it, and the creator's own videos it is built on.
- **The numbers are counted, not written by the model.** An idea stands only when at least two real videos of the creator, together, did better than usual; at most one idea is a test, and it says so. Beside it: how the whole subject did, so its few best videos do not look like all of it. A difference is called clear only when it is unlikely to be luck.
- **It learns:** "Save to film" keeps an idea and, when it is posted, shows its result. "Not for me" is remembered. An open box steers the next ideas.
- Headlines from an open news feed in the subjects that work, each with its link. They are not verified.
- An account disconnected while ideas are being worked out stops the work, and nothing made from its posts is kept. The chat inside the editor cannot start this work.
- At least 20 videos that are a week old are needed. YouTube videos are included only after its extra terms are accepted.
- **For agents:** `what_to_post_next` and `mark_idea` (126 MCP tools). `GET/POST /api/pro/results/next`, `PUT /api/pro/results/next/:id`.
- **Fixed, project list:** a customer with a login no longer gets the AI cost of their projects; one card never holds the projects of two people; a damaged project does not take the list down; a broken timeline is not saved.
- `npm run test:next`.

## 0.21.0 · 2026-12-30

**Each video is one card**

- **The project list as videos** (`server/shelf.ts`, `src/components/Shelf.tsx`), the same on a computer and on a phone. Projects made from the same footage are one card with its versions inside: the same file sent up again, an automatic edit, a short clip. A shared opening or logo film does not join two videos.
- **Filters** by customer (brand kit) and by date, and search in the names of all versions.
- **By hand:** join with another video, give a version its own card, rename, set the customer, hide. All of it is kept in `data/shelf.json`; no project file is changed.
- **The picture** is a moment of the footage itself (`GET /api/projects/:id/poster`), not B-roll, a logo or an end slide.
- An empty project that is more than an hour old is off the list, behind "hidden projects".
- The menu beside the project's name shows the versions of the open video, then other videos.
- A project made from another one remembers it (`from`).
- **For agents:** `list_videos` and `organize_videos` (124 MCP tools). `GET /api/shelf`, `POST /api/shelf/join|split|hide|name|client`.
- `npm run test:shelf`.

## 0.20.1 · 2026-12-30

- To the start and to the end of the video in one press: the two buttons were hidden when the bar under the video was narrower than 1040 px, in windows up to 1500 px, and in the simple view. They are now always shown, beside the frame buttons, and the phone has them on both sides of its bar.
- `Home`, `End` and the buttons take the timeline along.
- Three outside packages (`cross-spawn`, `ws`, `hono`) moved to versions without the security holes published for them. `npm install` brings them.

## 0.20.0 · 2026-12-30

Updates and save points, from inside the studio.

- **Update and backup** (side menu, and the bottom of the phone screen): is there a newer version, what changed in it, and one button that installs it. Works for a git clone and for a downloaded ZIP.
- **Save points**: by hand with a name, once a day when something changed, and before every update. Going back returns the version that ran then; returning the projects too is a choice. Media files are never copied or touched, and a save shares unchanged files with the one before.
- **Automatic updates**, off by default: only after 20 minutes with no work and nothing being made.
- `npm start` now runs `scripts/studio.mjs`, which stays outside the studio so it can replace it. A version that does not build or start is taken back to the one before.
- Files changed on this computer are never run over: the update waits and names them.
- Four MCP tools: `check_for_update`, `save_studio_state`, `update_studio`, `restore_studio_state` (122 in all). For the owner only; a customer cannot reach any of it.

## 0.19.0 · 30 December 2026

**Pull an edge and the cut seconds are back**

- **Pulling an edge** (`trimLinked` in `shared/linked.ts`): either edge of a video or audio clip brings back what was cut from its file. Free time beside it is used first, then everything after moves right on the same layer, with what sits on it. The start of the first clip grows too: the view stays with the hand. The edge catches where all that was cut between two pieces is back (`restorePoint`).
- With **Close gaps** on, a shorter clip closes the time it leaves. Captions and sounds of the part that is cut off go with it, and return when it is pulled back (`aside` on the clip).
- The picture at the edge and the seconds added or taken off show while pulling. A clip too short for handles gets them outside it once it is picked.
- **Picking:** `Shift`+click is a run, `Ctrl`+click is one more or one less, `Shift` or `Ctrl` with a drag draws a box from anywhere. There is always empty room under the last layer. In the captions list, drag along the times.
- **For agents:** `trim_clip` with `push` works on both edges and moves captions and sounds along (`linked`, `ripple`).
- Fixed: the footage is the layer that covers the most time, not the lowest one, so a clip put on another layer no longer keeps captions from following. Dragging right near the left edge rolled the timeline left.

## 0.18.0 · 30 December 2026

**A timeline that works the way you expect**

- **Copy, cut, paste** (`Ctrl+C`, `Ctrl+X`, `Ctrl+V`, `Ctrl+A`, and the right-click menu). A paste goes in at the playhead: the clip there is split and the rest moves right.
- **Together** (`shared/linked.ts`): captions, sounds, titles and pictures that sit on a piece of footage are copied, moved, pushed and deleted with it. Music, and anything longer than the footage, stays. A switch in the toolbar turns it off.
- **Dragging** scrolls the timeline at its edges, and the clips in the way move aside while the clip is still in the hand. One undo step.
- **Picking several:** `Ctrl` or `Shift` + click anywhere on a clip, a box drawn on an empty place, and the same in the captions list.
- **Recording a narration:** "My pace" moves the words with the voice and waits in silence, with speed and line controls. A take can be fitted to the video's length. The microphone and the record button are bigger and the first use explains itself.
- **A refused key** says which service it belongs to and links to the page where its keys are made, or where its credit is topped up (`shared/keys.ts`).
- **Keys from Infisical** (`server/vault.ts`): with a machine identity in the studio's environment, the connect window looks for keys by name, asks each service whether they work, and connects the one the owner approves. Only the key's place is saved (`data/vault.json`), never its value. `GET /api/vault`, `POST /api/vault/find`, `POST /api/vault/connect`, for the owner only.
- **For agents:** `copy_clips` (118 MCP tools); `insert_clip`, `move_clips` and `delete_clips` take `linked`.
- Fixed: a short message at the bottom blocked clicks on the timeline. A recording longer than the video was cut off.
- `npm run test:linked`, `test:pace`, `test:vault`.

## 0.17.0 · 30 December 2026

**Upload, choose, get the video**

- **One screen for a new video** (`src/flow/NewVideo.tsx`), the same on a phone and a computer, with no studio behind it: the file goes up, and meanwhile one choice, **Captions** or **Advanced edit**. The work starts by itself when the upload ends, and the finished video opens with "Save". Work that is running is found again when the video is opened.
- **Advanced edit:** a switch each for silences, cutting to the essence, B-roll, music, effects and sounds, narration, several short videos, and your own pictures. They hold for this edit only (`POST /pro/auto` and `edit_for_me`: `silences`, `shorten`, `music`, `effects`, `captions`, `brand`, `narrated`).
- **Brand:** one brand is ticked and can be taken off, several are a choice, none means no question. For captions it sets their look and the logo.
- **Media library** (`server/library.ts`, `src/flow/Library.tsx`): every file that was sent up, also after its project is deleted. Use it for a new video, add it to a project, or delete it. `GET /api/library`, `DELETE /api/library/:id`; `POST /assets/reuse` needs only `assetId`.
- **Captions** are proofread from the context when an AI is connected (`proofread: true`), and take `brandId`.
- **The computer's home screen:** upload, or the library. The idea box and the empty project are one line below.
- **Phones:** labels are centred, the player has one height on every screen, the main button does not move. A phone is known by its browser, so a folding phone that is open stays in the simple screen; "Full editor" holds for one load.
- **For agents:** `list_library` (117 MCP tools); `generate_captions` takes `proofread` and `brandId`.
- Fixed: another edit of a video that already holds an edit is made beside it.
- `npm run test:library`.

## 0.16.0 · 29 December 2026

**Only captions, and no second upload**

- **Captions first:** after an upload the first choice is "Only add captions", which leaves the video as it was filmed. Then "Edit it for me", and "several short videos" for a video of a minute or more. The computer's home screen has the same choice.
- **Your voice stays:** one video in which someone speaks is never made into a story that mutes them (`autoPlan`, `want: 'one' | 'clips' | 'reel'`). A talk of up to ten minutes can be edited whole into one video. When nobody turns out to speak, it is edited as pictures and music.
- **Pictures while you talk:** none, found by the studio (official footage, then free stock whose licence allows it, each candidate looked at before it is used), or your own, which are looked at and placed under the line they fit. When nothing fits, the result says so.
- **Narration is a choice** for a video made from many clips, and off by default when people speak in them.
- **No second upload:** the list of videos that already came up (`GET /api/uploads`, `POST /api/projects/:id/assets/reuse`). Picking the same file again is recognised from its size and three samples of its body, because a phone rewrites part of the header each time. A cut-off upload carries on, for three days. The screen stays on during an upload where the browser allows it.
- **After the edit:** what can be fixed is written on the screen, with the edit's notes.
- **For agents:** `list_uploads`, `reuse_upload` (116 MCP tools); `edit_for_me` takes `want`, `broll`, `own` and `narration`.
- Fixed: "Full editor" on a phone was remembered for good. It now holds for the visit, with a button back.
- Fixed: finished work was forgotten when the studio restarted, so a phone that woke up later was told the edit had failed. It is kept in `data/jobs.json`.
- Fixed: a word the transcription split in two (`צ` `'יטה`, `1` `.75`, `ב` `-12`) is one word again (`shared/splitWords.ts`).
- Fixed: the automatic edit never saw JPEG photos (seeking to 0 in a JPEG gives no frame), so they were left out of a story made from many clips.
- `npm run test:again`.

## 0.15.0 · 29 December 2026

**The timeline: move several things together** (asked for by a user)

- **Several clips:** `Shift` or `Ctrl` + click picks more clips, on any layer; drag one and they all move by the same time. Where there is room they slide. Landing on other clips, or passing over one, they go in between and the clips after them make room, so nothing overlaps. Before, the drag moved only the clip under the pointer. Clicking a picked clip again with `Shift` takes it out.
- **Several keyframes:** the same, on one clip or many. They stop together at the edge of a clip and never land on another keyframe. `Delete` removes all that are picked.
- **Taller timeline:** the bar above it goes up almost to the top bar (it stopped 380 px short of the window's height, now 270 px).
- **Close a shared gap:** a time that is empty on every layer is striped, with a button on the ruler. One click moves everything after it left, on all layers together, range marks included.
- **For agents:** `move_clips`, `move_keyframes`, `close_gap` (114 MCP tools), and the same operations over REST.

## 0.14.0 · 28 December 2026

**On the phone: upload, choose, done**

- After an upload there is one question and nothing else on the screen: **Edit it for me** or **Only add captions**. The tabs come after it.
- The finished edit opens by itself, says it is ready and offers one button to save it. Several videos from a long talk are numbered.
- An edit can be left and found again: the job carries `auto` (the project it was started on), the list says "being edited", and opening the project shows that edit instead of starting another.
- "Edit for me" (phone and computer) says what will happen, asks whose video it is only when there are several customers, and starts. Context, shape, ending and preferences are under "Change something before starting".
- Plain words everywhere on this path, including the progress messages. One word per tab, three shapes to save in, no unexplained icons.
- `shared/names.ts`: a name a camera made up (`IMG_4021`, a GUID) is shown as its day and hour. Stored names do not change. `npm run test:names`.
- Fixed: a short video could come back with an error instead of an edit, when the model judged it unfit (it stopped mid-sentence, or had a long pause). A short video is now always edited whole.
- Fixed: the chosen customer was white on white; a video filmed sideways was edited tall by default; a Hebrew name that opens with a Latin word read in the wrong order.

## 0.13.1 · 28 December 2026

- **Loudness:** every export is measured and moved to about -14 LUFS, the level the networks play at (`server/loudness.ts`). One gain for the whole mix, so the balance between speech, music and effects does not change; a limiter keeps peaks under -1.5 dBTP before encoding. Silence and room noise are not raised.
- `loudness: 'keep'` (REST and MCP `export`) leaves the mix at its own level, for further editing elsewhere.
- Fixed: long videos made from an idea came out about 6 LU too quiet.
- `npm run test:loudness` exports quiet, loud, partial and silent projects and measures them.

## 0.13.0 · 28 December 2026

**A video from an idea is now a real review**

- It researches first (`server/pro/research.ts`): the makers' own sites and published reviews. Facts, opinions and a comparison table come only from what those pages say; a number that is not on a page is dropped.
- Official films and pictures from the product pages are the footage. They belong to their makers, and the result says so: check that your use is fine before publishing.
- Comparison cards (`server/pro/cards.ts`): two products side by side, one big number, the good and the bad, the full table. Values come from the researched table, never from the script.
- Two and a half to three minutes in 16:9 and a minute and a half in 9:16.
- When your own voice cannot speak (no key, no credits), a stock ElevenLabs voice reads it, and the result says so. `STUDIO_NARRATOR_VOICE` picks another one.
- Fixed: a brand's logo counted as footage, so a video whose footage could not be fetched came out as twelve seconds of logo. With too little footage or too few facts it now stops with an explanation, before music is paid for.

**The editor**

- Dark and a wide menu by default. "Advanced" opens beside the menu instead of pushing it.
- Fixed: "Edit for me" and an active tool turned white on white under the pointer in the light look.
- The top bar stays on one line with the wide menu.

## 0.12.1 · 28 December 2026

- **Licensing:** docs/LICENSING.md says who owns the code and what each third-party part allows. The contributor agreement (version 2) also covers a sale or transfer of the project. `npm run test:rights` checks the authors and the packages before every publication.
- `STUDIO_GPL_MODEL=off` leaves out background removal, the only part that uses a GPL model.

## 0.12.0 · 28 December 2026

**Finer control.** The first five come from ideas of [@oneguy9](https://github.com/oneguy9), written for the current code. Thank you.

- **Exact speed:** type any percentage from 10 to 800 next to the speed buttons (idea: #13).
- **A longer clip can push:** hold Shift while dragging a clip's end and the clips after it move along; a gap before them is used up first, and nothing is ever covered or removed. `trim_clip` takes `push` (idea: #16).
- **The sound fade follows the transition:** dragging the fade handle of a clip with a transition changes both. A fade set by hand stays its own; double-click the handle, or send `fadeIn: null`, to link them again (idea: #17).
- **Sound quality in exports:** AAC at 320 kbit/s in high quality (192 before), 192 in medium, 128 in draft. Networks other than YouTube stay at 192 at most. `audio: 'lossless'` writes ALAC (idea: #18).
- **The exit animation has its own length:** `animOutDuration`, and two sliders in the title's settings (idea: #20).

**For contributors**

- Signing the CLA works again. GitHub no longer runs `pull_request_target` on public repositories by default, so the check never asked anyone to sign, and a signature had nowhere to be saved. It now runs from the signing comment itself.

## 0.11.0 · 28 December 2026

**A guide and versions**

- **Side menu → "Guide and what's new":** every feature, where it is, whether it needs connecting, a button that opens it, and what changed in each version. A dot marks a version you have not read about.
- The same list is written to docs/FEATURES.md (and in Hebrew), and a test fails when something in the menus is missing from it. How versions are made: docs/RELEASING.md.
- Versions 0.7.0 to 0.10.0 were given their numbers afterwards, by the date of the work.

**Words that land**

- **Title → Words that land:** press up to six words of what is being said, and they land in sculpted metal exactly as they are said; the last one bursts out big. Gold, silver, the brand's colours or any colour. It plays in the panel before you add it, keeps clear of the logo, and takes a few seconds, with no AI and no cost.
- **The captions that say the same words step aside** and come back exactly when the effect is removed there. Words, colour and place can be changed later.
- For agents: `add_word_effect` and `remove_word_effect`.
- **The automatic edit places it by itself**, on the strongest build-up of the video, only when there is one, clear of the hook, the graphics and the end card. A switch in "My taste" turns it off.

**Stories from many clips stay on their subject**

- A clip that has nothing to do with the story (another pet, another person) is no longer used to fill a short line.
- Hebrew titles no longer show the vowel marks that are written for the voice.

**Exports that do not freeze**

- With many blended layers on a busy computer the encoder could lock itself, and the export stayed at the same percent for ever. It is now noticed, stopped and run again by itself.

**Automatic edits without an API key**

- **AI agent tab → "Who thinks in automatic edits":** the automatic edit, clips, translation and checks can think with your own GitHub Copilot or Codex, signed in on this computer, instead of a key. Off until you choose one. They can only answer: every tool is switched off.

**An editor you can find your way in**

- **Every everyday tool by its everyday name**, beside the video in the simple view: ask the AI, cut, captions, title, music, my files, narration, free footage, logo. Nothing switches the view behind your back.
- **Cut in plain words:** remove the beginning, the end, a part from the middle, or all the silences. Undo is a button at the top.
- **A larger video, and sizes you can pull:** drag the corner of the picture, the bars between the parts, or the edge of the menu. "Enlarge" clears everything aside in one press. A panel used to stop at a quarter of the window however far it was dragged.
- **Music** starts with a song from the computer or a free one; it held short effects only.
- **Heat maps** in Users and usage: where people press on each screen, and where they press and nothing happens.

**Yours to use: colours, text size, and everything the usability test found**

- **Personalise:** interface colours (six sets, or any two of your own, always kept readable), a black, graphite, night-blue or light page, text size on a slider, the interface font, language, and which editor opens first. In the side menu, live, kept in the browser, one press back to the defaults. The video itself never changes.
- **Customers with a private entrance:** each customer signs in with their own link (or their Cloudflare Access email) and sees only their own videos. See docs/REMOTE.md.
- **Errors in plain words**, with the button that fixes them. The technical text is under "Details".
- **What is missing is said first:** the home screen says when AI or transcription is not connected, and connects it in one small window.
- **Uploads:** the browser warns before you leave, and after a reload the studio says what came in and takes the rest. A damaged file leaves no empty project.
- **Clips from a talk** gives clips, also from a short recording; the edit step is ticked only after an edit; captions have a button in the simple view; projects are deleted from the home screen.
- **On the phone:** one player with a line to drag, and failures where you can see them.
- **Export works with ffmpeg 6** (Ubuntu 24.04), where it always failed.
- **On a laptop** the settings panel fits and the preview is larger. First visit follows the browser's language.

**Agents that see, and work sent to them and back**

- **Eyes:** `look_at_video` and `look_at_media` give an AI agent pictures of the finished frame, so it checks its own work. The built-in assistant has them too.
- **Send to Codex, Claude, GitHub Copilot, Grok or Muse** from the AI tab: the agent opens with your request, edits the open video on your own plan with it, and reports back next to the video with its changes to review.
- **The way back:** `send_to_studio` turns files or links an agent made into a project on the timeline, in one step.

**Results** (see docs/PRO.md)

- What happened to every published video, read from Instagram and YouTube: views, saves, watch time, when people left, how it was edited, and what worked for you. X is off by default because it charges for reading.

**Fixed**

- Black flashes at cuts.
- The studio starts again by itself when it goes down (Windows).

## 0.10.0 · 21 December 2026

**Customers and styles** (see docs/PRO.md)

- A customer's logo, colours, captions and end slide are set once; every video comes out in their look. A project's design can be saved as a style.
- Proofreading of the transcript before the captions, with the customer's own words.

**A story, not only a cut**

- The strongest line opens the video, then the talk's essence in order; a fast pace by default; a "reply to a question" card.
- Motion graphics made in code for what is said, and B-roll under the lines that name it.
- The face in the centre, smooth cuts, quieter music.

**Free on your computer**

- Everything that runs locally is free and open source, automatic edits included.
- Every feature is an MCP tool.
- Self-hosted, anonymous product analytics, only after consent. See docs/PRIVACY.md.

**Fixed**

- The full editor and the windows fit a phone.

## 0.9.0 · 20 December 2026

**A home screen and a simple view**

- A home screen that starts a video and finds one, and a side menu in the order of the work.
- The simple view: the video, its scenes, and the assistant beside it. One button switches to the full editor.
- The four steps of the work at the top: upload, edit, watch and fix, save and share.
- Accessibility settings: text size, high contrast, less motion, larger buttons.
- Captions from a subtitle file (.srt or .vtt).

**Fixed**

- English words inside Hebrew captions run left to right, and words the transcription invented are dropped.
- Signing in through Cloudflare Access no longer lands on the token form.
- Project values can no longer inject ffmpeg filters.

## 0.8.0 · 17 December 2026

**Edit for me** (see docs/PRO.md)

- One button for any upload: many clips become one story, a talk becomes clips, and a video of someone talking becomes a finished one, in the creator's taste. "My taste" keeps the rules every automatic edit reads.
- A video from an idea alone, with official footage and logos brought by the studio.
- Usage and costs of every project and every AI run.
- Transcription on the GPU in batches: a 31-minute talk in 53 seconds.

**Pro: the publishing center, and the studio's own Telegram bot** (see docs/PRO.md)

- **Your own connections, no middleman:** connect YouTube and X directly, with your own developer apps (keys from Infisical or saved encrypted on your computer). Reels go to Instagram too. Facebook, TikTok and LinkedIn are not built yet.
- **Nothing is published without your approval.** After you approve a clip, your saved defaults decide where and when (right away, or the next free weekly slot); without defaults you are asked. Approve from the clips screen ("Approve to post"), from the center, or from Telegram.
- **A queue built to scale:** every post and every delivery is a row in a database (SQLite today, the same interface for Postgres later); workers claim deliveries with a lease, render each clip once, and retry with growing waits; account tokens are encrypted (AES-256-GCM); every row belongs to a user, ready for the online studio.
- **The Telegram bot:** pair your chat with a one-time code, send it a video (or a link), and get clips ready to post back, each with Approve / Fix / Drop. "Fix" takes your words or a voice note, and the AI agent edits the clip and sends the new version. Approving publishes by your defaults, or the bot asks where and when. It tells you when each post went out, with the link. Files up to 20 MB, or up to 2 GB with a local Bot API server.
- **The style is chosen from the content:** a Torah class or a lecture gets the calm, faithful style; a podcast or a coach the energetic one.

**Pro: depth titles** (see docs/PRO.md)

- **Behind or in front of the speaker:** any title can go behind the person (the head covers part of the words) or in front, from a "Depth" switch in the inspector. If the clip under it has no background removal yet, it runs first, with progress.
- **Auto depth titles:** one button in the Smart tab. The model picks 4-8 strong key phrases of the talk, and each pops up as a big animated title exactly when it is said, alternating behind and in front of the speaker: behind big in the upper third, in front low so the face stays clear. The agent can do both too ("put this title behind me", "add depth titles").

**Pro: clips ready to post** (see docs/PRO.md)

- **A long talk in, finished short clips out:** a Torah class, a lecture or a podcast becomes short clips that are ready to publish, from the projects menu or the Smart tab. Choose how many (any number from 1, or "as many good ones as there are"), the longest length (30/45/60/90 s), 9:16, 16:9 or 1:1, and a calm or an energetic style.
- **Chosen like an editor would:** the whole talk is read first (its topic, main ideas, best story), then each clip is one whole idea from a hook to its payoff, starting and ending on sentences. A second pass reads each clip as a stranger would and widens it by a sentence or two, or drops it, when it starts mid-thought or misses its point. Faithful mode (default in the calm style) keeps every clip one continuous stretch, so nothing is taken out of context; otherwise a core message may be joined from 2-3 places.
- **Finished automatically:** fillers and long pauses cut; the speaker followed into the new shape (or the whole picture over a blurred copy of itself); a smooth zoom that changes on every cut with a slow push inside; captions with the spoken word lit; a hook title; the sources it quotes on screen when they are said ("Taanit 23a"); optionally the brand's intro and outro.
- **Ready to post:** a cover image per clip (a frame with its title), a post text with hashtags to copy, export one or all, and every clip is an ordinary project to keep editing by hand or with the AI agent. The last run comes back when the window opens again.

**Pro: saved editing concepts** (see docs/PRO.md)

- **Edit the next video like this one, by itself:** after an edit you like, "Concepts → Save this video's editing as a concept" in the agent tab. The studio learns it from what you asked the agent, what it did and how the video looks, and shows it to you in plain words (steps and rules) to fix and save.
- **Apply:** on a new video, "Concepts → Apply". The look goes on at once (frame and blurred background, caption style and position, brand kit, watermark), then the agent carries out the steps start to finish with no plan to approve, in the chat with the live progress.
- **It keeps learning:** a correction you give after a concept ran is offered back to the concept ("Update the concept?"), so the next video gets it right the first time. Concepts can be renamed, edited and deleted, and the agent knows them too ("apply my Torah talk concept", "save this as a concept").

**Pro: auto reel** (see docs/PRO.md)

- **Clips and photos in, one fast social edit out:** in the projects menu (and on the phone's home screen). Choose 90 s, 180 s or longer, 9:16 or 16:9, narration in your own voice (or a male or female one, in Hebrew or English), captions, your brand kit, an optional "comment the word X" call to action, and a few words of context.
- The studio watches every clip and photo, picks the strong moments, writes a story with a hook, records the narration, and builds an ordinary, editable project: shots of 1-2 s cropped around the subject with eased zooms, captions, a hook title, whooshes on the beats and the music you uploaded under it all.
- When there is not enough strong material for the length you chose, it makes a shorter video and tells you, instead of repeating shots.
- **Pick straight from Google Photos:** a button in the auto reel opens Google's own picker. What you pick downloads from Google directly to the studio's computer, so nothing has to upload from the phone. It needs a one-time OAuth client from Google Cloud (see docs/PRO.md). On a computer, Google's picker opens as a window over the studio and closes itself when you finish.
- **See what you picked:** every clip, photo and song shows as a sharp tile the moment you pick it, and starts uploading (or downloading from Google) right away. Each tile has its own state: queued, a progress ring with %, a tick when it is in, or tap to retry when it failed. Tap a tile to see it big, or remove it with the x. "Make the video" starts the edit straight away, because the media is already there.
- **Record the narration yourself, with a teleprompter:** "Record voice-over" (the narration tab, or the mic on the phone) plays the video while you speak, with the script big on screen, the words lighting up as they are due, and the next line below. Pause, re-record, save; the take is an ordinary clip you (and the AI agent) can edit, and the captions can be redone from your recording. In the auto reel, choose "I'll record it" and the AI writes the script for you.
- **No more failed reels for lack of narration credits:** the auto reel checks Cartesia as soon as you choose narration. Out of credits, it switches to no narration and offers to record it yourself; if credits run out in the middle, the reel keeps the script for you to record.
- **Nothing uploaded is lost:** closing the auto reel keeps what went up as a draft to continue next time; a studio restart or a dropped connection is ridden out; errors are plain sentences you can copy. Uploads and the reel show how long is left.
- **Google Photos everywhere:** pick from Google Photos in the editor's media tab, and start a new video from Google Photos on the phone. What is coming in shows large in a neon border that fills as it downloads.
- **The engine at work:** while the reel is made, a 60 fps animation shows what happens under the hood: your own clips orbit, fly one by one into a neon engine with two beating wings, and come out as cuts on a phone that fills up. The engine scans the clips, writes the story, records the narration and cuts it together, following the real job, with the steps ticked off below.

**A wide video in a vertical frame: blurred background, not black bars**

- A 16:9 video in a 9:16 project (or any picture of another shape) now fills the rest of the frame with a blurred, slightly darker copy of itself, in the editor and in the export alike. It is on by default for such clips; a checkbox in the clip's look turns it off.
- Changing the frame size lays the picture out again: "Fit all, blurred background" (the default) or "Fill, crop the edges". On the phone, choosing a destination of another shape fits with the blurred background too.
- The AI agent can turn it on or off for any clip (`backdrop`).

**The smart tools respond**

- Load transcript, remove filler words, find short clips and the rest no longer look dead when the live connection to the studio drops: each one shows "Starting…" at once, and follows its job directly as well.
- Short clips: from 1 to 10, not from 3.

**The studio looks like itself when shared**

- A link to the studio shows a proper preview card (title, description and the studio's picture), and the browser tab shows the studio's icon.
- A tab left open while the studio was updated offers to reload, instead of running the old version.

**The AI chat answers as it writes**

- **Streaming:** the agent's reply appears word by word as the model writes it (Claude, OpenAI-style servers and local models), instead of one block at the end.
- **You always see that it is working:** a live row under the chat shows what the agent is doing right now (sending, thinking, writing, preparing or running an action, in words), the seconds so far and the output tokens.
- **Readable text:** messages and plans are larger (16 px) with more line spacing.

**Phone fixes**

- **Uploads are faster:** a video goes up 4 pieces at a time instead of one after another, in any order, and still resumes after a dropped connection.
- **No extra "upload?" step:** picking a video starts the upload. A video shared to the studio from another app still asks first.
- **Export saves the video by itself:** on Android the download starts when the export ends. On iPhone the video downloads to the phone in advance, and one tap on "Save to gallery" opens the share sheet with "Save Video". Export links with `?dl=1` always save a file instead of opening a tiny player.
- **The page no longer slides sideways:** it scrolls only up and down, and iOS no longer zooms into small fields.
- The play buttons under the picture show their icons again.

## 0.7.0 · 23 November 2026

**Show the agent, tell it, or set a rule**

- **Draw on the frame for the AI agent:** the pen under the picture. Circle what you mean or draw a line to where it goes, then say what to do. The agent gets the moment, each stroke, the clips under it and a picture of the frame with the drawing (for models that see images), and changes exactly that spot.
- **Voice notes:** a microphone in the agent tab. Talk, and the studio's own transcription engine puts your words in the box.
- **Standing rules:** "never use the same sound effect twice" applies to every edit in every project. Add rules in the tab, or tell the agent "from now on…" and it proposes one for you to save (`remember_rule`); nothing is saved without you.
- The agent now also knows what is on screen at the playhead with every message, and answers in the language you wrote in.

**Brand kits and ready-made templates** (a new **Brand** tab, and 4 new MCP tools: 63 in all)

- **Brand kits:** your logo, four colours (primary, accent, light text, dark), a heading and a body font, a caption look and an outro line, kept in the studio. Several kits (one per client), one of them the default. A brand font that is not installed yet is fetched from Google Fonts.
- **Put a brand on a project in one click:** every caption track and title takes the brand's colours and fonts, while sizes, places and animations people set stay; the logo goes in its corner. From then on, new titles and captions come out in the brand's look, and the Text and Captions tabs preview them that way. MCP: `list_brands`, `save_brand`, `apply_brand`.
- **Intro and outro cards:** a background in the brand's colours, the logo, and the brand name (intro) or its call to action (outro). The intro moves the whole edit later; the corner logo steps aside while a card shows. MCP: `add_brand_card`.
- **Ready-made templates** in the new-project dialog: YouTube video, Reel · Short · TikTok, Podcast clip (two speakers), Tutorial (screen + face) and Feed post (4:5). Each sets the canvas, the layout, where the captions go and placeholder titles, in the chosen brand. `create_project` takes `starterId` and `brandId`; `list_templates` lists the starters too. Saved templates keep their brand.
- Fixed: text style previews could stay blank when many mounted at once (the font stylesheet's load event was missed); fonts now load once and are shared.

**Smart tools** (a new **Smart** tab, and 8 new MCP tools: 59 in all)

- **Edit by text:** the transcript as words. Click a word to jump to it, select words and delete them, and they are cut from the video with the pause after them. Captions follow. MCP: `get_words`, `cut_words`.
- **Remove filler words** in Hebrew and English: hesitations ("um", "uh", "אה", "אממ") and stutters ("I I", "אני אני"), never a deliberate "very very". Extended mode also takes soft fillers ("basically", "you know", "כאילו", "בעצם"). It uses a word-for-word transcription, since Whisper normally leaves fillers out. MCP: `remove_fillers`.
- **Shorts from a long video:** the AI reads the transcript and picks the moments that stand alone, each with a title, its hook and why it works; one click makes a new vertical project from it. MCP: `find_shorts`, `make_short`.
- **Vertical, following the face:** reframes to 9:16, 4:5 or 1:1 and adds keyframes that follow the speaker like a camera operator (OpenCV face detection, smoothed, with a dead zone so it does not jitter). MCP: `auto_reframe`.
- **Clean voice:** noise and hum reduction, levelling and loudness in one step (ffmpeg); the cleaned copy replaces the original on the timeline and keeps its transcripts. MCP: `enhance_voice`.
- **Remove background, no green screen:** Robust Video Matting on the GPU (ONNX Runtime) separates the people; the clip becomes a transparent video (VP9 WebM with alpha, sound kept). Behind it: the original blurred (portrait mode), the original with a big title between the layers (**text behind the person**), or transparent for any picture or video below. The model downloads once from its official release and is checked against its SHA-256. MCP: `remove_background` (59 tools).
- **Text can sit under a video layer**, in the preview and in the export. Before, every title and caption was drawn above all video; now each group of text layers between two video layers is drawn at its place in the stack.
- Transparent videos (VP8/VP9 WebM with alpha) keep their transparency on import, in the preview and in the export.
- Cutting several ranges never leaves a sliver of a frame or two between them: cut edges snap to nearby clip edges and nearly-touching cuts join.

**Open source**

- YUV.AI Studio is now free and open-source software under the GNU AGPL v3.0, with a commercial license for companies that need other terms. See LICENSE, CLA.md (for contributors) and TRADEMARK.md (the name and logo stay trademarks).
- Without the brand files, the studio shows a neutral mark, hides the author's portrait, and opens the editor at `/` instead of the home page.

## 0.6.0 · 22 November 2026

**Watch the AI edit**

- While the AI edits, a living cyan-violet glow runs around the frame, and a status line says what it is doing ("Adding captions", "Removing silences").
- A cursor with a label flies to the part of the editor each step changes (the clip, the captions, the frame, the export button) and "clicks" it; the playhead jumps to where the change is, and the clips that changed shimmer for a moment.
- It works for the in-editor agent and for any MCP client (Claude Code, the Claude app): the editing still happens through the studio's tools, this only shows it.

**Sound and play on the picture**

- Hover the picture for a play button, mute and a volume slider; the same mute and volume sit in the bar under the picture, and `M` mutes. It is the preview's volume only: the project and the export are not changed. It is remembered.

**Uploads you can see**

- The desktop editor shows every upload: the file, the percent, MB sent, speed, time left, a cancel button, and "Preparing" while thumbnails and the waveform are made.
- On the phone, a picked video is shown first (playable, with its name, length and size) and uploads only after **Upload and edit**; **Choose another file** and **Cancel** are next to it.

**Security**

- The studio can no longer be shown inside another site's frame (clickjacking), and every answer carries `nosniff`, a referrer policy and an opener policy.
- Uploaded files keep only a media extension, and files are served with a sandbox policy, so a file that is secretly a web page can never run script on the studio's address.
- A saved speech-to-text key is forgotten when the provider or the custom address changes, so it can never be pointed at another server.
- Import by file path refuses network paths (`\\server\share`) and is refused from the internet (phone, remote MCP): upload instead.
- Wrong-token lockout counts per address as well as for the whole server, so one stranger cannot lock the owner out.

**For agents:** `POST /api/activity` and the SSE event `activity` carry what an AI is doing (the tool name and small hints such as a clip id, never content); the MCP tools announce themselves.

## 0.5.0 · 19 November 2026

**The studio on your phone**

- Open the studio on a phone and it opens in **mobile mode**: one big "New video" button, your recent projects, Hebrew or English. `?m=1` opens it anywhere; "Full editor" goes back to the desktop editor and remembers it.
- **Upload from the gallery**, in 8 MB pieces with a progress bar. It resumes after the signal drops, and it is not limited by Cloudflare's 100 MB per request, so long 4K clips upload too.
- **Captions on the phone:** pick the spoken language and the caption language (with translation), make captions, cut the silences, tap any line to fix it, translate, download the SRT.
- **Style:** the caption looks as tiles, applied to the preview right away.
- **The AI agent** chat is a tab away.
- **Export** for Reels, TikTok, Shorts, YouTube or square, then download or share from the phone. A horizontal video sent to a 9:16 destination is reshaped first, so the preview shows exactly what comes out and the captions stay inside the frame.
- **Install it** to the home screen from the browser menu (an app with the phoenix icon). On Android, share a video from the gallery straight to "YUV Studio".
- The work still runs on the computer that hosts the studio (Whisper, ffmpeg, the GPU); the phone is the remote. To reach it from outside, see [docs/REMOTE.md](docs/REMOTE.md).

**For everyone**

- Uploads in the desktop editor use the same resumable pieces, so files over 100 MB upload through a Cloudflare tunnel.

**For agents:** `reshape_project` (51 MCP tools) changes the frame shape and re-fits the picture, the better way to turn a horizontal video into a reel than cropping at export. REST: op `reshape`, and the upload routes `/api/projects/:id/uploads` and `/api/uploads/:uid`.

## 0.4.0 · 19 November 2026

**A workspace you can arrange**

- Drag the bars to resize the library, the inspector and the timeline; collapse any of them with the round button on its bar (or a double-click) and bring it back the same way. The sizes are remembered.
- **Full screen** button under the picture, or `F`; `Esc` leaves.

**Keyframes you can pick**

- Click a diamond on the timeline to pick it (it lights up, here and in the inspector), drag it to move it in time, `Delete` removes just that keyframe. The diamonds could not be clicked at all before.
- The inspector lists the clip's keyframes as chips; click one to jump to it.
- **Ready moves with a preview:** each one (slow zoom in / out, punch in, and the new pan right / pan left) is a small animation of what it does. Smoothness is picked from tiles that draw each curve.

**Icons that explain the buttons:** fit, fill, center, the layouts, and fit / fill when exporting.

**Free stock media**

- A **Stock** tab: video B-roll, overlays (light leaks, film grain, dust, bokeh, flares, smoke), photos, music and sound effects from Pexels, Pixabay (free key) and Openverse (no key). One click adds a clip at the playhead or an overlay over the whole frame; licences and credits stay with the files and can be copied for the video description.
- **Blend modes** for video and image layers (screen, lighten, multiply, overlay), the same in the preview and the export.

**The AI agent chat**

- An **AI agent** button in the top bar. The message box is always at the bottom, a card explains how to connect a model, and the settings open as a sheet. Before, without a key, the settings filled the tab and pushed the chat out of view.

**For agents:** `set_blend`, `move_keyframe`, `search_stock`, `add_stock` (50 MCP tools); REST ops `set_blend`, `add_overlay`, `move_keyframe` and `/api/stock/*`.

**Fixed**

- The whole studio (and its remote address) could stop answering for a long time: checking for Whisper ran a slow Python import synchronously. It now runs in the background.

## 0.3.1 · 19 November 2026

**Fixed**

- Export failed when `STUDIO_DATA` was set to a relative folder (such as the `./data` example in `.env.example`): the paths of the title pictures were joined twice. The data folder is now always resolved from the studio folder. Found by running the AI install prompt on a fresh copy of the member zip.

## 0.3.0 · 19 November 2026

**Captions in another language**

- Hebrew speech with English captions, English speech with Hebrew captions, and also Spanish, French, German, Italian, Portuguese and Russian. In **Captions > Transcribe**, pick the **Caption language** next to the spoken one.
- **Translate the captions you already fixed** from **Captions > Fix text**, and **Keep the original too** for captions in two languages, each on its own layer.
- Every caption keeps its timing. The translation is done by the model in the AI agent tab (your own key, or a local model such as Ollama).
- For agents: `generate_captions` takes `translateTo`, and the new tool `translate_captions` (46 MCP tools). REST: `POST /api/projects/:id/captions/translate`.

**Install with one prompt**

- A new [AI install prompt](docs/AI_INSTALL_PROMPT.md): paste it into Claude Code, Codex, Cursor or Gemini CLI and the agent finds the zip, recognises Windows, macOS or Linux, installs what is missing (Node.js, ffmpeg, Python, the Whisper models, GPU support), builds and starts the studio, puts a launcher on the desktop, connects itself over MCP and runs a real test.
- GPU captions without a system CUDA install: the prompt installs the CUDA 12 and cuDNN 9 libraries with pip inside the studio's own Python. Verified on Windows; on Linux the studio preloads them, as faster-whisper recommends (not yet tested on a Linux machine).

**Fixed**

- Local captions failed on a fresh install: a new faster-whisper pulls PyAV 16 or newer, whose decoder it cannot use. The studio now hands Whisper the audio samples itself, so any PyAV version works.

## 0.2.1 · 19 November 2026

**Everything new in 0.2.0 is now an MCP tool**, so an agent connected over MCP can do what you do in the editor. The MCP server goes from 36 to 45 tools:

- `insert_clip`: put a clip in between others; the rest move right to make room and the gap it left closes.
- `set_speed`: speed that moves the clips after it, so nothing overlaps.
- `detach_audio`, `duplicate_clip`, `move_clip_to_new_track`.
- `apply_layout` (one above the other, side by side, picture in picture) and `set_watermark` (a logo on every frame).
- `list_templates` and `save_template`; `create_project` now takes a `layout` or a `templateId`.

The agent chat in the editor gets the editing tools too. The MCP server now reports the studio's real version.

**Fixed**

- Dragging a clip above every layer made the new layer second from the top instead of on top. It now goes above them all.
- `insert_clip` through the REST API closes the gap the clip left even when the caller does not send `from`.

## 0.2.0 · 19 November 2026

**Editing that feels like CapCut**

- **Drag a clip in between others.** A glowing line shows where it goes in, and the clips from there on move right to make room. Dropped on the first half of a clip it goes before it, on the second half after it. With **Close gaps** on, the place it left closes. Works on video, audio, caption and title layers.
- **Speed per clip.** 0.25× to 4× from the timeline toolbar, the right-click menu or the inspector, or any value from 0.1× to 8× with the slider. Slower makes the clip longer and pushes the clips after it right; faster pulls them in.
- **Volume and fades on the clip itself.** Select a clip with sound: drag the line across it for volume (it shows the %), and the dots in its top corners for fade in and fade out.
- **Detach the audio** from the timeline toolbar or the right-click menu, not only from the inspector.
- **Keyframe in one press.** `K` (or the diamond next to the play button) puts a keyframe at the playhead, and again removes it. Move the playhead and move the clip on the preview: the next keyframe is made for you. `Shift+J` / `Shift+K` jump between keyframes; clicking a diamond on the clip jumps to it.
- **Right-click menu on every clip:** split, keyframe, speed, detach audio, mute, duplicate, delete.

**Fixed**

- `I`, `O`, `[` and `]` did nothing after you had clicked a slider (timeline zoom or any slider in the inspector): the slider kept the focus and swallowed the keys. Shortcuts now work after clicking a slider or a button, IN and OUT flags show on the ruler, and a message says what was marked.

**Canvas, layers and export**

- New projects start with two video and two audio layers, and a clip can be dragged right above or below the top layer to make a new one.
- Pick the canvas when you start a project (16:9, 9:16, 4:5, 1:1, 4K), choose a layout (one above the other, side by side, picture in picture) and save any project as a template.
- Logo watermark on every export.
- Audio fade in and fade out, and detach a video's audio onto its own layer.
- Export several presets at once (for example 16:9 and 9:16), with a safe-zone preview per platform.

**Remote access**

- Cloudflare Access sign-in with your email instead of the token page ([REMOTE.md](docs/REMOTE.md)).

**For developers:** two new edit operations on the REST API, `insert_clip` and `set_speed` ([API.md](docs/API.md)). They are not MCP tools yet; the MCP server still has 36 tools.

## 0.1.0 · 13 November 2026

The first member release: cutting, Hebrew and English captions, narration and voice cloning, layers, keyframes, titles, looks, transitions, sound effects, export up to 60 fps, the AI agent chat (big edits wait for your approval of its plan, and its edits come back as a review you keep or take back change by change), the REST API and 36 MCP tools.
