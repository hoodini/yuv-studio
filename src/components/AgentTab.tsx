import { Bot, Check, ChevronDown, KeyRound, ListChecks, Loader2, Lock, Mic, PenLine, Pin, Play, RotateCcw, Send, Settings2, Sparkles, Square, Wrench, X } from 'lucide-react';
import { captureFrame } from '../stageCapture';

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
import { useEffect, useRef, useState } from 'react';
import { agentFx } from '../agentFx';
import { useT } from '../i18n';
import { openSetup, useMe } from '../me';
import { ErrorNote } from './ErrorNote';
import { playback } from '../playback';
import { useReviewChanges } from '../review';
import { pro } from '../proSlot';
import { flushSave, type Moment, momentsOf, useStore } from '../store';
import { ReviewCard } from './ReviewCard';
import { CopyForAgent } from './CopyForAgent';
import { SendToAgent } from './SendToAgent';

interface Provider {
  id: string;
  label: string;
  local: boolean;
  keyless: boolean;
  defaultModel: string;
  keyUrl: string;
  hasKey: boolean;
  keyHint: string;
}
interface Settings {
  provider: string;
  model: string;
  baseUrl: string;
  planMode: 'big' | 'always' | 'off';
  rules: string[];
  think?: string;
  thinkers?: { id: string; label: string }[];
  providers: Provider[];
}
type PlanState = 'open' | 'approved' | 'declined' | 'replaced';
type Item =
  | { kind: 'user'; text: string; image?: string; at?: number; notes?: string[] }
  /** live: still arriving from the model, word by word */
  | { kind: 'text'; text: string; live?: boolean }
  | { kind: 'tool'; name: string; input: any; ok?: boolean; blocked?: boolean; preview?: string }
  | { kind: 'plan'; summary: string; steps: string[]; state: PlanState }
  /** A standing rule the agent proposed: saved only when the user says so. */
  | { kind: 'rule'; rule: string; state: 'open' | 'saved' | 'declined' }
  | { kind: 'error'; text: string };

/** What the agent is doing right now, for the live row under the chat. */
type Activity = { state: 'waiting' | 'thinking' | 'writing' | 'tool' | 'running'; name?: string; out: number; t0: number };

/** Tool names in words, for the live row. Anything else shows its own name. */
const TOOL_WORDS: Record<string, [string, string]> = {
  get_project: ['קורא את הפרויקט', 'Reading the project'],
  get_captions: ['קורא את הכתוביות', 'Reading the captions'],
  get_transcript: ['קורא את התמלול', 'Reading the transcript'],
  look_at_video: ['מסתכל על הסרטון', 'Looking at the video'],
  look_at_media: ['מסתכל על קובץ', 'Looking at a file'],
  list_presets: ['בודק סגנונות', 'Checking the styles'],
  list_voices: ['בודק קולות', 'Checking the voices'],
  propose_plan: ['מכין תוכנית', 'Writing a plan'],
  remember_rule: ['מנסח כלל', 'Writing a rule'],
};

/** A tool call in words a person reads: the known ones by name, the rest by what kind of step it is. */
function toolLabel(name: string, he: boolean): string {
  const known = TOOL_WORDS[name];
  if (known) return he ? known[0] : known[1];
  const kinds: [RegExp, string, string][] = [
    [/^(get|list|search|find)_/, 'בודק', 'Checking'],
    [/^(add|insert|import|generate|speak|duplicate)_?/, 'מוסיף', 'Adding'],
    [/^(delete|remove|cut)_?/, 'מוחק', 'Removing'],
    [/^(trim|split)/, 'חותך', 'Cutting'],
    [/^(move|set|update|apply|edit|replace|merge|reshape|translate|enhance|auto)_?/, 'מעדכן', 'Updating'],
    [/^export/, 'מייצא', 'Exporting'],
  ];
  const hit = kinds.find(([rx]) => rx.test(name));
  return hit ? (he ? hit[1] : hit[2]) : he ? 'צעד בעריכה' : 'An editing step';
}

