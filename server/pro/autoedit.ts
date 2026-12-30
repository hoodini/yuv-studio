// PRO: "edit it for me". One button for any upload: it looks at what is in the project and runs the right automatic
// edit with the creator's taste (server/pro/taste.ts):
//   - many clips and photos (a trip, an event, a day)   -> the auto reel: one fast story with narration and music
//   - one long talk (a Torah class, a lecture, a podcast) -> clips ready to post, as many strong ones as it holds
//   - one short talk (a minute or two to the camera)     -> one polished clip of it
//   - nothing but a prompt ("a video about the new phone") -> a story from official footage the studio fetches (broll.ts)
// The plan is shown before it runs (what it found, what it will make), and the result says where to look.
import { cleanChoice, lengthFromText } from '../../shared/destinations';
import { shapeFromText } from '../../shared/shape';
import { voiceConfig } from '../settings';
import { currentMember } from '../who';
import type { Asset, Project } from '../../shared/types';
import { addMediaClip } from '../../shared/ops';
import { loadProject, mutate } from '../store';
import { cleanReelOptions } from './reel';
import { cleanShortsOptions } from './shorts';
import { getHouse } from './house';
import { getTaste } from './taste';
import { narratorReady } from './narrator';

export type AutoKind = 'reel' | 'clips' | 'polish' | 'prompt';
export interface AutoPlan {
  kind: AutoKind;
  /** What was found, for the creator. */
  media: { videos: number; images: number; seconds: number };
  /** The talk, for clips and polish. */
  main?: { assetId: string; name: string; duration: number; /** Filmed sideways. */ wide: boolean };
  why: { he: string; en: string };
  /** Someone speaks in it for a while: a narration over them is not wanted unless it is asked for. */
  speaks?: boolean;
}

const studioMade = (a: Asset) => /^(VO|SFX|FX|Music|Credit|Logo|Card) · /.test(a.name);
/** At least this long, one talk becomes several clips; shorter, it is polished as one. */
const LONG_TALK = 150;
/** Past this, one video of a talk is its strongest part and not all of it. */
const WHOLE_TALK = 600;
/** Under this, there is only one clip in it, whatever was asked. */
const SHORTEST_TALK = 30;

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
/**
 * `want`: what the person asked for: 'one' (this video, edited), 'clips' (several short ones), 'reel' (one story from
 * many clips and photos). It wins over the guess, with one exception: a single video in which someone speaks is never
 * made into a 'reel', which mutes it and tells the story in its own words (29.12.2026: 46 of 48 pieces of a
 * three-minute talk came back silent). About the rest:
 * a 40-second lecture under "clips from a talk" used to come back as one polished clip without a word.
 */
