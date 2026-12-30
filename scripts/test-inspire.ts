// Channels that inspire (server/pro/results/inspire.ts): the feed is read right, "taking off" is counted against the
// channel's own usual, and a copy is turned away. No network, no model. Run: npm run test:inspire
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-inspire-'));
const { channelId, cleanIdea, flag, hotIn, ideaBrief, merge, readFeed, usualOf } = await import('../server/pro/results/inspire');
const { writeDoc } = await import('../server/pro/results/store');
let bad = 0;
const ok = (c: boolean, w: string, got?: unknown) => (c || bad++, console.log(c ? 'ok  ' : 'FAIL', w, c ? '' : JSON.stringify(got)?.slice(0, 300)));
const fails = async (fn: () => unknown, re: RegExp) => {
  try {
    await fn();
    return false;
  } catch (e: any) {
    return re.test(e.message);
  }
};
const day = 86_400_000;
const now = Date.parse('2026-12-31T12:00:00Z');
const xml = `<feed><title>My &amp; Channel</title><entry><yt:videoId>abc_-123456</yt:videoId><title>Why &quot;it&quot; flies</title><link rel="alternate" href="https://www.youtube.com/shorts/abc_-123456"/><published>2026-12-20T10:00:00+00:00</published><media:group><media:description>line one
line two</media:description><media:community><media:starRating count="50" average="5.00" min="1" max="5"/><media:statistics views="1234"/></media:community></media:group></entry><entry><title>no id</title></entry></feed>`;
const f = readFeed(xml);
ok(f.name === 'My & Channel' && f.clips.length === 1 && f.clips[0].views === 1234 && f.clips[0].likes === 50 && f.clips[0].title === 'Why "it" flies', 'the public feed is read: name, title, views, likes', f);
ok(readFeed(xml.replace('https://www.youtube.com/shorts', 'javascript:x//')).clips[0].url === 'https://www.youtube.com/watch?v=abc_-123456', 'an odd link in the feed is replaced by the video\'s own');

const id = 'UC' + 'a'.repeat(22);
ok((await channelId(id)) === id && (await channelId(`https://www.youtube.com/channel/${id}/videos`)) === id, 'a channel id, and a link that holds it, need no request');
ok(await fails(() => channelId('https://www.instagram.com/someone'), /Only YouTube/), 'Instagram is refused with the reason');
ok(await fails(() => channelId('https://evil.example/@x'), /YouTube/) && (await fails(() => channelId('two words'), /YouTube/)), 'another site and loose words are refused');

const clip = (n: string, days: number, views: number, seen: [number, number][] = [[now, views]]) => ({ id: n, title: n, text: '', url: 'u', thumb: 't', at: new Date(now - days * day).toISOString(), views, seen });
const usual = Array.from({ length: 9 }, (_, k) => clip(`v${k}`, 20 + k, 10_000 + k * 100));
const ch = (clips: any[]) => ({ id, name: 'c', url: '', note: '', added: '', readAt: new Date().toISOString(), clips });
ok(usualOf(usual, now) === 10_400 && usualOf(usual.slice(0, 4), now) === null, 'the usual is the middle video, and four videos are not enough to know it');
const names = (c: any[]) => hotIn(ch(c), now).map((h) => h.clip.id);
ok(names([...usual, clip('boom', 10, 60_000)]).join() === 'boom', 'six times the usual in ten days is taking off');
ok(!names(usual).length, 'a channel where all is as usual raises no flag');
ok(!names([...usual, clip('past', 60, 60_000, [[now - 3 * day, 59_990], [now, 60_000]])]).length, 'one that took off and stopped is not now');
ok(names([...usual, clip('young', 2, 15_000)]).join() === 'young', 'two days old and already past the usual is taking off');
ok(!names([...usual.map((c) => ({ ...c, views: 20 })), clip('tiny', 3, 200)]).length, 'a few hundred views are not a trend');

const m1 = merge([], f.clips, now);
const m2 = merge(m1, [{ ...f.clips[0], views: 2000 }], now + day);
ok(m2[0].seen.length === 2 && m2[0].views === 2000 && merge(m2, [], now + 2 * day).length === 1, 'readings are kept over time, and a video that left the feed stays');
ok(merge(m2, f.clips, now + day + 60_000)[0].seen.length === 2, 'reading twice in an hour is one reading');

const src = { clip: { id: 'x', title: 'Why It Flies!' }, channel: 'c' };
const raw = { title: 'our own', hook: 'h', beats: ['1', '2', '3'], show: ['a plane'], check: ['a number'] };
ok(await fails(() => cleanIdea({ ...raw, title: 'why it flies' }, src, 'en'), /copy/), 'the same title is a copy, and is turned away');
ok(await fails(() => cleanIdea({ ...raw, beats: ['1'] }, src, 'en'), /usable/), 'half an idea is not shown');
const b = ideaBrief(cleanIdea(raw, src, 'he'));
ok(/our own/.test(b) && /a plane/.test(b) && /a number/.test(b) && b.length < 4000, 'the words for the video hold what to show and what to verify');

const live = (n: string, days: number, views: number) => ({ ...clip(n, 0, views), at: new Date(Date.now() - days * day).toISOString(), seen: [[Date.now(), views]] });
writeDoc('local', 'inspire', { channels: [ch([...Array.from({ length: 9 }, (_, k) => live(`v${k}`, 70 + k, 10_000)), live('a1', 9, 90_000), live('a2', 9, 50_000)])], answered: { a1: 'no' }, ideas: [] });
ok(flag().flag?.id === 'a2', 'one flag at a time, and never one that was answered', flag());
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