/** The model's words, revealed smoothly as they arrive (faster when a lot is waiting), with a caret while live. */
function StreamText({ text, live }: { text: string; live?: boolean }) {
  const [n, setN] = useState(live ? 0 : text.length);
  const len = useRef(text.length);
  len.current = text.length;
  const isLive = useRef(live);
  isLive.current = live;
  const behind = n < text.length;
  useEffect(() => {
    if (!live && !behind) return;
    let raf = 0;
    const step = () => {
      let more = true;
      setN((cur) => {
        const left = len.current - cur;
        if (left <= 0) {
          if (!isLive.current) more = false;
          return cur;
        }
        return cur + Math.max(1, Math.ceil(left / 10));
      });
      if (more) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [live, behind]);
  // A hidden tab gets no animation frames: show everything that arrived, so nothing is held back on return.
  const shown = typeof document !== 'undefined' && document.hidden ? text.length : n;
  return (
    <>
      {/* The model marks emphasis with **stars**: shown as bold, never as literal stars. */}
      {text
        .slice(0, shown)
        .split('**')
        .map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}
      {(live || shown < text.length) && <span className="type-caret" aria-hidden />}
    </>
  );
}

/** The live row while the agent works: a pulsing grid, what it is doing, the seconds and the tokens so far. */
function Working({ act, he }: { act: Activity; he: boolean }) {
  const L = (h: string, e: string) => (he ? h : e);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 100);
    return () => clearInterval(id);
  }, []);
  const sec = (performance.now() - act.t0) / 1000;
  const tool = act.name ? (TOOL_WORDS[act.name] ? L(...TOOL_WORDS[act.name]) : act.name) : '';
  const label =
    act.state === 'waiting'
      ? L('שולח למודל…', 'Sending to the model…')
      : act.state === 'thinking'
        ? L('חושב…', 'Thinking…')
        : act.state === 'writing'
          ? L('כותב…', 'Writing…')
          : act.state === 'tool'
            ? L(`מכין: ${tool}`, `Preparing: ${tool}`)
            : L(`מבצע: ${tool}`, `Running: ${tool}`);
  return (
    <div className="agent-working" role="status">
      <span className="work-grid" aria-hidden>
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} style={{ animationDelay: `${((i % 3) + Math.floor(i / 3)) * 0.12}s` }} />
        ))}
      </span>
      <span className="work-label" dir="auto">
        {label}
      </span>
      <span className="work-meta" dir="ltr">
        {sec.toFixed(1)}s{act.out > 0 ? ` · ${act.out >= 1000 ? `${(act.out / 1000).toFixed(1)}k` : act.out} ${L('טוקנים', 'tokens')}` : ''}
      </span>
    </div>
  );
}

const SUGGEST_HE =['תסיר את השתיקות', 'תוסיף כתוביות בעברית', 'זום עדין על הפתיחה', 'כותרת "פרק 1" בסמן', 'תייצא לרילס'];
/** On the phone: what a person asks of a finished video, with nothing to place or select first. */
const PHONE_HE = ['כתוביות גדולות יותר', 'מוזיקה שקטה יותר', 'להוסיף כותרת בהתחלה', 'לחתוך את הסוף'];
const PHONE_EN = ['Bigger captions', 'Quieter music', 'Add a title at the start', 'Trim the ending'];
const SUGGEST_EN = ['Remove the silences', 'Add English captions', 'A gentle zoom on the opening', 'A "Chapter 1" title at the playhead', 'Export for Reels'];

/**
 * The AI agent, inside the editor. It edits the open project with the studio's own tools, so every change appears
 * on the timeline as it happens, and the user can keep editing by hand between messages.
 */
