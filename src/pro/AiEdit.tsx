// AI video edit, for the creator: the light, the clothes or the background of footage that is already in the video.
// What it costs is said before it runs, and the original comes back with one button. Server: server/pro/aiEdit.ts.
import { Loader2, RotateCcw, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Job } from '../../shared/types';
import { actions } from '../actions';
import { CopyForAgent } from '../components/CopyForAgent';
import { useT } from '../i18n';
import { useMe } from '../me';
import { playback } from '../playback';
import { useStore } from '../store';
import { post, waitJob } from './ReelMedia';
import './aiedit.css';

interface State {
  installed: boolean;
  ready: boolean;
  credits: number | null;
  plan: { parts: number; seconds: number; credits: number; tooLong: number; changed: number; files: { assetId: string; name: string; seconds: number; at: number }[] };
}
type Opt = [id: string, he: string, en: string];
const GROUPS: { key: 'light' | 'top' | 'bottom' | 'place'; he: string; en: string; list: Opt[] }[] = [
  { key: 'light', he: 'תאורה', en: 'Light', list: [['neon', 'סטודיו ניאון', 'Neon studio'], ['cinema', 'קולנועית', 'Cinematic'], ['day', 'אור יום', 'Daylight'], ['warm', 'ערב חם', 'Warm evening']] },
  { key: 'top', he: 'חולצה', en: 'Top', list: [['black', 'שחורה', 'Black'], ['white', 'לבנה', 'White'], ['shirt', 'מכופתרת', 'Button-up'], ['blazer', "ז'קט", 'Blazer']] },
  { key: 'bottom', he: 'מכנסיים', en: 'Trousers', list: [['jeans', "ג'ינס", 'Jeans'], ['black', 'שחורים', 'Black']] },
  { key: 'place', he: 'רקע', en: 'Background', list: [['studio', 'סטודיו כהה', 'Dark studio'], ['office', 'משרד', 'Office'], ['home', 'סלון', 'Living room'], ['plain', 'רקע חלק', 'Plain']] },
];