export function autoPlan(p: Project, want?: string, /** A narration was asked for in so many words: it tells the story instead of the voice in the footage. */ narrated = false): AutoPlan {
  const media = p.assets.filter((a) => (a.kind === 'video' || a.kind === 'image') && !studioMade(a) && !a.alpha && !a.broll);
  const videos = media.filter((a) => a.kind === 'video');
  const images = media.filter((a) => a.kind === 'image');
  const seconds = Math.round(videos.reduce((s, a) => s + a.duration, 0));
  const info = { videos: videos.length, images: images.length, seconds };
  // Nothing uploaded: the video is made from a prompt alone, with footage the studio goes and gets.
  if (!media.length) return { kind: 'prompt', media: info, why: { he: 'אין חומרי גלם: כתבו על מה הסרטון, והסטודיו יביא צילומים רשמיים של הנושא, יכתוב את הסיפור ויערוך.', en: 'No footage: write what the video is about, and the studio fetches official footage of the subject, writes the story and edits it.' } };
  // A talk: the longest video with sound, when it carries the project (most of what was filmed) and is long enough
  // to say something. Otherwise it is material for a reel.
  const talk = [...videos].filter((a) => a.hasAudio).sort((a, b) => b.duration - a.duration)[0];
  const alone = videos.length === 1 && !images.length;
  const isTalk = !narrated && !!talk && talk.duration >= 10 && (want === 'clips' || want === 'one' || alone || (want !== 'reel' && talk.duration >= 20 && (media.length <= 2 || talk.duration >= 0.8 * seconds)));
  if (!isTalk)
    return { kind: 'reel', media: info, speaks: !!talk && talk.duration >= 20, why: { he: `${count(videos.length, 'סרטון אחד', 'סרטונים')}${images.length ? ` ו${images.length === 1 ? 'תמונה אחת' : `-${images.length} תמונות`}` : ''}: יוצא סרטון אחד מהיר עם סיפור.`, en: `${videos.length} ${videos.length === 1 ? 'clip' : 'clips'}${images.length ? ` and ${images.length} ${images.length === 1 ? 'photo' : 'photos'}` : ''}: one fast video with a story.` } };
  const main = { assetId: talk.id, name: talk.name, duration: Math.round(talk.duration), wide: (talk.width || 0) > (talk.height || 0) };
  if (want === 'one' || want === 'reel')
    return { kind: 'polish', media: info, main, why: talk.duration > WHOLE_TALK ? { he: `מתוך ${Math.round(talk.duration / 60)} דקות של דיבור יוצא סרטון אחד, מהחלק הכי חזק.`, en: `One video from the strongest part of a ${Math.round(talk.duration / 60)}-minute talk.` } : { he: 'סרטון אחד, בקול שלך, בלי החלקים המיותרים.', en: 'One video, in your own voice, without the parts it does not need.' } };
  if (want === 'clips' && talk.duration < SHORTEST_TALK)
    return { kind: 'polish', media: info, main, why: { he: `ההקלטה באורך ${main.duration} שניות: קצרה מדי לכמה סרטונים, אז יוצא ממנה סרטון אחד ערוך.`, en: `The recording is ${main.duration} seconds long: too short for several videos, so it becomes one edited video.` } };
  if (want === 'clips' && talk.duration < LONG_TALK)
    return { kind: 'clips', media: info, main, why: { he: `הקלטה של ${main.duration} שניות: סרטונים קצרים מהרגעים החזקים שבה. מהקלטה ארוכה יותר יוצאים יותר סרטונים.`, en: `A ${main.duration}-second recording: short clips of its strongest moments. A longer recording gives more clips.` } };
  if (talk.duration >= LONG_TALK)
    return { kind: 'clips', media: info, main, why: { he: `דיבור של ${Math.round(talk.duration / 60)} דקות: כל רגע חזק הופך לסרטון קצר ומוכן.`, en: `A ${Math.round(talk.duration / 60)}-minute talk: clips ready to post, as many strong ones as it holds.` } };
  return { kind: 'polish', media: info, main, why: { he: 'מדברים כאן כמה עשרות שניות: מתאים לסרטון אחד ערוך.', en: 'A short talk to the camera: right for one edited video.' } };
}

/** The creator's own voice can speak: a service is connected and a voice was chosen. */
export const voiceReady = () => {
  const v = voiceConfig();
  return !!v.apiKey && !!v.voiceId && !currentMember();
};

/** What the person switched on or off for this one edit. Unset = the creator's taste. */
export interface AutoChoices {
  /** Pauses and fillers out. */
  silences?: boolean;
  /** Cut to the essence, opened with the strongest sentence. false = everything that was said stays, in its order. */
  shorten?: boolean;
  music?: boolean;
  /** Effects, stickers, graphics and their sounds. */
  effects?: boolean;
  captions?: boolean;
  /** false: no brand at all, also not the default one's logo and closing name. */
  brand?: boolean;
}
export const autoChoices = (b: any): AutoChoices => Object.fromEntries((['silences', 'shorten', 'music', 'effects', 'captions', 'brand'] as const).filter((k) => typeof b?.[k] === 'boolean').map((k) => [k, b[k]]));

