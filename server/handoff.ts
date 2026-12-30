// Sending work on a project to an AI agent the user already has (Codex, Claude, GitHub Copilot, Grok, Muse), on the
// user's own plan, and hearing back. The studio writes the task down; the agent's app opens with the request ready, and
// the agent reads the task and edits through the studio's MCP tools. The person presses "send" in the agent's own app.
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { DATA, loadProject, ROOT } from './store';

const fail = (m: string, status = 400) => Object.assign(new Error(m), { status });
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';

interface Agent {
  id: string;
  label: string;
  /** Its id in scripts/connect-agents.mjs, which knows where its MCP servers are written. */
  connect: string;
  /** A link that opens its app with the request in the message box (nothing is sent by the link). */
  link?: (prompt: string) => string;
  scheme?: string;
  /** Its command in a terminal. `prompt`: it starts working on the words it is given. */
  cli: { bin: string; args: (prompt: string) => string[]; prompt: boolean };
}
// The links are the ones each maker documents (28.12.2026): learn.chatgpt.com/docs/reference/commands,
// support.claude.com article 14729294, docs.github.com "Open with deep links". Grok and Muse have none.
const AGENTS: Agent[] = [
  { id: 'codex', label: 'Codex', connect: 'codex', scheme: 'codex', link: (p) => `codex://new?prompt=${encodeURIComponent(p)}`, cli: { bin: 'codex', args: (p) => [p], prompt: true } },
  { id: 'claude', label: 'Claude', connect: 'claude-code', scheme: 'claude', link: (p) => `claude://code/new?q=${encodeURIComponent(p)}`, cli: { bin: 'claude', args: (p) => [p], prompt: true } },
  { id: 'copilot', label: 'GitHub Copilot', connect: 'copilot-cli', scheme: 'ghapp', link: (p) => `ghapp://session/new?prompt=${encodeURIComponent(p)}`, cli: { bin: 'copilot', args: (p) => ['-i', p], prompt: true } },
  { id: 'grok', label: 'Grok', connect: 'grok', cli: { bin: 'grok', args: (p) => [p], prompt: true } },
  // Muse Code documents no way to open a conversation with words in it: its terminal opens and the request is pasted.
  { id: 'muse', label: 'Muse', connect: 'muse', cli: { bin: 'muse', args: () => [], prompt: false } },
];

const out = (cmd: string, args: string[]) => new Promise<string>((done) => execFile(cmd, args, { windowsHide: true, timeout: 15000 }, (_e, stdout) => done(String(stdout || ''))));
async function hasScheme(scheme: string): Promise<boolean> {
  if (win) return /URL Protocol/i.test(await out('reg', ['query', `HKCR\\${scheme}`, '/v', 'URL Protocol']));
  if (mac) return ['codex', 'claude', 'ghapp'].includes(scheme) && [`/Applications/${{ codex: 'Codex', claude: 'Claude', ghapp: 'GitHub Copilot' }[scheme]}.app`, scheme === 'codex' ? '/Applications/ChatGPT.app' : ''].some((f) => f && fs.existsSync(f));
  return false;
}
function onPath(bin: string): string | null {
  const dirs = [...(process.env.PATH || process.env.Path || '').split(path.delimiter), path.join(process.env.USERPROFILE || process.env.HOME || '', `.${bin}`, 'bin'), path.join(process.env.APPDATA || '', 'npm')].filter(Boolean);
  for (const d of dirs) for (const e of win ? ['.exe', '.cmd'] : ['']) if (fs.existsSync(path.join(d, bin + e))) return path.join(d, bin + e);
  return null;
}
const connector = (...args: string[]) => out(process.execPath, [path.join(ROOT, 'scripts', 'connect-agents.mjs'), '--json', '--url', studioUrl, '--only', ...args]);
let studioUrl = 'http://127.0.0.1:5177';

async function agents() {
  const rows: { id: string; action: string }[] = await connector(AGENTS.map((a) => a.connect).join(','), '--dry-run').then((s) => JSON.parse(s)).catch(() => []);
  return Promise.all(
    AGENTS.map(async (a) => {
      const app = !!a.scheme && (await hasScheme(a.scheme));
      const cli = !!onPath(a.cli.bin);
      return { id: a.id, label: a.label, installed: app || cli, opens: app ? 'app' : cli && (win || mac) ? 'terminal' : null, starts: app ? false : a.cli.prompt, connected: rows.find((r) => r.id === a.connect)?.action === 'already set' };
    }),
  );
}

// ---------- the tasks ----------
export interface Task {
  id: string;
  projectId: string;
  agent: string;
  request: string;
  /** Where the user was in the video, and what was selected. */
  playhead: number;
  selection: string[];
  /** The project as it was, so the changes can be reviewed and taken back. */
  snapshot: string;
  status: 'sent' | 'working' | 'done' | 'stuck';
  summary?: string;
  createdAt: string;
  updatedAt: string;
}
const FILE = path.join(DATA, 'handoffs.json');
const KEEP = 100;
const TASK_ID = /^t_[a-f0-9]{16}$/;
function read(): Task[] {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return [];
  }
}
function write(list: Task[]) {
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(list.slice(0, KEEP), null, 1));
  fs.renameSync(`${FILE}.tmp`, FILE);
}
function change(id: string, fn: (t: Task) => void): Task {
  const list = read();
  const t = TASK_ID.test(id) ? list.find((x) => x.id === id) : undefined;
  if (!t) throw fail('Unknown task', 404);
  fn(t);
  t.updatedAt = new Date().toISOString();
  write(list);
  return t;
}