export function AiEdit({ open: opened }: { /** In a panel of its own: open from the start. */ open?: boolean }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const owner = useMe((s) => s.owner);
  const project = useStore((s) => s.project)!;
  const selection = useStore((s) => s.selection);
  const [open, setOpen] = useState(!!opened);
  const [state, setState] = useState<State | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({ light: 'neon' });
  const [words, setWords] = useState('');
  /** Files left out of the change. */
  const [off, setOff] = useState<string[]>([]);
  const [only, setOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [polled, setJob] = useState<Job | null>(null);
  const live = useStore((s) => (polled ? s.jobs[polled.id] : undefined));
  const job = live && (live.progress || 0) >= (polled?.progress || 0) ? live : polled;
  const [notes, setNotes] = useState<string[]>([]);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);

  const chosen = project.tracks.flatMap((t) => (t.kind === 'video' ? t.clips : [])).filter((c) => selection.includes(c.id) && c.type === 'video').map((c) => c.id);
  const some = only && chosen.length > 0;
  const files = (state?.plan.files || []).filter((f) => !off.includes(f.assetId));
  const scope = some ? { clipIds: chosen } : off.length ? { assetIds: files.map((f) => f.assetId) } : {};
  const query = `clips=${some ? chosen.join(',') : ''}&files=${!some && off.length ? files.map((f) => f.assetId).join(',') : ''}`;
  useEffect(() => {
    if (!open || !owner) return;
    let gone = false;
    const wait = setTimeout(() => {
      void fetch(`/api/projects/${project.id}/pro/ai-edit?${query}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((s) => !gone && s && setState(s))
        .catch(() => {});
    }, 250);
    return () => ((gone = true), clearTimeout(wait));
  }, [open, owner, project.id, project.rev, query]);
  if (!owner) return null;

  const what = GROUPS.flatMap((g) => g.list.filter(([id]) => pick[g.key] === id).map(([, he, en]) => `${L(g.he, g.en)}: ${L(he, en)}`));
  const nothing = !what.length && !words.trim();
  const none = !!state && (some ? !state.plan.parts : !files.length);
  const cost = state?.plan.credits || 0;
  const poor = state?.credits != null && state.credits < cost;
  const request = `${L('לשנות את הצילום עצמו בסרטון הזה בעזרת מודל לעריכת וידאו, ולשמור על האדם, התנועה והקול בדיוק כמו שהם.', 'Change the footage itself in this video with a video editing model, keeping the person, the movement and the sound exactly as they are.')} ${[...what, words.trim()].filter(Boolean).join('. ')}. ${L('קודם לומר לי כמה זה עולה.', 'Tell me the cost first.')}`;

  const go = async () => {
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    setJob(null);
    setNotes([]);
    try {
      const r = await actions.server(async (id) => {
        const j = await post<Job>(`/api/projects/${id}/pro/ai-edit`, { ...pick, words: words.trim() || undefined, ...scope, ui: isHe ? 'he' : 'en' });
        setJob(j);
        const end = await waitJob(j.id, setJob, c.signal);
        if (end.status === 'error') throw new Error(end.error || 'failed');
        return end.result as { clips: number; notes: string[] };
      });
      if (r) {
        setNotes(r.notes);
        playback.seek(0);
        useStore.getState().notify(L('הצילום השתנה. לחיצה על נגן מראה אותו.', 'The footage has changed. Press play to see it.'));
      }
    } finally {
      setBusy(false);
    }
  };
  const undo = () =>
    void actions.server(async (id) => {
      const r = await fetch(`/api/projects/${id}/pro/ai-edit`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify(some ? { clipIds: chosen } : {}) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      return j;
    });

  return (
    <section className="engine-box smart-card aied">
      <button type="button" className="aied-open" aria-expanded={open} data-track="aiedit.open" onClick={() => setOpen(!open)}>
        <WandSparkles size={20} />
        <span>
          <b>{L('תאורה, בגדים ורקע', 'Light, clothes and background')}</b>
          <small>{L('בינה מלאכותית משנה את הצילום עצמו', 'AI changes the footage itself')}</small>
        </span>
      </button>
      {open && (
        <div className="aied-body">
          {GROUPS.map((g) => (
            <div key={g.key}>
              <h5>{L(g.he, g.en)}</h5>
              <div className="dest-chips" role="group" aria-label={L(g.he, g.en)}>
                {g.list.map(([id, he, en]) => (
                  <button key={id} type="button" aria-pressed={pick[g.key] === id} disabled={busy} onClick={() => setPick({ ...pick, [g.key]: pick[g.key] === id ? '' : id })}>
                    {L(he, en)}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <label className="aied-words">
            <span>{L('משהו אחר? במילים שלך', 'Something else? In your words')}</span>
            <textarea dir="auto" rows={2} value={words} disabled={busy} maxLength={500} placeholder={L('למשל: קיר לבנים מאחוריי, עם מנורה', 'For example: a brick wall behind me, with a lamp')} onChange={(e) => setWords(e.target.value)} />
          </label>
          {!!state && (state.plan.files.length > 0 || chosen.length > 0) && (
            <div>
              <h5>{L('באילו צילומים?', 'Which footage?')}</h5>
              <div className="aied-files" role="group" aria-label={L('באילו צילומים?', 'Which footage?')}>
                {state.plan.files.map((f) => (
                  <button key={f.assetId} type="button" aria-pressed={!some && !off.includes(f.assetId)} aria-label={f.name} title={f.name} disabled={busy || some} onClick={() => setOff(off.includes(f.assetId) ? off.filter((x) => x !== f.assetId) : [...off, f.assetId])}>
                    <img src={`/api/projects/${project.id}/assets/${f.assetId}/thumb/${Math.floor(f.at)}`} alt="" loading="lazy" />
                    <small dir="ltr">{f.seconds}s</small>
                  </button>
                ))}
              </div>
              {chosen.length > 0 && (
                <label className="aied-only">
                  <input type="checkbox" checked={only} disabled={busy} onChange={(e) => setOnly(e.target.checked)} />
                  {L(`רק הקטעים המסומנים בציר הזמן (${chosen.length}), גם לניסיון נוסף`, `Only the clips selected on the timeline (${chosen.length}), also to try again`)}
                </label>
              )}
            </div>
          )}
          {busy ? (
            <div className="aied-run" role="status">
              <div>
                <Loader2 size={18} className="spin" /> <span>{job?.message || L('מתחיל', 'Starting')}</span>
              </div>
              <i>
                <b style={{ width: `${Math.max(3, (job?.progress || 0) * 100)}%` }} />
              </i>
              <small>{L('לוקח כמה דקות. אפשר להמשיך לעבוד או לסגור.', 'It takes a few minutes. You can keep working or close this.')}</small>
            </div>
          ) : !state ? (
            <Loader2 size={18} className="spin" />
          ) : state.ready ? (
            <>
              <button type="button" className="pill strong" data-track="aiedit.run" disabled={nothing || none || poor} onClick={() => void go()}>
                <WandSparkles size={18} /> {none ? L('אין צילום לשנות', 'No footage to change') : L(`לשנות ${Math.round(state.plan.seconds)} שניות, כ-${cost} קרדיטים`, `Change ${Math.round(state.plan.seconds)} seconds, about ${cost} credits`)}
              </button>
              <p className="hint">
                {poor ? L(`יש בחשבון ${state.credits} קרדיטים. אפשר לבחור פחות צילומים. `, `The account has ${state.credits} credits. Choose less footage. `) : L(`מתוך ${state.credits} קרדיטים בחשבון Higgsfield שלך. `, `Out of ${state.credits} credits in your Higgsfield account. `)}
                {L('הצילום נשלח לשם לעיבוד. רק צילום שלך, או של מי שהסכים.', 'The footage is sent there. Only footage of you, or of people who agreed.')}
              </p>
            </>
          ) : (
            <div className="aied-connect">
              <p>{L('זה רץ בחשבון Higgsfield שלך, בלי מפתחות. פעם אחת, בטרמינל במחשב של הסטודיו:', 'It runs in your own Higgsfield account, with no keys. Once, in a terminal on the studio computer:')}</p>
              {!state.installed && <code dir="ltr">npm install -g @higgsfield/cli</code>}
              <code dir="ltr">higgsfield auth login</code>
              <CopyForAgent projectId={project.id} request={request} />
            </div>
          )}
          {!busy && !!state?.plan.changed && (
            <button type="button" className="pill" onClick={undo}>
              <RotateCcw size={18} /> {some ? L('להחזיר את הקטעים המסומנים למקור', 'Put the original back in the selected clips') : L('להחזיר את הצילום המקורי', 'Put the original footage back')}
            </button>
          )}
          {notes.map((n) => (
            <p key={n} className="hint" dir="auto">
              {n}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
