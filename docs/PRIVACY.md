# Privacy: what the studio measures, and what it never does

The studio learns how it is used so it can get simpler: which buttons people look for, where they get stuck, which automatic edits they like. It does this without a third party and without ever looking at what you make.

## What is never collected

- Your videos, photos, audio, transcripts, captions, prompts or the text you type.
- File names, project names, customer names, brand names.
- Your name, email, IP address or account.

A click is recorded as the button's id (for example `sidebar.export`), never as the text on it, because a button can carry a project name.

## What is collected, and only after you agree

When you open the studio it asks once. If you say no, nothing is sent, ever. If you say yes:

- **An anonymous id**, made at random in your browser. It is not linked to any account.
- **Screens and clicks**: which window you opened, which button you pressed, and where on the screen the press was (in percent), so we can see where people look for things. A press on something that is not a button is counted too. What is written or shown there is never recorded.
- **Steps to a finished video**: uploaded, ran an automatic edit, got the result, exported, published. Times and counts only.
- **Signs of trouble**: a button clicked three times in a second, an error in the page, an undo.
- **Your thumbs** after an automatic edit, and the reason you chose if it was a thumbs down.
- **Context**: phone, tablet or computer; the interface language; the country (from the network, never the address).
- **A/B tests**: which version of a screen you saw, so we can keep the one that works better.

## The results of your videos

When you connect YouTube or Instagram, the studio reads how your published videos did (views, watch time, comments count and so on) straight from the network and keeps it in `data/` on the computer that runs the studio. It is not part of the usage measuring above and is not sent to us. It reads counts only, not who watched or what people wrote. Disconnecting an account deletes its numbers.

## Channels that inspire, and real footage

The channels you add are kept in `data/` on the computer that runs the studio. It reads their public feed from YouTube, like any feed reader, with no account. A search for real footage sends the search words (for example "F-35 helmet") to Wikimedia, NASA, iNaturalist, Openverse or the stock site, never your video or your text. The transcript and pictures of the video go to the AI you connected, as in every automatic edit.

## The public home page

The home page asks nothing, because it keeps nothing in your browser: no cookies, no local storage, no Google Analytics, no pixels. Our own server counts a visit by a code made from a secret that changes every day, your network address and your browser, and keeps only that code, never the address. So a visitor counts once a day and is someone new tomorrow. What is counted: which sections were reached, which buttons were pressed (sign up, GitHub, the menu), the language, and where the visit came from (the campaign tags in the link, and the host of the site that linked here, never its page). A browser with Do Not Track or Global Privacy Control turned on is not counted at all.

## AI agents (MCP)

An agent you connect can read your projects and, with the looking tools, see pictures of your video. Those go to that agent's maker under your own account there, only when you give it work.

When Claude, Codex, Copilot or another agent drives the studio, the studio counts which tool it called, how long it took, whether it worked, and the agent's name. Never the arguments, so never your content.

## Where it goes

- **On our cloud**: to our own server. No Google Analytics, no Meta pixel, no third party.
- **On your own computer** (the free local edition): into `data/analytics/` on your computer, and nowhere else. It is sent to us only if you turn on "share anonymous usage" in the settings, and you can turn it off at any time.

Events are kept for up to 180 days.

## Your rights

- **Change your mind**: the privacy link at the bottom of the settings turns measuring on or off.
- **Be forgotten**: "Delete what was recorded about me" removes every event of your anonymous id from the server, at once.
- **Ask**: open an issue on the studio's GitHub repository.

## Automatic edits through GitHub Copilot or Codex

Off by default. When the owner chooses one in the AI agent tab, the automatic edits, translation and checks send the transcript, and pictures from the video where a step looks at it, to GitHub (Copilot) or OpenAI (Codex), through the program signed in on this computer, under the owner's own plan and its data settings. The program can only answer: every tool (web, browser, connections, plugins, commands, files) is switched off, a run that starts one all the same is stopped and its answer thrown away, and it works in an empty temporary folder without the user's settings, which is deleted afterwards. A customer who signs in to the studio is never served through it.
