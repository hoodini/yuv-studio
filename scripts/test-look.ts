// The moments an agent looks at, and that nothing of a disconnected account is written after it was deleted.
// Runs on a temporary data folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuv-look-'));
process.env.STUDIO_DATA = dir;
let bad = 0;
const ok = (name: string, pass: boolean, got?: unknown) => {
  if (!pass) bad++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` ${JSON.stringify(got)}`}`);
};
const throws = (fn: () => unknown) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};
const { moments } = await import('../server/look');
ok('spread over the video, inside it', JSON.stringify(moments({ count: 4 }, 8)) === '[1,3,5,7]', moments({ count: 4 }, 8));
ok('a range', JSON.stringify(moments({ start: 2, end: 4, count: 2 }, 8)) === '[2.5,3.5]', moments({ start: 2, end: 4, count: 2 }, 8));
ok('times are sorted, once each, inside the video', JSON.stringify(moments({ times: [5, 1, 5, -3, 99] }, 8)) === '[0,1,5,7.999]', moments({ times: [5, 1, 5, -3, 99] }, 8));
ok('not more than 12', moments({ count: 500 }, 8).length === 12 && throws(() => moments({ times: Array(13).fill(1) }, 8)));
ok('text is not a time', throws(() => moments({ times: ['1;rm'] }, 8)) && moments({ start: 'x', count: 'y' }, 8).length === 8);

if (fs.existsSync(new URL('../server/pro/results/store.ts', import.meta.url))) {
  const s = await import('../server/pro/results/store');
  const item: any = { account: 'acc_a', remoteId: 'v1', network: 'instagram', kind: 'reel', title: '', text: '', url: '', publishedAt: new Date().toISOString(), metrics: { views: 1 }, readAt: new Date().toISOString() };
  s.saveItem('local', item);
  s.forgetAccount('acc_a');
  ok('a read still running cannot bring a deleted account back', throws(() => s.saveItem('local', item)) && throws(() => s.saveDaily('acc_a', '2026-01-01', 'reach', 1)) && throws(() => s.saveSource('local', { account: 'acc_a' } as any)) && s.listItems('local').length === 0);
  s.welcome('acc_a');
  s.saveItem('local', item);
  ok('connected again, it is read again', s.listItems('local').length === 1);
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