export function AgentTab({ phone = false }: { phone?: boolean }) {
  const project = useStore((s) => s.project)!;
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [key, setKey] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The user's last message (add-ons such as saved concepts react to corrections). */
  const [lastSent, setLastSent] = useState('');
  // Other parts of the screen (the scene tools under the video) hand a request to the assistant's box.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ text: string; send?: boolean }>).detail;
      if (!d?.text) return;
      setText(d.text);
      setTimeout(() => {
        const box = document.querySelector('.agent-input textarea') as HTMLTextAreaElement | null;
        box?.focus();
        box?.setSelectionRange(d.text.length, d.text.length);
      }, 30);
    };
    window.addEventListener('studio-ask', on);
    return () => window.removeEventListener('studio-ask', on);
  }, []);
  const owner = useMe((s) => s.owner);
  const [act, setAct] = useState<Activity | null>(null);
  const stop = useRef<AbortController | null>(null);
  /** The user cancelled the open plan: the next message tells the agent so. */
  const declined = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const changes = useReviewChanges();
  const reviewing = useStore((s) => !!s.review);
  const marks = useStore((s) => s.marks);
  const drawing = useStore((s) => s.drawing);
  const [showRules, setShowRules] = useState(false);
  const [newRule, setNewRule] = useState('');
  /** Voice note: recording, then being transcribed by the studio's own engine. */
  const [voice, setVoice] = useState<'' | 'rec' | 'text'>('');
  const rec = useRef<MediaRecorder | null>(null);
  const toggleVoice = async () => {
    if (voice === 'rec') return void rec.current?.stop();
    if (voice) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return useStore.getState().notify(L('אין גישה למיקרופון. צריך לאשר אותה בדפדפן.', 'No access to the microphone. Allow it in the browser.'));
    }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream);
    rec.current = r;
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setVoice('text');
      try {
        const res = await fetch(`/api/voice-note?lang=${isHe ? 'he' : 'en'}`, { method: 'POST', headers: { 'content-type': r.mimeType || 'audio/webm' }, body: new Blob(chunks, { type: r.mimeType || 'audio/webm' }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || res.statusText);
        if (data.text) setText((cur) => (cur.trim() ? `${cur.trim()} ${data.text}` : data.text));
        else useStore.getState().notify(L('לא נשמע דיבור בהקלטה', 'No speech was heard in the recording'));
      } catch (e: any) {
        useStore.getState().notify(String(e.message || e));
      }
      setVoice('');
    };
    r.start();
    setVoice('rec');
  };
  const saveRules = (rules: string[]) => void save({ rules });
  // The editor glows while the agent works, also between tools while the model thinks.
  useEffect(() => {
    agentFx.setThinking(busy);
    return () => agentFx.setThinking(false);
  }, [busy]);
  // Nothing left to review once the turn is over: close the review.
  useEffect(() => {
    if (reviewing && !busy && !changes.length) useStore.setState({ review: null, hoverChange: null });
  }, [reviewing, busy, changes.length]);

  const load = () =>
    fetch('/api/agent/settings')
      .then((r) => r.json())
      .then((s: Settings) => {
        setSettings(s);
      });
  useEffect(() => {
    void load();
    const on = () => void load();
    window.addEventListener('studio:connected', on);
    return () => window.removeEventListener('studio:connected', on);
  }, []);
  useEffect(() => void setItems([]), [project.id]);
  // Follow the conversation as it grows (also while a reply types itself out), unless the user scrolled up to read.
  const pinned = useRef(true);
  useEffect(() => {
    const el = log.current;
    if (!el) return;
    const onScroll = () => (pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60);
    const mo = new MutationObserver(() => pinned.current && el.scrollTo({ top: el.scrollHeight }));
    el.addEventListener('scroll', onScroll, { passive: true });
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => (el.removeEventListener('scroll', onScroll), mo.disconnect());
  }, [!!settings]);
  useEffect(() => {
    pinned.current = true;
    log.current?.scrollTo({ top: log.current.scrollHeight });
    // On the phone the page scrolls, and not the log.
    if (phone && items.length) log.current?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [items.length]);

  const provider = settings?.providers.find((p) => p.id === settings.provider);
  const ready = !!(settings && provider && (provider.keyless || provider.hasKey) && (settings.model || provider.defaultModel));
  const save = async (patch: Record<string, any>) => {
    const res = await fetch('/api/agent/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
    const data = await res.json();
    if (!res.ok) return useStore.getState().notify(data.error || 'Error');
    setSettings(data);
  };
  const loadModels = async () => {
    const res = await fetch('/api/agent/models');
    const data = await res.json();
    if (!res.ok) return useStore.getState().notify(data.error || 'Error');
    setModels(data);
  };

  /** runToken: a one-time code the server issued for this exact message (the user pressed Apply on a saved concept). */
  /** It failed: the words go back in the box, ready to send again or to copy to another agent. */
  const giveBack = (m: string) => {
    setFailed(true);
    setText((cur) => cur || m);
    // The reason from its first line, not the end of the card.
    setTimeout(() => {
      pinned.current = false;
      [...(log.current?.querySelectorAll('.msg-error') || [])].pop()?.scrollIntoView({ block: 'start' });
    }, 80);
  };
  const send = async (msg = text, approve = false, runToken = '') => {
    // Notes on the frame are a request by themselves: an empty message sends them.
    const hasNotes = !!useStore.getState().marks?.notes.length;
    const attachCount = pro?.agentAttachments?.count() || 0;
    const m = msg.trim() || (hasNotes ? L('תטפל בהערות שסימנתי על הפריים.', 'Please handle the notes I drew on the frame.') : attachCount ? L('צירפתי תמונה.', 'I attached an image.') : '');
    if (!m || busy) return;
    if (!ready) {
      // No key: the request goes on to an agent of theirs, copied as it is.
      if (owner) (document.querySelector('.agent-foot .copy-agent button') as HTMLButtonElement | null)?.click();
      else useStore.getState().notify(L('העוזר עוד לא מוכן אצלכם. כתבו למי שפתח לכם את הסטודיו.', 'The assistant is not ready for you yet. Write to whoever opened the studio for you.'));
      return;
    }
    setText('');
    setFailed(false);
    setLastSent(m);
    const attachments = pro?.agentAttachments?.take() || { ids: [], preview: '' };
    // The drawings go with this message: per moment, the strokes with their notes, the clips under them and a
    // picture of that frame (the stage visits each moment for a moment, then goes back to where it was).
    const moments = momentsOf(useStore.getState().marks);
    const shots: { t: number; strokes: Moment['strokes']; notes: string[]; items: string[]; image?: string }[] = [];
    if (moments.length) {
      const back = playback.time;
      useStore.getState().set({ noteEdit: null });
      let first = 1;
      for (const mo of moments.slice(0, 6)) {
        if (Math.abs(playback.time - mo.t) > 1e-3) {
          playback.seek(mo.t);
          await new Promise((r) => setTimeout(r, 450));
        }
        const shot = await captureFrame(mo, 1024, first);
        shots.push({ ...mo, items: shot.items, image: shot.image || undefined });
        first += mo.strokes.length;
      }
      if (Math.abs(playback.time - back) > 1e-3) playback.seek(back);
      useStore.getState().set({ marks: null, drawing: false });
    }
    // A new request instead of an answer replaces a plan still waiting.
    setItems((x) => [...x.map((it) => (it.kind === 'plan' && it.state === 'open' ? { ...it, state: approve ? ('approved' as const) : ('replaced' as const) } : it)), { kind: 'user', text: m, image: shots[0]?.image || attachments.preview || undefined, at: shots[0]?.t, notes: shots.flatMap((s) => s.notes) }]);
    const wasDeclined = declined.current;
    declined.current = false;
    setBusy(true);
    setAct({ state: 'waiting', out: 0, t0: performance.now() });
    await flushSave();
    const ctrl = new AbortController();
    stop.current = ctrl;
    try {
      const res = await fetch(`/api/projects/${project.id}/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: m, playhead: playback.time, selection: useStore.getState().selection, approve, ...(runToken ? { runToken } : {}), declined: wasDeclined, marks: shots.length ? shots : undefined, ...(attachments.ids.length ? { attachments: attachments.ids } : {}) }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || res.statusText);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === 'delta')
            setItems((x) => {
              const last = x[x.length - 1];
              return last?.kind === 'text' && last.live ? [...x.slice(0, -1), { ...last, text: last.text + e.text }] : [...x, { kind: 'text', text: String(e.text).replace(/^\s+/, ''), live: true }];
            });
          else if (e.type === 'text_end') setItems((x) => x.map((it) => (it.kind === 'text' && it.live ? { ...it, text: it.text.trimEnd(), live: false } : it)));
          else if (e.type === 'status') setAct((a) => a && { ...a, state: e.state, name: e.name });
          else if (e.type === 'usage') setAct((a) => a && { ...a, out: Number(e.out) || a.out });
          else if (e.type === 'text') setItems((x) => [...x, { kind: 'text', text: e.text }]);
          else if (e.type === 'tool') (setItems((x) => [...x, { kind: 'tool', name: e.name, input: e.input }]), setAct((a) => a && { ...a, state: 'running', name: e.name }));
          else if (e.type === 'result')
            setItems((x) => {
              const out = [...x];
              for (let i = out.length - 1; i >= 0; i--) {
                const it = out[i];
                if (it.kind === 'tool' && it.name === e.name && it.ok === undefined) {
                  out[i] = { ...it, ok: e.ok, blocked: !!e.blocked, preview: e.preview };
                  break;
                }
              }
              return out;
            });
          else if (e.type === 'error') (setItems((x) => [...x, { kind: 'error', text: e.error }]), giveBack(m));
          else if (e.type === 'rule') setItems((x) => [...x, { kind: 'rule', rule: String(e.rule), state: 'open' }]);
          else if (e.type === 'plan') setItems((x) => [...x, { kind: 'plan', summary: e.summary, steps: e.steps, state: 'open' }]);
          else if ((e.type === 'start' || e.type === 'done') && e.snapshot) void useStore.getState().startReview(e.snapshot);
        }
      }
    } catch (e: any) {
      if (!ctrl.signal.aborted) (setItems((x) => [...x, { kind: 'error', text: String(e.message || e) }]), giveBack(m));
    } finally {
      // The agent's last edits may still be on their way through the live updates: load them before the turn
      // counts as over, or the review would look empty and close.
      await useStore.getState().reload().catch(() => {});
      setItems((x) => x.map((it) => (it.kind === 'text' && it.live ? { ...it, live: false } : it)));
      setAct(null);
      setBusy(false);
      stop.current = null;
    }
  };
  const answerPlan = (plan: Item & { kind: 'plan' }, state: 'approved' | 'declined') => {
    if (state === 'approved') return void send(L('מאושר, קדימה.', 'Approved, go ahead.'), true);
    declined.current = true;
    setItems((x) => x.map((it) => (it === plan ? { ...plan, state } : it)));
  };
  const reset = async () => {
    stop.current?.abort();
    await fetch(`/api/projects/${project.id}/chat`, { method: 'DELETE' });
    setItems([]);
  };

  if (!settings) return <div className="tab-body" />;
  return (
    <div className="tab-body agent-tab">
      <div className="engine-row">
        <span className={`engine-chip${ready ? '' : ' warn'}`}>
          <Bot size={14} />
          <span title={owner && provider ? `${provider.label} · ${settings.model || provider.defaultModel}` : undefined}>{ready ? L('העוזר מחובר', 'The assistant is connected') : L('העוזר עוד לא מחובר', 'The assistant is not connected yet')}</span>
        </span>
        <button className="mini" hidden={!owner} onClick={() => setShowSettings(!showSettings)} aria-expanded={showSettings} title={L('הגדרות הסוכן', 'Agent settings')} aria-label={L('הגדרות הסוכן', 'Agent settings')}>
          <Settings2 size={15} />
        </button>
        <button className={`mini rules-btn${showRules ? ' active' : ''}`} onClick={() => setShowRules(!showRules)} aria-expanded={showRules} title={L('כללים קבועים לסוכן', 'Standing rules for the agent')} aria-label={L('כללים קבועים לסוכן', 'Standing rules for the agent')}>
          <Pin size={14} />
          {settings.rules.length > 0 && <b>{settings.rules.length}</b>}
        </button>
        <button className="mini" onClick={reset} disabled={!items.length} title={L('שיחה חדשה', 'New chat')} aria-label={L('שיחה חדשה', 'New chat')}>
          <RotateCcw size={15} />
        </button>
      </div>

      {showRules && (
        <div className="engine-box rules-box" role="region" aria-label={L('כללים קבועים', 'Standing rules')}>
          <strong>{L('כללים קבועים', 'Standing rules')}</strong>
          <p className="hint">{L('הסוכן שומר עליהם בכל עריכה ובכל פרויקט. אפשר גם להגיד לו "מעכשיו תמיד..." או "אף פעם אל...", והוא יוסיף כלל לבד.', 'The agent keeps to them in every edit and project. You can also tell it "from now on always…" or "never…", and it adds the rule itself.')}</p>
          {settings.rules.map((r, i) => (
            <div key={i} className="rule-row">
              <span dir="auto">{r}</span>
              <button className="mini" onClick={() => saveRules(settings.rules.filter((_, j) => j !== i))} aria-label={L('מחיקת הכלל', 'Delete the rule')} title={L('מחיקת הכלל', 'Delete the rule')}>
                <X size={13} />
              </button>
            </div>
          ))}
          <form
            className="replace-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newRule.trim()) return;
              saveRules([...settings.rules, newRule.trim()]);
              setNewRule('');
            }}
          >
            <input dir="auto" value={newRule} onChange={(e) => setNewRule(e.target.value)} placeholder={L('למשל: אף פעם לא אותו אפקט קול פעמיים', 'e.g. Never use the same sound effect twice')} />
            <button className="mini" type="submit" disabled={!newRule.trim()} aria-label={L('הוספה', 'Add')} title={L('הוספה', 'Add')}>
              <Check size={15} />
            </button>
          </form>
        </div>
      )}

      {showSettings && (
        <div className="engine-box agent-settings-sheet" role="dialog" aria-label={L('הגדרות הסוכן', 'Agent settings')}>
          <div className="sheet-head">
            <strong>{L('חיבור מודל לסוכן', 'Connect a model')}</strong>
            <button className="mini" onClick={() => setShowSettings(false)} title={L('סגירה', 'Close')} aria-label={L('סגירה', 'Close')}>
              <X size={15} />
            </button>
          </div>
          <label className="select">
            <span>{L('ספק', 'Provider')}</span>
            <select value={settings.provider} onChange={(e) => (setModels([]), setKey(''), void save({ provider: e.target.value }))}>
              {settings.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                  {p.hasKey ? ' ✓' : ''}
                </option>
              ))}
            </select>
          </label>
          {provider && !provider.keyless && (
            <label className="select">
              <span>
                {L('מפתח API', 'API key')} {provider.hasKey && <em dir="ltr">({provider.keyHint})</em>}
              </span>
              <div className="replace-row">
                <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={provider.hasKey ? L('להחלפת המפתח', 'Replace the key') : L('הדביקו מפתח', 'Paste a key')} />
                <button className="mini" disabled={!key.trim()} onClick={() => (void save({ key }), setKey(''))} title={L('שמירה', 'Save')} aria-label={L('שמירה', 'Save')}>
                  <Check size={15} />
                </button>
              </div>
              {provider.keyUrl && (
                <a className="link-btn" href={provider.keyUrl} target="_blank" rel="noreferrer">
                  {L('איפה משיגים מפתח', 'Where to get a key')}
                </a>
              )}
            </label>
          )}
          {provider && (provider.local || provider.id === 'custom') && (
            <label className="select">
              <span>{L('כתובת השרת', 'Server address')}</span>
              <input className="text-input" dir="ltr" defaultValue={settings.baseUrl} placeholder={provider.id === 'custom' ? 'http://127.0.0.1:8000/v1' : L('ברירת מחדל', 'default')} onBlur={(e) => void save({ baseUrl: e.target.value })} />
            </label>
          )}
          {!!settings.thinkers?.length && (
            <label className="select">
              <span>{L('מי חושב בעריכה האוטומטית', 'Who thinks in automatic edits')}</span>
              <select value={settings.think || 'key'} onChange={(e) => void save({ think: e.target.value })}>
                <option value="key">{L('המפתח שלמעלה', 'The key above')}</option>
                {settings.thinkers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {L(`${t.label} שלי, במחשב הזה`, `My ${t.label}, on this computer`)}
                  </option>
                ))}
              </select>
              {settings.think && settings.think !== 'key' && (
                <small>
                  {settings.think === 'copilot'
                    ? L('בלי מפתח, על חשבון הקרדיטים של Copilot. התמלול ותמונות מהסרטון נשלחים ל-GitHub. הצ׳אט כאן ממשיך לעבוד עם המפתח.', 'No key: it uses your Copilot credits. The transcript and pictures from the video go to GitHub. The chat here still uses the key.')
                    : L('בלי מפתח, בחשבון ה-ChatGPT שלך. התמלול ותמונות מהסרטון נשלחים ל-OpenAI. הצ׳אט כאן ממשיך לעבוד עם המפתח.', 'No key: it uses your ChatGPT account. The transcript and pictures from the video go to OpenAI. The chat here still uses the key.')}
                </small>
              )}
            </label>
          )}
          <label className="select">
            <span>{L('תוכנית לפני עריכה', 'Plan before editing')}</span>
            <select value={settings.planMode} onChange={(e) => void save({ planMode: e.target.value })}>
              <option value="big">{L('רק לפני עריכה גדולה (מומלץ)', 'Only before big edits (recommended)')}</option>
              <option value="always">{L('תמיד, לפני כל שינוי', 'Always, before any change')}</option>
              <option value="off">{L('אף פעם', 'Never')}</option>
            </select>
          </label>
          <label className="select">
            <span>{L('מודל', 'Model')}</span>
            <div className="replace-row">
              <input dir="ltr" list="agent-models" defaultValue={settings.model} key={settings.provider} placeholder={provider?.defaultModel || L('שם המודל', 'model name')} onBlur={(e) => void save({ model: e.target.value })} />
              <button className="mini" onClick={loadModels} title={L('טעינת רשימת המודלים', 'Load the model list')} aria-label={L('טעינת רשימת המודלים', 'Load the model list')}>
                <ChevronDown size={15} />
              </button>
            </div>
            <datalist id="agent-models">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <p className="hint">{L('המפתח נשמר רק במחשב הזה. הסוכן עורך עם אותם כלים של ה-MCP, וכל שינוי מופיע בעורך מיד.', 'The key stays on this computer. The agent edits with the same tools as the MCP server, and every change shows up in the editor at once.')}</p>
          {ready && (
            <button className="pill sm strong" onClick={() => setShowSettings(false)}>
              <Check size={14} /> {L('מוכן, לצ׳אט', 'Ready, back to the chat')}
            </button>
          )}
        </div>
      )}

      {pro?.ConceptsBar && ready && !phone && <pro.ConceptsBar busy={busy} lastUserText={lastSent} send={(m, o) => send(m, false, o.runToken)} />}
      <div className="agent-log" ref={log} aria-live="polite">
        {!items.length && !ready && (
          <div className="agent-connect">
            <Sparkles size={22} />
            <strong>{L('צ׳אט עם סוכן שעורך בשבילכם', 'Chat with an agent that edits for you')}</strong>
            <p>{L('כותבים בשפה רגילה, למשל "תסיר את השתיקות ותוסיף כתוביות", והסרטון נערך מול העיניים.', 'Write in plain words, for example "remove the silences and add captions", and the video is edited while you watch.')}</p>
            {owner ? (
              <>
                <p>
                  <b>{L('יש לכם Claude, Codex או סוכן אחר? ', 'You have Claude, Codex or another agent? ')}</b>
                  {L('כותבים למטה מה לעשות, מעתיקים ומדביקים אצלו. בלי מפתח.', 'Write below what to do, copy it and paste it there. No key needed.')}
                </p>
                <button className="pill" onClick={() => openSetup('ai')}>
                  <KeyRound size={16} /> {L('לחבר AI לסטודיו', 'Connect an AI to the studio')}
                </button>
              </>
            ) : (
              <p>{L('זה עוד לא מוכן אצלכם. כתבו למי שפתח לכם את הסטודיו.', 'This is not ready for you yet. Write to whoever opened the studio for you.')}</p>
            )}
          </div>
        )}
        {!items.length && ready && (
          <div className="agent-empty">
            <p className="hint">{phone ? L('כותבים במילים מה לשנות, והסרטון משתנה.', 'Write what to change in your own words, and the video changes.') : L('בקשו עריכה במילים. אפשר לעצור בכל רגע ולהמשיך לערוך ידנית.', 'Ask for an edit in plain words. Stop at any moment and carry on by hand.')}</p>
            <div className="chip-row wrap">
              {(phone ? (isHe ? PHONE_HE : PHONE_EN) : isHe ? SUGGEST_HE : SUGGEST_EN).map((s) => (
                <button key={s} className="chip-btn" onClick={() => void send(s)} disabled={!ready || busy}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {items.map((it, i) =>
          it.kind === 'user' ? (
            <div key={i} className="msg msg-user" dir="auto">
              {it.image && <img className="msg-shot" src={it.image} alt={L('הפריים עם הסימון', 'The frame with the drawing')} />}
              {it.at != null && (
                <span className="msg-mark" dir="ltr">
                  <PenLine size={12} /> {fmtTime(it.at)}
                </span>
              )}
              {it.text}
              {!!it.notes?.some(Boolean) && (
                <ol className="msg-notes">
                  {it.notes.map((n, k) => (
                    <li key={k} dir="auto">
                      {n || L('(בלי הערה)', '(no note)')}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : it.kind === 'text' ? (
            <div key={i} className="msg msg-ai" dir="auto">
              <StreamText text={it.text} live={it.live} />
            </div>
          ) : it.kind === 'plan' ? (
            <section key={i} className={`plan-card plan-${it.state}`} aria-label={L('התוכנית של הסוכן', "The agent's plan")}>
              <header>
                <ListChecks size={15} />
                <strong>{L('תוכנית לאישור', 'Plan to approve')}</strong>
                {it.state !== 'open' && <span className="plan-state">{it.state === 'approved' ? L('אושרה', 'Approved') : it.state === 'declined' ? L('בוטלה', 'Cancelled') : L('הוחלפה בבקשה חדשה', 'Replaced by a new request')}</span>}
              </header>
              {it.summary && (
                <p className="plan-summary" dir="auto">
                  {it.summary}
                </p>
              )}
              <ol>
                {it.steps.map((st, n) => (
                  <li key={n} dir="auto">
                    {st}
                  </li>
                ))}
              </ol>
              {it.state === 'open' && (
                <>
                  <div className="plan-actions">
                    <button className="pill-white" disabled={busy} onClick={() => answerPlan(it, 'approved')}>
                      <Play size={13} /> {L('לאשר ולבצע', 'Approve and run')}
                    </button>
                    <button className="pill-ghost" disabled={busy} onClick={() => answerPlan(it, 'declined')}>
                      <X size={13} /> {L('ביטול', 'Cancel')}
                    </button>
                  </div>
                  <p className="hint">{L('או כתבו למטה מה לשנות בתוכנית.', 'Or write below what to change in it.')}</p>
                </>
              )}
            </section>
          ) : it.kind === 'rule' ? (
            <section key={i} className={`plan-card rule-card plan-${it.state === 'saved' ? 'approved' : it.state === 'declined' ? 'declined' : 'open'}`} aria-label={L('כלל קבוע לאישור', 'A standing rule to approve')}>
              <header>
                <Pin size={15} />
                <strong>{L('לשמור ככלל קבוע?', 'Save as a standing rule?')}</strong>
                {it.state !== 'open' && <span className="plan-state">{it.state === 'saved' ? L('נשמר', 'Saved') : L('לא נשמר', 'Not saved')}</span>}
              </header>
              <p className="plan-summary" dir="auto">
                {it.rule}
              </p>
              {it.state === 'open' && (
                <div className="plan-actions">
                  <button
                    className="pill-white"
                    onClick={() => {
                      saveRules([...(settings?.rules || []), it.rule]);
                      setItems((x) => x.map((y) => (y === it ? { ...it, state: 'saved' as const } : y)));
                    }}
                  >
                    <Check size={13} /> {L('לשמור', 'Save')}
                  </button>
                  <button className="pill-ghost" onClick={() => setItems((x) => x.map((y) => (y === it ? { ...it, state: 'declined' as const } : y)))}>
                    <X size={13} /> {L('לא', 'No')}
                  </button>
                </div>
              )}
            </section>
          ) : it.kind === 'error' ? (
            <div key={i} className="msg msg-error">
              <ErrorNote error={it.text} />
            </div>
          ) : (
            <details key={i} className={`tool-call${it.blocked ? ' blocked' : it.ok === false ? ' bad' : ''}`}>
              <summary dir="ltr">
                {it.ok === undefined ? <Loader2 className="spin" size={13} /> : it.blocked ? <Lock size={13} /> : it.ok ? <Check size={13} /> : <X size={13} />}
                <Wrench size={12} />
                <span dir="auto">{toolLabel(it.name, isHe)}</span>
              </summary>
              <pre dir="ltr">{`${it.name}\n${JSON.stringify(it.input, null, 1)}`}</pre>
              {it.preview && <pre dir="ltr">{it.preview}</pre>}
            </details>
          ),
        )}
        {busy && act && <Working act={act} he={isHe} />}
      </div>

      <ReviewCard changes={changes} busy={busy} />
      <SendToAgent text={text} onSent={() => setText('')} />

      {(marks || drawing) && (
        <div className={`mark-chip${marks ? ' has' : ''}`}>
          <PenLine size={14} />
          <span>
            {marks
              ? L(`${marks.notes.length} הערות על הפריים יישלחו עם ההודעה הבאה`, `${marks.notes.length} notes on the frame go with your next message`)
              : L('מציירים על הפריים: מקיפים מה לשנות, ותיבה נפתחת לכתוב מה לעשות שם', 'Drawing on the frame: circle what to change, and a box opens to write what to do there')}
          </span>
          {drawing && (
            <button className="link-btn" onClick={() => useStore.getState().set({ drawing: false, noteEdit: null })}>
              {L('סיום', 'Done')}
            </button>
          )}
          {marks && (
            <button className="mini" onClick={() => useStore.getState().set({ marks: null, noteEdit: null })} aria-label={L('מחיקת כל ההערות', 'Clear all the notes')} title={L('מחיקת כל ההערות', 'Clear all the notes')}>
              <X size={13} />
            </button>
          )}
        </div>
      )}
      {/* The notes, numbered like on the frame, like comments on a document: a click jumps to its moment. */}
      {!!marks?.notes.length && (
        <ol className="note-list">
          {marks.notes
            .map((n, i) => ({ n, i }))
            .sort((a, b) => a.n.t - b.n.t || a.i - b.i)
            .map(({ n }, k) => (
              <li key={n.id}>
                <button className="note-go" onClick={() => (playback.pause(), playback.seek(n.t), useStore.getState().set({ noteEdit: n.id }))} title={L('לפתוח את ההערה', 'Open the note')}>
                  <b>{k + 1}</b>
                  <span dir="auto">{n.text || L('(בלי הערה, לחצו לכתוב)', '(no note, click to write)')}</span>
                  <small dir="ltr">{fmtTime(n.t)}</small>
                </button>
                <button
                  className="mini"
                  onClick={() => {
                    const rest = marks.notes.filter((x) => x.id !== n.id);
                    useStore.getState().set({ marks: rest.length ? { notes: rest } : null, noteEdit: null });
                  }}
                  aria-label={L('מחיקת ההערה', 'Delete the note')}
                  title={L('מחיקת ההערה', 'Delete the note')}
                >
                  <X size={13} />
                </button>
              </li>
            ))}
        </ol>
      )}

      {pro?.AgentAttach && <pro.AgentAttach />}
      <div className="agent-foot">
        <CopyForAgent projectId={project.id} request={text} main={!ready || failed} />
      <div className="agent-input">
        {pro?.AgentAttach && <pro.AgentAttach button />}
        <button
          className={`send-btn mic-btn${voice === 'rec' ? ' rec' : ''}`}
          onClick={() => void toggleVoice()}
          disabled={voice === 'text'}
          title={voice === 'rec' ? L('עצירה ותמלול', 'Stop and transcribe') : L('הודעה קולית', 'Voice note')}
          aria-label={voice === 'rec' ? L('עצירה ותמלול', 'Stop and transcribe') : L('הודעה קולית', 'Voice note')}
        >
          {voice === 'text' ? <Loader2 className="spin" size={16} /> : voice === 'rec' ? <Square size={14} fill="currentColor" /> : <Mic size={16} />}
        </button>
        <textarea
          dir={text ? 'auto' : isHe ? 'rtl' : 'ltr'}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), void send())}
          placeholder={phone && ready ? L('מה לשנות בסרטון?', 'What should change in the video?') : ready ? L('מה לשנות בסרטון?', 'What should change in the video?') : L('מה לעשות בסרטון?', 'What should be done with the video?')}
        />
        {busy ? (
          <button className="send-btn" onClick={() => stop.current?.abort()} title={L('עצירה', 'Stop')} aria-label={L('עצירה', 'Stop')}>
            <Square size={16} />
          </button>
        ) : (
          <button className="send-btn" hidden={!ready} onClick={() => void send()} disabled={!text.trim() && !marks?.notes.length} title={L('שליחה', 'Send')} aria-label={L('שליחה', 'Send')}>
            <Send size={16} />
          </button>
        )}
      </div>
      </div>
    </div>
  );
}
