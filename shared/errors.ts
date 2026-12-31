// What a failure means for the person, in their language: one sentence with what happened and what to do, the button
// that does it, and the raw text kept aside for whoever fixes the studio. Server errors are written for developers
// and agents (they stay as they are for them); every screen passes them through here.

import { type KeyPage, serviceIn } from './keys';

/** The way out: connect the AI, connect transcription, choose a voice, or simply try again. */
export type Fix = 'ai' | 'transcription' | 'voice' | 'retry';
export interface Friendly {
  text: string;
  fix?: Fix;
  /** The original text, when it says more than `text`. */
  details?: string;
  /** A key was refused, or its credit ran out: the page of that service where it is fixed. */
  page?: { label: string; url: string; kind: 'key' | 'credit' };
}

type Rule = [RegExp, string, string, Fix?];
const RULES: Rule[] = [
  // ---- a connection is missing or refused ----
  [/no transcription engine|local transcription needs|faster.?whisper|cloud transcription needs|word timings/i, 'כדי לתמלל את הדיבור צריך לחבר תמלול. זה נעשה פעם אחת ולוקח דקה.', 'To turn speech into text, connect transcription. It is done once and takes a minute.', 'transcription'],
  [/no voice of your own|no voice chosen|no .* voice found|no cartesia api key|\bno key\b.*voice/i, 'עוד לא נבחר קול לקריינות. בוחרים קול, או ממשיכים בלי קריינות.', 'No voice was chosen for the narration. Choose one, or go on without narration.', 'voice'],
  [/cannot read images/i, 'ה-AI שמחובר לא יודע לראות תמונות. מחליפים לשירות אחר, למשל Claude או OpenAI.', 'The connected AI cannot see pictures. Switch to another one, for example Claude or OpenAI.', 'ai'],
  [/openai.*whisper|groq.*whisper|scribe/i, 'שירות התמלול לא ענה כמו שצריך. בודקים את החיבור ומנסים שוב.', 'The transcription service did not answer properly. Check the connection and try again.', 'transcription'],
  [/add your .*api key|choose a model in|set the server address|connect a model|no (ai )?model/i, 'כדי שהסטודיו יערוך לבד צריך לחבר לו AI. זה נעשה פעם אחת ולוקח דקה.', 'For the studio to edit on its own, connect an AI. It is done once and takes a minute.', 'ai'],
  [/(answered|error|status)\D{0,12}40[13]|rejected the api key|invalid.{0,12}(api.?key|x-api-key)|unauthori[sz]ed|authentication/i, 'החיבור ל-AI לא התקבל: המפתח שגוי או פג. מחברים מחדש וממשיכים מאותו מקום.', 'The AI connection was refused: its key is wrong or expired. Connect it again and carry on from here.', 'ai'],
  [/credit|quota|billing|insufficient|payment required|\b402\b/i, 'נגמר התקציב בשירות ה-AI. מוסיפים יתרה אצל הספק, או מחברים ספק אחר.', 'The AI account has run out of credit. Top it up with the provider, or connect another one.', 'ai'],
  [/rate limit|\b429\b|overloaded|\b529\b/i, 'יותר מדי בקשות ברגע אחד. מחכים דקה ומנסים שוב.', 'Too many requests at once. Wait a minute and try again.', 'retry'],
  [/no usable plan|did not answer with a list|did not return one translation|returned no message|no json|no draw function/i, 'ה-AI לא הצליח הפעם. לרוב ניסיון נוסף עובד; אם לא, מחברים AI חזק יותר.', 'The AI did not manage this time. Another try usually works; if not, connect a stronger one.', 'retry'],
  [/model declined/i, 'ה-AI סירב לעבוד על הטקסט הזה.', 'The AI declined to work on this text.'],
  [/could not reach|enotfound|econnrefused|econnreset|etimedout|fetch failed|network ?error|failed to fetch|load failed|timed out|cut off|slow or down/i, 'אין תשובה מהשירות. בודקים את האינטרנט ומנסים שוב. מה שכבר נעשה נשמר.', 'No answer from the service. Check the internet and try again. What was done is saved.', 'retry'],
  // ---- the file ----
  [/not a video, audio or image|no video or audio stream|invalid data found|moov atom|unknown format|unsupported file|does not contain any stream/i, 'הקובץ הזה פגום או שאינו סרטון, תמונה או הקלטה. שומרים אותו שוב מהטלפון או מהמצלמה, או בוחרים קובץ אחר.', 'This file is damaged, or is not a video, a picture or a recording. Save it again from the phone or camera, or choose another.'],
  [/has no sound|no speech|not enough speech|that clip has no sound/i, 'לא נשמע דיבור בסרטון הזה, ולכן אין ממה להכין כתוביות או קליפים.', 'No speech was heard in this video, so there is nothing to make captions or clips from.'],
  [/file is larger|too large|over 20 gb|entity too large|\b413\b/i, 'הקובץ גדול מדי. מקצרים אותו או שומרים אותו באיכות נמוכה יותר.', 'The file is too large. Shorten it, or save it in a lower quality.'],
  [/file is empty|empty chunk|recording is empty/i, 'הקובץ ריק. בוחרים אותו שוב.', 'The file is empty. Choose it again.'],
  [/studio restarted in the middle/i, 'הסטודיו הופעל מחדש באמצע העבודה, והיא נעצרה. מתחילים אותה שוב.', 'The studio restarted in the middle of the work and it stopped. Start it again.', 'retry'],
  [/job not found/i, 'העבודה הזאת כבר לא רצה. בודקים אם הסרטון מוכן ברשימה, ואם לא, מתחילים שוב.', 'This work is no longer running. See if the video is ready in the list, and if not, start again.', 'retry'],
  [/video is not here any more/i, 'הסרטון הזה כבר לא שמור בסטודיו. מעלים אותו שוב.', 'That video is no longer in the studio. Upload it again.'],
  [/upload is gone|upload is not complete|unknown upload|bad offset/i, 'ההעלאה נקטעה. בוחרים את הקובץ שוב, והיא תמשיך.', 'The upload was cut off. Choose the file again to carry on.'],
  [/seconds long; a (clip|short) needs/i, 'הסרטון קצר מדי לקליפים. מתאים יותר לעשות ממנו סרטון אחד.', 'The video is too short for clips. Make one video of it instead.'],
  [/no subtitles were found/i, 'לא נמצאו כתוביות בקובץ. צריך קובץ SRT, VTT או SBV.', 'No subtitles were found in the file. It should be an SRT, VTT or SBV file.'],
  // ---- the timeline ----
  [/timeline is empty|nothing to export|no video on the timeline/i, 'עוד אין סרטון. קודם מוסיפים צילום.', 'There is no video yet. Add some footage first.'],
  [/no caption track|no captions to|generate captions first/i, 'קודם יוצרים כתוביות.', 'Make captions first.'],
  [/already (has|awaiting|published|queued)/i, 'זה כבר נעשה.', 'That is already done.'],
  // ---- people and places ----
  [/open only to the owner/i, 'החלק הזה פתוח רק למי שמנהל את הסטודיו.', 'This part is open only to whoever runs the studio.'],
  [/not a customer of the studio|unknown client/i, 'הכתובת הזו עוד לא רשומה בסטודיו. מבקשים ממי שמנהל אותו להוסיף אותה.', 'This address is not registered in the studio yet. Ask whoever runs it to add you.'],
  [/^unauthorized|not signed in/i, 'צריך להיכנס שוב. מרעננים את הדף.', 'Sign in again: reload the page.'],
  [/project not found|unknown project|bad project/i, 'הפרויקט הזה כבר לא קיים.', 'This project no longer exists.'],
  // ---- the machine ----
  [/chrome or edge is needed/i, 'בשרת חסר דפדפן Chrome, ובלעדיו אי אפשר לצייר טקסט על הסרטון.', 'The server has no Chrome browser, and without it text cannot be drawn on the video.'],
  [/enospc|no space left/i, 'נגמר המקום בדיסק של הסטודיו. מפנים מקום ומנסים שוב.', 'The studio has run out of disk space. Free some and try again.', 'retry'],
  [/ffmpeg|exited with code/i, 'עיבוד הסרטון נכשל. מנסים שוב; אם זה חוזר, הקובץ כנראה פגום.', 'Processing the video failed. Try again; if it repeats, the file is probably damaged.', 'retry'],
];

