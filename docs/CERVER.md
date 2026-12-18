# Use the studio on a computer in your Cerver pool

[Cerver](https://cerver.ai) puts your computers in one private network (WireGuard) and lets ChatGPT, Claude or Claude Code run work on them. For the studio that means two things, without a domain, a tunnel or an open port:

1. **Open the editor from another device.** Your laptop or phone reaches the studio on your strong computer at its private Cerver address.
2. **Edit from ChatGPT or Claude.** Ask in the chat app; the work runs on the computer that has the footage, the GPU and ffmpeg, with the Claude or ChatGPT plan already signed in there.

```
laptop / phone  ->  Cerver private network (WireGuard)  ->  studio PC :5177
ChatGPT / Claude  ->  Cerver  ->  Claude Code on the studio PC  ->  studio MCP
```

Cerver runs on macOS, Linux and Android today. Windows is not supported yet; on a Windows PC use [REMOTE.md](REMOTE.md).

## 1. Put the studio computer in your pool

On the computer that runs the studio:

```bash
curl -fsSL https://cerver.ai/install.sh | bash
sudo ~/.cerver/bin/cerver net install
```

The second line joins the private network and asks for the computer's password once. Do the same on the laptop you want to edit from (on Android, install the Cerver app). Then list the addresses:

```bash
cerver net
```

```
DEVICE      ADDRESS     STATE    OS
studio-pc   100.96.0.1  online   darwin
laptop      100.96.0.2  online   darwin
```

## 2. Let the studio answer on its private address

The studio listens on `127.0.0.1` only. In `.env` in the project folder, use the studio computer's address from `cerver net`:

```
HOST=100.96.0.1
STUDIO_ALLOWED_HOSTS=100.96.0.1:5177
STUDIO_TOKEN=<a long random secret>
```

Make the secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Restart the studio. On the laptop, open `http://100.96.0.1:5177` and type the token once; the browser stays signed in for 30 days, exactly as in [REMOTE.md](REMOTE.md). MCP clients on the laptop use `http://100.96.0.1:5177/mcp` with `Authorization: Bearer <token>` ([MCP.md](MCP.md)).

Only devices in your Cerver network can reach that address, and the token is still required, so a device on the network that should not open the studio still cannot.

## 3. Edit from ChatGPT or Claude

On the studio computer, connect Claude Code to the studio once (it talks to `127.0.0.1`, so no token is needed there):

```bash
claude mcp add --transport http --scope user yuv-studio http://127.0.0.1:5177/mcp
```

Then, from anywhere:

- **ChatGPT or Claude:** add a connector with the URL `https://gateway.cerver.ai/mcp` and click Sign in with Cerver. Ask for things like:

  ```text
  On studio-pc, ask Claude Code to import ~/Videos/launch.mp4 in YUV.AI Studio,
  cut the silences, add Hebrew captions with word highlight and export for Reels.
  ```

- **A terminal:**

  ```bash
  cerver run --on studio-pc "In YUV.AI Studio, cut the silences in the open project and export for Reels"
  ```

The editor on the studio computer follows each edit live, as with any MCP client, and you can undo any of them.

## What is and is not protected

- Traffic between your devices is encrypted by WireGuard.
- The studio's token is still the lock on `:5177`. Anyone with it can read any file on the studio computer through import-by-path, so treat it like a password and never commit `.env`.
- Section 3 runs an agent on the studio computer with that computer's files. Only connect apps you trust, and choose "look only" when signing in if the app should not run work.