/** What the agent is told. The words in the app are the user's own; how to work comes with get_task. */
const promptFor = (t: Task, name = '') => `${t.request}\n\n(YUV.AI Studio${name ? `, video ${JSON.stringify(name.slice(0, 80))} (${t.projectId})` : ''}, task ${t.id}: call get_task with this id on the "yuv-studio" MCP server first. It says which video this is and how to work on it.${name ? ` If that server is not connected here, it is at ${studioUrl}/mcp on the computer the studio runs on.` : ''})`;
/** The same without the user's words, so nothing they typed ever reaches a command line. */
const shortPrompt = (t: Task) => `Do task ${t.id} of YUV.AI Studio. Call get_task with this id on the yuv-studio MCP server and follow it.`;

/**
 * Open a terminal with the agent in it. The only words on the command line are fixed ones and the task's id. The agent
 * gets a plain environment: the studio's own holds API keys that are not its business.
 */
function openTerminal(a: Agent, t: Task) {
  const bin = onPath(a.cli.bin);
  if (!bin) throw fail(`${a.label} is not installed on this computer`, 409);
  const cwd = path.join(DATA, 'agent-work');
  fs.mkdirSync(cwd, { recursive: true });
  const pass = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'HOME', 'USER', 'SHELL', 'LANG', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'TEMP', 'TMP', 'TMPDIR', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS'];
  const env = Object.fromEntries(pass.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  const args = a.cli.args(shortPrompt(t));
  const q = (s: string) => `"${s}"`;
  if (win) {
    // cmd /k keeps the window open when the agent ends. The outer quotes are cmd's own rule for a quoted command.
    spawn('cmd.exe', ['/d', '/c', `start "YUV.AI Studio" /d ${q(cwd)} cmd.exe /d /k "${[bin, ...args].map(q).join(' ')}"`], { env, cwd, windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).unref();
  } else if (mac) {
    const line = `cd ${JSON.stringify(cwd)} && ${[bin, ...args].map((s) => JSON.stringify(s)).join(' ')}`;
    spawn('osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(line)}`, '-e', 'tell application "Terminal" to activate'], { env, detached: true, stdio: 'ignore' }).unref();
  } else throw fail('Opening a terminal is not supported here: copy the request instead', 409);
}

/** A deleted project takes its tasks with it. */
export function forgetTasks(projectId: string) {
  const list = read();
  if (list.some((t) => t.projectId === projectId)) write(list.filter((t) => t.projectId !== projectId));
}

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;
export function mountHandoff(app: express.Express, h: { wrap: Wrap; base: string; snapshot: (projectId: string) => string }) {
  studioUrl = h.base;
  const here = (req: express.Request) => {
    if ((req as any).remote) throw fail('This works only on the computer the studio runs on', 403);
  };
  /** From another device there is nothing to open here: the request can still be copied. */
  app.get('/api/handoff/agents', h.wrap(async (req) => ((req as any).remote ? AGENTS.map((a) => ({ id: a.id, label: a.label, installed: false, opens: null, starts: false, connected: false, remote: true })) : agents())));
  app.post(
    '/api/handoff/connect',
    h.wrap(async (req) => {
      here(req);
      const a = AGENTS.find((x) => x.id === req.body?.agent);
      if (!a) throw fail('Unknown agent');
      const [row] = JSON.parse((await connector(a.connect)) || '[]');
      if (!row || !/^(add|update|create file|already set)/.test(row.action)) throw fail(`Could not connect ${a.label}: ${row?.action || 'no answer'}`, 409);
      return { ok: true };
    }),
  );
  app.post(
    '/api/projects/:id/handoff',
    h.wrap((req) => {
      const p = loadProject(String(req.params.id));
      // "any": the words are copied and pasted wherever the person likes.
      const any = req.body?.agent === 'any';
      const a = AGENTS.find((x) => x.id === req.body?.agent);
      if (!a && !any) throw fail('Unknown agent');
      const request = String(req.body?.request || '').trim().slice(0, 6000);
      if (!request) throw fail('Write what to do');
      const now = new Date().toISOString();
      const t: Task = {
        id: `t_${crypto.randomBytes(8).toString('hex')}`,
        projectId: p.id,
        agent: a?.id || 'any',
        request,
        playhead: Math.max(0, Number(req.body?.playhead) || 0),
        selection: (Array.isArray(req.body?.selection) ? req.body.selection : []).map(String).filter((x: string) => /^[\w-]{1,40}$/.test(x)).slice(0, 20),
        snapshot: h.snapshot(p.id),
        status: 'sent',
        createdAt: now,
        updatedAt: now,
      };
      const how = (req as any).remote || !a ? 'copy' : String(req.body?.how || 'copy');
      if (a && how === 'terminal') openTerminal(a, t);
      write([t, ...read()]);
      const prompt = promptFor(t, how === 'copy' ? p.name : '');
      // Windows cuts long links: a long request is read from the task instead.
      const full = a?.link?.(prompt);
      return { task: t, prompt, link: how === 'app' ? (full && full.length < 1900 ? full : a?.link?.(shortPrompt(t))) : undefined };
    }),
  );
  app.get('/api/projects/:id/handoffs', h.wrap((req) => read().filter((t) => t.projectId === String(req.params.id)).slice(0, 5)));
  /** The agent picked it up (get_task). */
  app.post(
    '/api/handoffs/:id/start',
    h.wrap((req) => {
      const t = change(String(req.params.id), (x) => void (x.status === 'sent' && (x.status = 'working')));
      const p = loadProject(t.projectId);
      return { ...t, projectName: p.name };
    }),
  );
  app.post(
    '/api/handoffs/:id/finish',
    h.wrap((req) =>
      change(String(req.params.id), (t) => {
        t.status = req.body?.done === false ? 'stuck' : 'done';
        t.summary = String(req.body?.summary || '').slice(0, 1500);
      }),
    ),
  );
}
