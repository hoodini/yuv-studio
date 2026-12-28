#!/usr/bin/env node
// Connect YUV.AI Studio's MCP server to the coding agents installed on this computer, in one step.
//
//   npm run connect                       add "yuv-studio" to every agent found
//   npm run connect -- --dry-run          show what would be written, change nothing
//   npm run connect -- --only codex,grok  only these agents (also adds one that was not detected)
//   npm run connect -- --remove           take "yuv-studio" out again
//   npm run connect -- --url http://127.0.0.1:5199
//   npm run connect -- --json             print the result as JSON (the studio's "send to" window reads it)
//   npm run connect -- --home <dir>       use <dir> instead of your home folder (for testing on copies)
//
// Each agent keeps its MCP servers in its own file and format. This script merges one entry named
// "yuv-studio" into that file: every other server and setting stays as it is, and the file is copied
// to <file>.bak-yuv-studio-<time> before it changes. A file that cannot be read safely (broken, or
// JSON with comments) is left alone and the snippet to paste by hand is printed instead.
//
// It writes the local, token-free form only. It never reads, writes or prints an access token.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = 'yuv-studio';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- arguments ----------
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f) => {
  const i = argv.indexOf(f);
  if (i < 0) return '';
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) die(`${f} needs a value`);
  return v;
};
function die(msg) {
  console.error(msg);
  process.exit(2);
}
if (has('--help') || has('-h')) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 17).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(0);
}
const known = ['--dry-run', '--remove', '--home', '--only', '--url', '--json', '--help', '-h'];
const withValue = ['--home', '--only', '--url'];
for (let i = 0; i < argv.length; i++) {
  if (!known.includes(argv[i])) die(`Unknown option ${argv[i]}. See --help.`);
  if (withValue.includes(argv[i])) i++;
}
const DRY = has('--dry-run');
const REMOVE = has('--remove');
const customHome = val('--home');
const HOME = customHome ? path.resolve(customHome) : os.homedir();
if (customHome && !fs.existsSync(HOME)) die(`--home ${HOME} does not exist`);
const BASE = (val('--url') || 'http://127.0.0.1:5177').replace(/\/(mcp)?\/?$/, '');
if (!/^https?:\/\/[^/\s]+$/.test(BASE)) die(`--url must look like http://127.0.0.1:5177, got ${BASE}`);
const URL_MCP = `${BASE}/mcp`;
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(BASE);

// ---------- where each agent keeps its config ----------
// With --home nothing outside that folder is looked at: no environment overrides.
const env = (k) => (customHome ? '' : process.env[k] || '');
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const appData = customHome ? (win ? path.join(HOME, 'AppData', 'Roaming') : mac ? path.join(HOME, 'Library', 'Application Support') : path.join(HOME, '.config')) : win ? process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming') : mac ? path.join(HOME, 'Library', 'Application Support') : process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');
const xdg = env('XDG_CONFIG_HOME') || path.join(HOME, '.config');
const firstExisting = (...files) => files.find((f) => fs.existsSync(f)) || files[0];

function onPath(bin, extraDirs = []) {
  const dirs = [...(process.env.PATH || '').split(path.delimiter), ...extraDirs].filter(Boolean);
  const exts = win ? ['.exe', '.cmd', '.bat', '.ps1', ''] : [''];
  return dirs.some((d) => exts.some((e) => fs.existsSync(path.join(d, bin + e))));
}
const realHome = os.homedir();
const localApp = process.env.LOCALAPPDATA || '';

const q = (s) => JSON.stringify(s);
const http = (before = {}, after = {}) => ({ ...before, url: URL_MCP, ...after });
// Claude Desktop's config file starts processes only, so it gets a small bridge to the HTTP endpoint.
// The full path of this Node is used because an app started from the Start menu may not have Node on PATH.
const bridge = () => ({ command: process.execPath, args: [path.join(ROOT, 'scripts', 'mcp-bridge.mjs')], env: { STUDIO_URL: BASE } });

