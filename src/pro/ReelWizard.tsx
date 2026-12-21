// PRO: the automatic reel. Pick clips and photos (and a song if you like), choose the length, the shape, the
// narration and the call to action, and the server turns them into one fast, editable social edit.
// The media goes up the moment it is picked (ReelMedia), so "Make the video" starts the edit straight away, and the
// wait shows the engine at work (ReelEngine).
import { Film, ImageIcon, Music, Sparkles, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Job } from '../../shared/types';
import { api, clientId } from '../api';
import { useT } from '../i18n';
import { flushSave, useStore } from '../store';
import { GooglePhotosPick } from './GooglePhotos';
import { ReelEngine } from './ReelEngine';
import { ErrorBox, fmtDur, fmtLeft, fmtSize, MediaTray, post, StudioError, trayProgress, useReelMedia, waitJob } from './ReelMedia';
import './reel.css';

type Length = 90 | 180 | 'long';
type Voice = 'mine' | 'male' | 'female' | 'record';
type Stage = { step: 'form' } | { step: 'build'; progress: number; message: string } | { step: 'error'; message: string; detail?: string };
type VoiceCheck = { state: 'idle' | 'checking' | 'ok' | 'fail'; reason?: 'nokey' | 'novoice' | 'credits' | 'error'; message?: string };

/** A rough time for the whole reel before it starts, from what was picked (measured runs: a vision call per ~minute
 *  of clip, 3 at a time; the story one call; a narration line ~3 s, 2 at a time). */
function estimate(nVideo: number, nImage: number, length: Length, narrate: boolean, voice: Voice) {
  const analyse = Math.ceil(nVideo / 3) * 28 + (nImage ? 20 + nImage * 0.6 : 0);
  const story = 35;
  const lines = length === 90 ? 14 : length === 180 ? 26 : 40;
  const speech = narrate && voice !== 'record' ? (lines / 2) * 3.2 : 0;
  return analyse + story + speech + 15;
}

