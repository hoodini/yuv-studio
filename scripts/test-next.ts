// What to post next (server/pro/results/next.ts): the numbers are counted right, luck is not called proof, and an idea
// that the creator's own videos do not support is dropped. No model is asked. Run: npm run test:next
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-next-'));
process.env.STUDIO_DATA = dir;
const { checkIdeas, markIdea, measure, nextState, startNext } = await import('../server/pro/results/next');
const { forgetAccount, readDoc, saveItem, welcome, writeDoc } = await import('../server/pro/results/store');
const saveItemAgain = (i: any) => (welcome(i.account), saveItem('local', i));
let bad = 0;
const ok = (c: boolean, w: string, got?: unknown) => (c || bad++, console.log(c ? 'ok  ' : 'FAIL', w, c ? '' : JSON.stringify(got)?.slice(0, 300)));
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const make = (n: number, boost: (k: number) => number, account = 'acc_1') =>
  Array.from({ length: n }, (_, k) => {
    const views = Math.round(Math.exp(7 + 0.7 * gauss()) * boost(k));
    return { account, network: 'instagram', remoteId: `r${1000 + k}`, kind: 'reel', title: `video ${k}`, text: `the text of video number ${k}`, url: 'https://example.com', publishedAt: new Date(Date.now() - (n - k + 8) * 86_400_000).toISOString(), duration: 40, metrics: { views, reach: views, saves: Math.round(views * 0.01), shares: 0 }, readAt: new Date().toISOString() } as any;
  });
const topics = ['a', 'b', 'c', 'd', 'e', 'f'].map((x, k) => ({ id: `t${k + 1}`, he: `נושא ${x}`, en: `subject ${x}` }));
const label = (l: any[]) => ({ topics, of: Object.fromEntries(l.map((i, k) => [`${i.account}:${i.remoteId}`, { t: `t${(k % 6) + 1}`, w: k % 2 ? 'demo' : 'howto' }])) });

const real = make(180, (k) => (k % 6 === 0 ? 4 : 1));
const g = measure(real, real, label(real));
ok(g[0].id === 't1' && g[0].proof === 'strong' && g[0].views > 2 && g[0].refs.length === 4, 'a subject that does four times better is found, with its videos', g[0]);
let lucky = 0;
for (let k = 0; k < 60; k++) lucky += measure(...((l) => [l, l, label(l)] as const)(make(120, () => 1))).some((x) => x.proof === 'strong') ? 1 : 0;
ok(lucky <= 10, `no difference: called clear in ${lucky} of 60 made-up accounts (about 6 expected)`);
const few = make(40, (k) => (k % 6 === 0 && k > 25 ? 6 : 1));
ok(measure(few, few, { topics, of: Object.fromEntries(few.map((i: any, k) => [`acc_1:${i.remoteId}`, { t: k % 6 === 0 && k > 25 ? 't1' : 't2', w: 'demo' }])) }).every((x) => x.proof !== 'strong' || x.n >= 8), 'three videos are never a clear difference');

const byRef = new Map<string, any>(real.slice(0, 6).map((i, k) => [`v${k + 1}`, i]));
const k = (n: number) => `acc_1:${real[n - 1].remoteId}`;
const times = new Map([[k(1), 3], [k(2), 2], [k(3), 0.8], [k(4), 0.9], [k(5), 9]]);
const idea = (o: any) => ({ title: `t${Math.random()}`, hook: 'h', beats: ['one', 'two'], why: 'They share a real result. It got 500% more views.', refs: ['v1', 'v2'], ...o });
const run = (raw: any[]) => checkIdeas(raw, { byRef, times, news: [{ title: 'n', url: 'https://example.com/n' }], topics, at: 'now' });
const good = run([idea({ news: 1, topic: 't1', way: 'demo' })])[0];
ok(good?.times === 2 && !good.test && good.refs.length === 2 && good.news?.title === 'n', 'an idea on two strong videos stands, with the number counted here', good);
ok(good?.why === 'They share a real result.', 'numbers the model adds are taken out', good?.why);
ok(run([idea({ refs: ['v3', 'v4'] })]).length === 0, 'built on videos that did worse than usual: dropped');
ok(run([idea({ refs: ['v5', 'v3'] })]).length === 0, 'one that exploded does not cover for a weak one: dropped');
ok(run([idea({ refs: ['v5'] })]).length === 0, 'one lucky video is not a pattern: dropped');
ok(run([idea({ refs: ['v77', 'nope'] })]).length === 0, 'videos that do not exist: dropped');
ok(run([idea({ refs: [], test: true }), idea({ refs: [], test: true })]).map((x) => x.test).join() === 'true', 'one open test at most, and it says so');

ok(!nextState().ready && nextState().missing === 20, 'no videos: says how many are missing');
let said = '';
try {
  startNext('he');
} catch (e: any) {
  said = e.message;
}
ok(said.includes('20'), 'and does not start', said);
for (const i of real) saveItem('local', i);
ok(nextState().ready, 'enough videos');
writeDoc('local', 'next-labels', label(real));
writeDoc('local', 'next-plan', { at: 'now', lang: 'he', from: 180, groups: g, ideas: [{ ...good, id: 'i_aaaa' }, { ...good, id: 'i_bbbb', title: 'the other' }] });
ok(markIdea('i_aaaa', 'taken').taken.length === 1 && nextState().plan?.ideas.length === 1, 'a taken idea moves to the list');
ok(markIdea('i_bbbb', 'no').plan?.ideas.length === 0 && readDoc('local', 'next-memory').no[0] === 'the other', 'a refused idea is remembered');
ok(markIdea('i_aaaa', 'open').plan?.ideas.length === 1 && !nextState().taken.length, 'and it can be undone');
{
  // Disconnected in the middle: the model answers after the account is gone (a stand-in for the model, on this computer).
  const http = await import('node:http');
  let asked = 0;
  const srv = http.createServer((_q, r) => {
    asked++;
    forgetAccount('acc_1');
    r.setHeader('content-type', 'application/json');
    r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ topics: topics, posts: [] }) } }] }));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const { saveAgentSettings } = await import('../server/agent');
  saveAgentSettings({ provider: 'ollama', model: 'test', baseUrl: `http://127.0.0.1:${(srv.address() as any).port}/v1` } as any);
  writeDoc('local', 'next-labels', { topics: [], of: {} });
  delete process.env.STUDIO_THINK;
  const { make } = await import('../server/pro/results/next');
  const e = await make('he', '').then(() => '', (x: any) => x.message);
  ok(/disconnected/.test(e) && asked === 1 && !readDoc('local', 'next-plan') && !(readDoc('local', 'next-labels')?.topics || []).length, 'an account disconnected in the middle: the work stops and nothing is kept', { e, asked });
  srv.close();
}
for (const i of real) saveItemAgain(i);
writeDoc('local', 'next-labels', label(real));
writeDoc('local', 'next-plan', { at: 'now', lang: 'he', from: 180, groups: g, ideas: [good] });
ok(!!nextState().plan, 'connected again, with a plan');
forgetAccount('acc_1');
ok(!readDoc('local', 'next-plan') && !readDoc('local', 'next-labels') && !nextState().plan, 'a disconnected account takes its ideas and labels along');
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