const REFUSED = /(answered|error|status)\D{0,12}40[13]\b|rejected the api key|(invalid|incorrect).{0,14}(api.?key|x-api-key)|unauthori[sz]ed|authentication/i;
const NO_CREDIT = /credit balance|insufficient|quota|payment required|\b402\b|out of credits?/i;
const fixOf = (s: KeyPage, text: string): Fix | undefined => (s.id === 'cartesia' ? 'voice' : s.id === 'pexels' || s.id === 'pixabay' ? undefined : s.id === 'elevenlabs' || /whisper|scribe|transcri/i.test(text) ? 'transcription' : 'ai');

/** A refused key or an empty account, when the text says whose: name the service, the key, and the page to go to. */
function keyTrouble(text: string, he: boolean): Friendly | null {
  const credit = NO_CREDIT.test(text);
  if (!credit && !REFUSED.test(text)) return null;
  const s = serviceIn(text);
  if (!s) return null;
  const end = text.match(/ending in (\S{4})/)?.[1];
  const which = end ? (he ? ` (הסוף שלו: \u2068${end}\u2069)` : ` that ends in ${end}`) : '';
  return {
    text: credit
      ? he ? `נגמר התקציב בחשבון של ${s.label}. מוסיפים יתרה שם, או מחברים שירות אחר.` : `The ${s.label} account has run out of credit. Top it up there, or connect another service.`
      : he ? `המפתח של ${s.label} לא התקבל${which}. הוא שגוי, נמחק או פג. יוצרים שם מפתח חדש, מחברים אותו וממשיכים מאותו מקום.` : `${s.label} did not accept the key${which}: it is wrong, deleted or expired. Make a new one there and connect it, then carry on from here.`,
    fix: fixOf(s, text),
    details: text,
    page: { label: s.label, url: credit ? s.billingUrl || s.keyUrl : s.keyUrl, kind: credit ? 'credit' : 'key' },
  };
}

