# Who owns the studio, and what may be sold

*A record of facts, not legal advice. Checked on 28 December 2026.*

**Copyright © 2026 Yuval Avidani.** He owns the code of YUV.AI Studio. It was written by him, with AI coding tools. No code of another contributor has been merged.

## Two licenses, one owner

- **Everyone** gets the code under the [AGPL-3.0](../LICENSE). A version that was published stays available under it.
- **The owner** is not bound by the AGPL for his own code. He may sell it, license it on other terms, close future versions, run it as a service, or transfer it all.

This works as long as every line is his, or came with permission to do the same. So:

1. Outside code goes in only after its author signed the [Contributor License Agreement](../CLA.md). Signatures are kept in the branch `cla-signatures`.
2. Ideas may be used and are credited. Code without a signature is not copied.
3. `npm run test:rights` fails when the history has an unknown author, or a package has a license that is not on the list. The public edition is not published while it fails.

## Third-party parts

They belong to their authors, and allow commercial use on these terms:

| Part | License | In a commercial product |
|---|---|---|
| npm packages that run in the studio | MIT, ISC, BSD, Apache-2.0, Unlicense | Yes, with their notices |
| Fonts | OFL-1.1 | Yes, as part of a product; not sold by themselves |
| Build tools (Lightning CSS) | MPL-2.0 | Yes; not part of the product |
| ffmpeg | LGPL or GPL, by the build | Installed by the user and run as a separate program. Whoever ships it inside a product follows its license, and checks the H.264 and AAC patent terms |
| Transcription: faster-whisper, Whisper, ivrit.ai | MIT, Apache-2.0 | Yes |
| Face finding: OpenCV and its detectors | Apache-2.0, BSD-style | Yes |
| **Background removal: Robust Video Matting** | **GPL-3.0** | **Not inside a closed product.** It is not in this repository: it is downloaded from its authors on first use. `STUDIO_GPL_MODEL=off` turns it off |
| Stock footage, music, AI services | The terms of each service | By those terms |

The names and logos are trademarks and are not covered by the AGPL: see [TRADEMARK.md](../TRADEMARK.md).
