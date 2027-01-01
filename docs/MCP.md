# MCP server

YUV.AI Studio has its own MCP server, so Claude or any other MCP client can edit a project: import footage, cut, add captions and titles, and export. The editor in your browser updates live while the agent works, and you can keep editing by hand at the same time.

The studio must be running (`npm start`).

## Connect

The studio must be running. Its MCP address is `http://127.0.0.1:5177/mcp` on this computer, and a connection from this computer needs no token.

### One command

In the studio folder:

```bash
npm run connect
```

It finds the coding agents installed on this computer and adds a server named `yuv-studio` to each one, in that agent's own config file and format. Every other server and setting in the file stays as it is, and the file is copied to `<file>.bak-yuv-studio-<time>` before it changes. It prints a table: agent, found or not, transport, config file, what it did.

| Option | What it does |
|---|---|
| `npm run connect -- --dry-run` | Shows the table and the exact entry for each agent, and writes nothing |
| `npm run connect -- --only codex,grok` | Only these agents. Also adds one that was not detected. Names: `claude-code`, `claude-desktop`, `codex`, `copilot-cli`, `vscode`, `vscode-insiders`, `cursor`, `gemini`, `opencode`, `grok`, `muse`, `hermes`, `pi` |
| `npm run connect -- --remove` | Takes `yuv-studio` out again |
| `npm run connect -- --url http://127.0.0.1:5199` | A studio on another port |
| `npm run connect -- --home <dir>` | Works on `<dir>` instead of your home folder, to try it on copies of your config files |

A config file that cannot be changed safely (broken JSON, or JSON with comments, which a rewrite would lose) is left alone; the entry to paste by hand is printed instead. Restart an agent that was open while you ran it. The script writes the local, token-free form only and never reads or writes an access token.

Then check the studio's side from a real MCP client:

```bash
npm run test:mcp
```

It connects over HTTP, over the stdio launcher and over the stdio bridge, lists the tools and calls `list_projects`. It prints the number of tools and of projects and changes nothing.

### What each agent gets

"Verified" means it was run on Windows 11 on 17 December 2026 against a config file written by `npm run connect`. Clients change their formats often; when a step does not match what you see, the linked page is the source.

| Agent | Transport | Config file | Its own command | Check | Status |
|---|---|---|---|---|---|
| Claude Code | HTTP | `~/.claude.json` | `claude mcp add --transport http --scope user yuv-studio http://127.0.0.1:5177/mcp` | `claude mcp get yuv-studio` | Verified on 2026-12-17: Connected |
| Claude Desktop | stdio bridge | `%APPDATA%\Claude\claude_desktop_config.json` | none | Settings > Developer | Bridge verified on 2026-12-17 from an MCP client; not checked inside the app |
| Codex | HTTP | `~/.codex/config.toml` | `codex mcp add yuv-studio --url http://127.0.0.1:5177/mcp` | `codex mcp get yuv-studio` | Config read by Codex 0.164 on 2026-12-17 as `streamable_http`; no tool call made from a Codex session |
| GitHub Copilot CLI | HTTP | `~/.copilot/mcp-config.json` | `copilot mcp add --transport http yuv-studio http://127.0.0.1:5177/mcp` | `copilot mcp get yuv-studio` | Config read by Copilot CLI 1.0.124 on 2026-12-17; no tool call made from a session |
| VS Code (Copilot) | HTTP | `%APPDATA%\Code\User\mcp.json` | `code --add-mcp "{...}"` | MCP: List Servers | Same format as the file VS Code keeps here; not checked inside the app |
| Cursor | HTTP | `~/.cursor/mcp.json` | none | Settings > MCP | From the vendor's docs, not verified here |
| Gemini CLI | HTTP | `~/.gemini/settings.json` | `gemini mcp add -s user -t http yuv-studio http://127.0.0.1:5177/mcp` | `gemini mcp list` | Config read by Gemini CLI 0.65 on 2026-12-17 as `http`; connection not made (it does not connect in an untrusted folder) |
| OpenCode | HTTP | `~/.config/opencode/opencode.json` | `opencode mcp add yuv-studio --url http://127.0.0.1:5177/mcp` | `opencode mcp list` | Verified on 2026-12-17: connected |
| Grok CLI | HTTP | `~/.grok/config.toml` | `grok mcp add --transport http yuv-studio http://127.0.0.1:5177/mcp` | `grok mcp doctor yuv-studio` | Verified on 2026-12-17: handshake OK, all tools discovered |
| Muse Code | HTTP | `~/.config/muse/settings.json` | none | `muse`, then `/mcp` | From the vendor's docs, not verified here (Muse was not installed) |
| Hermes | HTTP | `~/.hermes/config.yaml` (or `%HERMES_HOME%`) | `hermes mcp add yuv-studio --url http://127.0.0.1:5177/mcp` | `hermes mcp test yuv-studio` | Verified on 2026-12-17: connected, all tools discovered |
| Pi | HTTP | `~/.pi/agent/mcp.json` | `pi mcp add yuv-studio --url http://127.0.0.1:5177/mcp` | `pi mcp list` | From the vendor's docs, not verified here (Pi was not installed) |
| ChatGPT | not possible | | | | |

