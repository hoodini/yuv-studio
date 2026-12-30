// A cover brought from outside: only a real picture is read, and a client from the internet cannot name a file on this
// computer. Run: npm run test:cover-safety
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-cover-'));
process.env.STUDIO_DATA = dir; // before the server modules are read
const { FFMPEG, run } = await import('../server/media');
const store = await import('../server/store');
const { setCover } = await import('../server/pro/cover');
const { createMcp } = await import('../server/mcp');
const { newProject } = await import('../shared/ops');

let fail = 0;
const ok = (c: boolean, m: string) => (console.log(c ? '  ok  ' : '  FAIL', m), c || fail++);
const said = async (f: () => Promise<unknown>) => f().then(() => '', (e) => String(e.message));
try {
  for (const d of Object.values(store.DIRS)) fs.mkdirSync(d, { recursive: true });
  const p = newProject('t', 1920, 1080, 30);
  fs.writeFileSync(path.join(dir, 'projects', `${p.id}.json`), JSON.stringify(p));

  const secret = path.join(dir, 'secret.jpg');
  await run(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=320x180', '-frames:v', '1', secret]);
  const list = path.join(dir, 'list.png');
  fs.writeFileSync(list, `ffconcat version 1.0\nfile '${secret.replaceAll('\\', '/')}'\n`);
  ok(/not a PNG/.test(await said(() => setCover(p.id, list))), 'a playlist named .png is refused');
  for (const f of ['\\\\server\\share\\a.png', '//server/share/a.png']) ok(/Network paths/.test(await said(() => setCover(p.id, f))), `a network path is refused (${f})`);
  ok(/full path/.test(await said(() => setCover(p.id, 'real.png'))), 'a relative path is refused');
  for (const ext of ['png', 'jpg', 'webp']) {
    const f = path.join(dir, `real.${ext}`);
    await run(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=640x360', '-frames:v', '1', f]);
    ok((await said(() => setCover(p.id, f, '9:16'))) === '', `a real ${ext} is kept`);
  }

  // The tool itself, as a client on this computer and as one from the internet. Nothing listens on the port.
  const app: any = new Proxy(() => {}, { get: () => () => app });
  (await import('../server/pro/index')).mount(app, { wrap: ((f: any) => f) as any, pid: () => '', base: '', token: '' });
  for (const remote of [true, false]) {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: 't', version: '1' });
    await Promise.all([createMcp('http://127.0.0.1:9', '', 'mcp', remote).connect(a), c.connect(b)]);
    const r: any = await c.callTool({ name: 'set_cover', arguments: { projectId: p.id, path: secret } }).catch((e) => ({ content: [{ text: e.message }] }));
    const text = r.content?.[0]?.text || '';
    ok(!/not found/.test(text) && remote === /only on the computer itself/.test(text), `${remote ? 'from the internet: refused' : 'on this computer: goes on'} (${text.slice(0, 60)})`);
  }
  ok(/'set_cover'/.test(fs.readFileSync('server/agent.ts', 'utf8').split('const HIDDEN')[1].split(']);')[0]), 'the chat in the editor does not have the tool');
} finally {
  // Windows may still hold a file that was just read: a folder left in temp is not a failed test.
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {}
}
console.log(fail ? `\n${fail} failed` : '\nall good');
process.exit(fail ? 1 : 0);
