// The one list of what the studio can do and what changed in each version, in Hebrew and English.
// The "Guide and what's new" window reads it, and scripts/guide-docs.ts writes docs/FEATURES.md, docs/FEATURES.he.md
// and docs/RELEASE_NOTES.he.md from it. scripts/test-guide.ts fails when a menu has no entry here, when the version
// does not match package.json and CHANGELOG.md, or when the documents were not written again.
// How a version is made: docs/RELEASING.md.
type Words = { he: string; en: string };

/** ready: works. setup: works after connecting something of your own (`needs`). limited: works, with a limit said in `needs`. planned: not built. */
export type FeatureState = 'ready' | 'setup' | 'limited' | 'planned';
export interface Feature {
  id: string;
  name: Words;
  what: Words;
  where: Words;
  state: FeatureState;
  needs?: Words;
  /** Only a thinking model is missing: the window asks the studio, and says "connected" when there is one. */
  ai?: boolean;
  /** The version it came in. */
  since: string;
  /** What the "Open" button opens: a tool beside the video (tool:<id>) or a window. */
  open?: string;
}
export interface FeatureGroup {
  id: string;
  name: Words;
  items: Feature[];
}
export interface Release {
  version: string;
  date: string;
  title: Words;
  added: Words[];
  better?: Words[];
  fixed?: Words[];
}

const w = (he: string, en: string): Words => ({ he, en });
const f = (id: string, since: string, state: FeatureState, name: Words, what: Words, where: Words, more: Partial<Feature> = {}): Feature => ({ id, since, state, name, what, where, ...more });

const AI = w('מודל AI: מפתח, או GitHub Copilot / Codex שמחוברים במחשב', 'An AI model: a key, or GitHub Copilot / Codex signed in on the computer');

