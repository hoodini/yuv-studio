// PRO: saved editing concepts, in the agent tab (server/pro/concepts.ts).
// - Apply: the concept's look goes on at once, then the agent carries out its steps in one approved run (in the chat,
//   with the live progress), and the caption style is applied when it finishes.
// - Save this edit: the studio learns a concept from this project (what you asked, what was done, how it looks);
//   you read it, fix it in plain words and save.
// - Learn: after a concept ran, a correction you give the agent can be folded back into the concept.
import { BookmarkPlus, Check, Layers, Loader2, Pencil, Play, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clientId } from '../api';
import { useT } from '../i18n';
import { useStore } from '../store';
import './concepts.css';

interface Concept {
  id: string;
  name: string;
  description: string;
  steps: string[];
  rules: string[];
  uses: number;
  look?: any;
}
interface Draft extends Omit<Concept, 'id' | 'uses'> {
  look: any;
  lookWords: string[];
  source: string;
  learnedFrom: { asked: number; edits: number };
}

async function call<T>(method: string, url: string, body?: any): Promise<T> {
  const res = await fetch(url, { method, headers: { 'x-client-id': clientId, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data: any = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(/^\s*</.test(text) ? 'The studio is not answering right now.' : `${res.status}`);
  }
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  return data as T;
}

/** The concept being written or changed: name, what it is for, steps and rules, one per line. */
function Editor({ he, init, lookWords, learned, saving, onSave, onCancel }: { he: boolean; init: { name: string; description: string; steps: string[]; rules: string[] }; lookWords?: string[]; learned?: { asked: number; edits: number }; saving: boolean; onSave: (c: { name: string; description: string; steps: string[]; rules: string[] }) => void; onCancel: () => void }) {
  const L = (h: string, e: string) => (he ? h : e);
  const [name, setName] = useState(init.name);
  const [description, setDescription] = useState(init.description);
  const [steps, setSteps] = useState(init.steps.join('\n'));
  const [rules, setRules] = useState(init.rules.join('\n'));
  const split = (s: string) => s.split('\n').map((x) => x.replace(/^\s*(\d+[.)]|[-•])\s*/, '').trim()).filter(Boolean);
  return (
    <div className="kc-editor">
      {learned && (
        <p className="hint">
          {learned.asked || learned.edits
            ? L(`נלמד מ-${learned.asked} בקשות ו-${learned.edits} עריכות בפרויקט הזה. בדוק ותקן במילים שלך.`, `Learned from ${learned.asked} requests and ${learned.edits} edits in this project. Check it and fix it in your own words.`)
            : L('אין שיחה שמורה בפרויקט הזה, אז הקונספט נלמד מהפרויקט הגמור בלבד. כדאי להשלים את הצעדים.', 'There is no saved conversation in this project, so the concept was learned from the finished project alone. Worth completing the steps.')}
        </p>
      )}
      <label>
        <span>{L('שם', 'Name')}</span>
        <input className="text-input" dir="auto" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        <span>{L('לאיזה סרטונים', 'For which videos')}</span>
        <input className="text-input" dir="auto" value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label>
        <span>{L('הצעדים, אחד בכל שורה', 'The steps, one per line')}</span>
        <textarea className="text-input" dir="auto" rows={Math.min(12, Math.max(4, steps.split('\n').length + 1))} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </label>
      <label>
        <span>{L('כללים קבועים (לא חובה)', 'Standing rules (optional)')}</span>
        <textarea className="text-input" dir="auto" rows={Math.min(6, Math.max(2, rules.split('\n').length + 1))} value={rules} onChange={(e) => setRules(e.target.value)} />
      </label>
      {!!lookWords?.length && (
        <div className="kc-look">
          <strong>{L('מוחל לבד, בלי הסוכן:', 'Applied directly, without the agent:')}</strong>
          <ul>
            {lookWords.map((w) => (
              <li key={w} dir="auto">
                {w}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="kc-actions">
        <button className="pill-white" disabled={saving || !name.trim() || !split(steps).length} onClick={() => onSave({ name: name.trim(), description: description.trim(), steps: split(steps), rules: split(rules) })}>
          {saving ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {L('שמירה', 'Save')}
        </button>
        <button className="pill-ghost" onClick={onCancel}>
          <X size={14} /> {L('ביטול', 'Cancel')}
        </button>
      </div>
    </div>
  );
}

export function ConceptsBar({ send, busy, lastUserText }: { send: (text: string, o: { runToken: string }) => Promise<void> | void; busy: boolean; lastUserText: string }) {
  const project = useStore((s) => s.project)!;
  const { notify, reload } = useStore.getState();
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const [list, setList] = useState<Concept[] | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<Concept | null>(null);
  const [working, setWorking] = useState<'' | 'draft' | 'save' | 'apply' | 'learn'>('');
  /** The concept that ran last in this project, and the correction waiting to be offered to it. */
  const [ran, setRan] = useState<Concept | null>(null);
  const [offer, setOffer] = useState('');
  const conceptRun = useRef(false);
  const wasBusy = useRef(false);
  const seenText = useRef(lastUserText);

  const load = () => call<Concept[]>('GET', '/api/pro/concepts').then(setList).catch(() => setList([]));
  useEffect(() => void load(), []);
  useEffect(() => {
    setRan(null);
    setOffer('');
  }, [project.id]);

  // The concept's run is over: give the captions the concept's style and position.
  useEffect(() => {
    if (wasBusy.current && !busy && conceptRun.current && ran) {
      conceptRun.current = false;
      void call('POST', `/api/projects/${project.id}/pro/concepts/${ran.id}/apply`, { phase: 'after' })
        .then(() => reload())
        .catch(() => {});
    }
    wasBusy.current = busy;
  }, [busy]);
  // A correction after a concept ran: offer to fold it into the concept.
  useEffect(() => {
    if (lastUserText === seenText.current) return;
    seenText.current = lastUserText;
    if (ran && lastUserText && !/^\[(קונספט|Concept)/.test(lastUserText) && !/^(מאושר|Approved)/.test(lastUserText)) setOffer(lastUserText);
  }, [lastUserText]);

  const apply = async (c: Concept) => {
    if (busy) return;
    setOpen(false);
    setWorking('apply');
    try {
      const r = await call<{ applied: string[]; prompt: string; runToken: string }>('POST', `/api/projects/${project.id}/pro/concepts/${c.id}/apply`, { phase: 'before', lang: isHe ? 'he' : 'en' });
      await reload();
      setRan(c);
      setOffer('');
      conceptRun.current = true;
      seenText.current = r.prompt;
      await send(r.prompt, { runToken: r.runToken });
    } catch (e: any) {
      notify(String(e.message || e));
    } finally {
      setWorking('');
    }
  };
  const learnFromThis = async () => {
    setOpen(false);
    setWorking('draft');
    try {
      setDraft(await call<Draft>('POST', `/api/projects/${project.id}/pro/concepts/draft`));
    } catch (e: any) {
      notify(String(e.message || e));
    } finally {
      setWorking('');
    }
  };
  const saveDraft = async (v: { name: string; description: string; steps: string[]; rules: string[] }) => {
    setWorking('save');
    try {
      const c = await call<Concept>('POST', '/api/pro/concepts', { ...draft, ...v });
      setDraft(null);
      await load();
      notify(L(`הקונספט "${c.name}" נשמר. בסרטון הבא: קונספטים ← להחיל.`, `The concept "${c.name}" is saved. On the next video: Concepts → Apply.`));
    } catch (e: any) {
      notify(String(e.message || e));
    } finally {
      setWorking('');
    }
  };
  const saveEdit = async (v: { name: string; description: string; steps: string[]; rules: string[] }) => {
    if (!editing) return;
    setWorking('save');
    try {
      await call('PUT', `/api/pro/concepts/${editing.id}`, v);
      setEditing(null);
      await load();
    } catch (e: any) {
      notify(String(e.message || e));
    } finally {
      setWorking('');
    }
  };
  const remove = async (c: Concept) => {
    if (!confirm(L(`למחוק את הקונספט "${c.name}"?`, `Delete the concept "${c.name}"?`))) return;
    await call('DELETE', `/api/pro/concepts/${c.id}`).catch((e) => notify(String(e.message || e)));
    await load();
  };
  const learn = async () => {
    if (!ran || !offer) return;
    setWorking('learn');
    try {
      const r = await call<{ concept: Concept; change: string }>('POST', `/api/pro/concepts/${ran.id}/learn`, { instruction: offer });
      setRan(r.concept);
      setOffer('');
      await load();
      notify(r.change ? L(`הקונספט עודכן: ${r.change}`, `Concept updated: ${r.change}`) : L('הקונספט עודכן', 'Concept updated'));
    } catch (e: any) {
      notify(String(e.message || e));
    } finally {
      setWorking('');
    }
  };

  return (
    <div className="kc">
      <div className="kc-row">
        <button className={`kc-btn${open ? ' active' : ''}`} onClick={() => setOpen((v) => !v)} aria-expanded={open} disabled={!!working}>
          {working === 'draft' || working === 'apply' ? <Loader2 size={15} className="spin" /> : <Layers size={15} />}
          {working === 'draft' ? L('לומד מהעריכה…', 'Learning from the edit…') : working === 'apply' ? L('מחיל את הקונספט…', 'Applying the concept…') : L('קונספטים', 'Concepts')}
          {list && list.length > 0 && !working && <b>{list.length}</b>}
        </button>
        {ran && !busy && !offer && (
          <span className="kc-ran" dir="auto">
            <Sparkles size={13} /> {ran.name}
          </span>
        )}
      </div>

      {offer && ran && (
        <div className="kc-offer" role="status">
          <span dir="auto">{L(`להוסיף את התיקון הזה לקונספט "${ran.name}", כדי שבסרטון הבא זה ייעשה לבד?`, `Add this correction to "${ran.name}", so the next video gets it by itself?`)}</span>
          <div className="kc-actions">
            <button className="pill-white" onClick={() => void learn()} disabled={working === 'learn'}>
              {working === 'learn' ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {L('לעדכן את הקונספט', 'Update the concept')}
            </button>
            <button className="pill-ghost" onClick={() => setOffer('')}>
              {L('רק הפעם', 'Just this once')}
            </button>
          </div>
        </div>
      )}

      {open && (
        <div className="kc-menu" role="dialog" aria-label={L('קונספטים', 'Concepts')}>
          <p className="hint">{L('קונספט זוכר איך ערכת סוג מסוים של סרטון, ועושה את זה לבד בסרטון הבא.', 'A concept remembers how you edited a kind of video, and does it by itself on the next one.')}</p>
          {list?.length ? (
            <ul className="kc-list">
              {list.map((c) => (
                <li key={c.id}>
                  <div className="kc-info">
                    <strong dir="auto">{c.name}</strong>
                    {c.description && (
                      <span dir="auto" className="hint">
                        {c.description}
                      </span>
                    )}
                    <small>
                      {L(`${c.steps.length} צעדים`, `${c.steps.length} steps`)}
                      {c.uses ? ` · ${L(`שימושים: ${c.uses}`, `used ${c.uses}×`)}` : ''}
                    </small>
                  </div>
                  <button className="pill-white kc-apply" onClick={() => void apply(c)} disabled={busy || !!working} title={L('לערוך את הסרטון הזה לפי הקונספט', 'Edit this video by the concept')}>
                    <Play size={13} /> {L('להחיל', 'Apply')}
                  </button>
                  <button className="mini" onClick={() => (setEditing(c), setOpen(false))} title={L('עריכת הקונספט', 'Edit the concept')} aria-label={L(`עריכת ${c.name}`, `Edit ${c.name}`)}>
                    <Pencil size={14} />
                  </button>
                  <button className="mini" onClick={() => void remove(c)} title={L('מחיקה', 'Delete')} aria-label={L(`מחיקת ${c.name}`, `Delete ${c.name}`)}>
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">{L('עוד אין קונספטים. אחרי שערכת סרטון כמו שאתה אוהב, שמור אותו כקונספט.', 'No concepts yet. Once you have edited a video the way you like, save it as a concept.')}</p>
          )}
          <button className="pill strong kc-save" onClick={() => void learnFromThis()} disabled={!!working}>
            <BookmarkPlus size={15} /> {L('לשמור את העריכה של הסרטון הזה כקונספט', "Save this video's editing as a concept")}
          </button>
        </div>
      )}

      {draft && <Editor he={isHe} init={draft} lookWords={draft.lookWords} learned={draft.learnedFrom} saving={working === 'save'} onSave={(v) => void saveDraft(v)} onCancel={() => setDraft(null)} />}
      {editing && <Editor he={isHe} init={editing} saving={working === 'save'} onSave={(v) => void saveEdit(v)} onCancel={() => setEditing(null)} />}
    </div>
  );
}
