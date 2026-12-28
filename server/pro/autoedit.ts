// PRO: "edit it for me". One button for any upload: it looks at what is in the project and runs the right automatic
// edit with the creator's taste (server/pro/taste.ts):
//   - many clips and photos (a trip, an event, a day)   -> the auto reel: one fast story with narration and music
//   - one long talk (a Torah class, a lecture, a podcast) -> clips ready to post, as many strong ones as it holds
//   - one short talk (a minute or two to the camera)     -> one polished clip of it
//   - nothing but a prompt ("a video about the new phone") -> a story from official footage the studio fetches (broll.ts)
// The plan is shown before it runs (what it found, what it will make), and the result says where to look.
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
}

const studioMade = (a: Asset) => /^(VO|SFX|FX|Music|Credit|Logo|Card) · /.test(a.name);
/** At least this long, one talk becomes several clips; shorter, it is polished as one. */
const LONG_TALK = 150;
/** Under this, there is only one clip in it, whatever was asked. */
const SHORTEST_TALK = 30;

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
/**
 * `want`: what the person asked for on the home screen (one video, or clips from a talk). It wins over the guess:
 * a 40-second lecture under "clips from a talk" used to come back as one polished clip without a word.
 */
export function autoPlan(p: Project, want?: string): AutoPlan {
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
  const isTalk = want !== 'reel' && !!talk && (want === 'clips' || talk.duration >= 20 && (media.length <= 2 || talk.duration >= 0.8 * seconds));
  if (!isTalk)
    return { kind: 'reel', media: info, why: { he: `${count(videos.length, 'סרטון אחד', 'סרטונים')}${images.length ? ` ו${images.length === 1 ? 'תמונה אחת' : `-${images.length} תמונות`}` : ''}: יוצא סרטון אחד מהיר עם סיפור.`, en: `${videos.length} ${videos.length === 1 ? 'clip' : 'clips'}${images.length ? ` and ${images.length} ${images.length === 1 ? 'photo' : 'photos'}` : ''}: one fast video with a story.` } };
  const main = { assetId: talk.id, name: talk.name, duration: Math.round(talk.duration), wide: (talk.width || 0) > (talk.height || 0) };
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

/** The request for the chosen engine, with the creator's taste and the optional context. */
export function autoRequest(projectId: string, plan: AutoPlan, b: { context?: string; aspect?: string; ui?: string; follow?: string; brandId?: string }) {
  const taste = getTaste();
  const ui = b.ui === 'en' ? 'en' : 'he';
  // The customer's house style: whose name closes the video, the end card, how calm it is. The person's own choice
  // in the window (follow) wins over the saved one.
  const house = b.brandId ? getHouse(b.brandId) : undefined;
  if (house && typeof b.follow !== 'string' && typeof house.follow === 'string') b = { ...b, follow: house.follow };
  if (plan.kind === 'reel' || plan.kind === 'prompt') {
    const p = loadProject(projectId);
    const assets = p.assets.filter((a) => (a.kind === 'video' || a.kind === 'image' || a.kind === 'audio') && !studioMade(a) && !a.alpha && !a.broll).map((a) => a.id);
    return {
      kind: 'reel' as const,
      options: cleanReelOptions({
        aspect: b.aspect === '16:9' ? '16:9' : '9:16',
        // A story as long as the material can carry: 90 s from a few minutes of footage, up to 180 from more.
        length: plan.kind === 'prompt' || plan.media.seconds + plan.media.images * 2 < 240 ? 90 : 180,
        // Without a voice that works the story is told in text on the screen: it used to fail after all the work.
        narration: { on: taste.narration === 'record' || (taste.narration === 'mine' && (voiceReady() || (plan.kind === 'prompt' && narratorReady()))), voice: taste.narration === 'record' ? 'record' : 'mine', lang: ui },
        captions: true,
        cta: { on: false },
        context: b.context || '',
        ui,
        assets,
        ...(typeof b.follow === 'string' ? { follow: b.follow || false } : {}),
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
      whole: plan.kind === 'polish',
      pace: house?.pace === 'calm' ? 'calm' : 'fast',
      maxSec: plan.kind === 'polish' ? 90 : plan.main!.duration < 90 ? 30 : plan.main!.duration < LONG_TALK ? 45 : 60,
      aspect: b.aspect === '16:9' ? '16:9' : '9:16',
      style: house?.style || 'auto',
      focus: b.context || '',
      ui,
      ...(typeof b.follow === 'string' ? { follow: b.follow } : {}),
      ...(b.brandId ? { brandId: b.brandId, endCard: !!house?.endCard, ...(house?.fx ? { fx: house.fx } : {}), ...(house?.words?.length ? { words: house.words } : {}), ...(house?.broll === 'on' ? { broll: true } : house?.broll === 'off' ? { broll: false } : {}) } : {}),
    }),
  };
}
