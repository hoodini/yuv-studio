// Upgrading a finished video (server/pro/upgrade.ts): where the pieces go, that the sound and the length stay, and that
// everything comes out again. No network, no model. Run: npm run test:upgrade
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-upgrade-'));
const { fitMoments, joinWords, linesOf, placeUpgrade } = await import('../server/pro/upgrade');
const { byName, cleanWants, usable } = await import('../server/pro/footage');
const { addMediaClip } = await import('../shared/ops');
const { projectDuration } = await import('../shared/types');
let bad = 0;
const ok = (c: boolean, w: string, got?: unknown) => (c || bad++, console.log(c ? 'ok  ' : 'FAIL', w, c ? '' : JSON.stringify(got)?.slice(0, 400)));

const words = 'This is the helmet. It has six cameras, all around. The pilot looks down and sees the ground below the plane.'.split(' ').map((text, k) => ({ text, t0: k * 0.5, t1: k * 0.5 + 0.45 }));
const lines = linesOf(words);
ok(lines.length === 4 && lines[0].text === 'This is the helmet.' && lines.every((l) => l.t1 - l.t0 <= 5), 'words become lines a picture can sit under', lines);

ok(joinWords([{ text: 'F', t0: 0, t1: 0.2 }, { text: '-35', t0: 0.2, t1: 0.6 }, { text: '-', t0: 1, t1: 1.1 }, { text: 'jet', t0: 1.2, t1: 1.5 }]).map((w: any) => w.text).join('|') === 'F-35|-|jet', '"F" and "-35" are one word');

const L = Array.from({ length: 10 }, (_, k) => ({ id: k + 1, text: 'x', t0: k * 4, t1: k * 4 + 3.6 }));
const at = fitMoments([{ line: 1, seconds: 3 }, { line: 3, seconds: 9 }, { line: 3, seconds: 2 }, { line: 99 }, { line: 4, seconds: 3 }], L, 40);
ok(at[0].start >= 1.2, 'never on the first breath', at);
ok(at.every((m, k) => !k || m.start >= at[k - 1].start + at[k - 1].duration + 0.79), 'the pieces never touch', at);
ok(at.every((m) => m.duration <= 4.5) && at.length === 2, 'none is long, and what does not fit is left out', at);
const many = fitMoments(L.map((l) => ({ line: l.id, seconds: 3 })), L, 40);
ok(many.reduce((n, m) => n + m.duration, 0) <= 18, 'most of the video stays as it was made', many);

const p: any = { id: 'p_1', name: 't', width: 1080, height: 1920, fps: 30, background: '#000', assets: [], tracks: [], createdAt: '', updatedAt: '' };
const asset = (id: string, kind: string, o: any = {}) => (p.assets.push({ id, name: id, kind, path: `/x/${id}`, duration: kind === 'image' ? 0 : 40, width: 1080, height: 1920, hasAudio: false, ...o }), id);
asset('main', 'video', { hasAudio: true });
asset('film', 'video', { width: 1920, height: 1080, duration: 9 });
asset('photo', 'image', { width: 3000, height: 2000 });
asset('draw', 'video', { width: 1000, height: 560, duration: 4, alpha: true });
addMediaClip(p, 'main', {});
const before = JSON.stringify(p.tracks);
const len = projectDuration(p);
const base = { says: '', what: '', why: '' };
const u: any = {
  burned: true,
  heard: { main: words },
  moments: [
    { ...base, id: 'm1', start: 2, duration: 3, kind: 'video', assetId: 'film', from: 1, fill: true, focus: { x: 0.9, y: 0.5 } },
    { ...base, id: 'm2', start: 7, duration: 3, kind: 'photo', assetId: 'photo', from: 0, fill: false, focus: { x: 0.5, y: 0.5 } },
    { ...base, id: 'm3', start: 20, duration: 3, kind: 'drawing', assetId: 'draw', from: 0, fill: false, focus: { x: 0.5, y: 0.5 } },
    { ...base, id: 'm4', start: 30, duration: 3, kind: 'video', assetId: 'gone', from: 0, fill: true, focus: { x: 0.5, y: 0.5 } },
  ],
};
const placed = placeUpgrade(p, u);
const v = p.tracks.find((t: any) => t.id === placed.tracks[0]);
ok(v.clips.length === 3 && projectDuration(p) === len, 'three go in, a missing file does not, and the length is the same', v.clips);
ok(v.clips.every((c: any) => c.muted) && p.tracks[p.tracks.length - 1].clips[0].assetId === 'main', 'silent, above the video, and the video is untouched');
const film = v.clips[0];
const half = (1920 * (1080 / 1920) * film.transform.scale) / 1080 / 2;
ok(film.transform.scale > 3 && film.transform.x + half >= 0.999 && film.transform.x - half <= 0.001 && film.transform.x < 0.5, 'a wide film fills the tall frame, moved to what matters, with no empty edge', film.transform);
ok(v.clips[1].transform.scale === 1 && v.clips[1].backdrop === 'blur', 'one that would be cut is shown whole over its own blur', v.clips[1]);
const caps = p.tracks.find((t: any) => t.kind === 'caption');
ok(caps?.clips.length > 0 && caps.clips.every((c: any) => v.clips.slice(0, 2).some((x: any) => c.start >= x.start - 0.02 && c.start + c.duration <= x.start + x.duration + 0.02)), 'burned subtitles that were covered come back, over the new parts only', caps?.clips.map((c: any) => [c.start, c.duration]));
for (const t of p.tracks) t.clips = t.clips.filter((c: any) => !placed.clips.includes(c.id));
p.tracks = p.tracks.filter((t: any) => t.clips.length || !placed.tracks.includes(t.id));
ok(JSON.stringify(p.tracks) === before, 'taken out, the video is exactly what it was');
ok(placeUpgrade(structuredClone(p), u, ['m2']).clips.length >= 1, 'only what was chosen');

ok(cleanWants([{ show: 'a gecko', search: ['gecko foot'], species: 'gecko' }, { show: 'b', search: ['b'], species: '' }], 5).map((w) => w.species || '-').join() === 'gecko,-', 'the name of a living thing reaches its own archive');
ok(cleanWants([{ show: 'a', search: ['x', 'y', 'z'] }, { show: '', search: ['x'] }, { show: 'b', search: 'one' }, { show: 'c' }], 5).map((w) => w.search.length).join() === '2,1', 'a want without a search, or without a thing, is dropped');
const item = (o: any) => ({ id: '1', source: 'commons', kind: 'video', title: '', thumb: 't', preview: '', url: 'u', creator: '', license: 'CC BY 4.0', licenseUrl: '', pageUrl: '', credit: '', ...o });
ok(usable(item({})) && usable(item({ license: 'Public domain' })) && usable(item({ license: 'CC0' })), 'public domain and "credit me" may be used');
ok(!usable(item({ license: 'CC BY-SA 4.0' })) && !usable(item({ license: 'CC BY-NC 2.0' })) && !usable(item({ license: '' })), 'share-alike, non-commercial and unknown may not');
ok(!usable(item({ duration: 3000 })) && !usable(item({ width: 320, height: 240 })), 'an hour-long film and a tiny one are left');
ok(byName([{ title: 'F-35 arrival ceremony' }, { title: 'F-35 Lightning' }, { title: 'RAAF F-35 pilot wearing a helmet' }], 'the helmet of an F-35 pilot')[0].title.startsWith('RAAF'), 'a picture that names the very thing goes before general ones');
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
