// The narration check's comparison, on the real cases found by ear in the re:Invent edits (npx tsx scripts/test-qa-words.ts).
import { missingWords } from '../server/pro/qaWords';

const cases: { name: string; said: string; heard: string; expect: string[] }[] = [
  { name: '"kal" instead of "kol"', said: 'וַאֲנִי כָּאן בְּתוֹךְ כּוֹל הַטֵּירוּף הַזֶּה', heard: 'ואני כאן בתוך קל הטירוף הזה', expect: ['כול'] },
  { name: 'said right', said: 'וַאֲנִי כָּאן בְּתוֹךְ כּוֹל הַטֵּירוּף הַזֶּה', heard: 'ואני כאן בתוך כל הטירוף הזה', expect: [] },
  { name: 'numbers as digits', said: 'יוֹתֵר מִשִּׁשִּׁים אֶלֶף אִישׁ בְּשִׁשָּׁה מִתְחָמִים', heard: 'יותר מ-60 אלף איש בשישה מתחמים', expect: [] },
  { name: 'OpenAI and Grok garbled', said: 'קְלוֹד שֶׁל אַנְתְּרוֹפִּיק, אוֹפֶּן אֵיי אַיי, אֵנְבִידְיָה, וּגְרוֹק', heard: 'קלוד של אנתרופיק, OpenAA, NVIDIA וגוק', expect: ['אופנ', 'איי', 'איי', 'אנבידיה', 'וגרוק'] },
  { name: 'a swallowed word', said: 'וְאֵלֶּה שְׁלוֹשׁ הַהַכְרָזוֹת שֶׁל אֲמָזוֹן', heard: 'ולשלוש ההכרזות של אמזון', expect: ['ואלה', 'שלוש'] },
  { name: 'transcriber mishears long words', said: 'נְהָרוֹת שֶׁל אֲנָשִׁים, נֵאוֹן בְּכוֹל פִּינָּה. וְאָז הַקִּינוֹט', heard: 'נהרות של אנשים, ניעון בכל פינה. ואז הכינות', expect: [] },
  { name: 'acronym letters swapped', said: 'AWS IAM for Agents, זהות נפרדת לכל סוכן', heard: 'AWS AIM for agents, זהות נפרדת לכל סוכן', expect: [] },
  { name: 'percent sign', said: 'חמישים אחוז יותר מהיר מהמתחרה', heard: '50 % יותר מהיר מהמתחרה', expect: [] },
  { name: 'short word still strict', said: 'אֲנִי כָּאן בְּתוֹךְ כּוֹל זֶה', heard: 'אני כאן בתוך קל זה', expect: ['כול'] },
];
let bad = 0;
for (const c of cases) {
  const miss = missingWords(c.said, c.heard).miss;
  const flagged = miss.length > 0;
  const ok = flagged === c.expect.length > 0;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.name.padEnd(26)} missing: ${JSON.stringify(miss)}`);
}
if (bad) process.exitCode = 1;
// Names written in Latin by the transcription, said right: no false alarm when the shown line is given.
{
  const miss = [
    ...missingWords('בַּתַּעֲרוּכָה כּוּלָּם, אֵנְבִידְיָה וְאוֹפֶּן אֵיי אַיי', 'בתערוכה כולם, NVIDIA ו-OpenAI', 'בתערוכה כולם, NVIDIA ו-OpenAI').miss,
    ...missingWords('קְלוֹד, אוֹפֶּן אֵיי אַיי, גְּרוֹק', 'Cloud, OpenAI, גרוק', 'Claude, OpenAI, Grok').miss,
  ];
  console.log(`${miss.length ? 'FAIL' : 'ok  '} ${'Latin names, said right'.padEnd(26)} missing: ${JSON.stringify(miss)}`);
  if (miss.length) process.exitCode = 1;
}
