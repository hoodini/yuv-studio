# Language and packaging: is another language better?

A decision record, not a plan. It answers one question — would YUV.AI Studio be better
written in another language, and would it work better as an app in that language — and
records what was measured on 8 December 2026 so it does not have to be re-litigated from
memory.

## Verdict

Keep TypeScript. The language is not the constraint, and nothing measured here says it is.
In a real export the Node process uses **1.0% of the wall clock** (0.24 s of CPU for a 25 s
export) and **0.1%** on a clip-heavy timeline (0.03 s of 58.5 s); the time goes to `ffmpeg`
and headless Chrome, which are child processes. Peak memory during an export is `ffmpeg`'s
**1.6–1.7 GB** against 90 MB for the whole Node tree, so memory is not an argument either. A
Rust or Go server would **duplicate**, not replace, the 2,790-line `shared/` model: the
browser runs those same edit functions for instant drags and has to keep doing so, and it
would add a third copy of transform math that already exists twice — once in TypeScript for
the preview, once as `ffmpeg` expressions for the export. The part of "better as an app" that
survives scrutiny is **packaging**: ship the current web app in a signed shell with `ffmpeg`
and a pinned Chrome. That is worth doing. A rewrite is not.

## What was measured

One machine: Apple M4, macOS, Node 22.20.0, `ffmpeg` 9.0.2 (Homebrew, `libx264` and
VideoToolbox), studio on `PORT=5199` with its own `STUDIO_DATA`.

### Where export time goes

| Export | Wall | Notes |
|---|---|---|
| 10 s, 1 clip, 1080p30 | 2.13 s | no text layer |
| 10 s, 1 clip, 1080p30 + one title | 3.26 s | Chrome text render included |
| 60 s, 6 clips, keyframes, transitions, text | 19.9–27.9 s | range is disk cache |
| 60 s, same timeline, text tracks removed | 16.0 s | Chrome is 3.8 s, ~19% |
| 10 s window, 100 clips, 20 in range | 56.4 s | pathological case |
| Bare `ffmpeg`, 60 s 1080p30 `testsrc2`, `libx264 medium` | 9.3 s | encoder floor alone |

Node CPU during those runs:

| Export | Wall | Node CPU | Share |
|---|---|---|---|
| 60 s, 6 clips | 25.14 s | 0.24 s | 1.0% |
| 10 s window, 100 clips | 58.5 s | 0.03 s | 0.1% |

Child processes seen during an export: `ffmpeg` and `Google Chrome for Testing`. Nothing
else. `ffmpeg`'s peak RSS for the whole export graph was measured from `ps` on the child:

### Where the clip-heavy case actually goes wrong

The exporter opens one `-ss X -t N -i file` **per clip**, so cost scales with clip count.
A synthetic graph of the same shape:

| Inputs (10 s output) | Wall |
|---|---|
| 20 | 2.9 s |
| 50 | 6.6 s |
| 100 | 18.8 s |

The same 100 clips as **one** input per asset plus `trim` filters took **8.9 s** instead of
18.3 s. A 2× win, available in TypeScript, in the filter-graph builder, with no language
change.

### Server-side latency (the part a rewrite would touch)

| Call | Time |
|---|---|
| `POST /api/projects/:id/ops` (one edit) | 0.56 ms |
| `GET /api/projects/:id` | 0.68 ms |
| MCP `tools/call` (includes its loopback REST hop) | 3.28 ms |
| MCP `tools/list` (63 tools, 46 KB of schema) | 20 ms |
| Cold start, `npm start` (prod) | 1.04 s |
| Cold start, `--dev` | 0.73–0.86 s |
| `tsc --noEmit` | 0.98 s |
| `vite build` | 0.53 s |

An edit is sub-millisecond end to end. There is no server-side latency budget for a native
rewrite to win.

### Memory

| Process | RSS |
|---|---|
| Bare `node -e` | 37.1 MB |
| Studio, just after start | 52.5 MB |
| Studio, steady state | 82–84 MB |
| Studio, peak during export | 90 MB |
| `ffmpeg`, peak RSS for a 60 s 1080p overlay+audio graph | 1.6–1.7 GB (`/usr/bin/time -l`) |
| Studio under Deno 2.9.7 | 108.9 MB |

## Why a rewrite duplicates rather than replaces

The editor is not a REST client. `src/store.ts` applies each edit locally with
`produce(p, fn)` before the debounced save, and those `fn`s are the shared functions: 11 are
imported into the browser (`addMediaClip`, `addTextClip`, `cutRange`, `deleteClips`,
`detachAudio`, `duplicateClip`, `removeKeyframes`, `setClipSpeed`, `setKeyframe`,
`setProjectSettings`, `splitAt`) plus `applyTransform`. That is what makes dragging feel
instant.