export const FEATURES: FeatureGroup[] = [
  {
    id: 'auto',
    name: w('הסטודיו עורך בשבילך', 'The studio edits for you'),
    items: [
      f('talk', '0.8.0', 'setup', w('סרטון אחד שבו מדברים למצלמה', 'One video of someone talking'), w('בוחר את החלק החזק, פותח במשפט שתופס, חותך שתיקות, מוסיף כתוביות, איורים, צלילים, מוזיקה ושקף סיום.', 'Picks the strong part, opens on a line that hooks, cuts silences, adds captions, drawings, sounds, music and an end slide.'), w('למעלה: ערוך לי', 'Top bar: Edit for me'), { open: 'edit', needs: AI, ai: true }),
      f('story', '0.8.0', 'setup', w('סרטון אחד מהרבה קליפים ותמונות', 'One video from many clips and photos'), w('רואה את כל החומר, כותב סיפור, מקליט קריינות וחותך לקצב המוזיקה.', 'Watches all the footage, writes a story, records the narration and cuts to the music.'), w('למעלה: ערוך לי, ואז "סרטון אחד מכל הצילומים"', 'Top bar: Edit for me, then one video from everything'), { open: 'edit', needs: w('מודל AI. לקריינות: חשבון Cartesia עם קרדיטים, או הקלטה שלך', 'An AI model. For narration: a Cartesia account with credits, or your own recording') }),
      f('clips', '0.8.0', 'setup', w('קליפים קצרים מהרצאה או משיעור', 'Short clips from a talk'), w('קורא את כל הדיבור, בוחר רעיונות שלמים ומכין מכל אחד סרטון קצר עם כתוביות, קאבר וטקסט לפוסט.', 'Reads the whole talk, picks whole ideas, and makes each a short video with captions, a cover and a post text.'), w('כל הפרויקטים: קליפים מהרצאה', 'All projects: clips from a talk'), { open: 'home', needs: AI, ai: true }),
      f('idea', '0.8.0', 'setup', w('סרטון מרעיון בלבד, בלי צילומים', 'A video from an idea alone'), w('כותבים על מה הסרטון. הסטודיו קורא מקורות, מביא צילומים אמיתיים, כותב ומקריין. סקירה, השוואה, או הסבר של איך משהו עובד.', 'Write what it is about. The studio reads sources, brings real footage, writes and narrates. A review, a comparison, or how something works.'), w('כל הפרויקטים: רק רעיון', 'All projects: just an idea'), { open: 'home', needs: AI, ai: true }),
      f('taste', '0.8.0', 'ready', w('ההעדפות הקבועות שלי', 'My usual preferences'), w('הכללים שכל עריכה אוטומטית קוראת: קצב, מוזיקה, אפקטים, סיום, ומה אף פעם לא לעשות.', 'The rules every automatic edit reads: pace, music, effects, ending, and what never to do.'), w('ערוך לי, ואז "ההעדפות הקבועות שלי"', 'Edit for me, then My usual preferences'), { open: 'edit' }),
      f('landing', '0.11.0', 'ready', w('מילים נוחתות', 'Words that land'), w('עד שש מילים נוחתות על המסך במתכת בדיוק כשהן נאמרות. העריכה האוטומטית מוסיפה את זה לבד כשיש רגע שמתאים.', 'Up to six words land in metal exactly as they are said. The automatic edit adds it by itself when a moment deserves it.'), w('לצד הסרטון: כותרת', 'Beside the video: Title'), { open: 'tool:text' }),
      f('goal', '0.24.0', 'ready', w('לאן הסרטון, כמה זמן ובאיזו צורה', 'Where it goes, how long, which shape'), w('בוחרים ריל, סטורי, טיקטוק, שורטס, יוטיוב, לינקדאין או X. האורך והצורה מוצעים לבד, אפשר גם לאורך וגם לרוחב יחד, והקובץ נדחס לגודל שהיעד מקבל.', 'Choose Reel, Story, TikTok, Shorts, YouTube, LinkedIn or X. The length and shape are suggested, you can have both shapes at once, and the file is compressed to the size it accepts.'), w('בחלון של סרטון חדש, ובמסך השמירה', 'In the new video window, and when saving'), { open: 'edit' }),
      f('places', '0.25.0', 'ready', w('סרטון אחד לכמה יעדים', 'One video, several places'), w('גם ריל וגם יוטיוב: מסמנים כמה יעדים לפני העריכה, או אחרי שהסרטון מוכן. יעד בצורה אחרת מקבל גרסה משלו עם אותה עריכה, ממוסגרת מחדש, וכל הקבצים נשמרים בלחיצה אחת.', 'A Reel and YouTube too: tick several places before the edit, or once the video is ready. A place of another shape gets a version of its own with the same edit, framed anew, and all the files are saved in one press.'), w('בחלון של סרטון חדש; בסרטון מוכן: "שמירה ושיתוף", ואז "לעוד יעדים". בטלפון: שלוש הנקודות', 'In the new video window; in a ready video: "Save and share", then "More places". On the phone: the three dots')),
      f('aiedit', '0.25.0', 'setup', w('תאורה, בגדים ורקע בצילום קיים', 'Light, clothes and background of footage you have'), w('בינה מלאכותית משנה את הצילום עצמו: תאורת סטודיו בצבעי המותג, חולצה, מכנסיים או רקע. הפנים, התנועה והקול נשארים. המחיר מוצג לפני, והמקור חוזר בלחיצה.', 'AI changes the footage itself: studio light in your brand colours, a top, trousers or the background. The face, the movement and the sound stay. The price is shown first, and the original comes back in one press.'), w('ליד הסרטון: "תאורה ובגדים"', 'Beside the video: "Light, clothes"'), { open: 'tool:light', needs: w('חשבון Higgsfield משלך', 'A Higgsfield account of your own') }),
      f('cover', '0.24.0', 'ready', w('קאבר לסרטון', 'A cover for the video'), w('תמונה חדה מהסרטון עם כותרת גדולה, בצבעים ובלוגו שלך, 9:16 או 16:9. יש גם בקשה מוכנה למודל תמונות משלך.', 'A sharp picture from the video with a big title, in your colours and logo, 9:16 or 16:9. There is also a ready request for an image model of your own.'), w('כשהסרטון מוכן: הכפתור "קאבר". אפשר גם לבקש מראש, בחלון של סרטון חדש', 'When the video is ready: the "Cover" button. You can also ask for it up front, in the new video window')),
      f('upgrade', '0.26.0', 'setup', w('שדרוג בצילומים', 'Real footage'), w('יש לך סרטון מוכן, גם אנימציה? הסטודיו מבין על מה מדברים, מוצא צילומים אמיתיים שמותר להשתמש בהם, ומניח אותם בדיוק במקום. מאשרים לפני, ומחזירים בלחיצה. אם אין צילום אמיתי, הוא אומר מה חסר.', 'Have a finished video, even an animation? The studio understands what it talks about, finds real footage you may use, and puts it right where it belongs. You approve first, and one press takes it out. When there is no real footage, it says what is missing.'), w('לצד הסרטון: שדרוג בצילומים. בטלפון: שלוש הנקודות מעל הסרטון', 'Beside the video: Real footage. On the phone: the three dots above the video'), { open: 'tool:upgrade', needs: w('AI מחובר שרואה תמונות', 'A connected AI that can see pictures') }),
      f('shape', '0.23.0', 'ready', w('לאורך או לרוחב, מההתחלה', 'Tall or wide, from the start'), w('בוחרים צורה לפני העריכה, או כותבים "9:16" בבקשה. החלפה אחר כך ממלאת את כל המסך סביב מה שחשוב בתמונה.', 'Choose the shape before the edit, or write "9:16" in the request. Changing it later fills the whole frame around what matters in the picture.'), w('בחלון של סרטון חדש ובערוך לי', 'In the new video window and in Edit for me'), { open: 'edit' }),
      f('concepts', '0.8.0', 'setup', w('קונספטים: לערוך את הבא כמו זה', 'Concepts: edit the next one like this'), w('שומר איך נערך סרטון שאהבת, ומחיל את זה על הבא.', 'Keeps how a video you liked was edited, and applies it to the next.'), w('לצד הסרטון: לבקש מה-AI, ואז "קונספטים"', 'Beside the video: Ask the AI, then Concepts'), { open: 'tool:agent', needs: w('מפתח API למודל', 'An API key for a model') }),
    ],
  },
  {
    id: 'hand',
    name: w('עורכים ביד', 'Editing by hand'),
    items: [
      f('cut', '0.11.0', 'ready', w('לחתוך', 'Cut'), w('להוריד התחלה, סוף, קטע מהאמצע או את כל השתיקות.', 'Remove the beginning, the end, a part from the middle, or all the silences.'), w('לצד הסרטון: לחתוך', 'Beside the video: Cut'), { open: 'tool:cut' }),
      f('anims', '0.27.0', 'ready', w('אנימציות מוכנות', 'Ready animations'), w('שמונה אנימציות בחמישה סגנונות: ענק, נייר גזור, קוביות, ספורט וציור ביד. כותרת, מספר שרץ, כמה מתוך כמה, גרף שגדל, השוואה, רשימה עם ✓, שם ותפקיד, וציטוט. בוחרים סגנון, כותבים את המילים, רואים אותה זזה על הסרטון שלכם ומוסיפים. אפשר לשים אותה מאחורי הדובר, ולשנות הכול גם אחר כך. היא נכנסת איפה שלא מסתירים פנים, כתוביות או כיתוב שכבר בצילום, והעריכה האוטומטית מוסיפה אחת כשנאמרים מספר, רשימה או השוואה.', 'Eight animations in five looks: giant, cut paper, blocks, sport and by hand. A title, a number that counts, so many out of so many, a growing chart, side by side, a ticked list, name and role, and a quote. Choose a look, write the words, see it move over your own video, and add it. It can go behind the speaker, and everything can be changed later. It goes where it covers no face, no captions and no writing already in the footage, and the automatic edit adds one when a number, a list or a comparison is said.'), w('לצד הסרטון: אנימציות', 'Beside the video: Animations'), { open: 'tool:anims' }),
      f('captions', '0.1.0', 'ready', w('כתוביות', 'Captions'), w('תמלול בעברית ובאנגלית, תשעה סגנונות, תיקון מילים, תרגום, והעלאה של קובץ כתוביות: SRT, VTT, או SBV מיוטיוב.', 'Transcription in Hebrew and English, nine looks, fixing words, translation, and uploading a subtitle file: SRT, VTT, or SBV from YouTube.'), w('לצד הסרטון: כתוביות', 'Beside the video: Captions'), { open: 'tool:captions', needs: w('תרגום צריך מודל AI', 'Translation needs an AI model') }),
      f('titles', '0.1.0', 'ready', w('כותרות וגופנים', 'Titles and fonts'), w('סגנונות כותרת מוכנים, כל גופן של Google, והעלאת גופן משלך.', 'Ready title looks, any Google font, and your own font files.'), w('לצד הסרטון: כותרת', 'Beside the video: Title'), { open: 'tool:text' }),
      f('music', '0.11.0', 'ready', w('מוזיקה ואפקטים קוליים', 'Music and sound effects'), w('שיר מהמחשב, מוזיקה חינם, ואפקטים קצרים.', 'A song from the computer, free music, and short effects.'), w('לצד הסרטון: מוזיקה', 'Beside the video: Music'), { open: 'tool:sounds' }),
      f('media', '0.1.0', 'ready', w('הקבצים שלי', 'My files'), w('העלאת וידאו, תמונות ושירים, מהמחשב, מקישור או מ-Google Photos.', 'Upload video, photos and songs from the computer, a link or Google Photos.'), w('לצד הסרטון: הקבצים שלי', 'Beside the video: My files'), { open: 'tool:media', needs: w('Google Photos צריך חיבור חד-פעמי', 'Google Photos needs a one-time connection') }),
      f('voice', '0.1.0', 'setup', w('קריינות', 'Narration'), w('הקראה של טקסט בקול שלך או בקול מהספרייה, או הקלטה עצמית עם מילים שמתקדמות לפי הקול שלך.', 'Text read in your own voice or one from the library, or record yourself with words that follow your voice.'), w('לצד הסרטון: קריינות', 'Beside the video: Narration'), { open: 'tool:voice', needs: w('חשבון Cartesia עם קרדיטים. הקלטה עצמית לא צריכה כלום', 'A Cartesia account with credits. Recording yourself needs nothing') }),
      f('stock', '0.4.0', 'ready', w('צילומים חינם', 'Free footage'), w('חיפוש וידאו, תמונות ומוזיקה שמותר להשתמש בהם. צילומים אמיתיים מוויקימדיה ומנאס"א, בלי מפתח.', 'Search video, photos and music you may use. Real footage from Wikimedia and NASA, with no key.'), w('לצד הסרטון: צילומים חינם', 'Beside the video: Free footage'), { open: 'tool:stock', needs: w('לא חובה: מפתח חינמי של Pexels או Pixabay לצילומים כלליים', 'Optional: a free Pexels or Pixabay key for general footage') }),
      f('brand', '0.7.0', 'ready', w('לוגו ומיתוג', 'Logo and brand'), w('לוגו, צבעים, גופנים, פתיח וסגיר, לכל מותג בנפרד.', 'Logo, colours, fonts, intro and outro, for each brand.'), w('לצד הסרטון: לוגו ומיתוג', 'Beside the video: Logo and brand'), { open: 'tool:brand' }),
      f('smart', '0.7.0', 'ready', w('שיפורים', 'Auto fixes'), w('עריכה דרך הטקסט, הסרת "אה" ו"אממ", ניקוי קול, הסרת רקע בלי מסך ירוק, מעקב אחרי הפנים, וכותרות מאחורי הדובר.', 'Edit by text, remove "um", clean the voice, remove the background with no green screen, follow the face, and titles behind the speaker.'), w('לצד הסרטון: שיפורים', 'Beside the video: Auto fixes'), { open: 'tool:smart' }),
      f('full', '0.9.0', 'ready', w('עורך מלא', 'Full editor'), w('ציר זמן עם כל השכבות, תנועה, מעברים, צבע ומהירות. הכפתור מחליף בין פשוט למלא.', 'A timeline with every layer, motion, transitions, colour and speed. The button switches between simple and full.'), w('למעלה: עורך מלא', 'Top bar: Full editor'), { open: 'full' }),
      f('restore', '0.19.0', 'ready', w('להחזיר מה שנחתך', 'Bring back what was cut'), w('מושכים קצה של קטע, והשניות חוזרות מהקובץ המקורי. כל השאר נדחף יחד עם הכתוביות.', 'Pull an edge of a clip and the seconds return from the original file. The rest is pushed along with its captions.'), w('עורך מלא, בקצה של כל קטע', 'Full editor, at the edge of every clip'), { open: 'full' }),
      f('clipboard', '0.18.0', 'ready', w('להעתיק, לגזור ולהדביק', 'Copy, cut and paste'), w('Ctrl+C, Ctrl+X ו-Ctrl+V, או קליק ימני. הכתוביות והצלילים שעל הקטע עוברים איתו. הכפתור "זזים יחד" מכבה את זה.', 'Ctrl+C, Ctrl+X and Ctrl+V, or a right click. The captions and sounds on the clip come along. The "Together" button turns that off.'), w('עורך מלא, בציר הזמן', 'Full editor, on the timeline'), { open: 'full' }),
      f('together', '0.15.0', 'ready', w('להזיז כמה דברים יחד', 'Move several things together'), w('מסגרת בעכבר, Shift ולחיצה לרצף, או Ctrl ולחיצה לאחד. גם משכבות שונות. גוררים אחד, וכולם זזים יחד. רווח שריק בכל השכבות נסגר בלחיצה.', 'A box with the mouse, Shift+click for a run, or Ctrl+click for one, on any layer. Drag one and they all move. A gap that is empty on every layer closes with one click.'), w('עורך מלא, בציר הזמן. סגירת רווח: הכפתור שמעל הרווח', 'Full editor, on the timeline. Closing a gap: the button above it'), { open: 'full' }),
    ],
  },
  {
    id: 'agents',
    name: w('עבודה עם AI', 'Working with AI'),
    items: [
      f('agent', '0.4.0', 'setup', w('לבקש מה-AI', 'Ask the AI'), w('כותבים או אומרים מה לשנות, מציירים על התמונה, והסוכן עורך מול העיניים.', 'Write or say what to change, draw on the picture, and the agent edits while you watch.'), w('לצד הסרטון: לבקש מה-AI', 'Beside the video: Ask the AI'), { open: 'tool:agent', needs: w('מפתח API, או מודל שרץ במחשב. Copilot עובד רק בעריכה האוטומטית, לא בצ\'אט הזה', 'An API key, or a model on this computer. Copilot works for automatic edits only, not in this chat') }),
      f('think', '0.11.0', 'setup', w('עריכה אוטומטית דרך המנוי שלך', 'Automatic edits on your own plan'), w('GitHub Copilot או Codex חושבים במקום מפתח API.', 'GitHub Copilot or Codex think instead of an API key.'), w('לבקש מה-AI, ואז הגדרות: "מי חושב בעריכה האוטומטית"', 'Ask the AI, then settings: Who thinks in automatic edits'), { open: 'tool:agent', needs: w('Copilot או Codex מחוברים במחשב. הטקסט והתמונות נשלחים אליהם', 'Copilot or Codex signed in on the computer. The words and pictures are sent to them') }),
      f('copy', '0.23.0', 'ready', w('להעתיק את הבקשה לסוכן שלך, בלי מפתח', 'Copy the request to your own agent, no key'), w('הבקשה שכתבת, עם פרטי הסרטון, מוכנה להדבקה ב-Claude, Codex או כל סוכן אחר שמחובר לסטודיו. גם כשהמפתח לא עובד.', 'What you wrote, with the details of the video, ready to paste into Claude, Codex or any other agent connected to the studio. Also when a key fails.'), w('לצד הסרטון: לבקש מה-AI, ואז "להעתיק ל-Claude או לסוכן אחר"', 'Beside the video: Ask the AI, then "Copy for Claude or another agent"'), { open: 'tool:agent' }),
      f('send', '0.11.0', 'limited', w('שליחה לסוכן אחר', 'Send to another agent'), w('שולח את הסרטון הפתוח ל-Codex, Claude, Copilot, Grok או Muse, והם עורכים ומחזירים.', 'Sends the open video to Codex, Claude, Copilot, Grok or Muse; they edit and send it back.'), w('לצד הסרטון: לבקש מה-AI, ואז "לפתוח ישר בסוכן שבמחשב"', 'Beside the video: Ask the AI, then "Open it in an agent on this computer"'), { open: 'tool:agent', needs: w('נבדק מקצה לקצה רק עם Codex', 'Tested from end to end with Codex only') }),
      f('mcp', '0.1.0', 'ready', w('חיבור לסוכני AI', 'Connect AI agents'), w('כל פעולה בסטודיו זמינה לסוכנים מבחוץ (MCP), כולל לראות את הסרטון.', 'Every action in the studio is open to outside agents (MCP), including seeing the video.'), w('תפריט הצד: מתקדם, ואז "חיבור לסוכני AI"', 'Side menu: Advanced, then Connect AI agents'), { open: 'connect' }),
    ],
  },
  {
    id: 'out',
    name: w('שומרים, מפרסמים ומודדים', 'Save, publish and measure'),
    items: [
      f('export', '0.1.0', 'ready', w('שמירה ושיתוף', 'Save and share'), w('קובץ מוכן לרילס, טיקטוק, יוטיוב ועוד, גם כמה יחד. עוצמת הקול מותאמת לרשתות לבד.', 'A file ready for Reels, TikTok, YouTube and more, several at once. The loudness is set for the networks by itself.'), w('למעלה: שמירה ושיתוף', 'Top bar: Save & share'), { open: 'export' }),
      f('publish', '0.8.0', 'setup', w('פרסום ברשתות', 'Post to networks'), w('פרסום ותזמון לאינסטגרם, יוטיוב ו-X. שום דבר לא עולה בלי אישור שלך.', 'Publish and schedule to Instagram, YouTube and X. Nothing goes up without your approval.'), w('תפריט הצד: פרסום ברשתות', 'Side menu: Post to networks'), { open: 'publish', needs: w('חיבור של כל חשבון', 'Connecting each account') }),
      f('telegram', '0.8.0', 'setup', w('בוט טלגרם', 'Telegram bot'), w('שולחים סרטון בטלגרם ומקבלים קליפים לאישור.', 'Send a video in Telegram and get clips to approve.'), w('פרסום ברשתות, ואז "הבוט בטלגרם"', 'Post to networks, then the Telegram bot'), { open: 'publish', needs: w('בוט משלך', 'A bot of your own') }),
      f('next', '0.22.0', 'setup', w('מה להעלות עכשיו', 'What to post next'), w('רעיונות לסרטונים הבאים לפי הנושאים שהצליחו אצלך יותר מהרגיל, עם הסרטונים שלך שמאחורי כל רעיון.', 'Ideas for the next videos from the subjects that did better than your usual, with the videos of yours behind each idea.'), w('תפריט הצד: תוצאות', 'Side menu: Results'), { open: 'results', needs: w('חשבון אינסטגרם או יוטיוב מחובר, 20 סרטונים שפורסמו, ו-AI מחובר', 'A connected Instagram or YouTube account, 20 posted videos, and a connected AI') }),
      f('inspire', '0.26.0', 'setup', w('ערוצי השראה', 'Inspiration channels'), w('מוסיפים ערוצי יוטיוב שאוהבים. הסטודיו מראה איזה סרטון מתפוצץ שם עכשיו, שואל אם להכין גרסה משלך, וכותב תסריט מקורי. הסרטון של הערוץ לא מועתק.', "Add YouTube channels you love. The studio shows which video is taking off there now, asks whether to make your own version, and writes an original script. The channel's video is not copied."), w('תפריט הצד: תוצאות, ואז "השראה"', 'Side menu: Results, then Inspiration'), { open: 'results', needs: w('כדי לכתוב גרסה: AI מחובר', 'To write a version: a connected AI') }),
      f('results', '0.11.0', 'setup', w('תוצאות', 'Results'), w('מה קרה לכל סרטון שפורסם: צפיות, שמירות, מתי הפסיקו לצפות, ומה עבד אצלך.', 'What happened to every published video: views, saves, when people left, and what worked for you.'), w('תפריט הצד: תוצאות', 'Side menu: Results'), { open: 'results', needs: w('חשבון אינסטגרם או יוטיוב מחובר', 'A connected Instagram or YouTube account') }),
      f('costs', '0.8.0', 'ready', w('עלויות ושימוש', 'Costs and usage'), w('כמה עלה כל פרויקט וכל הרצת AI, ואיפה אנשים לוחצים בסטודיו.', 'What each project and AI run cost, and where people press in the studio.'), w('תפריט הצד: עלויות ושימוש', 'Side menu: Costs and usage'), { open: 'costs' }),
    ],
  },
  {
    id: 'people',
    name: w('לקוחות והסטודיו עצמו', 'Customers and the studio itself'),
    items: [
      f('clients', '0.10.0', 'ready', w('לקוחות', 'Customers'), w('לכל לקוח לוגו, צבעים, כתוביות ושקף סיום, וגם כניסה פרטית שמראה רק את הסרטונים שלו.', 'Each customer has a logo, colours, captions and an end slide, and a private entrance that shows only their videos.'), w('תפריט הצד: לקוחות', 'Side menu: Customers'), { open: 'clients', needs: w('כניסה מבחוץ צריכה כתובת אינטרנט לסטודיו', 'Entering from outside needs an internet address for the studio') }),
      f('projects', '0.9.0', 'ready', w('כל הפרויקטים', 'All projects'), w('כל סרטון הוא כרטיס אחד, וכל הגרסאות שנעשו ממנו בתוכו. מסננים לפי לקוח ותאריך, מאחדים, מפרידים, משנים שם ומסתירים.', 'Each video is one card, with every version made from it inside. Filter by customer and date, join, take apart, rename and hide.'), w('תפריט הצד: כל הפרויקטים', 'Side menu: All projects'), { open: 'home' }),
      f('library', '0.17.0', 'ready', w('ספריית המדיה', 'Media library'), w('כל קובץ שהעליתם נשמר כאן, גם אחרי שמוחקים פרויקט. בוחרים אותו לסרטון חדש או מוסיפים לפרויקט, בלי להעלות שוב.', 'Every file you uploaded stays here, also after a project is deleted. Pick it for a new video or add it to a project, with no second upload.'), w('תפריט הצד ומסך הבית: ספריית המדיה', 'Side menu and home screen: Media library'), { open: 'home' }),
      f('phone', '0.5.0', 'ready', w('בטלפון', 'On the phone'), w('מעלים סרטון או בוחרים מהספרייה, בוחרים כתוביות או עריכה מתקדמת, ושומרים.', 'Upload a video or pick one from the library, choose captions or an advanced edit, and save.'), w('פותחים את כתובת הסטודיו בטלפון', "Open the studio's address on a phone"), { needs: w('המחשב של הסטודיו צריך להיות דלוק', "The studio's computer has to be on") }),
      f('look', '0.11.0', 'ready', w('התאמה אישית ונגישות', 'Personalise and accessibility'), w('צבעים, גודל טקסט, גופן, שפה, ניגודיות ופחות תנועה.', 'Colours, text size, font, language, contrast and less motion.'), w('תפריט הצד: התאמה אישית', 'Side menu: Personalise')),
      f('update', '0.20.0', 'ready', w('עדכון וגיבוי', 'Update and backup'), w('מה חדש בגרסה הבאה, התקנה בלחיצה, ונקודות שמירה שאפשר לחזור אליהן. אפשר גם אוטומטי.', 'What is new in the next version, one click to install it, and save points to go back to. It can also be automatic.'), w('תפריט הצד: עדכון וגיבוי', 'Side menu: Update and backup'), { open: 'update' }),
      f('guide', '0.11.0', 'ready', w('מדריך ומה חדש', "Guide and what's new"), w('המסך הזה: כל מה שיש, איפה זה, ומה השתנה בכל גרסה.', 'This screen: everything there is, where it is, and what changed in each version.'), w('תפריט הצד: מדריך ומה חדש', "Side menu: Guide and what's new")),
    ],
  },
  {
    id: 'planned',
    name: w('עוד לא קיים', 'Not built yet'),
    items: [
      f('networks', '', 'planned', w('פרסום לפייסבוק, טיקטוק ולינקדאין', 'Publishing to Facebook, TikTok and LinkedIn'), w('בינתיים שומרים את הסרטון ומעלים ידנית.', 'For now, save the video and upload it yourself.'), w('מסומן "בקרוב" במסך הפרסום', 'Marked "Coming" in the publishing screen')),
      f('dm', '', 'planned', w('הודעה אוטומטית למי שמגיב', 'An automatic message to whoever comments'), w('מישהו כותב מילה בתגובה ומקבל הודעה פרטית.', 'Someone comments a word and gets a private message.'), w('אין עדיין מסך', 'No screen yet')),
      f('growth', '', 'planned', w('תוכנית צמיחה שבועית', 'A weekly growth plan'), w('לוח שבועי מוכן: הרעיונות, העריכה ומועדי הפרסום יחד. הרעיונות עצמם כבר קיימים בתוצאות.', 'A ready weekly calendar: the ideas, the edit and the posting times together. The ideas themselves are already in Results.'), w('אין עדיין מסך', 'No screen yet')),
      f('cloud', '', 'planned', w('הסטודיו בענן, בתשלום', 'The studio in the cloud, paid'), w('להשתמש בלי להתקין. היום הסטודיו רץ על המחשב שלך, בחינם.', 'Use it with nothing installed. Today the studio runs on your computer, for free.'), w('אין עדיין הרשמה או תשלום בסטודיו', 'No sign-up or payment in the studio yet')),
    ],
  },
];