/**
 * id        name for --only
 * detect    is the agent on this computer: its command, or its config folder
 * file      the config file
 * kind      json | toml | yaml, with `key` = where the servers live
 * entry     what is written under "yuv-studio"
 * cli       the agent's own command that does the same (printed, not run)
 * check     how to see that it worked
 */
const AGENTS = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    transport: 'http',
    detect: () => onPath('claude') || fs.existsSync(path.join(HOME, '.claude')),
    file: () => path.join(env('CLAUDE_CONFIG_DIR') || HOME, '.claude.json'),
    kind: 'json',
    key: 'mcpServers',
    entry: () => http({ type: 'http' }),
    cli: `claude mcp add --transport http --scope user ${NAME} ${URL_MCP}`,
    cliRemove: `claude mcp remove --scope user ${NAME}`,
    check: 'claude mcp list',
  },
  {
    id: 'claude-desktop',
    label: 'Claude Desktop',
    transport: 'stdio bridge',
    detect: () => fs.existsSync(path.join(appData, 'Claude')),
    file: () => path.join(appData, 'Claude', 'claude_desktop_config.json'),
    kind: 'json',
    key: 'mcpServers',
    entry: bridge,
    check: 'quit and reopen Claude Desktop, then Settings > Developer',
  },
  {
    id: 'codex',
    label: 'Codex',
    transport: 'http',
    detect: () => onPath('codex') || fs.existsSync(path.join(HOME, '.codex')),
    file: () => path.join(env('CODEX_HOME') || path.join(HOME, '.codex'), 'config.toml'),
    kind: 'toml',
    key: 'mcp_servers',
    entry: () => http(),
    cli: `codex mcp add ${NAME} --url ${URL_MCP}`,
    cliRemove: `codex mcp remove ${NAME}`,
    check: 'codex mcp list',
  },
  {
    id: 'copilot-cli',
    label: 'GitHub Copilot CLI',
    transport: 'http',
    detect: () => onPath('copilot') || fs.existsSync(path.join(HOME, '.copilot')),
    file: () => path.join(env('COPILOT_HOME') || path.join(HOME, '.copilot'), 'mcp-config.json'),
    kind: 'json',
    key: 'mcpServers',
    entry: () => http({ type: 'http' }, { tools: ['*'] }),
    cli: `copilot mcp add --transport http ${NAME} ${URL_MCP}`,
    cliRemove: `copilot mcp remove ${NAME}`,
    check: `copilot mcp get ${NAME}`,
  },
  {
    id: 'vscode',
    label: 'VS Code (Copilot)',
    transport: 'http',
    detect: () => fs.existsSync(path.join(appData, 'Code', 'User')),
    file: () => path.join(appData, 'Code', 'User', 'mcp.json'),
    kind: 'json',
    key: 'servers',
    entry: () => http({ type: 'http' }),
    cli: `code --add-mcp ${q(JSON.stringify({ name: NAME, type: 'http', url: URL_MCP }))}`,
    check: 'VS Code: "MCP: List Servers"',
  },
  {
    id: 'vscode-insiders',
    label: 'VS Code Insiders',
    transport: 'http',
    detect: () => fs.existsSync(path.join(appData, 'Code - Insiders', 'User')),
    file: () => path.join(appData, 'Code - Insiders', 'User', 'mcp.json'),
    kind: 'json',
    key: 'servers',
    entry: () => http({ type: 'http' }),
    cli: `code-insiders --add-mcp ${q(JSON.stringify({ name: NAME, type: 'http', url: URL_MCP }))}`,
    check: 'VS Code: "MCP: List Servers"',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    transport: 'http',
    detect: () => fs.existsSync(path.join(HOME, '.cursor')),
    file: () => path.join(HOME, '.cursor', 'mcp.json'),
    kind: 'json',
    key: 'mcpServers',
    entry: () => http(),
    check: 'Cursor: Settings > MCP',
  },
  {
    id: 'gemini',
    label: 'Gemini CLI',
    transport: 'http',
    detect: () => onPath('gemini') || fs.existsSync(path.join(HOME, '.gemini')),
    file: () => path.join(HOME, '.gemini', 'settings.json'),
    kind: 'json',
    key: 'mcpServers',
    // In Gemini's settings `httpUrl` is streamable HTTP; `url` would mean SSE.
    entry: () => ({ httpUrl: URL_MCP }),
    cli: `gemini mcp add -s user -t http ${NAME} ${URL_MCP}`,
    cliRemove: `gemini mcp remove -s user ${NAME}`,
    check: 'gemini mcp list',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    transport: 'http',
    detect: () => onPath('opencode') || fs.existsSync(path.join(xdg, 'opencode')),
    file: () => firstExisting(path.join(xdg, 'opencode', 'opencode.json'), path.join(xdg, 'opencode', 'opencode.jsonc')),
    kind: 'json',
    key: 'mcp',
    entry: () => ({ type: 'remote', url: URL_MCP, enabled: true }),
    cli: `opencode mcp add ${NAME} --url ${URL_MCP}`,
    check: 'opencode mcp list',
    fresh: { $schema: 'https://opencode.ai/config.json' },
  },
  {
    id: 'grok',
    label: 'Grok CLI',
    transport: 'http',
    detect: () => onPath('grok', [path.join(realHome, '.grok', 'bin')]) || fs.existsSync(path.join(HOME, '.grok')),
    file: () => path.join(env('GROK_HOME') || path.join(HOME, '.grok'), 'config.toml'),
    kind: 'toml',
    key: 'mcp_servers',
    entry: () => http(),
    cli: `grok mcp add --transport http ${NAME} ${URL_MCP}`,
    cliRemove: `grok mcp remove ${NAME}`,
    check: `grok mcp doctor ${NAME}`,
  },
  {
    // From Meta's documentation (dev.meta.ai/docs/muse-code/extending); not tried on an installed Muse yet.
    id: 'muse',
    label: 'Muse Code',
    transport: 'http',
    detect: () => onPath('muse') || fs.existsSync(path.join(HOME, '.config', 'muse')),
    file: () => path.join(xdg, 'muse', 'settings.json'),
    kind: 'json',
    key: 'mcp_servers',
    fresh: { schema_version: 1 },
    entry: () => ({ transport: 'streamable_http', url: URL_MCP, enabled: true, mode: 'optional' }),
    check: 'muse, then /mcp',
  },
  {
    id: 'hermes',
    label: 'Hermes',
    transport: 'http',
    detect: () => onPath('hermes', localApp ? [path.join(localApp, 'hermes', 'hermes-agent', 'venv', 'Scripts')] : []) || fs.existsSync(path.join(HOME, '.hermes')),
    file: () => path.join(env('HERMES_HOME') || path.join(HOME, '.hermes'), 'config.yaml'),
    kind: 'yaml',
    key: 'mcp_servers',
    entry: () => http({}, { enabled: true }),
    cli: `hermes mcp add ${NAME} --url ${URL_MCP}`,
    cliRemove: `hermes mcp remove ${NAME}`,
    check: `hermes mcp test ${NAME}`,
  },
  {
    id: 'pi',
    label: 'Pi',
    transport: 'http',
    detect: () => onPath('pi') || fs.existsSync(path.join(HOME, '.pi', 'agent')),
    file: () => path.join(HOME, '.pi', 'agent', 'mcp.json'),
    kind: 'json',
    key: 'mcpServers',
    entry: () => http(),
    cli: `pi mcp add ${NAME} --url ${URL_MCP}`,
    cliRemove: `pi mcp remove ${NAME}`,
    check: 'pi mcp list',
  },
];