/** The request for the chosen engine, with the creator's taste and the optional context. */
export function autoRequest(projectId: string, plan: AutoPlan, b: { context?: string; aspect?: string; ui?: string; follow?: string; brandId?: string; dest?: string; /** Seconds; 0 = as long as the material holds up. */ length?: number; /** Pictures of what is said. */ broll?: boolean; /** The other videos and photos in the project over the talk; false leaves them out. */ own?: boolean; /** Over many clips: who tells the story. */ narration?: 'none' | 'mine' | 'record' } & AutoChoices) {
  const taste = getTaste();
  // The words count too: an agent (or an old window) that sends no shape, and a request that says "9:16".
  const aspect = b.aspect === '16:9' || b.aspect === '9:16' ? b.aspect : shapeFromText(b.context || '') || '9:16';
  const ui = b.ui === 'en' ? 'en' : 'he';
  // How long: chosen, or written in their words, or the usual for the material.
  const chosen = cleanChoice(b);
  const asked = b.length !== undefined || b.dest ? chosen.length : (lengthFromText(b.context || '') ?? undefined);
  const most = chosen.dest?.max || 900;
  // The customer's house style: whose name closes the video, the end card, how calm it is. The person's own choice
  // in the window (follow) wins over the saved one.
  const house = b.brandId ? getHouse(b.brandId) : undefined;
  if (house && typeof b.follow !== 'string' && typeof house.follow === 'string') b = { ...b, follow: house.follow };
  if (plan.kind === 'reel' || plan.kind === 'prompt') {
    const tells = b.narration || (plan.speaks ? 'none' : taste.narration);
    const p = loadProject(projectId);
    const assets = p.assets.filter((a) => (a.kind === 'video' || a.kind === 'image' || a.kind === 'audio') && !studioMade(a) && !a.alpha && !a.broll).map((a) => a.id);
    return {
      kind: 'reel' as const,
      options: cleanReelOptions({
        aspect,
        // A story as long as the material can carry: 90 s from a few minutes of footage, up to 180 from more.
        length: asked ? asked : asked === 0 ? (plan.media.seconds + plan.media.images * 2 < 240 ? Math.min(180, most) : most < 480 ? most : 'long') : plan.kind === 'prompt' || plan.media.seconds + plan.media.images * 2 < 240 ? 90 : 180,
        ...(asked ? { exact: true } : {}),
        // Without a voice that works the story is told in text on the screen: it used to fail after all the work.
        narration: { on: tells === 'record' || (tells === 'mine' && (voiceReady() || (plan.kind === 'prompt' && narratorReady()))), voice: tells === 'record' ? 'record' : 'mine', lang: ui },
        captions: b.captions !== false,
        ...(typeof b.music === 'boolean' ? { beat: b.music } : {}),
        ...(typeof b.effects === 'boolean' ? { fx: b.effects, sfx: b.effects } : {}),
        ...(b.brand === false ? { logo: false, follow: false } : {}),
        cta: { on: false },
        context: b.context || '',
        ui,
        assets,
        ...(typeof b.broll === 'boolean' ? { broll: b.broll } : {}),
        ...(typeof b.follow === 'string' && b.brand !== false ? { follow: b.follow || false } : {}),
      }),
    };
  }
  // A talk: on the timeline first (an import may have left it only in the media).
  const p = loadProject(projectId);
  if (!p.tracks.some((t) => t.clips.some((c) => c.assetId === plan.main!.assetId)))
    mutate(projectId, (d) => void addMediaClip(d, plan.main!.assetId, {}), 'auto');
  return {
    kind: 'clips' as const,
    options: cleanShortsOptions({
      count: plan.kind === 'polish' ? 1 : 0,
      // A short talk is one story: all of it, start to end (only fillers and pauses out).
      whole: plan.kind === 'polish' && plan.main!.duration <= WHOLE_TALK,
      talk: plan.main!.assetId,
      pace: house?.pace === 'calm' ? 'calm' : 'fast',
      ...(asked && plan.kind === 'polish' ? { fitLength: true } : {}),
      maxSec: asked ? asked : asked === 0 && plan.kind === 'polish' ? Math.min(most, Math.max(90, Math.round(plan.main!.duration))) : plan.kind === 'polish' ? 90 : plan.main!.duration < 90 ? 30 : plan.main!.duration < LONG_TALK ? 45 : 60,
      aspect,
      style: house?.style || 'auto',
      focus: b.context || '',
      ui,
      ...(typeof b.follow === 'string' ? { follow: b.follow } : {}),
      ...(b.brandId ? { brandId: b.brandId, endCard: !!house?.endCard, ...(house?.fx ? { fx: house.fx } : {}), ...(house?.words?.length ? { words: house.words } : {}), ...(house?.broll === 'on' ? { broll: true } : house?.broll === 'off' ? { broll: false } : {}) } : {}),
      ...(typeof b.broll === 'boolean' ? { broll: b.broll } : {}),
      ...(b.own === false ? { own: false } : {}),
      ...(b.captions === false ? { captions: false } : {}),
      ...(b.silences === false ? { tighten: false } : {}),
      ...(b.shorten === false ? { keep: true } : {}),
      ...(typeof b.music === 'boolean' ? { music: b.music } : {}),
      ...(b.effects === false ? { fx: 'off' } : b.effects === true && house?.fx === 'off' ? { fx: 'light' } : {}),
      ...(b.brand === false ? { logo: false, follow: '' } : {}),
    }),
  };
}
