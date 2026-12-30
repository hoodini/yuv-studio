// Customers with their own login see their own projects and nothing else. Starts a studio on a spare port with an
// empty data folder, signs in as the owner and as two customers from "the internet", and tries every way across.
// Run: npm run test:members
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const PORT = 5391;
const HOST = 'studio.test';
const TOKEN = 'Zk4-test-token-9QwErTyUiOpAsDfGhJk_71x';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-members-'));
let failures = 0;
const ok = (name: string, pass: boolean, got?: unknown) => {
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` ... got ${JSON.stringify(got)?.slice(0, 200)}`}`);
  if (!pass) failures++;
};
interface Res {
  status: number;
  body: any;
  cookie: string;
}
/** fetch() cannot set Host, and Host is what tells a visitor from this computer. */
const call = (method: string, url: string, o: { cookie?: string; body?: any; form?: string; raw?: Buffer; local?: boolean; headers?: Record<string, string> } = {}): Promise<Res> =>
  new Promise((resolve, reject) => {
    const payload = o.raw ?? (o.form !== undefined ? Buffer.from(o.form) : o.body !== undefined ? Buffer.from(JSON.stringify(o.body)) : undefined);
    const req = http.request(
      { port: PORT, host: '127.0.0.1', method, path: url, headers: { host: o.local ? `127.0.0.1:${PORT}` : HOST, ...(o.cookie ? { cookie: o.cookie } : {}), ...(payload ? { 'content-length': payload.length, 'content-type': o.raw ? 'application/octet-stream' : o.form !== undefined ? 'application/x-www-form-urlencoded' : 'application/json' } : {}), ...(o.headers || {}) } },
      (res) => {
        const parts: Buffer[] = [];
        res.on('data', (d) => parts.push(d));
        res.on('end', () => {
          const text = Buffer.concat(parts).toString();
          let body: any = text;
          try {
            body = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode || 0, body, cookie: String(res.headers['set-cookie']?.[0] || '').split(';')[0] });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });

const video = path.join(data, 'clip.mp4');
spawnSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x240:d=1:r=25', '-pix_fmt', 'yuv420p', '-y', video]);

let server: ChildProcess | undefined;
async function boot(env: Record<string, string> = {}) {
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), STUDIO_DATA: data, STUDIO_ALLOWED_HOSTS: HOST, STUDIO_TOKEN: TOKEN, STUDIO_ACCESS_TEAM: '', ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100; i++) {
    if (await call('GET', '/api/health', { local: true }).then((r) => r.status === 200, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('the studio did not start');
}

try {
  await boot();
  const login = async (code: string) => (await call('POST', '/login', { form: `token=${encodeURIComponent(code)}` })).cookie;
  const owner = await login(TOKEN);
  ok('the owner signs in', !!owner);
  const dana = (await call('POST', '/api/members', { cookie: owner, body: { name: 'Dana' } })).body;
  const noam = (await call('POST', '/api/members', { cookie: owner, body: { name: 'Noam', email: 'noam@example.com' } })).body;
  ok('a customer gets a code once', dana.code?.length === 32 && !JSON.stringify((await call('GET', '/api/members', { cookie: owner })).body).includes(dana.code));
  ok('the code is not in the file', !fs.readFileSync(path.join(data, 'members.json'), 'utf8').includes(dana.code));
  const d = await login(dana.code);
  const n = await login(noam.code);
  ok('customers sign in', !!d && !!n);
  ok('a wrong code does not', (await call('POST', '/login', { form: `token=${'x'.repeat(32)}` })).status === 401);
  ok('the studio knows who they are', (await call('GET', '/api/me', { cookie: d })).body.owner === false && (await call('GET', '/api/me', { cookie: owner })).body.owner === true);

  const mine = (await call('POST', '/api/projects', { cookie: owner, body: { name: 'secret of the owner' } })).body;
  const dp = (await call('POST', '/api/projects', { cookie: d, body: { name: 'Dana 1', owner: noam.id } })).body;
  const np = (await call('POST', '/api/projects', { cookie: n, body: { name: 'Noam 1' } })).body;
  const names = async (c: string) => ((await call('GET', '/api/projects', { cookie: c })).body as any[]).map((p) => p.name).sort().join();
  ok('each sees only theirs', (await names(d)) === 'Dana 1' && (await names(n)) === 'Noam 1', [await names(d), await names(n)]);
  ok('the owner sees all', (await names(owner)) === 'Dana 1,Noam 1,secret of the owner', await names(owner));

  for (const [m, u] of [['GET', '/api/update'], ['POST', '/api/update/install'], ['POST', '/api/update/saves'], ['POST', '/api/update/saves/b_1/restore'], ['PUT', '/api/update/settings']])
    ok(`a customer cannot reach ${m} ${u}`, [403, 404].includes((await call(m, u, { cookie: d, body: m === 'GET' ? undefined : {} })).status));

  // an upload through the pieces: the body is a stream, where the context is easily lost
  const file = fs.readFileSync(video);
  const up = (await call('POST', `/api/projects/${dp.id}/uploads`, { cookie: d, body: { name: 'a.mp4', size: file.length } })).body;
  ok('another customer cannot touch an upload', (await call('PUT', `/api/uploads/${up.uploadId}?offset=0`, { cookie: n, raw: file })).status === 404);
  ok('an upload works', (await call('PUT', `/api/uploads/${up.uploadId}?offset=0`, { cookie: d, raw: file })).status === 200);
  const asset = (await call('POST', `/api/uploads/${up.uploadId}/complete`, { cookie: d })).body;
  ok('and becomes media', asset.kind === 'video', asset);

  const id = np.id;
  const across: [string, string, any?][] = [
    ['GET', `/api/projects/${id}`], ['GET', `/API/Projects/${id}`], ['GET', `/api/projects/${id}/`], ['GET', `/api/projects/${id}/summary`], ['PUT', `/api/projects/${id}`, { ...np, name: 'taken' }], ['DELETE', `/api/projects/${id}`],
    ['POST', `/api/projects/${id}/ops`, { op: 'set_project', args: { name: 'x' } }], ['GET', `/api/projects/${id}/captions.srt`], ['POST', `/api/projects/${id}/export`, {}], ['POST', `/api/projects/${id}/chat`, { text: 'hi' }], ['DELETE', `/api/projects/${id}/chat`],
    ['GET', `/api/projects/${id}/snapshots/s_1`], ['POST', `/api/projects/${id}/restore`, { snapshot: 's_1' }], ['POST', `/api/projects/${id}/uploads`, { name: 'a.mp4', size: 10 }], ['POST', `/api/projects/${id}/look`, {}], ['GET', `/api/projects/${id}/assets/x/file`], ['GET', `/api/projects/${id}/pro/auto`], ['GET', `/api/projects/${id}/pro/shorts`],
    ['POST', '/api/activity', { projectId: id, tool: 'x' }],
  ];
  for (const [m, u, b] of across) {
    const r = await call(m, u, { cookie: d, body: b });
    ok(`refused: ${m} ${u.replace(id, ':other')}`, r.status >= 400, r);
  }
  ok('nothing of it happened', (await call('GET', `/api/projects/${id}`, { cookie: n })).body.name === 'Noam 1');

  const ownerOnly: [string, string, any?][] = [
    ['GET', '/api/members'], ['POST', '/api/members', { name: 'x' }], ['PUT', '/api/settings', { transcription: { apiKey: 'x' } }], ['PUT', '/api/agent/settings', { key: 'x' }], ['GET', '/api/vault'], ['POST', '/api/vault/find', { what: 'ai' }], ['POST', '/api/vault/connect', { id: 'x' }], ['PUT', '/api/stock/keys', {}], ['POST', '/api/templates', {}], ['POST', '/api/brands', { name: 'x' }],
    ['GET', '/api/admin/analytics'], ['GET', '/api/pro/dashboard'], ['GET', '/api/pro/clients'], ['GET', '/api/pro/publish/state'], ['PUT', '/api/pro/taste', {}], ['GET', '/api/voice/voices'], ['POST', '/mcp', {}],
    ['POST', `/api/projects/${dp.id}/assets/import`, { path: '/etc/hosts' }], ['POST', `/api/projects/${dp.id}/speak`, { text: 'x' }], ['PUT', `/api/projects/${dp.id}/owner`, { member: null }], ['GET', '/%61pi/members'], ['GET', '/api//members'], ['GET', '/exports/owner.mp4'], ['GET', `/exports/..%2F${dana.id}__x`],
  ];
  for (const [m, u, b] of ownerOnly) {
    const r = await call(m, u, { cookie: d, body: b });
    ok(`only the owner: ${m} ${u.replace(dp.id, ':mine')}`, r.status === 403 || r.status === 404, r);
  }
  ok('the header of the assistant means nothing from outside', (await call('GET', '/api/me', { cookie: d, headers: { 'x-studio-as': noam.id } })).body.name === 'Dana');
  ok('and narrows a call from this computer', ((await call('GET', '/api/projects', { local: true, headers: { 'x-studio-as': dana.id } })).body as any[]).length === 1);
  ok('an unknown name in it is refused', (await call('GET', '/api/projects', { local: true, headers: { 'x-studio-as': 'mb_nobody' } })).status === 401);

  // saving keeps the owner, whatever the body says
  const saved = await call('PUT', `/api/projects/${dp.id}`, { cookie: d, body: { ...dp, name: 'Dana 2', owner: noam.id } });
  ok('saving works', saved.status === 200, saved);
  ok('and the project stays hers', (await names(d)) === 'Dana 2' && (await names(n)) === 'Noam 1');

  ok('the owner gives a project', (await call('PUT', `/api/projects/${mine.id}/owner`, { cookie: owner, body: { member: dana.id } })).status === 200);
  ok('and it is there', (await names(d)) === 'Dana 2,secret of the owner', await names(d));

  const renewed = (await call('POST', `/api/members/${dana.id}/renew`, { cookie: owner })).body;
  ok('a new code signs the old browser out', (await call('GET', '/api/projects', { cookie: d })).status === 401);
  ok('and the old code is dead', !(await login(dana.code)).includes('studio_session='));
  ok('the new one works', (await names(await login(renewed.code))) === 'Dana 2,secret of the owner');

  const before = (await call('GET', '/api/projects', { cookie: owner })).body.length;
  await call('DELETE', `/api/members/${noam.id}`, { cookie: owner });
  ok('a removed customer is out', (await call('GET', '/api/projects', { cookie: n })).status === 401);
  const seen = JSON.stringify((await call('GET', '/api/agent/settings', { cookie: owner })).body.providers?.map((p: any) => 'vault' in p));
  const theirs = (await call('GET', '/api/agent/settings', { cookie: d })).body;
  ok('a customer never sees the name or the end of a key', /true/.test(seen) && (theirs.providers || []).every((p: any) => !p.vault && !p.keyHint), theirs);
  ok('their projects stay with the owner', (await call('GET', '/api/projects', { cookie: owner })).body.length === before);

  // The list of videos: a card never mixes two people, and costs stay with the owner.
  const film = async (cookie: string, name: string) => {
    const p = (await call('POST', '/api/projects', { cookie, body: { name } })).body;
    const u = (await call('POST', `/api/projects/${p.id}/uploads`, { cookie, body: { name: 'same.mp4', size: file.length } })).body;
    await call('PUT', `/api/uploads/${u.uploadId}?offset=0`, { cookie, raw: file });
    await call('POST', `/api/uploads/${u.uploadId}/complete`, { cookie });
    return p.id as string;
  };
  const d2 = await login(renewed.code);
  const [hers, own] = [await film(d2, 'Dana film'), await film(owner, 'Owner film')];
  const list = async (cookie: string) => (await call('GET', '/api/shelf', { cookie })).body.videos as any[];
  const card = (l: any[], id: string) => l.find((v) => v.versions.some((x: any) => x.id === id));
  ok('the same footage of two people is two cards', card(await list(owner), own)?.id !== card(await list(owner), hers)?.id);
  ok('a customer sees only their cards, without costs', !card(await list(d2), own) && (await list(d2)).every((v) => v.versions.every((x: any) => x.cost === null)));
  ok('and cannot be joined by hand', (await call('POST', '/api/shelf/join', { cookie: owner, body: { ids: [own], with: hers } })).status === 409);
  const whole = (await call('GET', `/api/projects/${hers}`, { cookie: d2 })).body;
  ok('a broken timeline is not saved', (await call('PUT', `/api/projects/${hers}`, { cookie: d2, body: { ...whole, tracks: [{ id: 'x', kind: 'video', clips: [null] }] } })).status === 400);
  await call('PUT', `/api/projects/${hers}`, { cookie: d2, body: { ...whole, from: own } });
  ok('a customer cannot say what a project was made from', !(await call('GET', `/api/projects/${hers}`, { cookie: d2 })).body.from);
  const broken = path.join(data, 'projects', `${hers}.json`);
  fs.writeFileSync(path.join(data, 'projects', 'p_broken1.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(broken, 'utf8')), id: 'p_broken1', tracks: [{ id: 'x', kind: 'video', clips: [null, { assetId: 5 }] }] }));
  ok('one damaged project does not take the list down', !!card(await list(owner), own));
  fs.rmSync(path.join(data, 'projects', 'p_broken1.json'));
  for (const id of [hers, own]) await call('DELETE', `/api/projects/${id}`, { cookie: owner });

  server!.kill();
  await new Promise((r) => setTimeout(r, 500));
  await boot();
  ok('it holds after a restart', (await names(await login(renewed.code))) === 'Dana 2,secret of the owner' && (await names(owner)).includes('Noam 1'));
} finally {
  server?.kill();
  await new Promise((r) => setTimeout(r, 300));
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} failed` : '\nAll passed');
process.exit(failures ? 1 : 0);