// ---------- JSON ----------
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const hasJsonComments = (text) => text.replace(/"(?:[^"\\]|\\.)*"/g, '""').match(/\/\/|\/\*/) !== null;

function planJson(agent, text) {
  const entry = agent.entry();
  const snippet = JSON.stringify({ [agent.key]: { [NAME]: entry } }, null, 2);
  if (text === null) {
    if (REMOVE) return { action: 'not there' };
    return { action: 'create file', next: JSON.stringify({ ...(agent.fresh || {}), [agent.key]: { [NAME]: entry } }, null, 2) + '\n', snippet };
  }
  const body = text.replace(/^﻿/, '');
  let data;
  try {
    data = body.trim() ? JSON.parse(body) : {};
  } catch {
    return { action: 'left alone', note: hasJsonComments(body) ? 'the file has comments, which a rewrite would lose: paste the snippet by hand' : 'the file is not valid JSON: fix it, or paste the snippet by hand', snippet };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { action: 'left alone', note: 'unexpected content', snippet };
  const servers = data[agent.key];
  if (servers !== undefined && (!servers || typeof servers !== 'object' || Array.isArray(servers))) return { action: 'left alone', note: `"${agent.key}" is not an object`, snippet };
  const current = servers?.[NAME];
  let action;
  if (REMOVE) {
    if (current === undefined) return { action: 'not there' };
    delete servers[NAME];
    action = 'remove';
  } else {
    if (current !== undefined && same(current, entry)) return { action: 'already set' };
    action = current === undefined ? 'add' : 'update';
    data[agent.key] = { ...(servers || {}), [NAME]: entry };
  }
  // Keep the file's own indentation and line endings.
  const indent = body.match(/^\{\r?\n([ \t]+)"/)?.[1] ?? '  ';
  let next = JSON.stringify(data, null, indent);
  if (body.includes('\r\n')) next = next.replace(/\n/g, '\r\n');
  if (/\n$/.test(body) || !body.trim()) next += body.includes('\r\n') ? '\r\n' : '\n';
  return { action, next: (text.startsWith('﻿') ? '﻿' : '') + next, snippet };
}

// ---------- TOML (Codex, Grok): text edit of one table, the rest of the file is not touched ----------
const tomlValue = (v) => (typeof v === 'string' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(tomlValue).join(', ')}]` : v && typeof v === 'object' ? `{ ${Object.entries(v).map(([k, x]) => `${k} = ${tomlValue(x)}`).join(', ')} }` : String(v));
const tomlBlock = (key, entry) => [`[${key}.${NAME}]`, ...Object.entries(entry).map(([k, v]) => `${k} = ${tomlValue(v)}`)].join('\n');

function planToml(agent, text) {
  const block = tomlBlock(agent.key, agent.entry());
  if (text === null) return REMOVE ? { action: 'not there' } : { action: 'create file', next: block + '\n', snippet: block };
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const header = new RegExp(`^\\s*\\[\\s*${agent.key}\\s*\\.\\s*(?:${NAME}|"${NAME}"|'${NAME}')\\s*(?:\\..*)?\\]\\s*(?:#.*)?$`);
  // An entry written as an inline table (`[mcp_servers]` then `yuv-studio = {...}`) is not something to edit blind.
  if (lines.some((l) => new RegExp(`^\\s*(?:${agent.key}\\s*\\.\\s*)?["']?${NAME}["']?\\s*=\\s*\\{`).test(l))) return { action: 'left alone', note: `"${NAME}" is written as an inline table: edit it by hand`, snippet: block };
  const kept = [];
  const old = [];
  let inside = false;
  for (const line of lines) {
    if (/^\s*\[/.test(line)) inside = header.test(line);
    (inside ? old : kept).push(line);
  }
  const had = old.length > 0;
  const norm = (ls) => ls.map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).join('\n');
  if (REMOVE) {
    if (!had) return { action: 'not there' };
  } else if (had && norm(old) === norm(block.split('\n'))) return { action: 'already set' };
  while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
  let next = kept.join(eol);
  if (!REMOVE) next += (next ? eol + eol : '') + block.split('\n').join(eol);
  return { action: REMOVE ? 'remove' : had ? 'update' : 'add', next: next + eol, snippet: block };
}

// ---------- YAML (Hermes): text edit of one entry under a top-level block mapping ----------
const yamlValue = (v) => (typeof v === 'string' ? JSON.stringify(v) : String(v));

function planYaml(agent, text) {
  const entry = agent.entry();
  const entryLines = (pad, step) => [`${pad}${NAME}:`, ...Object.entries(entry).map(([k, v]) => `${pad}${step}${k}: ${yamlValue(v)}`)];
  const snippet = [`${agent.key}:`, ...entryLines('  ', '  ')].join('\n');
  if (text === null) return REMOVE ? { action: 'not there' } : { action: 'create file', next: snippet + '\n', snippet };
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const top = lines.findIndex((l) => new RegExp(`^${agent.key}\\s*:`).test(l));
  const done = (action, out) => ({ action, next: out.join(eol).replace(/(\r?\n)*$/, '') + eol, snippet });
  if (top < 0) {
    if (REMOVE) return { action: 'not there' };
    const out = [...lines];
    while (out.length && !out[out.length - 1].trim()) out.pop();
    return done('add', [...out, ...(out.length ? [''] : []), ...snippet.split('\n')]);
  }
  const rest = lines[top].slice(lines[top].indexOf(':') + 1).replace(/#.*$/, '').trim();
  // The block ends at the next line that starts in column 0 (comments and blank lines aside).
  let end = top + 1;
  while (end < lines.length && (!lines[end].trim() || /^\s/.test(lines[end]) || /^#/.test(lines[end]))) end++;
  while (end > top + 1 && (!lines[end - 1].trim() || /^#/.test(lines[end - 1]))) end--;
  const children = lines.slice(top + 1, end);
  const firstChild = children.find((l) => l.trim() && !l.trim().startsWith('#'));
  if (rest && rest !== '{}' && rest !== 'null' && rest !== '~') return { action: 'left alone', note: `"${agent.key}" is written on one line: edit it by hand`, snippet };
  if (!firstChild) {
    if (REMOVE) return { action: 'not there' };
    return done('add', [...lines.slice(0, top), `${agent.key}:`, ...entryLines('  ', '  '), ...lines.slice(end)]);
  }
  const pad = firstChild.match(/^\s*/)[0];
  if (firstChild.trim().startsWith('- ')) return { action: 'left alone', note: `"${agent.key}" is a list, expected a mapping`, snippet };
  const isMine = (l) => new RegExp(`^${pad}(?:${NAME}|"${NAME}"|'${NAME}')\\s*:`).test(l);
  const from = children.findIndex(isMine);
  let to = from;
  if (from >= 0) {
    to = from + 1;
    while (to < children.length && (!children[to].trim() || children[to].match(/^\s*/)[0].length > pad.length)) to++;
    while (to > from + 1 && !children[to - 1].trim()) to--;
  }
  const mine = from >= 0 ? children.slice(from, to) : [];
  const wanted = entryLines(pad, '  ');
  const norm = (ls) => ls.map((l) => l.trim().replace(/^(\w+):\s*["']?(.*?)["']?$/, '$1: $2')).filter(Boolean).join('\n');
  if (REMOVE) {
    if (from < 0) return { action: 'not there' };
    const left = [...children.slice(0, from), ...children.slice(to)];
    const empty = !left.some((l) => l.trim() && !l.trim().startsWith('#'));
    return done('remove', [...lines.slice(0, top), ...(empty ? [] : [lines[top], ...left]), ...lines.slice(end)]);
  }
  if (from >= 0 && norm(mine) === norm(wanted)) return { action: 'already set' };
  const merged = from >= 0 ? [...children.slice(0, from), ...wanted, ...children.slice(to)] : [...wanted, ...children];
  return done(from >= 0 ? 'update' : 'add', [...lines.slice(0, top), lines[top], ...merged, ...lines.slice(end)]);
}

const PLAN = { json: planJson, toml: planToml, yaml: planYaml };

// ---------- run ----------
const only = val('--only').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const unknown = only.filter((id) => !AGENTS.some((a) => a.id === id));
if (unknown.length) die(`Unknown agent: ${unknown.join(', ')}. Known: ${AGENTS.map((a) => a.id).join(', ')}`);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const rows = [];
const details = [];
let failed = false;

for (const agent of AGENTS) {
  if (only.length && !only.includes(agent.id)) continue;
  const file = agent.file();
  const detected = agent.detect();
  const row = { agent: agent.label, id: agent.id, found: detected ? 'yes' : 'no', transport: agent.transport, file, action: '' };
  rows.push(row);
  if (!detected && !only.includes(agent.id)) {
    row.action = 'skipped (not installed)';
    continue;
  }
  let plan;
  try {
    // Read twice around the planning: an agent that is running may rewrite its own file at any moment.
    const read = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
    let text = read();
    plan = PLAN[agent.kind](agent, text);
    if (plan.next !== undefined && !DRY) {
      if (read() !== text) {
        text = read();
        plan = PLAN[agent.kind](agent, text);
      }
      if (plan.next !== undefined) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        // These files can hold other servers' keys. Keep the permissions the file had (owner-only for a
        // new one), on the rewritten file and on the backup, so a rewrite never makes it wider-readable.
        const mode = text !== null ? fs.statSync(file).mode & 0o777 : 0o600;
        if (text !== null) {
          row.backup = `${file}.bak-${NAME}-${stamp}`;
          fs.copyFileSync(file, row.backup);
          fs.chmodSync(row.backup, mode);
        }
        const tmp = `${file}.tmp-${NAME}-${process.pid}`;
        try {
          fs.writeFileSync(tmp, plan.next, { mode });
          fs.chmodSync(tmp, mode); // the mode given at creation is cut by the umask; this sets it exactly
          fs.renameSync(tmp, file);
        } catch (err) {
          fs.rmSync(tmp, { force: true });
          throw err;
        }
      }
    }
  } catch (err) {
    failed = true;
    row.action = `failed: ${err?.message || err}`;
    continue;
  }
  const changes = plan.next !== undefined;
  row.action = (DRY && changes ? 'would ' : '') + plan.action + (plan.note ? ` (${plan.note})` : '');
  if (plan.action === 'left alone') failed = true;
  if (DRY || plan.action === 'left alone') details.push({ agent, row, plan });
}

if (has('--json')) {
  console.log(JSON.stringify(rows.map(({ id, agent, found, action }) => ({ id, agent, found, action }))));
  process.exit(failed ? 1 : 0);
}

const cols = [
  ['Agent', (r) => r.agent],
  ['--only', (r) => r.id],
  ['Found', (r) => r.found],
  ['Transport', (r) => r.transport],
  ['Config file', (r) => r.file],
  ['Action', (r) => r.action],
];
const width = cols.map(([h, get]) => Math.max(h.length, ...rows.map((r) => get(r).length)));
const line = (cells) => cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(width[i]))).join('  ');
console.log(`YUV.AI Studio MCP: ${URL_MCP}${DRY ? '   (dry run, nothing is written)' : ''}${customHome ? `\nHome folder: ${HOME}` : ''}\n`);
console.log(line(cols.map(([h]) => h)));
console.log(line(width.map((w) => '-'.repeat(w))));
for (const r of rows) console.log(line(cols.map(([, get]) => get(r))));

for (const { agent, row, plan } of details) {
  if (!plan.snippet && !agent.cli) continue;
  console.log(`\n${agent.label}  ${row.file}`);
  const cli = REMOVE ? agent.cliRemove : agent.cli;
  if (cli) console.log(`  the agent's own command for this:  ${cli}`);
  if (plan.snippet && !REMOVE) console.log(`  ${plan.action === 'left alone' ? 'paste by hand' : 'entry'}:\n${plan.snippet.split('\n').map((l) => '    ' + l).join('\n')}`);
}

const backups = rows.filter((r) => r.backup);
if (backups.length) console.log(`\nBackups:\n${backups.map((r) => `  ${r.backup}`).join('\n')}`);
const changed = rows.filter((r) => /^(add|update|create file|remove)/.test(r.action));
if (!DRY && changed.length && !REMOVE) {
  console.log('\nCheck that it worked (restart the agent first if it was open):');
  for (const r of changed) console.log(`  ${r.agent.padEnd(width[0])}  ${AGENTS.find((a) => a.id === r.id).check}`);
  console.log('  The studio itself:  npm run test:mcp');
}
if (!LOCAL) console.log(`\nNote: ${BASE} is not this computer. A studio reached over the internet also needs its access token in an Authorization header.\nThis script never writes tokens: add the header yourself as docs/MCP.md shows for each agent.`);
process.exit(failed ? 1 : 0);
