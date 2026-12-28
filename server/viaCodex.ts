// The automatic edits think with a text model. Without an API key that works, the owner's own Codex (signed in on this
// computer with a ChatGPT subscription) can do that thinking instead: `codex exec` gets the same request and its last
// message is the answer. Off until the owner turns it on in the AI agent tab, and never used for a customer of the
// studio: a personal subscription is for the person who pays for it.
//
// What goes in is footage and transcripts, which are not trusted: Codex runs in an empty folder, without the user's own
// settings, tools or connections, with a read-only sandbox and its command tool off.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const win = process.platform === 'win32';
const PASS = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'HOME', 'USER', 'LANG', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'TEMP', 'TMP', 'TMPDIR', 'CODEX_HOME'];
const TIMEOUT = 6 * 60_000;
const AT_ONCE = 3;

/** The codex command, or '' when it is not installed. */
export function codexPath() {
  for (const dir of (process.env.PATH || process.env.Path || '').split(path.delimiter))
    for (const name of win ? ['codex.cmd', 'codex.exe'] : ['codex']) {
      const f = path.join(dir.replace(/^"|"$/g, ''), name);
      if (dir && fs.existsSync(f)) return f;
    }
  return '';
}

let open = 0;
const waiting: (() => void)[] = [];

export async function askCodex(system: string, user: string, o: { images?: string[]; effort?: string; signal?: AbortSignal } = {}): Promise<string> {
  const bin = codexPath();
  if (!bin) throw Object.assign(new Error('Codex is not installed on this computer'), { status: 409 });
  if (open >= AT_ONCE) await new Promise<void>((r) => waiting.push(r));
  else open++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuv-think-'));
  try {
    if (o.signal?.aborted) throw new Error('Stopped');
    const out = path.join(dir, 'answer.txt');
    const args = ['exec', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', '--disable', 'shell_tool', '--color', 'never', '-c', `model_reasoning_effort=${['low', 'medium', 'high'].includes(o.effort || '') ? o.effort : 'low'}`, '-o', out];
    (o.images || []).forEach((data, i) => {
      const f = path.join(dir, `picture-${i + 1}.jpg`);
      fs.writeFileSync(f, Buffer.from(data, 'base64'));
      args.push('-i', f);
    });
    args.push('-s', 'read-only', '-C', dir, '-');
    const env = Object.fromEntries(PASS.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
    // The request goes in through stdin, never on the command line.
    const text = `Answer this request directly, from what is given here. Use no tools. Your last message is only the answer, in the exact form asked for.\n\n=== INSTRUCTIONS ===\n${system}\n\n=== CONTENT ===\n${user}`;
    const child = win
      ? spawn('cmd.exe', ['/d', '/s', '/c', `"${[bin, ...args].map((s) => `"${s}"`).join(' ')}"`], { cwd: dir, env, windowsVerbatimArguments: true, windowsHide: true })
      : spawn(bin, args, { cwd: dir, env });
    let said = '';
    const note = (b: Buffer) => (said = (said + b.toString('utf8')).slice(-4000));
    child.stdout.on('data', note);
    child.stderr.on('data', note);
    child.stdin.on('error', () => {});
    child.stdin.end(text, 'utf8');
    const stop = () => (win && child.pid ? void spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }).on('error', () => {}) : void child.kill('SIGKILL'));
    const code = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => (stop(), reject(Object.assign(new Error('Codex did not answer in time'), { status: 504 }))), TIMEOUT);
      const abort = () => (stop(), reject(new Error('Stopped')));
      o.signal?.addEventListener('abort', abort, { once: true });
      const end = () => (clearTimeout(timer), o.signal?.removeEventListener('abort', abort));
      child.on('error', (e) => (end(), reject(e)));
      child.on('close', (c) => (end(), resolve(c ?? 1)));
    });
    const answer = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim() : '';
    if (code !== 0 || !answer) {
      const why = said.split('\n').map((l) => l.trim()).filter((l) => /error|limit|log ?in|unauthor|not supported/i.test(l)).pop() || `exit ${code}`;
      throw Object.assign(new Error(`Codex: ${why.slice(0, 240)}`), { status: 502 });
    }
    return answer;
  } finally {
    const next = waiting.shift();
    if (next) next();
    else open--;
    fs.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }, () => {});
  }
}