function Choice<T extends string | number>({ value, set, options, label }: { value: T; set: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div className="chip-row wrap" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} role="radio" aria-checked={value === v} className={`chip-btn${value === v ? ' active' : ''}`} onClick={() => set(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * projectId: auto-edit the media already in that project (from the editor, the phone, or after a Google Photos
 * import), instead of starting a new one. A project that already has an edit gets the auto edit in a copy.
 */
export function ReelWizard({ onClose, onDone, projectId }: { onClose: () => void; onDone?: (projectId: string) => void; projectId?: string }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const { open, notify } = useStore.getState();
  const [length, setLength] = useState<Length>(90);
  const [aspect, setAspect] = useState<'9:16' | '16:9'>('9:16');
  const aspectRef = useRef(aspect);
  aspectRef.current = aspect;
  const media = useReelMedia({ name: L('סרטון אוטומטי', 'Auto reel'), aspect: () => aspectRef.current, he: isHe, existing: projectId });
  const { items } = media;
  const [narrate, setNarrate] = useState(true);
  const [voice, setVoice] = useState<Voice>('mine');
  const [lang, setLang] = useState<'he' | 'en'>(isHe ? 'he' : 'en');
  const [captions, setCaptions] = useState(true);
  const [brand, setBrand] = useState(true);
  const [cta, setCta] = useState(false);
  const [word, setWord] = useState('');
  const [offer, setOffer] = useState('');
  const [context, setContext] = useState('');
  const [myVoice, setMyVoice] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ step: 'form' });
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ctrl = useRef<AbortController | null>(null);
  const made = useRef(false);
  const [check, setCheck] = useState<VoiceCheck>({ state: 'idle' });
  /** The narration was switched off by the check (no credits / no key): said once, with a way to record instead. */
  const [autoOff, setAutoOff] = useState<VoiceCheck | null>(null);
  const buildStart = useRef(0);

  // Can the narration actually be spoken? Asked as soon as narration with a generated voice is chosen, so a reel
  // never fails at the end for lack of credits: when it can't, narration turns off and the user is told why.
  useEffect(() => {
    if (!narrate || voice === 'record') return void setCheck({ state: 'idle' });
    let live = true;
    setCheck({ state: 'checking' });
    fetch(`/api/pro/reel/voice-check?voice=${voice}&lang=${lang}`, { headers: { 'x-client-id': clientId } })
      .then((r) => r.json())
      .then((r: { ok: boolean; reason?: VoiceCheck['reason']; message?: string }) => {
        if (!live) return;
        const c: VoiceCheck = r.ok ? { state: 'ok' } : { state: 'fail', reason: r.reason, message: r.message };
        setCheck(c);
        if (!r.ok && (r.reason === 'credits' || r.reason === 'nokey')) {
          setAutoOff(c);
          setNarrate(false);
        }
      })
      .catch(() => live && setCheck({ state: 'idle' }));
    return () => {
      live = false;
    };
  }, [narrate, voice, lang]);

  useEffect(() => {
    void api
      .settings()
      .then((s) => setMyVoice(s.voice?.voiceId ? s.voice.voiceName || L('הקול שלי', 'My voice') : ''))
      .catch(() => setMyVoice(''));
    return () => ctrl.current?.abort();
  }, []);

  const n = (k: string) => items.filter((i) => i.kind === k).length;
  const nDone = items.filter((i) => i.state === 'done').length;
  const nBusy = items.filter((i) => i.state === 'busy' || i.state === 'wait').length;
  const nErr = items.filter((i) => i.state === 'error').length;
  const nGoogle = items.filter((i) => i.src === 'google').length;
  const size = items.reduce((s, i) => s + i.size, 0);
  const busy = stage.step === 'build';
  const visualDone = items.some((i) => i.state === 'done' && i.kind !== 'audio');

  /** Closing keeps what was uploaded as a draft: next time the window offers to continue it or start over. */
  const close = () => {
    if (!made.current && nBusy && !confirm(L('עוד יש קבצים שעולים. לסגור בכל זאת? מה שכבר עלה יישמר כטיוטה.', 'Files are still uploading. Close anyway? What is already in is kept as a draft.'))) return;
    onClose();
  };

  const go = async () => {
    const id = media.projectId();
    if (!id || !visualDone || nBusy) return;
    const c = new AbortController();
    ctrl.current = c;
    try {
      await flushSave();
      buildStart.current = performance.now();
      setStage({ step: 'build', progress: 0, message: L('מתחיל', 'Starting') });
      // The server sets the shape and the brand kit itself (on a copy, when the project already has an edit), and
      // uses only the media left in the picker.
      const job = await post<Job>(`/api/projects/${id}/pro/reel`, {
        length,
        aspect,
        narration: { on: narrate, voice, lang },
        captions,
        context,
        cta: { on: cta, word, offer },
        brand,
        assets: items.filter((i) => i.state === 'done' && i.assetId).map((i) => i.assetId),
        ui: isHe ? 'he' : 'en',
      });
      const end = await waitJob(
        job.id,
        (j) => setStage({ step: 'build', progress: j.progress, message: j.message }),
        c.signal,
        (waiting) => waiting && setStage((s) => (s.step === 'build' ? { ...s, message: L('החיבור לסטודיו נפל לרגע, ממשיך לנסות…', 'Lost the studio for a moment, still trying…') } : s)),
      );
      if (end.status === 'error') throw new StudioError(end.error || 'failed', `reel job ${job.id}: ${end.error || ''}`);
      made.current = true;
      media.finished();
      const r = end.result || {};
      const made2 = String(r.projectId || id);
      if (onDone) onDone(made2);
      else await open(made2);
      notify([L(`הסרטון מוכן: ${Math.round(r.duration || 0)} שניות, ${r.shots || 0} שוטים.`, `Your video is ready: ${Math.round(r.duration || 0)} s, ${r.shots || 0} shots.`), ...(r.copied ? [L('הוא נבנה בעותק, והפרויקט המקורי נשאר כמו שהיה.', 'It was built in a copy; the original project is unchanged.')] : []), ...(r.notes || [])].join(' '));
      onClose();
    } catch (e: any) {
      if (c.signal.aborted) return;
      setStage({ step: 'error', message: String(e.message || e), detail: e instanceof StudioError ? e.detail : String(e?.stack || '').split('\n').slice(0, 3).join('\n') });
    }
  };
  const cancel = () => {
    ctrl.current?.abort();
    setStage({ step: 'form' });
  };

  const tray = trayProgress(items, media.since());
  const willTake = estimate(n('video'), n('image'), length, narrate, voice);
  const buildLeft = stage.step === 'build' && stage.progress > 0.06 ? ((performance.now() - buildStart.current) / 1000) * ((1 - stage.progress) / stage.progress) : NaN;
  const ctaText = !items.length
    ? L('ליצור את הסרטון', 'Make the video')
    : nBusy
      ? L(`מעלה… ${nDone}/${nDone + nBusy}`, `Uploading… ${nDone}/${nDone + nBusy}`)
      : L('ליצור את הסרטון', 'Make the video');

  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="dialog wide reel-wizard" role="dialog" aria-modal="true" aria-label={L('סרטון אוטומטי', 'Auto reel')}>
        <header>
          <h2>
            <Sparkles size={20} /> {projectId ? L('עריכה אוטומטית', 'Auto edit') : L('סרטון אוטומטי', 'Auto reel')} <span className="pro-badge">PRO</span>
          </h2>
          <button className="icon-btn sm" onClick={busy ? cancel : close} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>

        {stage.step === 'build' ? (
          <div className="reel-progress">
            <ReelEngine thumbs={items.filter((i) => i.state === 'done' && i.kind !== 'audio').map((i) => i.thumb)} progress={stage.progress} message={stage.message} aspect={aspect} narrate={narrate && voice !== 'record'} he={isHe} />
            <span className="hint">
              {fmtLeft(buildLeft, isHe)
                ? L(`${fmtLeft(buildLeft, isHe)} (לפי הקצב עד עכשיו). אפשר להשאיר את החלון פתוח ולעשות דברים אחרים.`, `${fmtLeft(buildLeft, isHe)} (at the pace so far). You can leave this window open and do other things.`)
                : L(`בדרך כלל ${fmtDur(willTake, true)}: כל קליף נצפה, נבחרים הרגעים הטובים, נכתב סיפור${narrate && voice !== 'record' ? ' ומוקלטת קריינות' : ''}.`, `Usually ${fmtDur(willTake, false)}: every clip is watched, the best moments chosen, a story written${narrate && voice !== 'record' ? ' and the narration recorded' : ''}.`)}
            </span>
            <button className="mini" onClick={cancel}>
              {L('ביטול', 'Cancel')}
            </button>
          </div>
        ) : (
          <>
            {projectId && media.existing && (
              <div className="reel-note">
                <span>
                  {L(`עריכה אוטומטית מ-${media.existing.count} הקבצים של "${media.existing.name}". אפשר להוריד קבצים (x) או להוסיף עוד.`, `An auto edit from the ${media.existing.count} files of "${media.existing.name}". Remove files (x) or add more.`)}
                  {media.existing.hasEdit ? L(' לפרויקט כבר יש עריכה, אז העריכה האוטומטית תיבנה בעותק, והמקור יישאר כמו שהוא.', ' The project already has an edit, so the auto edit is built in a copy and the original stays as it is.') : ''}
                </span>
              </div>
            )}
            {!projectId && media.draft && !items.length && (
              <div className="reel-note">
                <span>{L(`יש טיוטה מהפעם הקודמת: ${media.draft.count} פריטים שכבר עלו.`, `There is a draft from last time: ${media.draft.count} items already uploaded.`)}</span>
                <button className="pill-white" onClick={() => void media.resume()}>
                  {L('להמשיך ממנה', 'Continue it')}
                </button>
                <button className="mini" onClick={() => void media.dropDraft()}>
                  {L('להתחיל מחדש', 'Start over')}
                </button>
              </div>
            )}
            <section>
              <h3>{L('1. המדיה', '1. The media')}</h3>
              <div
                className={`reel-drop${drag ? ' over' : ''}${items.length ? ' slim' : ''}`}
                onDragOver={(e) => (e.preventDefault(), setDrag(true))}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => (e.preventDefault(), setDrag(false), void media.addFiles(e.dataTransfer.files))}
                onClick={() => input.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
              >
                <Upload size={items.length ? 20 : 26} />
                <strong>{items.length ? L('להוסיף עוד', 'Add more') : L('לגרור לכאן קליפים ותמונות, או ללחוץ לבחירה', 'Drop clips and photos here, or click to choose')}</strong>
                {!items.length && <span>{L('הקבצים מתחילים לעלות מיד. קובץ שמע שתוסיף ייכנס כמוזיקת רקע.', 'Files start uploading right away. An audio file you add becomes the background music.')}</span>}
                <input ref={input} type="file" multiple accept="video/*,image/*,audio/*" hidden onChange={(e) => (void media.addFiles(e.target.files), (e.target.value = ''))} />
              </div>
              <GooglePhotosPick he={isHe} onPicked={media.addGoogle} />
              <MediaTray items={items} he={isHe} onRemove={media.remove} onRetry={media.retry} since={media.since()} />
              {items.length > 0 && (
                <div className="reel-files">
                  <span>
                    <Film size={15} /> {n('video')}
                  </span>
                  <span>
                    <ImageIcon size={15} /> {n('image')}
                  </span>
                  {n('audio') > 0 && (
                    <span>
                      <Music size={15} /> {n('audio')}
                    </span>
                  )}
                  {size > 0 && (
                    <span className="muted" dir="ltr">
                      {fmtSize(size)}
                    </span>
                  )}
                  {nGoogle > 0 && <span className="muted">{L(`${nGoogle} מגוגל פוטוס`, `${nGoogle} from Google Photos`)}</span>}
                  <span className={`up-state${nBusy ? ' busy' : nErr ? ' err' : ' ok'}`}>
                    {nBusy ? L(`עולים ${nDone}/${nDone + nBusy}`, `Uploading ${nDone}/${nDone + nBusy}`) + (fmtLeft(tray.left, isHe) ? ` · ${fmtLeft(tray.left, isHe)}` : '') : nErr ? L(`${nErr} נכשלו · לחיצה לנסות שוב`, `${nErr} failed · tap to retry`) : L('הכל עלה', 'All uploaded')}
                  </span>
                  <button className="mini" onClick={media.clear}>
                    {L('לנקות', 'Clear')}
                  </button>
                </div>
              )}
            </section>

            <section className="reel-grid">
              <div>
                <h3>{L('2. אורך', '2. Length')}</h3>
                <Choice value={length} set={setLength} label={L('אורך', 'Length')} options={[[90, L('90 שניות', '90 s')], [180, L('180 שניות', '180 s')], ['long', L('יותר מ-180', 'Over 180')]]} />
              </div>
              <div>
                <h3>{L('3. צורה', '3. Shape')}</h3>
                <Choice value={aspect} set={setAspect} label={L('צורה', 'Shape')} options={[['9:16', L('9:16 · רילס, טיקטוק', '9:16 · Reels, TikTok')], ['16:9', L('16:9 · יוטיוב', '16:9 · YouTube')]]} />
              </div>
            </section>

            <section>
              <h3>{L('4. קריינות', '4. Narration')}</h3>
              {autoOff && !narrate && (
                <div className="reel-note warn">
                  <span>
                    {autoOff.reason === 'nokey'
                      ? L('אין מפתח Cartesia, אז עברתי ל"בלי קריינות" כדי שהסרטון לא ייכשל.', 'There is no Cartesia key, so I switched to "No narration" so the video does not fail.')
                      : L('אין מספיק קרדיטים ב-Cartesia לקריינות, אז עברתי ל"בלי קריינות" כדי שהסרטון לא ייכשל.', 'Cartesia is out of credits for the narration, so I switched to "No narration" so the video does not fail.')}{' '}
                    {L('אפשר גם להקליט את הקריינות בעצמך עם טלפרומפטר.', 'You can also record the narration yourself with a teleprompter.')}{' '}
                    {autoOff.reason === 'credits' ? (
                      <a href="https://play.cartesia.ai/subscription" target="_blank" rel="noreferrer">
                        {L('לטעינת קרדיטים', 'Add credits')}
                      </a>
                    ) : null}
                  </span>
                  <button className="pill-white" onClick={() => (setAutoOff(null), setVoice('record'), setNarrate(true))}>
                    {L('אקליט בעצמי', "I'll record it")}
                  </button>
                </div>
              )}
              <Choice value={narrate ? 'on' : 'off'} set={(v) => (setAutoOff(null), setNarrate(v === 'on'))} label={L('קריינות', 'Narration')} options={[['on', L('עם קריינות', 'With narration')], ['off', L('בלי קריינות', 'No narration')]]} />
              {narrate && (
                <div className="reel-sub">
                  <Choice
                    value={voice}
                    set={setVoice}
                    label={L('קול', 'Voice')}
                    options={[['mine', myVoice ? L(`הקול שלי (${myVoice})`, `My voice (${myVoice})`) : L('הקול שלי', 'My voice')], ['male', L('גבר', 'Male')], ['female', L('אישה', 'Female')], ['record', L('אקליט בעצמי', "I'll record it")]]}
                  />
                  {voice === 'record' && <p className="hint">{L('ה-AI יכתוב את טקסט הקריינות. אחרי שהסרטון מוכן לוחצים "הקלטת קריינות": הסרטון מתנגן, הטלפרומפטר מציג את הטקסט, ואתה מקריא.', 'The AI writes the narration. When the video is ready, press "Record voice-over": the video plays, the teleprompter shows the lines, and you read them.')}</p>}
                  {check.state === 'checking' && <p className="hint">{L('בודק שיש קרדיטים לקריינות…', 'Checking there are credits for the narration…')}</p>}
                  {check.state === 'fail' && check.reason === 'error' && <p className="hint warn">{L('לא הצלחתי לבדוק את Cartesia כרגע. אם הקריינות תיכשל, הסרטון יישאר עם תסריט להקלטה עצמית.', 'Could not check Cartesia right now. If the narration fails, the video keeps a script you can record yourself.')}</p>}
                  <Choice value={lang} set={setLang} label={L('שפה', 'Language')} options={[['he', 'עברית'], ['en', 'English']]} />
                  {voice === 'mine' && myVoice === '' && <p className="hint warn">{L('עוד לא נבחר קול משלך. בחר או שבט אותו בלשונית קול, או בחר גבר או אישה.', 'No voice of your own yet. Choose or clone it in the Voice tab, or pick male or female.')}</p>}
                </div>
              )}
              <label className="reel-check">
                <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} /> {L('כתוביות', 'Captions')}
              </label>
              <label className="reel-check">
                <input type="checkbox" checked={brand} onChange={(e) => setBrand(e.target.checked)} /> {L('בערכת המותג שלי (לוגו, צבעים, גופנים)', 'In my brand kit (logo, colours, fonts)')}
              </label>
            </section>

            <section>
              <h3>{L('5. קריאה לפעולה', '5. Call to action')}</h3>
              <label className="reel-check">
                <input type="checkbox" checked={cta} onChange={(e) => setCta(e.target.checked)} /> {L('לסיים ב"תגיבו את המילה ___ ואשלח לכם"', 'End with "comment the word ___ and I\'ll send it"')}
              </label>
              {cta && (
                <div className="reel-sub two">
                  <input className="text-input" dir="auto" value={word} onChange={(e) => setWord(e.target.value)} placeholder={L('המילה (ריק = ה-AI בוחר)', 'The word (empty = AI picks)')} maxLength={30} />
                  <input className="text-input" dir="auto" value={offer} onChange={(e) => setOffer(e.target.value)} placeholder={L('מה יקבלו? למשל: את המדריך המלא', 'What do they get? e.g. the full guide')} maxLength={120} />
                </div>
              )}
            </section>

            <section>
              <h3>{L('6. הקשר (לא חובה)', '6. Context (optional)')}</h3>
              <textarea
                className="text-input reel-context"
                dir="auto"
                rows={3}
                maxLength={2000}
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder={L('איפה זה, מי מופיע, מה קרה ומה חשוב להדגיש. למשל: הכנס של AWS בלאס וגאס, ההרצאה על סוכנים, הדוכן של Anthropic.', 'Where it is, who is in it, what happened and what to stress. E.g. AWS re:Invent in Las Vegas, the talk on agents, the Anthropic booth.')}
              />
            </section>

            {stage.step === 'error' && <ErrorBox error={stage} he={isHe} onRetry={visualDone && !nBusy ? () => void go() : undefined} />}
            <div className="cta-wrap">
              <button className="cta" onClick={() => void go()} disabled={!visualDone || nBusy > 0 || (narrate && voice === 'mine' && myVoice === '')}>
                <Sparkles size={20} /> {ctaText}
              </button>
            </div>
            {visualDone && !nBusy && <p className="reel-eta">{L(`יצירת הסרטון לוקחת בדרך כלל ${fmtDur(willTake, true)}.`, `Making the video usually takes ${fmtDur(willTake, false)}.`)}</p>}
          </>
        )}
      </div>
    </div>
  );
}
