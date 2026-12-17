#!/usr/bin/env node
// stdio bridge to the running studio's MCP endpoint, for clients that can only start a process
// (Claude Desktop's config file). It forwards every MCP message to POST <studio>/mcp and back, so
// the client sees exactly the tools the running studio serves. Plain Node, starts in under a second.
//
//   node scripts/mcp-bridge.mjs            STUDIO_URL (default http://127.0.0.1:5177)
//
// For a studio on another computer set STUDIO_URL to its https address and STUDIO_TOKEN to the
// access token. The token is read from the environment only and is never written or logged.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const base = (process.env.STUDIO_URL || 'http://127.0.0.1:5177').replace(/\/(mcp)?\/?$/, '');
const token = process.env.STUDIO_TOKEN || '';
const local = new StdioServerTransport();
const remote = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), token ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } } : undefined);

/** Answer a request the studio could not take, so the client shows a reason instead of hanging. */
const fail = (msg, err) => {
  process.stderr.write(`yuv-studio bridge: ${err?.message || err}\n`);
  if (msg && msg.id !== undefined && msg.method) {
    void local.send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `YUV.AI Studio is not answering at ${base}. Start it (npm start) and try again.` } }).catch(() => {});
  }
};

local.onmessage = (msg) => void remote.send(msg).catch((err) => fail(msg, err));
remote.onmessage = (msg) => void local.send(msg).catch(() => {});
remote.onerror = (err) => process.stderr.write(`yuv-studio bridge: ${err?.message || err}\n`);
local.onclose = () => void remote.close().finally(() => process.exit(0));
process.stdin.on('end', () => process.exit(0));

await remote.start();
await local.start();
