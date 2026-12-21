// The edges of a clip cut from a talk: where it may open and where it may end. Cases from the 15 clips measured on
// 17.12.2026 (6 talks), plus lines that must stay. Run: npm run test:clips
import { endsCut, opensWeak } from '../server/pro/shorts';

const weak = ['גם עוד יותר מעניין, כי באותה צורה', 'ומפה זה מתחבר כבר לחשש, אוקיי.', 'ועכשיו רק מתחיל המרוץ שלנו', 'הוא הסביר באנגלית עדי עד', 'עכשיו אתם יכולים להבין מה קרה פה.', 'עכשיו, רק כדי שתבינו מה קרה כאן, זה סופר מעניין', 'זה...', 'כי זה מה שקרה', 'So that is why we did it.'];
const strong = ['היי אופר, מתנצלת על הבקשה, אבל יש סיכוי שתוכל לעזור לי?', 'אנבידיה צריכה להתבייש בעצמה.', 'עכשיו, יש כאלה שאומרים צדקנות.', 'תחשבו על זה, כל עובד ועובדת בכל חברה.', 'יצרתי סטודיו לעריכת וידאו שחוסך לי מאות שקלים.', 'ווטסאפ זה הדבר הראשון שבודקים.'];
const cut = ['דבר אחרון, אנחנו הכנו... וגם זה', 'יובל', 'פאקס', 'אנחנו הכנו...', 'וזה רק התחלה של', 'I took the clip of the'];
const ends = ['זו הטעות הכי גדולה שאפשר לעשות.', 'מה הבעיה פה בעצם?', 'בסוף כשאנחנו מגיעים ליעד שלנו אז המתנה הכי גדולה היא שהבנו שלא הגענו לשום דבר', 'אפשר להוציא את זה גם ב 4K.'];

let bad = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', what);
};
for (const t of weak) check(opensWeak(t), `opens weak: ${t}`);
for (const t of strong) check(!opensWeak(t), `opens fine: ${t}`);
for (const t of cut) check(endsCut(t), `ends cut: ${t}`);
for (const t of ends) check(!endsCut(t), `ends fine: ${t}`);
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
