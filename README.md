<div align="center">

<img src="docs/assets/banner.jpg" alt="YUV.AI Studio: the open-source video editor your AI agent can drive" width="100%" />

# YUV.AI Studio

### The open-source video editor your AI agent can drive.

Edit in the browser on your own machine. Or tell Claude, Codex or Cursor what you want, and watch it cut, caption and export **live, inside the editor**.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-17BCCF?style=flat-square)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/hoodini/yuv-studio?style=flat-square&color=7A6BFF)](https://github.com/hoodini/yuv-studio/stargazers)
[![MCP tools](https://img.shields.io/badge/MCP_tools-128-5DE1EE?style=flat-square)](docs/MCP.md)
[![Node](https://img.shields.io/badge/node-%E2%89%A522-4645AA?style=flat-square)](https://nodejs.org)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-17BCCF?style=flat-square)](CONTRIBUTING.md)

[**Quick start**](#-quick-start) · [**Connect your agent**](#-connect-your-agent-in-one-line) · [What it does](#-what-it-does) · [How it works](#-how-it-works) · [Guides](#-guides) · [License](#-license)

</div>

<br />

<div align="center">

<img src="docs/assets/demo.gif" alt="An AI agent adds captions, a title, a zoom and a sound effect over MCP while the editor updates live" width="100%" />

<sub>Real time, not sped up: an agent sends MCP tool calls and the open editor follows each one. <a href="docs/assets/demo.mp4">Watch the sharp MP4</a>.</sub>

</div>

<br />

## ✦ Why this exists

Video editors were built for hands on a mouse. AI agents can write code, but they can't open Premiere.

YUV.AI Studio makes **every edit an API call**. The same operations sit behind the editor, a REST API and 140 MCP tools, so an agent can do anything a person can do in the interface, and you see it happen on the timeline. When it's wrong, you undo it like any other edit.

- **Yours.** It runs on `127.0.0.1`. Your footage never leaves your computer unless you choose a cloud service.
- **Agent-native.** Not a chat bolted onto an editor: the editor *is* the API.
- **Free, all of it.** Everything that runs on your computer is free: the editor, the automatic edits, customers and styles, all 140 MCP tools. AGPL-3.0, no watermark, no account, no credits, no export limits. Only what runs on our cloud is paid.
- **Hebrew and English.** Right-to-left captions done right, word-by-word highlight, in both languages.

I released it on my birthday, 23 November 2026, as a gift to everyone who makes videos. If it saves you an evening, [a ⭐ helps other people find it](https://github.com/hoodini/yuv-studio/stargazers).

## ⚡ Quick start

You need [Node.js](https://nodejs.org) 22+, `ffmpeg` and `ffprobe` on your PATH, and Chrome or Edge (it draws the text layer during export).

```bash
git clone https://github.com/hoodini/yuv-studio.git
cd yuv-studio
npm install && npm run build
npm start
```

Open **http://127.0.0.1:5177** and drop a video on the window.

> **Let an agent install it for you.** Paste [docs/AI_INSTALL_PROMPT.md](docs/AI_INSTALL_PROMPT.md) into Claude Code, Codex, Cursor or Gemini CLI. It installs what is missing, builds and starts the studio, connects itself over MCP and checks that everything works, on Windows, macOS or Linux.

For captions: `pip install faster-whisper` to transcribe on your computer (add `opencv-python-headless` for the vertical reframe that follows the face, and `onnxruntime` or `onnxruntime-gpu` for background removal), or paste an OpenAI, Groq or ElevenLabs key in the Captions tab. For narration, paste a voice key in the Voice tab ([docs/VOICE.md](docs/VOICE.md)).

## 🔌 Connect your agent in one line

With the studio running:

```bash
# Claude Code
claude mcp add --transport http --scope user yuv-studio http://127.0.0.1:5177/mcp

# Codex
codex mcp add yuv-studio --url http://127.0.0.1:5177/mcp
```

Cursor, VS Code, Claude Desktop and Gemini CLI are in [docs/MCP.md](docs/MCP.md). Then ask for things like:

```text
Import ~/Videos/launch.mp4, cut the silences, add Hebrew captions with word highlight,
put a big title at the start, punch in on the demo at 0:42, and export for Reels.
```

No agent? The editor has its own AI chat: bring a key for Claude, OpenAI, Grok, Groq, OpenRouter or Together, or run a local model with Ollama or LM Studio. No key? The automatic edits can think with your own GitHub Copilot or Codex on this computer. Big edits wait for your approval of the plan, and every change comes back as a review you can keep or take back one by one.

## 🎬 What it does

| | |
|---|---|
| ✂️ **Cut** | Trim, split, delete with the gap closed, mark a range with `I` / `O` and cut it from every track, remove silences automatically. |
| 📝 **Edit by text** | The transcript as words: select words, press Delete, and they are cut from the video. Captions follow. |
| 🧹 **Filler words** | Cut "um", "uh", "אה", "אממ" and stutters in one click, in Hebrew and English (a word-for-word transcription keeps the fillers Whisper usually hides). |
| 🎞️ **Shorts finder** | The AI reads a long video and picks the moments that stand alone as Reels, TikToks or Shorts, each with a title, hook and reason; one click makes a vertical project from it. |
| 📱 **Vertical, following the face** | Reframe 16:9 to 9:16, 4:5 or 1:1 with keyframes that follow the speaker like a camera operator, editable on the timeline. |
| 🌫️ **No black bars** | A wide video in a vertical frame (or any picture of another shape) fills the rest of the frame with a blurred copy of itself, in the preview and the export. Change the frame size and pick "fit all, blurred background" or "fill, crop the edges". |
| 🧍 **Remove background** | No green screen: people separated from the background on your GPU, steady frame to frame. Blur it (portrait mode), put any video behind, or put **text behind the person**. |
| 🎙️ **Clean voice** | Noise and hum reduction, levelling and loudness in one step. |
| ✏️ **Draw it, say it** | Circle a spot on the frame and write a note on it, like a comment on a document; add as many as you like, at as many moments, and send them together. Or leave a voice note. The AI agent changes exactly those places. Standing rules ("never the same sound effect twice") hold in every edit. |
| 📊 **Ready animations** | Eight, each in five looks (giant, cut paper, 3D blocks, sport, by hand): a title, a number that counts, so many out of so many, a growing chart, side by side, a ticked list, name and role, a quote. Write the words, see it move over your own video, add it, even behind the speaker. It covers no face, no captions and no writing in the footage. |
| 🎨 **Brand kits** | Your logo, colours and fonts once; every title, caption, intro and outro follows them, in every project. One kit per client. |
| 🧩 **Ready-made templates** | YouTube video, Reel · Short · TikTok, Podcast clip, Tutorial, Feed post: the canvas, layout, captions and titles in place, in your brand. |
| 🤖 **AI agent** | A chat inside the editor that edits while you watch. Its replies stream word by word, and a live line shows what it is doing (thinking, writing, running a tool), the seconds and the tokens. A glow around the frame and a guided cursor show each step. Plans to approve, changes to review. |
| 🔌 **MCP + REST** | 140 MCP tools and a REST API over the same operations. Claude Code, Claude Desktop, Codex, Cursor, VS Code, Gemini CLI. |
| 💬 **Captions** | Hebrew and English, transcribed locally (faster-whisper) or in the cloud. Word-by-word highlight, 9 styles, an editor to fix mistakes. Captions follow your cuts. |
| 🌍 **Translated captions** | Into Hebrew, English, Spanish, French, German, Italian, Portuguese or Russian, timing kept. Two languages at once: the translation sits just under the main captions, smaller and lighter (in capitals for Latin-script languages). Every caption layer can be picked and removed. |
| 🎙️ **Voice** | Narration from text in Hebrew or English. A voice library, or clone your own from a clip you choose. |
| 📱 **On your phone** | Upload from the gallery (resumable, no 100 MB limit), caption, translate, ask the agent, export for Reels, TikTok, Shorts or YouTube. Installs to the home screen. |
| 🧱 **Layers + motion** | Video, B-roll, images, audio, titles. Drag, resize and rotate on the preview; double-click a title or a caption to edit its words right there; click the watermark to change it. A layers panel lists everything on the frame to pick from. Keyframes with easing, zooms and punch-ins, 0.1× to 8× speed. |
| 🎨 **Style** | 9 title styles, text animations, colour looks, 15 transitions, 26 sound effects, blend modes, any Google Font or your own. |
| 🖼️ **Free stock** | B-roll, photos, music and sound effects from Pexels, Pixabay and Openverse, with licences and credits kept. |
| 📤 **Export** | MP4 (H.264 + AAC) up to 60 fps. Presets for YouTube, Shorts, Reels, TikTok, Instagram, X and LinkedIn, with fit-or-fill reframing and safe zones. Preview and export draw text with the same code, so they match. While it renders, a film strip of your video lights up frame by frame, with the stage and the time left. |

### 🪄 It edits for you, in your style (free)

Upload, press **Edit it for me**, and get a finished video. What comes out is a normal project: every caption, zoom and cut is a layer you can change by hand.

| | |
|---|---|
| 🪄 **Edit it for me** | One button looks at what you uploaded and makes the right thing: many clips and photos become one fast story video; a long talk becomes clips ready to post; a short talk becomes one polished clip. |
| 🎤 **Clips from a long talk** | A class, a lecture, a podcast: it reads the whole text, keeps the point and the conclusion, opens on the strongest hook (a cold open from later in the talk), and makes clips with a cover and post text. Or one video of the whole talk. |
| ⚡ **Fast or calm** | Fast: pauses cut, a little faster, something happens every second or two (a zoom, a sound on the cut). Calm: the speaker gets to breathe. The face stays in the middle either way. |
| 👥 **Customers and house styles** | Onboard a customer once: logo and its corner, colours, caption style, the speaker's name and title, social handles, and a fixed end slide. Every video for them then comes out in that look. Or save the look of a video you loved and reuse it. |
| ✅ **Captions spelled right** | A proofreading pass fixes what the transcription misheard; the names and terms you list are always spelled your way. |
| 🎞️ **B-roll and motion** | It cuts to pictures of what is being talked about (free stock, official logos), draws short motion graphics in code, adds sounds on the cuts and a quiet music bed under the voice. |
| 💬 **Reply to a comment** | The trend where a viewer's question opens the video: a comment card on screen, labelled as a question from the audience (never a made-up username). |
| 📸 **Auto reel from many clips** | Dozens of clips and photos, from the computer or Google Photos (your own Google app), become one story video cut on the beat, narrated or with on-screen lines. |
| 🧑‍🎤 **Text behind the speaker** | Titles between the person and the background, no green screen. |
| 🎙️ **Voice-over with a teleprompter** | Record the narration in the studio while the script scrolls. |
| 📤 **Publishing center** | Queue posts that wait for your approval, then go out now, at your weekly slots or when you choose; a Telegram bot to approve from the phone. Uses your own app keys for each network. |
| 👀 **Agents that see** | Send the open video to Codex, Claude, Copilot, Grok or Muse on your own plan. The agent looks at the finished frames, edits, looks again, and reports back; you review the changes. It works the other way too: an agent can send what it made into the studio in one step. |
| 📈 **Results** | How every published video did on Instagram and YouTube, each one against your own usual, and what went together with doing better, with the videos behind it. It says so when there are not enough videos to tell. Your agent can answer with it too, with a chart inside the chat. |
| 💡 **What to post next** | Ideas for your next videos from the subjects that did better than your usual, each with the videos of yours behind it. The numbers are counted by the studio, not written by the AI. |
| 💡 **Taste** | Your standing rules ("open on a question", "no music under Torah classes") and pronunciation fixes hold in every automatic edit. |

All of it is an MCP tool too: `edit_for_me`, `make_ready_clips`, `create_client`, `set_house_style`, `save_look_from_project`... Tell your agent *"make three clips from this class in Studio Noga's style"* and watch the editor fill up.

### 💸 Free here, paid only on our cloud

The rule is simple: **if it runs on your machine, it is free.** Use your own AI key (paid to the model directly, nothing on top), or let Claude, Copilot or Codex drive the studio over MCP. A hosted edition will charge only for what runs on our servers (no install, our GPUs and models, publishing while your computer is off), with one-click cancel and no credits that expire.

### 📊 Measuring, with consent

The studio can measure how it is used, to get simpler: screens, clicks (by a button's id, never its text), errors, the steps to a finished video, and a thumbs up or down after an automatic edit. It asks first, sends nothing before a yes, keeps it on your own computer in a local install, and never touches your videos, transcripts, prompts or names. "Delete everything measured about me" is one click. Details: [docs/PRIVACY.md](docs/PRIVACY.md).

<details>
<summary><b>📸 Screenshots</b></summary>
<br />

![The editor: preview, layers on the timeline, captions with word highlight](docs/screenshots/editor.png)

| Fix the transcription | Narration and voices |
|---|---|
| ![Caption editor with find and replace](docs/screenshots/captions.png) | ![The voice tab: text to speech and voice cloning](docs/screenshots/voice.png) |

| Titles and text styles | Sounds, looks and transitions |
|---|---|
| ![Title presets and the text inspector](docs/screenshots/titles.png) | ![Sound library and a clip's transitions](docs/screenshots/sounds-transitions.png) |

| Edit it for me | A new customer, once |
|---|---|
| ![Edit it for me: the plan, the customer's style and what the video is about](docs/screenshots/edit-for-me.png) | ![Customer onboarding with a live 9:16 preview](docs/screenshots/onboarding.png) |

</details>

## 🧠 How it works

One project model and one set of edit operations sit in the middle. The editor, the REST API and the MCP server are three doors to the same operations, which is why an agent can do anything a person can do, and why the open editor follows along live.

```mermaid
flowchart LR
  you["You<br/>the editor in a browser"]
  agent["An AI agent<br/>Claude or any MCP client"]
  script["A script<br/>REST"]

  subgraph studio["YUV.AI Studio · one Node server on 127.0.0.1:5177"]
    direction TB
    gate["Access gate<br/>host check, token, sessions"]
    ops["Edit operations<br/>shared/ops.ts"]
    store[("Projects and media<br/>data/")]
    gate --> ops --> store
  end

  you -- "UI" --> gate
  agent -- "/mcp · 140 tools" --> gate
  script -- "/api" --> gate

  ops -- "live events" --> you
  store --> ffmpeg["ffmpeg<br/>one filter graph"]
  chrome["Headless Chrome<br/>draws the text"] --> ffmpeg
  ffmpeg --> mp4["MP4 · H.264 · AAC<br/>up to 60 fps"]
  store <--> whisper["Whisper<br/>local or cloud captions"]
  store <--> voice["Voice service<br/>narration and voice cloning"]
```

| Part | Where |
|---|---|
| Project model and every edit operation (shared by UI, API and MCP) | `shared/types.ts`, `shared/ops.ts` |
| Text and caption drawing (the same code in preview and export) | `shared/renderText.ts` |
| REST API, uploads, live events, access control | `server/index.ts` |
| Export: one ffmpeg filter graph, text pictures from headless Chrome | `server/export.ts` |
| Transcription, local and cloud | `server/transcribe.ts`, `server/transcribe.py` |
| Narration and voice cloning | `server/voice.ts` |
| MCP tools | `server/mcp.ts` |
| AI agent (providers, the tool loop, snapshots) | `server/agent.ts` |
| Editor UI (React) | `src/` |

Projects, uploads, exports and settings live in `data/`, which is not committed. Copy `.env.example` to `.env` to configure the port, the data folder, Whisper models, keys and remote access.

## 📚 Guides

| | |
|---|---|
| [Everything the studio can do](docs/FEATURES.md) · [עברית](docs/FEATURES.he.md) | Each feature, where it is, and whether it needs connecting |
| [What's new](CHANGELOG.md) · [עברית](docs/RELEASE_NOTES.he.md) | What changed in each version |
| [Using the editor](docs/USER_GUIDE.md) | Cutting, layers, captions, shortcuts |
| [Transcription](docs/TRANSCRIPTION.md) | Local Whisper, cloud providers, fixing captions |
| [Voice and AI clips](docs/VOICE.md) | Narration and voice cloning, importing generated clips by link |
| [AI agent](docs/AGENT.md) | The chat in the editor, providers and keys, plans, reviewing its changes |
| [MCP server](docs/MCP.md) | Connect an AI client; the 140 tools; example prompts |
| [REST API](docs/API.md) | Endpoints and edit operations |
| [Use it from anywhere](docs/REMOTE.md) | A private address on your own domain through a Cloudflare Tunnel |
| [Architecture](docs/ARCHITECTURE.md) | Diagrams of the logic and the infrastructure |
| [AI install prompt](docs/AI_INSTALL_PROMPT.md) | One prompt that makes an agent install everything |

## 🤝 Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); a good first contribution is a new caption style, a title preset, a transition or an export preset. Contributors sign a [CLA](CLA.md) once, so the project can keep offering both the AGPL and a commercial license.

## 🔒 Security

The studio listens on `127.0.0.1` and refuses requests from other websites and host names. It can read any file path it is given on the local machine (that is how an agent imports footage from anywhere on the disk), so never expose it to a network without the access token or Cloudflare Access described in [docs/REMOTE.md](docs/REMOTE.md). Found a vulnerability? Report it privately, as described in [SECURITY.md](SECURITY.md).

## 📜 License

YUV.AI Studio is free and open-source software under the **[GNU Affero General Public License v3.0](LICENSE)**. Use it, study it, change it and share it. If you run a modified version as a service for other people, the AGPL requires you to offer them its source code.

- **Need other terms?** A commercial license is available for companies that want to embed the studio in a closed product or offer it as a service without the AGPL's obligations. Open an issue or contact YUV.AI.
- **Hosted version.** A hosted YUV.AI Studio, with rendering, transcription and the agent ready to use and nothing to install, is in the works.
- **Who owns what.** Ownership, the commercial license and every third-party part: [docs/LICENSING.md](docs/LICENSING.md).
- **Name and logo.** "YUV.AI" and "YUV.AI Studio" and the YUV.AI logos are trademarks, not covered by the AGPL; forks need their own name. See [TRADEMARK.md](TRADEMARK.md).

## ⭐ Star history

<a href="https://star-history.com/#hoodini/yuv-studio&Date">
  <img src="https://api.star-history.com/svg?repos=hoodini/yuv-studio&type=Date&theme=dark" alt="Star history of hoodini/yuv-studio" width="100%" />
</a>

## Credit

Background removal uses [Robust Video Matting](https://github.com/PeterL1n/RobustVideoMatting) by Shanchuan Lin et al. (GPL-3.0); the model is downloaded from its official release on first use.


Designed and built by **Yuval Avidani**: technologist and technical content creator, host of the AI segment on Channel 12 News, and founder of YUV.AI.

[yuv.ai](https://yuv.ai) · [YouTube](https://youtube.com/@yuv-ai) · [Instagram](https://instagram.com/yuval_770) · [LinkedIn](https://www.linkedin.com/in/yuval-avidani-87081474/) · [X](https://x.com/yuvalav) · [GitHub](https://github.com/hoodini)
