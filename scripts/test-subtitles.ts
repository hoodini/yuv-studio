// Subtitle files in (SRT, WebVTT and YouTube's SBV), captions on the timeline out. Run: npm run test:subs
import { importCaptions, newProject, parseSubtitles, toSrt } from '../shared/ops';

let bad = 0;
const check = (ok: boolean, what: string, got?: unknown) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(got));
};

const srt = '﻿1\r\n00:00:01,000 --> 00:00:03,500\r\nשלום לכולם\r\n\r\n2\r\n00:00:03,500 --> 00:00:06,000\r\n<i>שורה ראשונה</i>\r\nשורה שנייה\r\n\r\n3\r\n00:01:02,250 --> 00:01:04,000\r\n{\\an8}Top line\r\n';
const a = parseSubtitles(srt);
check(a.length === 3, 'srt: three cues', a.length);
check(a[0].start === 1 && a[0].end === 3.5 && a[0].text === 'שלום לכולם', 'srt: byte-order mark, CRLF, Hebrew', a[0]);
check(a[1].text === 'שורה ראשונה\nשורה שנייה', 'srt: two lines, tags removed', a[1].text);
check(a[2].start === 62.25 && a[2].text === 'Top line', 'srt: minutes, position tag removed', a[2]);

const vtt = 'WEBVTT - made by a tool\n\nNOTE this is a note\nover two lines\n\nSTYLE\n::cue { color: yellow }\n\nintro\n00:01.000 --> 00:02.500 line:90% align:center\n<v Yuval>Hello <c.yellow>there</c>\n\n01:00:00.000 --> 01:00:02.000\nAn hour in\n\n00:05.5 --> 00:04.0\nbroken\n';
const b = parseSubtitles(vtt);
check(b.length === 2, 'vtt: header, note, style and a broken cue skipped', b.length);
check(b[0].start === 1 && b[0].end === 2.5 && b[0].text === 'Hello there', 'vtt: no hours, cue id, settings, voice and class tags', b[0]);
check(b[1].start === 3600, 'vtt: hours', b[1].start);
// YouTube Studio's download: one-digit hours, a comma between the times, no numbers, cues that overlap.
const sbv = '\uFEFF0:00:00.599,0:00:04.160\r\nשלום לכולם, היום נלמד\r\nשורה שנייה\r\n\r\n0:00:03.100,0:00:06.000\r\nבשעה 0:00:01.000,0:00:02.000 התחלנו\r\n\r\n1:02:03.040,1:02:05.000\r\nfirst[br]second\r\n\r\n0:00:09.000,0:00:08.000\r\nbroken\r\n';
const y = parseSubtitles(sbv);
check(y.length === 3, 'sbv: three cues, a broken one skipped', y);
check(y[0].start === 0.599 && y[0].end === 4.16 && y[0].text === 'שלום לכולם, היום נלמד\nשורה שנייה', 'sbv: times, Hebrew, two lines', y[0]);
check(y[1].text === 'בשעה 0:00:01.000,0:00:02.000 התחלנו', 'sbv: times inside the speech stay text', y[1]);
check(y[2].start === 3723.04 && y[2].text === 'first\nsecond', 'sbv: hours, [br] is a new line', y[2]);
const yp = newProject('youtube', 1920, 1080, 30);
const yt = importCaptions(yp, y);
check(yt.clips.length === 3 && Math.abs(yt.clips[0].start + yt.clips[0].duration - 3.1) < 0.05, 'sbv: on the timeline, overlap trimmed', yt.clips[0]);
check(parseSubtitles('just some text\nwith no times').length === 0, 'not a subtitle file: nothing');

const p = newProject('test', 1080, 1920, 30);
const t = importCaptions(p, [...a, { start: 2, end: 9, text: 'overlaps the next' }]);
check(t.kind === 'caption' && t.clips.length === 4, 'import: a caption layer with four captions', t.clips.length);
check(!!t.style, 'import: the layer has a caption style');
const over = t.clips.find((c) => c.text === 'overlaps the next')!;
check(Math.abs(over.start + over.duration - 3.5) < 0.05, 'import: a cue ends where the next begins', over.start + over.duration);
check(toSrt(p).includes('שלום לכולם'), 'import: comes back out in the SRT export');
importCaptions(p, b, { replace: true });
check(p.tracks.find((x) => x.kind === 'caption')!.clips.length === 2, 'import: replace clears the layer first');
let threw = false;
try {
  importCaptions(p, []);
} catch {
  threw = true;
}
check(threw, 'import: an empty file is an error, not an empty layer');
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