A studio reached over the internet (see [REMOTE.md](REMOTE.md)) also needs the access token in an `Authorization: Bearer <token>` header. `npm run connect` does not write that; each section below shows where it goes. `YUV_STUDIO_TOKEN` is an environment variable that holds the token. The editor's **API · MCP** dialog shows the same snippets with your own address filled in, and a copy button on each.

### Claude Code

[Docs](https://code.claude.com/docs/en/mcp). `--scope user` makes the server available in every project; `project` writes `.mcp.json` for the team.

```bash
claude mcp add --transport http --scope user yuv-studio http://127.0.0.1:5177/mcp
```

What `npm run connect` writes, under `mcpServers` in `~/.claude.json`:

```json
{ "mcpServers": { "yuv-studio": { "type": "http", "url": "http://127.0.0.1:5177/mcp" } } }
```

Check: `claude mcp get yuv-studio` answers `Status: ✓ Connected`. Inside a session, `/mcp`.

Over the internet, keep the token out of the command by putting it in `.mcp.json`, which expands `${VAR}`:

```json
{ "mcpServers": { "yuv-studio": { "type": "http", "url": "https://studio.example.com/mcp", "headers": { "Authorization": "Bearer ${YUV_STUDIO_TOKEN}" } } } }
```

### Claude Desktop

[Local servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers) · [Custom connectors](https://claude.com/docs/connectors/custom/remote-mcp). The config file (Settings > Developer > Edit Config) is `%APPDATA%\Claude\claude_desktop_config.json` on Windows and `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS. It starts processes (stdio), it does not take addresses. So it gets a small bridge, `scripts/mcp-bridge.mjs`, that passes every message on to the running studio:

```json
{ "mcpServers": { "yuv-studio": { "command": "C:\\Program Files\\nodejs\\node.exe", "args": ["C:\\path\\to\\yuv-studio\\scripts\\mcp-bridge.mjs"], "env": { "STUDIO_URL": "http://127.0.0.1:5177" } } } }
```

`npm run connect` fills in the two paths. The full path of Node is used because an app started from the Start menu may not have Node on its PATH. Quit and reopen the app; the server shows under Settings > Developer. Logs are in `%APPDATA%\Claude\logs\mcp*.log`.

For a studio over the internet, add a custom connector with the https address, Authentication **No sign-in**, and under **Request headers** `authorization: Bearer <token>`. Request headers are a beta that not every organization has yet. Without it, the third-party `mcp-remote` bridge works in the config file (not documented by Anthropic):

```json
{ "mcpServers": { "yuv-studio": { "command": "npx", "args": ["-y", "mcp-remote", "https://studio.example.com/mcp", "--header", "Authorization:${AUTH_HEADER}"], "env": { "AUTH_HEADER": "Bearer <token>" } } } }
```

### Codex (OpenAI)

[Docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli). HTTP and bearer tokens are supported natively, in `~/.codex/config.toml`:

```bash
codex mcp add yuv-studio --url http://127.0.0.1:5177/mcp
```

```toml
[mcp_servers.yuv-studio]
url = "http://127.0.0.1:5177/mcp"
# over the internet:
# url = "https://studio.example.com/mcp"
# bearer_token_env_var = "YUV_STUDIO_TOKEN"
```

`bearer_token_env_var` takes the variable's name, not the token. Check: `codex mcp get yuv-studio` shows `transport: streamable_http`; `/mcp` in Codex lists the tools.

### GitHub Copilot CLI

`copilot mcp --help` is the source. User servers live in `~/.copilot/mcp-config.json` (`COPILOT_HOME` moves the folder):

```bash
copilot mcp add --transport http yuv-studio http://127.0.0.1:5177/mcp
```

```json
{ "mcpServers": { "yuv-studio": { "type": "http", "url": "http://127.0.0.1:5177/mcp", "tools": ["*"] } } }
```

Check: `copilot mcp get yuv-studio`, or `/mcp` inside a session. Over the internet add `"headers": { "Authorization": "Bearer ${YUV_STUDIO_TOKEN}" }`.

### VS Code (Copilot agent mode)

[Docs](https://code.visualstudio.com/docs/agents/reference/mcp-configuration). User servers live in the profile's `mcp.json` under `servers`: `%APPDATA%\Code\User\mcp.json` on Windows, `~/Library/Application Support/Code/User/mcp.json` on macOS, `~/.config/Code/User/mcp.json` on Linux (`Code - Insiders` for Insiders). **MCP: Open User Configuration** opens it.

```json
{ "servers": { "yuv-studio": { "type": "http", "url": "http://127.0.0.1:5177/mcp" } } }
```

Or from a terminal:

```bash
code --add-mcp "{\"name\":\"yuv-studio\",\"type\":\"http\",\"url\":\"http://127.0.0.1:5177/mcp\"}"
```

According to the VS Code docs, newer versions also read `~/.copilot/mcp-config.json`, the file of the Copilot CLI above, so one entry there serves both. Over the internet add `"headers": { "Authorization": "Bearer ${input:yuv-studio-token}" }` with a matching `inputs` entry, so VS Code asks for the token and keeps it out of the file. Check: run **MCP: List Servers**, then make one tool call.

### Cursor

[Docs](https://cursor.com/docs/context/mcp). In `~/.cursor/mcp.json`:

```json
{ "mcpServers": { "yuv-studio": { "url": "http://127.0.0.1:5177/mcp" } } }
```

Over the internet add `"headers": { "Authorization": "Bearer ${env:YUV_STUDIO_TOKEN}" }`. Check: Settings > MCP, or Output > MCP Logs.

### Gemini CLI

[Docs](https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md). In `~/.gemini/settings.json`, `httpUrl` means streamable HTTP (`url` would mean SSE):

```bash
gemini mcp add -s user -t http yuv-studio http://127.0.0.1:5177/mcp
```

```json
{ "mcpServers": { "yuv-studio": { "httpUrl": "http://127.0.0.1:5177/mcp" } } }
```

Check: `gemini mcp list`, from a folder you have trusted in Gemini (in an untrusted folder it lists the server as Disabled and does not connect). Over the internet add `-H "Authorization: Bearer <token>"`.

### OpenCode

`opencode mcp --help` is the source. In `~/.config/opencode/opencode.json`, under `mcp`; a server reached by address is `"type": "remote"`:

```bash
opencode mcp add yuv-studio --url http://127.0.0.1:5177/mcp
```

```json
{ "$schema": "https://opencode.ai/config.json", "mcp": { "yuv-studio": { "type": "remote", "url": "http://127.0.0.1:5177/mcp", "enabled": true } } }
```

Check: `opencode mcp list` shows `✓ yuv-studio connected`. Over the internet add `"headers": { "Authorization": "Bearer {env:YUV_STUDIO_TOKEN}" }`.

### Grok CLI

The guide that ships with it (`~/.grok/docs/user-guide/07-mcp-servers.md`) is the source. In `~/.grok/config.toml`:

```bash
grok mcp add --transport http yuv-studio http://127.0.0.1:5177/mcp
```

```toml
[mcp_servers.yuv-studio]
url = "http://127.0.0.1:5177/mcp"
```

Check: `grok mcp doctor yuv-studio` answers `handshake OK` and the number of tools. Grok also reads the servers of Claude Code (`~/.claude.json`) and Cursor, so a studio added there shows up in Grok too. Over the internet add `headers = { "Authorization" = "Bearer ${YUV_STUDIO_TOKEN}" }`.

### Hermes

`hermes mcp --help` is the source. In `config.yaml` of the Hermes home folder (`~/.hermes`, or where `HERMES_HOME` points), under `mcp_servers`:

```bash
hermes mcp add yuv-studio --url http://127.0.0.1:5177/mcp
```

```yaml
mcp_servers:
  yuv-studio:
    url: "http://127.0.0.1:5177/mcp"
    enabled: true
```

Check: `hermes mcp test yuv-studio` connects and lists the tools. `hermes mcp add` asks questions as it goes; `npm run connect` does not. Over the internet add `headers:` with `Authorization: "Bearer <token>"` under the entry.

### Pi

[Docs](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/mcp.md). Pi had no MCP for a long time; current versions have it built in. Servers live in `~/.pi/agent/mcp.json` (or `.pi/mcp.json` in a project):

```bash
pi mcp add yuv-studio --url http://127.0.0.1:5177/mcp
```

```json
{ "mcpServers": { "yuv-studio": { "url": "http://127.0.0.1:5177/mcp" } } }
```

Check: `pi mcp list`, or `/mcp` inside a session (`/reload` after a change made outside it). This is from Pi's documentation and was not run here. On an older Pi without MCP, use the REST API instead ([API.md](API.md)): Pi can call it with `curl` like any other command. Over the internet: `pi mcp add yuv-studio --url https://studio.example.com/mcp --bearer-token-env-var YUV_STUDIO_TOKEN`.

### ChatGPT

[Docs](https://developers.openai.com/api/docs/guides/custom-mcp-server). ChatGPT connects from OpenAI's cloud, so it cannot reach `127.0.0.1`, and its custom servers accept only OAuth or no authentication, not a fixed token. Putting the studio on the internet without authentication would hand anyone your files, so this is not supported. Use Codex instead.

### Any other client

A client that takes an address: give it `http://127.0.0.1:5177/mcp` (streamable HTTP). A client that only starts a process (stdio): start the bridge, which serves exactly the tools of the running studio:

```json
{ "mcpServers": { "yuv-studio": { "command": "node", "args": ["C:/path/to/yuv-studio/scripts/mcp-bridge.mjs"], "env": { "STUDIO_URL": "http://127.0.0.1:5177" } } } }
```

`npm run mcp` (`server/mcp-stdio.ts`) is the older stdio launcher. It builds the tool list itself instead of asking the running studio, so tools that optional modules add to the studio are missing from it; `npm run test:mcp` shows the difference. For a studio over the internet, set `STUDIO_URL` to the https address and `STUDIO_TOKEN` to the token, in the environment of either one.

## Conventions

- Times are seconds on the timeline.
- Tracks are layers; the first track is the top layer.
- `x` and `y` are the centre of an item as a fraction of the frame: `0.5, 0.5` is the middle.
- `scale: 1` fits a clip inside the frame.
- When making several cuts, go from the end of the timeline to the start, so earlier times stay valid.
- `export` takes a `preset` for a platform (`youtube`, `shorts`, `reels`, `tiktok`, `ig-post`, `square`, `x`, `linkedin`, `youtube-4k`) and `reframe: 'fit' | 'fill'` when the shape differs.
- `update_track` with `patch.index` moves a track to another layer position (0 = top).
- A title whose `style.fontFamily` names a font the studio does not have yet downloads it from Google Fonts first.

## Tools

### Projects

| Tool | What it does |
|---|---|
| `list_projects` | List the projects, one by one |
| `list_videos` | Each video once, with every version made from the same footage inside; by words, customer or date |
| `organize_videos` | Put that list in order: join, split, hide, show, name, customer. No project is changed |
| `create_project` | Create a project, optionally with a frame size, a `layout` (`single`, `stack`, `side`, `pip`), a ready-made `starterId` (`youtube`, `reel`, `podcast`, `tutorial`, `feed`) or a saved `templateId`, and a `brandId` (or `"default"`); returns its id and the editor link |
| `list_templates` | The ready-made starters and the saved templates (canvas, layers, layout, titles, logo) |
| `save_template` | Save a project as a template, without its video, audio or captions |
| `list_brands` | The brand kits: colours, fonts, caption look, call to action, logo or not, the default |
| `save_brand` | Create or change a brand kit; the logo comes from an image in a project (`logoFrom`) |
| `apply_brand` | Put a brand kit on a project: captions and titles take its colours and fonts, the logo goes in its corner, new ones follow it |
| `add_brand_card` | The brand's intro card at the start (the edit moves later) or outro card at the end |
| `get_project` | The timeline: assets, tracks and every clip with start and end |
| `set_project` | Name, frame size, frame rate |

### Media and layers

| Tool | What it does |
|---|---|
| `import_media` | Import a file by absolute path; optionally place it on the timeline or as B-roll |
| `import_media_url` | Download a video, audio or image file from a public link (for example a clip generated with Higgsfield) and add it; optionally place it on the timeline or as B-roll |
| `add_clip` | Put an asset on the timeline, whole or a part of it |
| `add_track`, `remove_track`, `update_track` | Add, delete, rename, mute, hide or move a layer |
| `apply_layout` | Arrange the video layers: `single`, `stack` (one above the other), `side` (side by side), `pip` (picture in picture) |
| `set_watermark` | A logo from an image in the project on every frame: corner, size, opacity, margin; `remove` takes it off |
| `add_text` | A title or text layer from a style preset |
| `add_sfx` | A built-in sound effect at a time |
| `add_animation` | A counting number, a chart, a comparison, a ticked list, a name or a quote, drawn over the video; `replace` changes one |
| `remove_animation` | Takes an animation out, with its sounds |
| `find_real_footage` | A finished video: find real footage for the lines that speak of a real thing |
| `place_real_footage` | Put the found footage in, all or by id, or take it out |
| `search_stock` | Search free stock: real films and photos (Wikimedia Commons, NASA, no key), videos and overlays (Pexels, Pixabay, free key), photos and audio (Openverse, no key); returns licence and credit |
| `add_stock` | Download a stock item into the project: as B-roll at a time, as an overlay over the frame (screen blend), or to the media list |

### Editing

| Tool | What it does |
|---|---|
| `cut_range` | Remove a time range from every track and close the gap |
| `split` | Split clips at a time |
| `trim_clip` | Trim the start or end of a clip, or pull it out to bring back what was cut; with `push` what follows moves along |
| `move_clip` | Move a clip in time or to another track, overlaps allowed |
| `move_clips` | Move several clips together, on one layer or many, keeping their distances |
| `close_gap` | Close a gap that is empty on every layer (or all of them) |
| `insert_clip` | Put a clip in between others: the clips from there on move right to make room, and the gap it left closes |
| `copy_clips` | Copy clips to another time together with their captions and sounds; what is there makes room |
| `move_keyframes` | Move several keyframes together, on one clip or many |
| `move_keyframe` | Move one keyframe to another moment, keeping its values |
| `set_blend` | How a video or image clip mixes with the layers below: normal, screen, lighten, multiply, overlay |
| `reshape_project` | Change the frame shape (e.g. 1920x1080 to a 1080x1920 reel) and re-fit full-frame clips, `fill` or `fit`; captions stay in the frame |
| `move_clip_to_new_track` | Move a clip onto a new layer above or below all the layers of its kind |
| `duplicate_clip` | Copy a clip with all its settings, right after it |
| `delete_clips` | Delete clips, closing the gap by default |
| `set_speed` | Speed of a video or audio clip (0.1 to 8); slower pushes the clips after it right, faster pulls them in |
| `detach_audio` | Split a video clip's sound onto an audio layer and mute the video |
| `update_clip` | Position, size, rotation, opacity, volume, fade in / out, look, transitions, text and style |
| `add_zoom` | Zoom smoothly towards a point of the frame, and back out when `end` is given |
| `set_keyframe` | Pin a clip's position, size, rotation and opacity at one moment; the clip glides between keyframes with the chosen ease |
| `remove_keyframes` | Remove one keyframe, or all the motion of a clip |
| `remove_silences` | Find and cut silent pauses (`dryRun` only lists them) |
| `get_words` | The spoken words on the timeline with times, an index and fillers marked: the data for editing by text |
| `cut_words` | Edit by deleting text: cut words by their index from `get_words`, with the pause after each; captions follow |
| `remove_fillers` | Cut "um", "uh", "אה", "אממ" and stutters; `aggressive` also takes "basically", "you know", "כאילו", "בעצם"; `dryRun` lists them |
| `enhance_voice` | Clean a file's voice (noise, hum, level, loudness); a cleaned copy replaces it on the timeline |
| `remove_background` | Take the background out from behind people in a clip, no green screen: transparent, blurred (portrait mode), or the original with a title between (text behind the person) |
| `auto_reframe` | Make the project vertical (or 4:5, 1:1) with keyframes that follow the speaker's face |
| `find_shorts` | Find the moments of a long video that work as Reels / TikTok / Shorts, each with a title, hook and reason |
| `make_short` | A new vertical project from one moment (video, captions, titles, sounds), the speaker followed |

### Captions

| Tool | What it does |
|---|---|
| `get_transcript` | Transcribe the timeline and return lines with times, to decide what to cut |
| `generate_captions` | Transcribe and build the caption track (`engine`: `auto`, `local`, `cloud`); `translateTo` shows them in another language than the speech |
| `translate_captions` | Translate the captions on the timeline, keeping their times; `keepOriginal` for two languages |
| `get_captions` | Every caption with id, start, end and text |
| `edit_caption` | Correct one caption |
| `replace_in_captions` | Replace a word or phrase in all captions |
| `add_caption`, `merge_captions` | Add a caption by hand, join two |
| `set_caption_style` | Restyle or move all captions |

### Voice

Needs a Cartesia key, see [VOICE.md](VOICE.md).

| Tool | What it does |
|---|---|
| `list_voices` | List text-to-speech voices; `mine` shows the account's own and cloned voices |
| `speak` | Turn text into narration and add it as an audio clip, at `start` when given |
| `clone_voice` | Create a voice from 3 to 30 seconds of speech in a timeline clip or an asset |

### Output

| Tool | What it does |
|---|---|
| `list_presets` | Caption styles, title styles, transitions, looks, sounds |
| `export` | Render the MP4 and return its path |
| `get_job` | State of a background job |
| `list_jobs` | The recent jobs and their status |
| `export_srt` | The captions as an `.srt` file |

### More

| Tool | What it does |
|---|---|
| `move_track` | Move a layer up or down (index 0 = top) |
| `add_overlay` | A light leak, grain or graphic over the whole picture with a blend mode |
| `remove_asset` | Remove a file from the media list |
| `delete_project` | Delete a project for good; needs `confirm: true` after the user agreed |
| `list_fonts`, `add_google_font` | The installed fonts; install one from Google Fonts |
| `import_captions` | Put an existing `.srt` / `.vtt` / `.sbv` (YouTube) on the video |

### Automatic edits

| Tool | What it does |
|---|---|
| `plan_edit_for_me` | What the automatic edit would make of a project, and which house style it would use. Read-only |
| `edit_for_me` | The one-button edit: many clips become a story video, a long talk becomes clips, a short talk one polished clip; `style` picks the customer's look; `dest` (reel, story, tiktok, shorts, youtube, linkedin, x), `length` in seconds (0 = as needed), `shapes` (`both` = 9:16 and 16:9) and `cover` |
| `make_cover` | A cover from the video's own footage: a sharp frame, a two-line title, the brand's colours and logo |
| `set_cover` | Keep a cover made elsewhere with the video, from a file on this computer |
| `make_ready_clips` | Clips ready to post from a long talk, with every option: count, length, style, `pace` (`fast` / `calm`), `whole` (one video of the whole talk), B-roll, effects, end slide, exact spellings |
| `list_ready_clips` | The clips made last time from a talk |
| `auto_edit` | The fast high-energy edit of many clips and photos, with music, captions and a hook |
| `make_video` | A finished short video from a prompt alone, with no footage |
| `get_taste`, `set_taste`, `add_taste_note` | The creator's taste for every automatic edit: pace, music, effects, narration, standing rules, pronunciation |

### Customers and house styles

| Tool | What it does |
|---|---|
| `list_clients`, `get_client` | The customers: credit, social, caption colours, calm or lively, logo, end slide, look, projects |
| `create_client`, `update_client` | Onboard a customer once (logo and end slide from files in a project); change one |
| `set_house_style` | How automatic edits treat a style: closing name, end slide, pace, effects, B-roll, spellings |
| `save_look_from_project`, `clear_look` | Keep the look of an approved project for a style; forget it |
| `set_style_outro` | The style's fixed end slide, from an image or video in a project |
| `add_end_slide` | Put the end slide on a project now |

### Publishing

| Tool | What it does |
|---|---|
| `publishing_state` | Connected accounts, timing rules and the queue. Read-only |
| `prepare_post` | Queue a post that waits for the creator's approval; it is never published by the tool |

### Eyes: seeing the video

| Tool | What it does |
|---|---|
| `look_at_video` | Pictures of the finished frame at chosen moments (up to 12), with captions, titles, zooms, transitions and logo, drawn by the export itself. Each picture reads only its own moment: about 3 seconds for 8 pictures, also in an hour-long video |
| `look_at_media` | The same for a raw file of the project, before it is edited |

An agent should look before it edits and again after every visual change. The pictures go to the agent's own model, like anything else it reads.

### Working with other agents

| Tool | What it does |
|---|---|
| `check_for_update` | Is there a newer studio, what changed in it, and the save points |
| `save_studio_state` | A save point: the version and every project as they are now |
| `update_studio` | Install the newest version (a save first; the connection drops while it restarts) |
| `restore_studio_state` | Go back to a save point, with the projects when asked |
| `get_task` | Read a task the user sent from the studio: the request, the project, where they were in it, and how to work |
| `finish_task` | Say what was done (or why not). The user sees it next to the video, with a button to review the changes |
| `send_to_studio` | The way back: files or links an agent made become a project on the timeline, in one step, with a link that opens it |

**From the studio to an agent.** In the AI tab, "Send to Codex, Claude, Copilot, Grok or Muse" writes the task down and opens the agent with the request ready. Codex, Claude and the GitHub Copilot app open from their documented links, and you press send there. Grok opens in a terminal window and starts. Muse Code documents no way to open with a request in it, so its terminal opens and you paste. The agent works on your own plan with it, and its own approval rules apply: the studio never turns them off. A terminal is opened only from the computer the studio runs on, with fixed words and the task's id on its command line and without the studio's API keys in its environment. From a phone, the request can be copied.

**From an agent to the studio.** Any agent connected here can already do everything the editor does, so there is nothing more to install: ask it in its own app to make a video in YUV.AI Studio. An agent that runs only in the cloud (the ChatGPT or Grok website) cannot reach a studio on your computer.

### Results

| Tool | What it does |
|---|---|
| `results_overview` | How the published videos did: totals, what went together with doing better (with the videos behind each finding and their links), the strongest and weakest against the creator's own usual. In chat apps with [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) (Claude, ChatGPT, VS Code) the answer comes with an interactive chart; elsewhere it is text with a link to the dashboard |
| `list_results` | The videos with their numbers and links, sorted |
| `get_result` | One video: every number, day by day, the retention curve (YouTube), and how it was edited |
| `what_to_post_next` | Ideas for the next videos from what did better than the creator's usual, with the videos behind each one; `make: true` works out new ones |
| `inspiration_channels` | YouTube channels the creator loves and what is taking off there; add one with a link |
| `inspired_video_idea` | An original version of one of those videos, ready for `make_video` |
| `mark_idea` | Keep what the creator said about an idea: taken, not for them, or undo |
| `refresh_results` | Read the accounts again now |
| `link_result` | Say which project a video posted by hand was made in |

Every call is counted (tool name, time, success, which agent) in the studio's own anonymous usage log, never its arguments. See [PRIVACY.md](PRIVACY.md).

## Motion: zooms and keyframes

A clip (video, image or title) can move while it plays. A **keyframe** pins its whole transform at one moment: `x`, `y` (the centre, as fractions of the frame), `scale`, `rotation`, `opacity`. Between two keyframes the values glide, and the `ease` of the keyframe they arrive at shapes the move:

| ease | The move |
|---|---|
| `ease-in-out` | Starts gently and lands gently. The default |
| `ease-out` | Starts fast, lands gently |
| `ease-in` | Starts gently, ends fast |
| `linear` | Constant speed |
| `hold` | Stays where it was, then jumps at the keyframe |

`add_zoom` is the short way to the most common move. It zooms towards a point (`x`, `y`) by `scale`, taking `ramp` seconds, and returns when `end` is given:

```json
{ "clipId": "c_ab12", "start": 4.0, "end": 7.5, "scale": 1.6, "x": 0.35, "y": 0.4, "ramp": 0.5, "ease": "ease-in-out" }
```

A slow push-in over a whole clip is the same tool with `ramp` set to the clip's length and no `end`. For anything else (a pan, a fade to half opacity, a tilt) set keyframes yourself with `set_keyframe`. `get_project` lists a clip's keyframes, with `t` in seconds from the start of the clip. Splitting, trimming and changing the speed of a clip keep its motion in place.

The export draws the same curves as the preview, at the picture's largest size, so a zoom stays sharp.

## Example prompts

```
Make a brand kit "Acme" with primary #7A6BFF, accent #17BCCF, Inter for text and
Anton for headings. Then start a reel from the "reel" starter in that brand, import
C:/Videos/talk.mp4, caption it, and add the intro and outro cards.
```

```
In "Talk": every time I say the name of a product, zoom in on my face by 1.4 for
two seconds with a smooth ease, then come back.
```

```
Import C:/Videos/talk.mp4 into a new project called "Talk", remove the silences,
add Hebrew captions in the "marker" style and export it.
```

```
In the project "Talk": read the transcript, cut every place where I restart a sentence,
then show me the list of cuts you made.
```

```
Proofread the captions of "Talk". Fix obvious transcription mistakes, and replace
every "cloud code" with "Claude Code".
```

```
Make a vertical 1080x1920 version: set the frame size, scale the main clip to fill
the frame, move the captions to y 0.7 and use 3 words per caption.
```

```
New 9:16 project "Reaction" in the stack layout: my face cam on the top layer,
the screen recording below it. Put the logo C:/brand/logo.png in the top right
corner at 15% width, and save the project as a template called "Reaction".
```

```
In "Talk": find a free light-leak overlay and lay it over the first 5 seconds, then
add a 4-second drone shot of a city as B-roll at 0:20.
```

```
My video "Talk" is in Hebrew. Make English captions, keep the Hebrew ones under them,
and put the English line in the "marker" style.
```

```
In "Talk": play the demo part (40 s to 52 s) at 2x, move the clip that starts at
1:10 to the very start without leaving a gap, and split the music off the intro
clip so it fades out over 2 seconds.
```

## Check that it works

```bash
curl -s -X POST http://127.0.0.1:5177/mcp -H "content-type: application/json" -H "accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The answer lists the tools: 63 in the open edition. `npm run test:mcp` does the same from a real MCP client, over HTTP and over stdio, and prints the number.