/** Text a person can read as it is: a sentence, without code, stack lines or parameter names. */
const readable = (s: string) => s.length <= 180 && !/[\n{}<>`_]|https?:|\bat .*:\d+|\b(undefined|null|NaN|args|env|pip|API|JSON|status|errno)\b|[A-Z]{3,}_[A-Z]/.test(s) && /^[\p{L}"'\d]/u.test(s) && s.trim().includes(' ');

/**
 * `member`: a customer signed in to someone else's studio. They cannot connect anything and are never told about
 * keys: they are told whom to ask.
 */
export function friendly(raw: unknown, he: boolean, member = false): Friendly {
  const text = String((raw as any)?.message ?? raw ?? '').replace(/^Error:\s*/, '').trim();
  const hebrew = /[\u0590-\u05ff]/.test(text);
  if (hebrew && text.length < 300 && !/\n\s+at /.test(text)) return { text };
  if (!member) {
    const k = keyTrouble(text, he);
    if (k) return k;
  }
  const hit = RULES.find(([re]) => re.test(text));
  if (!hit) {
    // A plain sentence is a good answer in the English interface; in Hebrew it goes under "details".
    if (!he && readable(text)) return { text };
    return { text: he ? 'משהו השתבש, ומה שכבר עשית נשמר. אפשר לנסות שוב.' : 'Something went wrong. What you did is saved, and you can try again.', fix: 'retry', details: text || undefined };
  }
  const [, h, e, fix] = hit;
  if (member && (fix === 'ai' || fix === 'transcription' || fix === 'voice')) return { text: he ? 'השירות הזה עוד לא מוכן בסטודיו שלכם. כתבו למי שפתח לכם אותו, והעבודה תחכה כאן.' : 'This is not ready in your studio yet. Write to whoever opened it for you; your work waits here.' };
  return { text: he ? h : e, fix, details: text };
}
