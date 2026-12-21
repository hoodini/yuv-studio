// The usage meter (server/pro/usage.ts): prices, attribution to a project and a run, and the totals the dashboard
// shows. Runs on a throwaway data folder, never on real projects, and calls no network: npx tsx scripts/test-usage.ts
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-usage-'));
process.env.STUDIO_PRICES = 'none'; // the published list prices are off: these tests cover the "no price" paths
process.env.STUDIO_DATA = tmp; // read by server/store.ts when it loads, so before the imports below
const store = await import('../server/store');
const U = await import('../server/pro/usage');

let bad = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = typeof want === 'number' && typeof got === 'number' ? Math.abs(got - want) < 1e-9 : JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
if (!store.DATA.startsWith(tmp)) throw new Error(`The store is not on the temp folder: ${store.DATA}`);

// ----- prices -----
const P = U.mergePrices({ models: { 'my-model': { input: 1, output: 2 }, 'claude-opus-5-5': { input: 3, output: 30, cacheRead: 0.5 }, broken: { input: 'x' } }, services: { cartesia: 0.00001 } });
check('exact model', U.priceFor('claude-haiku-4-5', U.DEFAULT_PRICES), { input: 1, output: 5 });
check('dated model', U.priceFor('claude-haiku-4-5-20251001', U.DEFAULT_PRICES), { input: 1, output: 5 });
check('router prefix and dots', U.priceFor('anthropic/claude-sonnet-4.5', U.DEFAULT_PRICES), { input: 3, output: 15 });
check('no price guessed from a longer name', U.priceFor('gpt-4o-audio-preview', U.DEFAULT_PRICES), undefined);
check('mini is not the big model', U.priceFor('gpt-4o-mini', U.DEFAULT_PRICES), { input: 0.15, output: 0.6 });
check('unknown model', U.priceFor('some-new-model', U.DEFAULT_PRICES), undefined);
for (const m of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']) check(`${m} has no default price`, U.priceFor(m, U.DEFAULT_PRICES), null);
check('override fills a null price', U.priceFor('claude-opus-5-5', P), { input: 3, output: 30, cacheRead: 0.5 });
check('a broken override is ignored', U.priceFor('broken', P), undefined);
const line = (o: Partial<import('../server/pro/usage').UsageLine>) => ({ ts: '', projectId: '', jobId: '', kind: 'text', service: 'anthropic', model: '', input: 0, output: 0, cost: null, ...o });
check('cost: tokens', U.costOf(line({ model: 'claude-haiku-4-5', input: 1_000_000, output: 200_000 }), U.DEFAULT_PRICES), 1 + 1);
check('cost: cache at 0.1x and 1.25x', U.costOf(line({ model: 'claude-haiku-4-5', cacheRead: 1_000_000, cacheWrite: 1_000_000 }), U.DEFAULT_PRICES), 0.1 + 1.25);
check('cost: own cache price', U.costOf(line({ model: 'claude-opus-5-5', cacheRead: 2_000_000 }), P), 1);
check('cost: unknown model is null', U.costOf(line({ model: 'some-new-model', input: 5000 }), U.DEFAULT_PRICES), null);
check('cost: unpriced model is null', U.costOf(line({ model: 'claude-opus-5-5', input: 5000 }), U.DEFAULT_PRICES), null);
check('cost: local model is free', U.costOf(line({ service: 'ollama', model: 'llama3', input: 5000 }), U.DEFAULT_PRICES), 0);
check('cost: narration without a price', U.costOf(line({ service: 'cartesia', units: 1000 }), U.DEFAULT_PRICES), null);
check('cost: narration with a price', U.costOf(line({ service: 'cartesia', units: 1000 }), P), 0.01);

// ----- totals over sample lines (pure) -----
const day = (d: number, h = 12) => new Date(2026, 10, d, h).toISOString();
const sample = [
  line({ ts: day(1), projectId: 'p1', jobId: 'j1', kind: 'reel', model: 'claude-haiku-4-5', input: 1_000_000, output: 100_000 }), // 1.5
  line({ ts: day(1, 13), projectId: 'p1', jobId: 'j1', kind: 'reel', model: 'claude-haiku-4-5', input: 500_000, output: 0, estimated: true }), // 0.5
  line({ ts: day(1, 14), projectId: 'p1', jobId: 'j1', kind: 'reel', service: 'cartesia', units: 800, unit: 'chars' }), // no price
  line({ ts: day(2), projectId: 'p1', jobId: 'chat_a', kind: 'agent', model: 'claude-opus-5-5', input: 4000, output: 900 }), // no price
  line({ ts: day(3), projectId: 'p2', jobId: 'j2', kind: 'shorts', model: 'gpt-4o-mini', input: 2_000_000, output: 1_000_000 }), // 0.9
  line({ ts: day(3, 15), projectId: '', jobId: '', kind: 'text', model: 'claude-haiku-4-5', input: 100_000, output: 0 }), // 0.1, loose
  line({ ts: day(3, 16), projectId: '', jobId: '', kind: 'text', model: 'claude-haiku-4-5', input: 100_000, output: 0 }), // 0.1, same loose run
];
const s = U.summarize(sample, { names: { p1: 'One', p2: 'Two' }, prices: U.DEFAULT_PRICES });
check('total cost', s.totals.cost, 1.5 + 0.5 + 0.9 + 0.2);
check('total tokens in', s.totals.input, 1_000_000 + 500_000 + 4000 + 2_000_000 + 200_000);
check('total tokens out', s.totals.output, 100_000 + 900 + 1_000_000);
check('calls without a price', s.totals.unknown, 2);
check('estimated calls', s.totals.estimated, 1);
check('runs', s.totals.runs, 4);
check('narration characters', s.totals.chars, 800);
check('unpriced names', s.unpriced, ['cartesia', 'claude-opus-5-5']);
const p1 = s.projects.find((p) => p.projectId === 'p1')!;
check('project cost', p1.cost, 2);
check('project runs', p1.runs, 2);
check('project name', p1.name, 'One');
check('projects by cost', s.projects.map((p) => p.projectId), ['p1', 'p2', '']);
check('unattributed cost', s.projects.find((p) => p.projectId === '')!.cost, 0.2);
const chat = s.runs.find((r) => r.id === 'chat_a')!;
check('a run with no price has cost null', chat.cost, null);
check('run kind', chat.kind, 'agent');
const j1 = s.runs.find((r) => r.id === 'j1')!;
check('run cost', j1.cost, 2);
check('run models', j1.models, ['claude-haiku-4-5', 'cartesia']);
check('run is marked estimated', j1.estimated, 1);
check('newest run first', s.runs[0].projectId, '');
check('days', s.days.map((d) => [d.day, d.calls]), [['2026-11-01', 3], ['2026-11-02', 1], ['2026-11-03', 3]]);
check('day cost', s.days[2].cost, 1.1);
const ranged = U.summarize(sample, { from: new Date(2026, 10, 2).getTime(), to: new Date(2026, 10, 2, 23, 59).getTime(), prices: U.DEFAULT_PRICES });
check('range: one call', ranged.totals.calls, 1);
check('range: cost unknown', ranged.totals.cost, null);
check('a price set later fills the past', U.summarize(sample, { projectId: 'p1', prices: P }).totals.cost, 2 + 800 * 0.00001 + (4000 * 3 + 900 * 30) / 1e6);
check('a broken line is skipped', U.parseUsage('{"ts":"2026-11-01T10:00:00Z","input":1}\nnot json\n\n').length, 1);

// ----- the log on disk: scopes, jobs and the bus -----
const file = path.join(tmp, 'pro-usage.jsonl');
check('nothing written yet', fs.existsSync(file), false);
check('empty log reads as nothing', U.readUsage().length, 0);
U.recordUsage({ provider: 'anthropic', model: 'claude-haiku-4-5', input: 1000, output: 100 });
await U.withUsage({ projectId: 'pA', kind: 'concept' }, async () => {
  await new Promise((r) => setTimeout(r, 5));
  store.bus.emit('usage', { provider: 'openai', model: 'gpt-4o-mini', input: 2000, output: 500, estimated: true });
  U.withUsage({ kind: 'inner' }, () => U.recordUsage({ service: 'elevenlabs-music', units: 42, unit: 'seconds' }));
});
// A job is a scope by itself (store.ts jobScope), and what a report says wins over the scope.
const job = store.startJob('smart', 'pB', async () => {
  await new Promise((r) => setTimeout(r, 5));
  store.bus.emit('usage', { provider: 'anthropic', model: 'claude-opus-5-5', input: 10, output: 20, cacheRead: 30 });
  store.bus.emit('usage', { service: 'cartesia', model: 'sonic', units: 120, unit: 'chars', projectId: 'pC' });
  return U.withUsage({ kind: 'reel' }, async () => void store.bus.emit('usage', { provider: 'ollama', model: 'llama3', input: 7, output: 3 }));
});
await new Promise<void>((done) => {
  const on = (j: any) => j.id === job.id && j.status !== 'running' && ((store.bus as EventEmitter).off('job', on), done());
  store.bus.on('job', on);
});
check('the job finished', job.status, 'done');
const got = U.readUsage();
check('lines written', got.length, 6);
check('loose call', [got[0].projectId, got[0].jobId, got[0].kind, got[0].cost], ['', '', 'text', (1000 * 1 + 100 * 5) / 1e6]);
check('scope reaches across await', [got[1].projectId, got[1].kind, got[1].service, got[1].estimated], ['pA', 'concept', 'openai', true]);
check('nested scope keeps the project', [got[2].projectId, got[2].kind, got[2].units, got[2].unit, got[2].cost], ['pA', 'inner', 42, 'seconds', null]);
check('a job is its own scope', [got[3].projectId, got[3].jobId, got[3].kind, got[3].cacheRead, got[3].cost], ['pB', job.id, 'smart', 30, null]);
check('the report wins over the scope', [got[4].projectId, got[4].jobId, got[4].kind], ['pC', job.id, 'smart']);
check('a kind set inside a job', [got[5].projectId, got[5].jobId, got[5].kind, got[5].cost], ['pB', job.id, 'reel', 0]);
check('runs from disk (one loose, two scoped kinds, one job)', U.summarize(got, { prices: U.DEFAULT_PRICES }).totals.runs, 4);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? `\n${bad} failed` : '\nall passed');
if (bad) process.exitCode = 1;