Consequences for a non-JavaScript server:

- The browser keeps every line of TS it has. `src/` is 8,180 lines; `shared/` is 2,790 and is
  imported by 20 files in `src` and 15 in `server`. A rewrite deletes none of it.
- The server must run all 34 ops, so all of `shared/ops.ts` (1,063), `types.ts` (247),
  `presets.ts` (247), `brand.ts` (254), `diff.ts` (265), `smart.ts` (170) and `starters.ts`
  (97) gets **reimplemented**, and the project JSON becomes a contract two codebases must
  agree on byte for byte, including eased transform floats.
- Transform math is already duplicated twice: `shared/geometry.ts` (`easeFn`, `transformAt`)
  for the preview and `server/export.ts` (`curveExpr`, `keyExpr`) emitting equivalent
  `ffmpeg` expressions. A port adds a third copy of the same cubic curves.

So the real port surface is `server/` 4,655 + `shared/` 2,790 = **7,445 lines**, plus the
hardest part: the string building in `server/export.ts` that turns floats into `ffmpeg`
expressions and has to keep matching the preview exactly.

The 63 MCP tools are not the risk they look like. TypeScript, Python, C#, Go, Rust and Ruby
are all **Tier 1** official SDKs ([modelcontextprotocol.io/docs/sdk](https://modelcontextprotocol.io/docs/sdk)),
and the Rust (`rmcp`) and Go SDKs implement the current `2026-07-28` spec. The cost is the 374
lines of tool definitions in `server/mcp.ts` plus the `announce` activity plumbing, not SDK
maturity.

## Type safety: a real gap, with a cheaper fix

Zod is used only at the MCP layer — 77 `z.` usages behind 63 tools — and every one of the 34
`OPS` entries types its arguments as `any`. The REST door validates nothing:

```
POST /api/projects/X/ops  {"op":"add_clip","args":{"assetId":"…","start":"abc","duration":"xyz"}}
→ 200 {"start":null,"duration":"xyz", …}
```

That project then fails at export, minutes later and one layer away:

```
ffmpeg exited with code 234
[Parsed_atrim_16] Unable to parse "duration" option value "NaN" as duration
```

The same call through MCP is rejected cleanly: `MCP error -32602: expected number, received
string`. `serde` or Go structs would catch this class for free — but so does one zod parse at
the single `OPS` boundary, in the language the code is already in.

## The alternatives

| Option | What changes | Performance | Memory | Cost / risk | Verdict |
|---|---|---|---|---|---|
| **Stay on TypeScript** | nothing structural; optional `deno compile` for a single binary (see row 4) | 1.0% Node CPU in export; 0.56 ms edit; 1.0 s start | 82 MB steady state, 90 MB peak | zero port; keeps `shared/` single-source; keeps AGPL community | **Recommended** |
| **Rust server + Tauri shell** | rewrite 7,445 lines; keep all of `src/`; serde replaces ops `any` | export unchanged (still `ffmpeg`/Chrome); maybe 5 MB idle RSS | worse in practice: `ffmpeg` still dominates at 1.6 GB | 12–20 person-weeks + a second transform implementation; MCP SDK is Tier 1 but the 63 tools and `announce` must be redone | only if a single signed binary is the product |
| **Go server + existing web UI** | rewrite 7,445 lines; keep all of `src/`; structs replace ops `any` | export unchanged; startup and idle RSS modestly better | same `ffmpeg` dominance | 10–16 person-weeks; Tier 1 MCP SDK; same second-model problem | only if static binaries matter |
| **Deno-compiled single binary (same TS)** | no rewrite; run the existing TS, or `deno compile` | prod binary healthy in **0.24 s**; 63 MCP tools work | 105 MB RSS, 254 MB binary | near zero code change; `deno compile` needed `--unstable-sloppy-imports --node-modules-dir=manual`; `--dev` mode does not work inside the bundle (Vite writes into the read-only compile dir) | **the cheap version of "a binary"** |
| **Electron shell** | no rewrite; bundle Node + Chromium | same as today | roughly +100 MB idle and a ~150 MB download (estimate, not measured here) | ~1 person-week; largest download; easiest `ffmpeg`/Chrome bundling | fine, but Tauri is smaller |

### Assumptions behind the person-week estimates

The port figures are estimates, not measurements. They assume: one developer already fluent
in the target language and in this codebase; **200–350 lines a day** for a port with the
TypeScript as a reference (the 7,445 lines at 300/day is ~5 weeks); the 63 MCP tools and the
`announce` plumbing are days, not weeks; and the expensive part is **parity testing**, because
the export's `ffmpeg` expressions have to keep matching the canvas preview within a pixel —
that is where the extra 5–15 weeks go, and where a port is most likely to quietly regress
what the repo already gets right.

## The "better as an app" question, split in two

**(a) Desktop packaging of the current web app.** Worth doing, and it does not need a
language change. What the user gains: a Dock/Start-menu icon, code signing and notarisation so
macOS stops warning, auto-update, one installer that also drops `ffmpeg` and a pinned Chrome
(today `findBrowser()` scans eight hard-coded paths and dies with "Set CHROME_PATH"), and an
app that starts without a terminal. What it does not remove: `ffmpeg` and headless Chrome are
still required, because text rendering *is* the React drawing code and the encoder *is*
`ffmpeg`. Tauri uses the system WebView (WKWebView on macOS, WebView2 on Windows), which is a
different engine from the Chrome for Testing that draws export text — so a Tauri shell does
**not** remove the Chrome dependency either. Electron would (Chromium is in the box), at
~100 MB idle and a much bigger download.

The browser-permission worries are already handled in the current design: uploads are chunked
and resumable (`server/uploads.ts`), the mic goes through `getUserMedia` in `AgentTab`, and
`public/manifest.webmanifest` already installs it as a PWA with a share target. A native shell
mostly improves distribution, not capability.

**(b) A genuinely native editor.** Not worth it. The preview draws text on a 2D canvas with 26
`ctx.*` calls, uses CSS `filter` for the looks (`cssFilter`), and runs one WebGL fragment
shader for the backdrop; the export reuses the same canvas code inside Chrome. A native
timeline would have to reimplement all of that *and* the `ffmpeg` expression builder, which is
the single most delicate code in the repo. The gain is frame-accurate scrubbing on very long
timelines — which the current `<video>`-per-clip preview already does acceptably — against
losing the entire web contributor pool.

## MCP and the agent-native premise

"63 MCP tools and a REST API any agent can drive" is not at risk from the language choice:
every Tier 1 SDK supports streamable HTTP and stdio, and the Rust and Go SDKs are on the
current spec. The risk is **per-tool ceremony**: each of the 63 tools has a zod shape today;
in Rust that becomes `schemars`-derived input structs, in Go hand-written JSON Schema or
struct tags, and the `announce` hint extraction that feeds the editor's live glow is another
piece to port. That is days, not weeks, but it is days spent to arrive at the same 63 tools.

## What I would actually do, in order

1. **Keep TypeScript. Close the `OPS` validation gap.** One zod parse at the single `OPS`
   dispatch boundary so REST and MCP reject the same arguments. This is the only correctness
   finding in this report with a live reproduction, and it is ~20 lines.
2. **Make export scale with assets, not clips.** Reuse one input per asset with `trim`
   filters instead of one `-ss/-t` input per clip. Measured 18.3 s → 8.9 s at 100 clips.
3. **Ship a desktop build of the existing app.** Tauri 2 for size and signing, or Electron if
   bundling Chromium to remove Chrome is worth the extra download. Bundle `ffmpeg` and either
   pin Chrome or download it on first run (`puppeteer` already knows how). No rewrite.
4. **If a single binary is genuinely wanted**, try `deno compile` on the existing TS first —
   it produced a working prod server in 0.24 s from the current code — before considering a
   port.
5. **Only then**, if a native server is still wanted, port `server/` behind the existing REST
   contract, keeping `shared/` in TS as the source of truth and generating the new language's
   types from it.

## What I could not determine

- **Windows and Linux export speed.** Every number here is Apple M4. The one open bug
  (hoodini/yuv-studio#1, `browser.close()` hanging on Windows) is a Puppeteer lifecycle issue,
  not a language one, but it means Windows export cost is unmeasured.
- **NVIDIA (`h264_nvenc`) throughput.** The code prefers it when present; this machine has no
  NVIDIA GPU, so all exports used `libx264`. VideoToolbox on macOS measured 8.32 s against
  `libx264`'s 9.34 s for the same 60 s clip — real but small, and it says the encoder is not
  where a rewrite would help.
- **Long-timeline preview behaviour.** I did not measure scrubbing on a multi-hour timeline,
  which is the one scenario where a native preview might be meaningfully better.
- **Real-world `deno compile` packaging.** The 254 MB binary started in 0.24 s and served 63
  tools, but `--node-modules-dir=manual` + `--unstable-sloppy-imports` are needed because the
  imports are extensionless. `node --experimental-strip-types` does **not** work today for the
  same reason (`ERR_MODULE_NOT_FOUND: shared/presets`), so native Node type stripping is not an
  option without adding `.ts` extensions throughout. How the Deno binary behaves across a full
  `npm ci` and code-signing was not tested.
