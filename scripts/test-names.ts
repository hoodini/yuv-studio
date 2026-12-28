// A name a camera made up is shown as its day; a name a person chose is never touched. npm run test:names
import { isFileName, nameDir, niceName } from '../shared/names';

let bad = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name);
};
for (const n of ['F4407DE8-5AD7-43F0-892F-4AA4B7D30A3A', 'F4407DE8-5AD7-43F0-892F-4AA4B7D30A3A 2', 'IMG_4021', 'IMG_4021 (2)', 'VID_20261228_181700', 'VID-20261228-WA0003', 'PXL_20261228_161700123.TS', 'WhatsApp Video 2026-12-28 at 18.17.05', 'RPReplay_Final1735402020', 'Screen Recording 2026-12-28 181700', '20261228_181700', 'DJI_0042', 'video', 'trim.A1'.slice(0, 4), '']) check(`made up: "${n}"`, isFileName(n));
for (const n of ['AI אחד מפעיל AI אחר במקומי', 'Imagine this', 'Video review of glasses', 'Moving to Haifa', 'Copywriting 101', 'סרטון 1', 'Trimester 2', 'Image and sound', 'GX review', 'Demo 1', 'שיעור 12']) check(`chosen: "${n}"`, !isFileName(n) && niceName(n, new Date(), true) === n);
const at = new Date(2026, 11, 28, 18, 7);
check('a file name becomes its day, in Hebrew', niceName('IMG_4021', at, true) === 'סרטון 28.12, 18:07');
check('and in English', niceName('IMG_4021', at, false) === 'Video 28.12, 18:07');
check('a file name before a title leaves the title', niceName('F4407DE8-5AD7-43F0-892F-4AA4B7D30A3A 2 · AI אחד', at, true) === 'AI אחד');
check('so does the day the studio gave', niceName('סרטון 28.12, 23:11 · קלוד משתלט', at, true) === 'קלוד משתלט' && niceName('סרטון 28.12, 23:11', at, true) === 'סרטון 28.12, 23:11');
check('a chosen name before a title stays', niceName('שיעור 12 · הפתיחה', at, true) === 'שיעור 12 · הפתיחה');
const t0 = Date.now();
isFileName(`IMG${' at'.repeat(20000)}x`);
check('a very long name is quick', Date.now() - t0 < 50);
check('Hebrew that opens with a Latin word reads right to left', nameDir('AI אחד מפעיל AI אחר') === 'rtl' && nameDir('Demo 1') === 'ltr');
console.log(bad ? `\n${bad} failed` : '\nall good');
process.exit(bad ? 1 : 0);
