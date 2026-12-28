#!/usr/bin/env node
// Read-only check of the studio's MCP server from a real MCP client (the official SDK), over both transports.
//
//   npm run test:mcp                      all three ways in, against http://127.0.0.1:5177
//   npm run test:mcp -- --http            only streamable HTTP
//   npm run test:mcp -- --stdio           only the stdio launcher (server/mcp-stdio.ts)
//   npm run test:mcp -- --bridge          only the stdio bridge (scripts/mcp-bridge.mjs)
//   npm run test:mcp -- --url http://127.0.0.1:5199
//
// It runs tools/list and ONE read-only tool (list_projects). It prints the tool names and the NUMBER of
// projects, never their names. It changes nothing in the studio. The studio must be running.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const base = String(opt('--url', process.env.STUDIO_URL || 'http://127.0.0.1:5177')).replace(/\/(mcp)?\/?$/, '');
const only = flag('--http') ? 'http' : flag('--stdio') ? 'stdio' : flag('--bridge') ? 'bridge' : '';
// A studio on another computer needs its access token. It is read from the environment and never printed.
const token = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(base) ? '' : process.env.STUDIO_TOKEN || '';

/** The headline abilities an agent should find. A missing one fails the run. */
const EXPECTED = ['list_projects', 'create_project', 'get_project', 'import_media', 'cut_range', 'generate_captions', 'export', 'look_at_video', 'get_task', 'send_to_studio'];

/** How many projects a list_projects answer holds, without reading their names. */
function countProjects(result) {
  const text = (result.content || []).find((c) => c.type === 'text')?.text || '';
  try {
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : data.projects || data.items;
    if (Array.isArray(list)) return list.length;
  } catch {
    /* not JSON: count the lines that carry a project id */
  }
  return (text.match(/\bp_[A-Za-z0-9]+/g) || []).length;
}

async function check(label, transport) {
  const client = new Client({ name: 'yuv-studio-test', version: '1.0.0' });
  const started = Date.now();
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    const missing = EXPECTED.filter((n) => !names.includes(n));
    const res = await client.callTool({ name: 'list_projects', arguments: {} });
    if (res.isError) throw new Error('list_projects answered with an error');
    console.log(`\n${label}: OK in ${Date.now() - started} ms`);
    console.log(`  server   ${client.getServerVersion()?.name} ${client.getServerVersion()?.version}`);
    console.log(`  tools    ${names.length}`);
    console.log(`  projects ${countProjects(res)} (list_projects, names not shown)`);
    console.log(`  names    ${names.join(', ')}`);
    if (missing.length) throw new Error(`missing tools: ${missing.join(', ')}`);
    return names;
  } finally {
    await client.close().catch(() => {});
  }
}

const results = {};
let failed = false;
const run = async (label, make) => {
  try {
    results[label] = await check(label, make());
  } catch (err) {
    failed = true;
    console.error(`\n${label}: FAILED - ${err?.message || err}`);
  }
};

console.log(`Studio: ${base}`);
if (!only || only === 'http') {
  await run('http', () => new StreamableHTTPClientTransport(new URL(`${base}/mcp`), token ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } } : undefined));
}
if (!only || only === 'stdio') {
  // The same launcher an agent starts: tsx server/mcp-stdio.ts, talking to the running studio.
  await run(
    'stdio',
    () =>
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(root, 'server', 'mcp-stdio.ts')],
        cwd: root,
        env: { ...process.env, STUDIO_URL: base, STUDIO_TOKEN: token },
        stderr: 'inherit',
      }),
  );
}

if (!only || only === 'bridge') {
  // What Claude Desktop starts: a plain Node process that forwards to the studio's HTTP endpoint.
  await run(
    'bridge',
    () =>
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(root, 'scripts', 'mcp-bridge.mjs')],
        cwd: root,
        env: { ...process.env, STUDIO_URL: base, STUDIO_TOKEN: token },
        stderr: 'inherit',
      }),
  );
}

// The stdio launcher builds its own tool list, so it can fall behind the running studio. Say so; it is not a failure.
for (const other of ['stdio', 'bridge']) {
  if (!results.http || !results[other]) continue;
  const onlyHttp = results.http.filter((n) => !results[other].includes(n));
  const onlyOther = results[other].filter((n) => !results.http.includes(n));
  if (!onlyHttp.length && !onlyOther.length) console.log(`\n${other} lists the same ${results.http.length} tools as http.`);
  else {
    console.log(`\n${other} lists different tools than http:`);
    if (onlyHttp.length) console.log(`  only over http (${onlyHttp.length}): ${onlyHttp.join(', ')}`);
    if (onlyOther.length) console.log(`  only over ${other} (${onlyOther.length}): ${onlyOther.join(', ')}`);
  }
}
if (failed) {
  console.error('\nIs the studio running? Start it with: npm start');
  process.exit(1);
}