/** Newest first. The first one is the version that runs. */
export const RELEASES: Release[] = [
  {
    version: '0.28.0',
    date: '2027-01-01',
    title: w('אנימציות עם אופי', 'Animations with character'),
    added: [
      w('חמישה סגנונות חדשים במקום העיצוב הקודם: ענק, נייר גזור, קוביות בתלת־ממד, ספורט וציור ביד. לכל סגנון חומר, אותיות ותנועה משלו.', 'Five new looks in place of the old design: giant, cut paper, 3D blocks, sport and by hand. Each has its own material, type and way of moving.'),
      w('שתי אנימציות נוספו: כותרת, וכמה מתוך כמה. עכשיו יש שמונה, וכל אחת עובדת בכל סגנון.', 'Two more animations: a title, and so many out of so many. There are eight now, and each works in every look.'),
      w('מאחורי הדובר: המילים עומדות מאחוריכם בתוך הצילום. הפעם הראשונה בסרטון לוקחת כמה דקות.', 'Behind the speaker: the words stand behind you, inside the shot. The first time in a video takes a few minutes.'),
      w('בוחרים איזו מילה בולטת, ורואים את האנימציה זזה על תמונה מהסרטון שלכם.', 'Choose which word stands out, and see the animation move over a picture from your own video.'),
      w('האנימציה לא מסתירה כיתוב שכבר נמצא בצילום, כמו כתוביות צרובות או פס של חדשות.', 'The animation does not cover writing that is already in the footage, like burned-in captions or a news strap.'),
      w('אנימציה נוצרת מהר יותר, ובסרטון של 60 פריימים היא נעה ב־60.', 'An animation is made faster, and in a 60 frames a second video it moves at 60.'),
    ],
  },
  {
    version: '0.27.0',
    date: '2027-01-01',
    title: w('אנימציות מוכנות', 'Ready animations'),
    added: [
      w('שש אנימציות לצד הסרטון: מספר שרץ, גרף שגדל, השוואה בין שניים, רשימה עם ✓, שם ותפקיד, וציטוט שנכתב מילה אחרי מילה.', 'Six animations beside the video: a number that counts, a growing chart, two things side by side, a ticked list, name and role, and a quote written word by word.'),
      w('כותבים את המילים ורואים את האנימציה זזה לפני שמוסיפים. אפשר לשנות את המילים, הצבע והזמן גם אחר כך.', 'Write the words and see the animation move before adding it. The words, the colour and the time can be changed later.'),
      w('האנימציה מחפשת בעצמה מקום שלא מסתיר פנים, כתוביות או לוגו.', 'The animation finds a place by itself that covers no face, captions or logo.'),
      w('העריכה האוטומטית מוסיפה אנימציה כשנאמרים מספר, רשימה או השוואה. רק מה שבאמת נאמר מופיע על המסך, ואפשר לכבות את זה בהעדפות.', 'The automatic edit adds an animation when a number, a list or a comparison is said. Only what was really said is shown, and it can be turned off in the preferences.'),
      w('בטלפון: שלוש הנקודות מעל הסרטון, ואז אנימציות.', 'On the phone: the three dots above the video, then Animations.'),
    ],
  },
  {
    version: '0.26.1',
    date: '2026-12-31',
    title: w('כתוביות מיוטיוב', 'Captions from YouTube'),
    added: [w('קובץ כתוביות SBV, כמו שמורידים מיוטיוב, עולה לסרטון בזמנים שבקובץ. בכפתור, בגרירה לחלון, או דרך סוכן.', 'An SBV subtitle file, as downloaded from YouTube, goes on the video at the times in the file: with the button, by dropping it on the window, or through an agent.')],
  },
  {
    version: '0.26.0',
    date: '2026-12-31',
    title: w('צילומים אמיתיים לסרטון מוכן, וערוצים שנותנים השראה', 'Real footage for a finished video, and channels that inspire'),
    added: [
      w('שדרוג בצילומים: הסטודיו מבין את הסרטון המוכן, מוצא צילומים אמיתיים, ומניח אותם מעל המשפט המתאים. הקול והאורך לא משתנים.', 'Upgrade with real footage: the studio understands a finished video, finds real footage, and puts it over the right line. The sound and the length stay.'),
      w('כתוביות שצרובות בסרטון חוזרות מעל הצילום החדש, כדי שלא ייעלמו.', 'Subtitles burned into the video come back over the new footage, so they are not lost.'),
      w('ערוצי השראה: מוסיפים ערוץ יוטיוב, ורואים מה מתפוצץ שם ביחס לרגיל שלו. במסך הבית מופיע דגל עם שאלה אחת: להכין גרסה משלנו?', 'Inspiration channels: add a YouTube channel and see what is taking off there against its own usual. The home screen raises a flag with one question: make our own?'),
      w('גרסה משלך היא תסריט מקורי, עם רשימה של מה לבדוק לפני שאומרים. לחיצה אחת הופכת אותו לסרטון.', 'Your version is an original script, with a list of what to check before saying it. One press turns it into a video.'),
      w('חיפוש צילומים אמיתיים בחינם ובלי מפתח, מוויקימדיה ומנאס"א, עם שורת קרדיט.', 'Search real footage for free and with no key, from Wikimedia and NASA, with a credit line.'),
    ],
    better: [
      w('סרטון מרעיון יודע עכשיו להסביר: שואלים "איך זה עובד", והסטודיו קורא על הנושא ונותן לכל משפט צילום אמיתי, או אנימציה למה שאי אפשר לצלם.', 'A video from an idea can now explain: ask "how does it work", and the studio reads about the subject and gives every sentence real footage, or an animation of what cannot be filmed.'),
    ],
    fixed: [],
  },
  {
    version: '0.25.0',
    date: '2026-12-30',
    title: w('סרטון אחד לכל היעדים, תאורה ובגדים, ותפריט בטלפון', 'One video for every place, light and clothes, and a menu on the phone'),
    added: [
      w('כמה יעדים יחד: ריל וגם יוטיוב, או כל שילוב אחר. אפשר לבחור לפני העריכה, וגם אחרי שהסרטון מוכן.', 'Several places at once: a Reel and YouTube, or any mix. Choose before the edit, or once the video is ready.'),
      w('יעד בצורה אחרת מקבל גרסה משלו עם אותה עריכה. שינית משהו? כפתור אחד מעדכן גם את הגרסה השנייה.', 'A place of another shape gets a version of its own with the same edit. Changed something? One button updates the other version too.'),
      w('תאורה, בגדים ורקע: בינה מלאכותית משנה את הצילום עצמו, דרך חשבון Higgsfield שלך. המקור חוזר בלחיצה.', 'Light, clothes and background: AI changes the footage itself, through your own Higgsfield account. The original comes back in one press.'),
      w('בטלפון: כפתור תפריט בכל מסך, לדף הבית, למדריך, למה חדש, לספרייה, לעדכון ולאתר YUV.AI.', "On the phone: a menu button on every screen, to home, the guide, what's new, the library, updates and the YUV.AI site."),
    ],
    better: [
      w('בגרסה לרוחב, צילום לאורך שיש בו פנים נשאר שלם במקום להיחתך.', 'In a wide version, a tall shot with a face in it stays whole instead of being cropped.'),
      w('בטלפון: בחירת יעד בצורה אחרת לא משנה יותר את הסרטון שפתוח.', 'On the phone: choosing a place of another shape no longer changes the video that is open.'),
    ],
    fixed: [w('בגרסה לרוחב, השם והכפתור שבסוף הסרטון לא עולים יותר זה על זה.', 'In a wide version, the name and the button at the end no longer land on each other.')],
  },
  {
    version: '0.24.0',
    date: '2026-12-30',
    title: w('בלי חזרות ובלי הבזקים, לאן שצריך, ועם קאבר', 'No repeats, no flashes, made for where it goes, with a cover'),
    added: [
      w('לפני העריכה בוחרים לאן הסרטון: ריל, סטורי, טיקטוק, שורטס, יוטיוב, לינקדאין או X. האורך והצורה מוצעים לבד.', 'Before the edit you choose where the video goes: Reel, Story, TikTok, Shorts, YouTube, LinkedIn or X. The length and shape are suggested.'),
      w('"גם וגם": אותו סרטון לאורך (9:16) וגם לרוחב (16:9), וכל אחד ממוסגר מחדש.', '"Both": the same video tall (9:16) and wide (16:9), each framed anew.'),
      w('קאבר לסרטון: תמונה מהצילומים עם כותרת, בארבעה עיצובים, או בקשה מוכנה למודל תמונות משלך.', 'A cover for the video: a picture from the footage with a title, in four looks, or a ready request for an image model of your own.'),
      w('הקובץ נדחס לבד לגודל שהיעד מקבל, ויש הודעה כשהסרטון ארוך מדי בשבילו.', 'The file is compressed to the size the destination accepts, and you are told when the video is too long for it.'),
    ],
    better: [
      w('העריכה האוטומטית משתמשת בכל הקליפים שיש בהם רגע חד.', 'The automatic edit uses every clip that has a sharp moment in it.'),
      w('ביקשת 60 שניות? התוכנית מקוצרת לאורך הזה לפני שהסרטון נבנה.', 'Asked for 60 seconds? The plan is cut to that length before the video is built.'),
      w('בטלפון: שורת נגן אחת, ויותר מקום לכלים שמתחת לסרטון.', 'On the phone: one row of player controls, and more room for the tools under the video.'),
    ],
    fixed: [
      w('אותם קטעים כבר לא חוזרים שוב ושוב. כשאין חומר חדש, הסרטון יוצא קצר יותר והסטודיו אומר את זה.', 'The same shots no longer come back again and again. When there is nothing new left, the video is shorter and the studio says so.'),
      w('קטעים שחורים שנמצאים בתוך סרטונים רשמיים כבר לא נכנסים לעריכה.', 'Black parts inside official footage no longer get into the edit.'),
      w('הבזקים שחורים בין קטעים בנגן, והבזקים לבנים שהעריכה עצמה הוסיפה.', 'Black flashes between shots in the player, and white flashes that the edit itself added.'),
      w('בטלפון: הודעת שגיאה שנחתכה, כפתור ריק ליד תיבת הבקשה, וכפתור מסך מלא שלא עבד באייפון.', 'On the phone: an error message that was cut off, a blank button beside the request box, and a full screen button that did nothing on an iPhone.'),
    ],
  },
  {
    version: '0.23.0',
    date: '2026-12-30',
    title: w('הצורה שביקשת, והבקשה שלך עוברת לכל סוכן', 'The shape you asked for, and your request goes to any agent'),
    added: [
      w('בוחרים לאורך (9:16) או לרוחב (16:9) כבר בחלון של סרטון חדש, וגם ב"ערוך לי". הבחירה נזכרת לפעם הבאה.', 'Choose tall (9:16) or wide (16:9) right in the new video window, and in "Edit for me". The choice is remembered.'),
      w('כתבת "9:16" או "לרילס" בבקשה? הבחירה משתנה לבד. גם "לא 16:9" מובן.', 'Wrote "9:16" or "for Reels" in the request? The choice follows. "Not 16:9" is understood too.'),
      w('"להעתיק ל-Claude או לסוכן אחר": הבקשה שלך מוכנה להדבקה, עם פרטי הסרטון. בלי מפתח ובלי לכתוב שוב.', '"Copy for Claude or another agent": your request ready to paste, with the details of the video. No key, and nothing to type again.'),
    ],
    better: [
      w('כשאין AI מחובר, הכפתור הגדול מעתיק את הבקשה לסוכן שלך במקום להיכשל.', 'With no AI connected, the big button copies the request for your agent instead of failing.'),
      w('כשבקשה נכשלת, המילים חוזרות לתיבה.', 'When a request fails, the words go back in the box.'),
    ],
    fixed: [
      w('החלפת צורה ממלאת עכשיו את כל המסך. קודם סצנות עם תנועה נשארו פס באמצע או נחתכו יותר מדי.', 'Changing the shape now fills the whole frame. Before, shots with movement stayed a band in the middle or were cropped far too much.'),
      w('סרטון אחד לרוחב בין סרטונים לאורך כבר לא הופך את הכול ל-16:9.', 'One wide video among tall ones no longer makes everything 16:9.'),
      w('הלוח שליד הסרטון, הסצנות ושם הסרטון לא נחתכים במסך נמוך.', 'The panel beside the video, the scenes and the name of the video are not cut off on a low screen.'),
    ],
  },
  {
    version: '0.22.0',
    date: '2026-12-30',
    title: w('מה להעלות עכשיו, לפי מה שעבד אצלך', 'What to post next, from what worked for you'),
    added: [
      w('לשונית חדשה בתוצאות: "מה להעלות עכשיו". הסטודיו בודק על מה היה כל סרטון שפרסמת, משווה כל נושא לרגיל שלך, ומציע רעיונות: כותרת, משפט פתיחה, איך מצלמים, והסרטונים שלך שעליהם זה נשען.', 'A new tab in Results: "What to post next". The studio checks what each video you posted was about, compares every subject with your usual, and proposes ideas: a title, a first sentence, how to film it, and the videos of yours it is built on.'),
      w('"לשמור לצילום" שומר רעיון, וכשהוא מתפרסם מופיעה לידו התוצאה. "לא בשבילי" נזכר להבא.', '"Save to film" keeps an idea, and once it is posted its result appears beside it. "Not for me" is remembered.'),
    ],
    fixed: [w('ברשימת הפרויקטים: לקוח עם כניסה משלו לא רואה עלויות, וסרטונים של שני אנשים לא מתערבבים בכרטיס אחד.', 'In the project list: a customer with a login does not see costs, and videos of two people are not mixed in one card.')],
  },
  {
    version: '0.21.0',
    date: '2026-12-30',
    title: w('כל סרטון הוא כרטיס אחד', 'Each video is one card'),
    added: [
      w('כל מה שנעשה מאותו צילום נמצא בכרטיס אחד: המקור, העריכות והסרטונים הקצרים. גם העלאה חוזרת של אותו סרטון נכנסת אליו. זה חל גם על הפרויקטים הישנים.', 'All that was made from the same footage is in one card: the original, the edits and the short clips. Sending the same video up again goes into it too. Older projects are included.'),
      w('סינון לפי לקוח ולפי תאריך, ותגית לקוח על כל סרטון.', 'Filters by customer and by date, and a customer on each video.'),
      w('בתפריט של כל כרטיס: לאחד עם סרטון אחר, לשנות שם ולהסתיר. בתוך הכרטיס אפשר להוציא גרסה לכרטיס נפרד. שום פרויקט לא משתנה ולא נמחק.', 'In the menu of each card: join with another video, rename and hide. Inside it, a version can get its own card. No project is changed or deleted.'),
    ],
    better: [
      w('התמונה בכרטיס היא מהצילום עצמו, ולא סרטון רקע, לוגו או שקף סיום.', 'The picture on a card is from the footage itself, not a B-roll clip, a logo or an end slide.'),
      w('פרויקט ריק שנשאר מהעלאה שלא הושלמה לא מופיע ברשימה אחרי שעה.', 'An empty project left by an upload that did not finish leaves the list after an hour.'),
      w('התפריט ליד שם הפרויקט מראה את הגרסאות של הסרטון הפתוח, ואחריהן סרטונים אחרים.', 'The menu beside the project name shows the versions of the open video, then other videos.'),
    ],
  },
  {
    version: '0.20.1',
    date: '2026-12-30',
    title: w('לתחילת הסרטון ולסופו בלחיצה אחת', 'To the start or the end in one press'),
    added: [w('בטלפון: כפתורים לתחילת הסרטון ולסופו, משני צידי הפס.', 'On the phone: buttons to the start and the end of the video, on both sides of the bar.')],
    fixed: [w('הכפתורים לתחילת הסרטון ולסופו נעלמו ברוב גדלי החלון ובתצוגה הפשוטה. עכשיו הם תמיד ליד כפתור הניגון, וציר הזמן קופץ איתם. במקלדת: Home ו-End.', 'The buttons to the start and the end were hidden at most window sizes and in the simple view. They are now always beside play, and the timeline goes with them. On the keyboard: Home and End.'), w('חבילות חיצוניות שהתגלו בהן פרצות אבטחה עודכנו.', 'Outside packages with known security holes were updated.')],
  },
  {
    version: '0.20.0',
    date: '2026-12-30',
    title: w('הסטודיו מתעדכן בלחיצה, ואפשר לחזור אחורה', 'The studio updates in one click, and you can go back'),
    added: [
      w('כפתור עדכון: רואים מה השתנה בגרסה החדשה, ומתקינים בלחיצה אחת. הפרויקטים והסרטונים נשארים כמו שהם.', 'An update button: see what changed in the new version and install it in one click. Projects and videos stay as they are.'),
      w('נקודות שמירה, כמו במשחק: שומרים את המצב מתי שרוצים וחוזרים אליו.', 'Save points, like in a game: save where you are whenever you want, and go back to it.'),
      w('גיבוי אוטומטי פעם ביום ולפני כל עדכון. מי שרוצה מפעיל גם עדכון אוטומטי, שרץ רק כשלא עובדים.', 'An automatic save once a day and before every update. Updates can be automatic too, if you turn it on, and only run while nobody is working.'),
    ],
    better: [w('גרסה חדשה שלא עולה מוחזרת לבד לגרסה הקודמת.', 'A new version that does not start is taken back to the one before by itself.')],
  },
  {
    version: '0.19.0',
    date: '2026-12-30',
    title: w('מושכים קצה, והשניות שנחתכו חוזרות', 'Pull an edge and the cut seconds are back'),
    added: [
      w('מושכים קצה של קטע ימינה או שמאלה, והחלק שנחתך חוזר מהקובץ המקורי. כל השאר נדחף באותה שורה, עם הכתוביות והאפקטים. עובד גם בתחילת הקטע הראשון.', 'Pull either edge of a clip and what was cut comes back from the original file. Everything else is pushed on the same layer, with captions and effects. It works at the start of the first clip too.'),
      w('אחרי הסרת שתיקות, הקצה נתפס בדיוק בנקודה שבה כל מה שהוסר חזר.', 'After removing silences the edge catches exactly where all that was removed is back.'),
      w('Shift ולחיצה בוחרים ברצף, Ctrl ולחיצה מוסיפים או מורידים אחד.', 'Shift and a click pick a whole run; Ctrl and a click add or take out one.'),
      w('מסגרת בחירה בעכבר: גוררים ממקום ריק, או עם Shift מכל מקום, גם מעל קטע. ברשימת הכתוביות גוררים לאורך השעות.', 'A selection box with the mouse: drag from an empty place, or with Shift from anywhere, also over a clip. In the captions list, drag along the times.'),
    ],
    better: [
      w('בזמן המשיכה רואים את התמונה שבקצה וכמה שניות נוספו או ירדו.', 'While you pull you see the picture at the edge and how many seconds were added or taken off.'),
      w('גם לקטע קצר מאוד יש ידיות אחרי שלוחצים עליו.', 'A very short clip has handles too, once you click it.'),
      w('קיצור של קטע סוגר את הרווח כש"סגירת רווחים" פעיל.', 'Shortening a clip closes the gap when Close gaps is on.'),
    ],
    fixed: [
      w('קטע שהונח על שכבה נוספת גרם לכתוביות לא לזוז עם הסרטון.', 'A clip put on another layer kept the captions from moving with the video.'),
      w('גרירה ימינה ליד הקצה השמאלי גללה את ציר הזמן שמאלה.', 'Dragging right near the left edge rolled the timeline left.'),
    ],
  },
  {
    version: '0.18.0',
    date: '2026-12-30',
    title: w('ציר זמן שעובד כמו שמצפים', 'A timeline that works the way you expect'),
    added: [
      w('Ctrl+C, Ctrl+X ו-Ctrl+V: מעתיקים או גוזרים קטע, הולכים לכל מקום ומדביקים. הכתוביות, הצלילים והכותרות שעליו עוברים איתו.', 'Ctrl+C, Ctrl+X and Ctrl+V: copy or cut a clip, go anywhere and paste. The captions, sounds and titles on it come along.'),
      w('בוחרים כמה קטעים או כתוביות עם Ctrl או Shift ולחיצה, או בציור מסגרת על מקום ריק.', 'Pick several clips or captions with Ctrl or Shift and a click, or by drawing a box on an empty place.'),
      w('בקליק ימני: להעתיק, לגזור, להדביק ולמחוק.', 'Right click: copy, cut, paste and delete.'),
      w('בהקלטת קריינות המילים מתקדמות עם הקול שלך ומחכות כשאתה שותק. אפשר להאיץ, להאט ולעבור שורה.', 'When you record a narration the words move with your voice and wait when you are silent. You can speed up, slow down and skip a line.'),
      w('מפתח מתוך כספת Infisical: הסטודיו מוצא, בודק שהוא עובד, ומחבר רק אחרי אישור.', 'A key from an Infisical vault: the studio finds it, checks that it works, and connects it only after you approve.'),
    ],
    better: [
      w('ציר הזמן נגלל לבד כשגוררים לקצה, והקטעים האחרים זזים הצידה כבר בזמן הגרירה.', 'The timeline scrolls by itself when you drag to its edge, and the other clips move aside while you drag.'),
      w('כפתור המיקרופון והכפתור שמתחיל הקלטה גדולים יותר, עם הסבר לפני הפעם הראשונה.', 'The microphone and the button that starts recording are bigger, with an explanation before the first time.'),
      w('כשמפתח לא עובד כתוב של איזה שירות הוא, עם כפתור לדף שבו יוצרים חדש.', 'When a key does not work you are told whose it is, with a button to the page where a new one is made.'),
    ],
    fixed: [
      w('הודעה קצרה למטה חסמה לחיצות על ציר הזמן.', 'A short message at the bottom blocked clicks on the timeline.'),
      w('הקלטה ארוכה מהסרטון נקטעה.', 'A recording longer than the video was cut off.'),
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-30',
    title: w('מעלים, בוחרים, מקבלים סרטון', 'Upload, choose, get the video'),
    added: [
      w('מסך אחד לסרטון חדש: מעלים, בוחרים "תמלול וכתוביות" או "עריכה מתקדמת", ומקבלים סרטון מוכן. אותו מסך בטלפון ובמחשב, בלי הסטודיו ברקע.', 'One screen for a new video: upload, choose "Captions" or "Advanced edit", and get the finished video. The same on a phone and a computer, with no studio behind it.'),
      w('בעריכה מתקדמת יש מתג לכל דבר: הסרת שתיקות, קיצור לעיקר, סרטוני רקע, מוזיקה, אפקטים, קריינות וכמה סרטונים קצרים.', 'The advanced edit has a switch for each thing: silences, cutting to the essence, B-roll, music, effects, narration and several short videos.'),
      w('ספריית מדיה: כל קובץ שהעליתם נשמר ואפשר להשתמש בו שוב, גם אחרי שהפרויקט נמחק.', 'A media library: every file you uploaded stays and can be used again, also after its project is deleted.'),
      w('מי שהגדיר מותג רואה אותו מסומן ויכול להוריד. מי שמנהל כמה מותגים בוחר של מי הסרטון. בלי מותג השאלה לא מופיעה.', 'Whoever set up a brand sees it ticked and can take it off. Whoever runs several chooses whose video it is. With no brand the question does not appear.'),
      w('אפשר לבחור מה לעשות כבר בזמן ההעלאה. העבודה מתחילה לבד כשהיא מסתיימת.', 'You can choose while the video uploads. The work starts by itself when it ends.'),
    ],
    better: [
      w('בכתוביות, מילים שנשמעו לא נכון מתוקנות לפי ההקשר, כשמחובר AI.', 'In captions, misheard words are put right from the context when an AI is connected.'),
      w('מסך הבית במחשב: להעלות סרטון או לבחור מהספרייה. סרטון מרעיון ופרויקט ריק נמצאים מתחת.', 'The home screen on a computer: upload a video or pick from the library. A video from an idea and an empty project are below.'),
      w('בטלפון הכפתורים ומה שכתוב בהם באמצע, הנגן באותו גובה בכל מסך, והכפתור הראשי נשאר במקום.', 'On a phone the buttons and their labels are centred, the player keeps one height on every screen, and the main button stays in place.'),
      w('טלפון מתקפל שפתוח מקבל גם הוא את המסך הפשוט.', 'A folding phone that is open gets the simple screen too.'),
    ],
    fixed: [
      w('עריכה נוספת של סרטון שכבר נערך נשמרת לידו ולא במקומו.', 'Another edit of a video that was already edited is kept beside it and not in its place.'),
      w('מחיקת פרויקט מחקה לפעמים את הדרך היחידה להשתמש שוב בקובץ שלו.', 'Deleting a project sometimes removed the only way to use its file again.'),
    ],
  },
  {
    version: '0.16.0',
    date: '2026-12-29',
    title: w('רק כתוביות, ובלי להעלות שוב', 'Only captions, and no second upload'),
    added: [
      w('"רק להוסיף כתוביות" היא הבחירה הראשונה אחרי העלאה, בטלפון ובמחשב.', '"Only add captions" is the first choice after an upload, on the phone and on the computer.'),
      w('סרטון שכבר עלה נבחר מרשימה ונערך שוב, בלי להעלות אותו שוב.', 'A video that already came up is picked from a list and edited again, with no second upload.'),
      w('העלאה שנקטעה ממשיכה מאותו מקום כשבוחרים את הסרטון שוב.', 'An upload that was cut off carries on from the same place when the video is picked again.'),
      w('בעריכה של סרטון שמדברים בו בוחרים אם להציג תמונות בזמן הדיבור: בלי, שהסטודיו ימצא, או תמונות וסרטונים משלך.', 'When a talk is edited you choose whether pictures show while you talk: none, ones the studio finds, or your own.'),
      w('בסרטון מהרבה צילומים בוחרים אם להוסיף קריינות.', 'For a video made from many clips you choose whether it gets a narration.'),
      w('כשהסרטון מוכן כתוב מה אפשר לתקן: מילה, מראה הכתוביות, בקשה במילים שלך, או עריכה מההתחלה.', 'When the video is ready it says what can be fixed: a word, the look of the captions, a request in your words, or another edit from the start.'),
    ],
    better: [
      w('סרטון של שלוש דקות יכול להפוך לסרטון ערוך אחד, ולא רק לכמה קצרים.', 'A three-minute video can become one edited video, and not only several short ones.'),
      w('בכתוביות, מילים כמו צ׳יטה ומספרים כמו 1.75 לא נחתכים לשניים.', 'In captions, words such as "it\'s" and numbers such as 1.75 are no longer split in two.'),
      w('אם לא נמצאו תמונות מתאימות, זה כתוב.', 'When no fitting pictures were found, it says so.'),
    ],
    fixed: [
      w('עריכה של סרטון אחד שמדברים בו לא מחליפה יותר את הקול שלך בטקסט.', 'Editing one video in which you talk no longer replaces your voice with text.'),
      w('טלפון שנפתח פעם אחת בעורך המלא נשאר בו. עכשיו הוא תמיד חוזר למסך הפשוט.', 'A phone that once opened the full editor stayed in it. Now it always comes back to the simple screen.'),
      w('בסרטון מהרבה צילומים, תמונות מסוג JPG לא נראו לעריכה האוטומטית. עכשיו היא רואה אותן.', 'In a video made from many clips, JPG photos went unseen by the automatic edit. Now it sees them.'),
      w('עריכה שהסתיימה כשהטלפון היה כבוי הוצגה לפעמים ככישלון.', 'An edit that finished while the phone was asleep was sometimes shown as failed.'),
    ],
  },
  {
    version: '0.15.0',
    date: '2026-12-29',
    title: w('ציר הזמן: מזיזים כמה דברים יחד', 'The timeline: move several things together'),
    added: [
      w('כמה קליפים זזים יחד, גם משכבות שונות, והמרחקים ביניהם נשמרים. Shift ולחיצה מוסיפים לבחירה או מורידים ממנה.', 'Several clips move together, on any layers, and keep the distances between them. Shift+click adds to the selection or takes away.'),
      w('כמה נקודות תנועה זזות או נמחקות יחד, באותו קליפ או בכמה קליפים.', 'Several keyframes move or are deleted together, on one clip or many.'),
      w('רווח שריק בכל השכבות מסומן, וכפתור מעליו סוגר אותו בכל השכבות יחד.', 'A gap that is empty on every layer is marked, and a button above it closes it on all of them.'),
      w('שלושה כלים חדשים לסוכני AI, לאותן פעולות.', 'Three new tools for AI agents, for the same actions.'),
    ],
    better: [w('אפשר למשוך את ציר הזמן כמעט עד הסרגל העליון. הסרטון קטן בהתאם.', 'The timeline can be pulled up almost to the top bar. The video gets smaller to make room.')],
  },
  {
    version: '0.14.0',
    date: '2026-12-28',
    title: w('בטלפון: מעלים, בוחרים, מקבלים', 'On the phone: upload, choose, done'),
    added: [
      w('אחרי ההעלאה יש שאלה אחת: לערוך לי את הסרטון, או רק להוסיף כתוביות.', 'After an upload there is one question: edit it for me, or only add captions.'),
      w('מסך "הסרטון מוכן", עם כפתור שמירה אחד.', 'A "your video is ready" screen, with one save button.'),
      w('אפשר לצאת באמצע עריכה ולחזור: הסרטון מסומן "בעריכה" ברשימה.', 'You can leave during an edit and come back: the list marks the video as being edited.'),
    ],
    better: [
      w('המילים בטלפון ובחלון "ערוך לי" נכתבו מחדש בעברית פשוטה.', 'The words on the phone and in "Edit for me" were rewritten in plain language.'),
      w('"ערוך לי" אומר מה יקרה ומתחיל בלחיצה. כל השאר מחכה תחת "לשנות משהו לפני שמתחילים".', '"Edit for me" says what will happen and starts with one press. The rest waits under "Change something before starting".'),
      w('סרטון עם שם של מצלמה מוצג לפי היום והשעה.', 'A video with a camera-made name is shown by its day and hour.'),
      w('שלוש צורות שמירה ברורות: לאורך, לרוחב, ריבוע.', 'Three clear shapes to save in: tall, wide, square.'),
    ],
    fixed: [
      w('סרטון קצר יכול היה להיכשל כשהדיבור נקטע באמצע. עכשיו הוא תמיד נערך.', 'A short video could fail when the speech stopped in the middle. Now it is always edited.'),
      w('לקוח שנבחר ב"ערוך לי" הוצג בלבן על לבן.', 'The chosen customer in "Edit for me" was white on white.'),
      w('סרטון שצולם לרוחב נערך לאורך בלי לשאול.', 'A video filmed sideways was edited tall without asking.'),
    ],
  },
  {
    version: '0.13.1',
    date: '2026-12-28',
    title: w('עוצמת קול נכונה בכל שמירה', 'The right loudness in every export'),
    added: [],
    better: [
      w('כל סרטון נשמר בעוצמת הקול המקובלת ברשתות. סרטון שקט מתחזק, סרטון חזק מדי נחלש.', 'Every video is saved at the loudness the networks play at. A quiet one goes up, one that is too loud goes down.'),
      w('היחס בין הדיבור, המוזיקה והאפקטים נשאר בדיוק כמו שקבעתם.', 'The balance between speech, music and effects stays exactly as you set it.'),
    ],
  },
  {
    version: '0.13.0',
    date: '2026-12-28',
    title: w('סרטון סקירה אמיתי, מרעיון אחד', 'A real review video, from one idea'),
    added: [
      w('כותבים רעיון, והסטודיו קורא את האתרים הרשמיים וביקורות, ובונה סקירה מלאה עם קריינות.', 'Write an idea: the studio reads the official sites and reviews, and builds a full review with narration.'),
      w('כרטיסי השוואה על המסך: מחיר, משקל, מי מנצח. כל מספר נלקח מהמקור שלו.', 'Comparison cards on screen: price, weight, who wins. Every number is taken from its source.'),
      w('קריין מוכן נכנס לבד כשהקול שלך לא זמין.', 'A stock narrator steps in when your own voice is not available.'),
    ],
    better: [
      w('כשאין מספיק חומר, הסטודיו עוצר ומסביר במקום להוציא סרטון קצר וריק.', 'With too little material, the studio stops and explains instead of making a short, empty video.'),
      w('מסך כהה ותפריט רחב הם ברירת המחדל.', 'A dark screen and a wide menu are the default.'),
      w('"מתקדם" נפתח ליד התפריט ולא מזיז אותו, וכפתורים לא נעלמים כשמרחפים עליהם.', '"Advanced" opens beside the menu without moving it, and buttons no longer vanish under the pointer.'),
    ],
  },
  {
    version: '0.12.1',
    date: '2026-12-28',
    title: w('בעלות ורישיונות, מסודר ובדוק', 'Ownership and licenses, in order and checked'),
    added: [
      w('מסמך שמסביר מי הבעלים של הקוד ומה מותר למכור.', 'A document that says who owns the code and what may be sold.'),
      w('אפשר לכבות את הסרת הרקע במוצר סגור, כי המודל שלה לא מתאים לו.', 'Background removal can be turned off for a closed product, which its model does not allow.'),
    ],
    better: [
      w('קול באיכות מלאה בשמירה הוא עכשיו תיבת סימון פשוטה.', 'Full-quality sound when saving is now a simple checkbox.'),
    ],
  },
  {
    version: '0.12.0',
    date: '2026-12-28',
    title: w('שליטה עדינה יותר, מרעיונות של הקהילה', 'Finer control, from ideas of the community'),
    added: [
      w('מהירות מדויקת: כותבים כל אחוז מ-10 עד 800, ליד כפתורי המהירות.', 'Exact speed: type any percentage from 10 to 800, next to the speed buttons.'),
      w('הארכת קליפ בציר הזמן עם Shift: הקליפים שאחריו זזים איתו במקום לחסום.', "Hold Shift while making a clip longer in the timeline: the clips after it move along instead of blocking it."),
      w('אורך נפרד לאנימציית הכניסה ולאנימציית היציאה של כותרות וכתוביות.', 'Separate lengths for the entrance and the exit animation of titles and captions.'),
      w('שמירה עם קול באיכות מלאה, לארכיון או להמשך עריכה.', 'Save with full-quality sound, for an archive or further editing.'),
    ],
    better: [
      w('הקול בקובץ השמור עשיר יותר באיכות הגבוהה.', 'Richer sound in the saved file at high quality.'),
      w('עמעום הקול והמעבר של הקליפ נשארים באותו אורך. לחיצה כפולה על הידית מחברת אותם מחדש.', "A clip's sound fade and its transition stay the same length. Double-click the handle to link them again."),
    ],
  },
  {
    version: '0.11.0',
    date: '2026-12-28',
    title: w('תוצאות, מילים נוחתות, ועורך שמוצאים בו הכול', 'Results, words that land, and an editor you can find your way in'),
    added: [
      w('מסך תוצאות: מה קרה לכל סרטון אחרי שפורסם, ומה עבד אצלך.', 'Results: what happened to every video after it was published, and what worked for you.'),
      w('מילים נוחתות: בכפתור, וגם לבד בעריכה האוטומטית.', 'Words that land: with a button, and by itself in the automatic edit.'),
      w('עריכה אוטומטית דרך GitHub Copilot או Codex, בלי מפתח API.', 'Automatic edits through GitHub Copilot or Codex, with no API key.'),
      w('שליחת סרטון לסוכן אחר וחזרה, וסוכנים שרואים את התמונה.', 'Sending a video to another agent and back, and agents that see the picture.'),
      w('כניסה פרטית לכל לקוח, שמראה רק את הסרטונים שלו.', 'A private entrance for each customer, showing only their videos.'),
      w('התאמה אישית: צבעים, גודל טקסט, גופן ושפה.', 'Personalise: colours, text size, font and language.'),
      w('מדריך ומה חדש: המסך הזה.', "Guide and what's new: this screen."),
    ],
    better: [
      w('כל הכלים היומיומיים לצד הסרטון, בשמות פשוטים: לחתוך, כתוביות, כותרת, מוזיקה.', 'Every everyday tool beside the video, by a plain name: cut, captions, title, music.'),
      w('סרטון גדול יותר, ואפשר לגרור כל חלק במסך לגודל שנוח.', 'A larger video, and every part of the screen can be pulled to size.'),
      w('שגיאות במילים פשוטות, עם כפתור שמתקן.', 'Errors in plain words, with a button that fixes them.'),
    ],
    fixed: [
      w('הבזקים שחורים בין חיתוכים.', 'Black flashes at cuts.'),
      w('שמירה שנתקעה באותו אחוז: מזוהה ומתחילה מחדש לבד.', 'An export stuck at the same percent: noticed and run again by itself.'),
      w('סרטון מהרבה קליפים לא מערבב יותר חומר שלא קשור לסיפור.', 'A story from many clips no longer mixes in footage that is not part of it.'),
      w('כותרות בלי סימני ניקוד.', 'Titles without vowel marks.'),
      w('הסטודיו חוזר לעבוד לבד אם נפל.', 'The studio starts again by itself if it goes down.'),
    ],
  },
  {
    version: '0.10.0',
    date: '2026-12-21',
    title: w('לקוחות, סיפור עם הוק, והכול חינם במחשב שלך', 'Customers, a story with a hook, and everything free on your computer'),
    added: [
      w('לקוחות: פעם אחת מגדירים לוגו, צבעים, כתוביות ושקף סיום, וכל סרטון יוצא כך.', 'Customers: set a logo, colours, captions and an end slide once, and every video comes out that way.'),
      w('איורים בתנועה שמראים את מה שנאמר.', 'Moving drawings that show what is said.'),
      w('פתיחה במשפט החזק ביותר, וכרטיס "תשובה לשאלה".', 'Opening on the strongest line, and a "reply to a question" card.'),
      w('הגהה של התמלול לפני הכתוביות.', 'Proofreading of the transcript before the captions.'),
      w('מדידת שימוש אנונימית, רק אחרי הסכמה, על השרת שלך.', 'Anonymous usage measurement, only after a yes, on your own server.'),
    ],
    better: [
      w('כל מה שרץ במחשב שלך חינמי ופתוח, גם העריכה האוטומטית.', 'Everything that runs on your computer is free and open, automatic edits included.'),
      w('כל יכולת בסטודיו זמינה גם לסוכני AI.', 'Every feature of the studio is open to AI agents too.'),
      w('פנים במרכז, חיתוכים חלקים ומוזיקה שקטה יותר.', 'The face in the centre, smooth cuts and quieter music.'),
    ],
    fixed: [w('העורך המלא והחלונות מתאימים לטלפון.', 'The full editor and the windows fit a phone.')],
  },
  {
    version: '0.9.0',
    date: '2026-12-20',
    title: w('מסך בית ותצוגה פשוטה', 'A home screen and a simple view'),
    added: [
      w('מסך בית ותפריט צד לפי סדר העבודה.', 'A home screen and a side menu in the order of the work.'),
      w('תצוגה פשוטה: הסרטון, הסצנות שלו והעוזר לידו.', 'A simple view: the video, its scenes, and the assistant beside it.'),
      w('ארבעת השלבים למעלה: להעלות, לערוך, לצפות ולתקן, לשמור ולשתף.', 'Four steps at the top: upload, edit, watch and fix, save and share.'),
      w('הגדרות נגישות.', 'Accessibility settings.'),
      w('כתוביות מקובץ מוכן (srt, vtt).', 'Captions from a subtitle file (srt, vtt).'),
    ],
    fixed: [
      w('מילים באנגלית בתוך כתוביות בעברית נכתבות בכיוון הנכון.', 'English words inside Hebrew captions run in the right direction.'),
      w('מילים שהתמלול המציא יורדות.', 'Words the transcription invented are dropped.'),
    ],
  },
  {
    version: '0.8.0',
    date: '2026-12-17',
    title: w('הסטודיו עורך ומפרסם', 'The studio edits and publishes'),
    added: [
      w('ערוך לי: כפתור אחד שהופך צילומים לסרטון מוכן, בטעם שלך.', 'Edit for me: one button that turns footage into a finished video, in your taste.'),
      w('קליפים קצרים מהרצאה, מוכנים לפרסום.', 'Short clips from a talk, ready to post.'),
      w('סרטון מרעיון בלבד, עם צילומים רשמיים.', 'A video from an idea alone, with official footage.'),
      w('מרכז פרסום לאינסטגרם, יוטיוב ו-X, ובוט טלגרם.', 'A publishing center for Instagram, YouTube and X, and a Telegram bot.'),
      w('הקלטת קריינות עם טלפרומפטר.', 'Recording a narration with a teleprompter.'),
      w('כותרות מאחורי הדובר, קונספטים, Google Photos וחותמת עם שם החשבון.', 'Titles behind the speaker, concepts, Google Photos and a mark with your handle.'),
      w('מסך עלויות לכל פרויקט.', 'Costs of each project.'),
    ],
    better: [
      w('תמלול מהיר בהרבה: 31 דקות ב-53 שניות.', 'Much faster transcription: 31 minutes in 53 seconds.'),
      w('סרטון רחב במסגרת אנכית מקבל רקע מטושטש במקום פסים שחורים.', 'A wide video in a tall frame gets a blurred background, not black bars.'),
      w('העלאה מהטלפון מהירה יותר, וחלון שמירה שלא קופא.', 'Faster uploads from the phone, and an export window that never freezes.'),
    ],
  },
  {
    version: '0.7.0',
    date: '2026-11-23',
    title: w('קוד פתוח, שיפורים אוטומטיים ומיתוג', 'Open source, auto fixes and brand kits'),
    added: [
      w('הסטודיו יצא כקוד פתוח.', 'The studio became open source.'),
      w('עריכה דרך הטקסט, הסרת "אה" ו"אממ", ניקוי קול ומעקב אחרי הפנים.', 'Edit by text, remove "um", clean the voice and follow the face.'),
      w('הסרת רקע בלי מסך ירוק, וטקסט מאחורי הדובר.', 'Background removal with no green screen, and text behind the speaker.'),
      w('ערכות מותג ותבניות מוכנות.', 'Brand kits and ready templates.'),
      w('לצייר לסוכן על התמונה, הודעות קוליות וכללים קבועים.', 'Draw on the picture for the agent, voice notes and standing rules.'),
    ],
  },
  { version: '0.6.0', date: '2026-11-22', title: w('רואים את ה-AI עורך', 'Watch the AI edit'), added: [w('סמן וזוהר שמראים מה הסוכן משנה, עוצמת קול על התמונה, והעלאות עם אחוזים.', 'A cursor and a glow that show what the agent changes, volume on the picture, and uploads with a percent.')] },
];

export const VERSION = RELEASES[0].version;
export const STATE_NAMES: Record<FeatureState, Words> = {
  ready: w('עובד', 'Works'),
  setup: w('צריך חיבור', 'Needs connecting'),
  limited: w('עובד, עם מגבלה', 'Works, with a limit'),
  planned: w('עוד לא קיים', 'Not built yet'),
};
/** True when `a` is a later version than `b`. */
export const newer = (a: string, b: string) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
