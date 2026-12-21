// PRO: customers. One onboarding, and every video after it comes out in the customer's look: a creator sets up their
// own brand once; an editor or an agency sets up one per client and picks the client when uploading.
//
// A customer is a brand kit (server/brands.ts: name, colours, fonts, caption look, logo) plus:
//   - a profile: the name and title for the opening credit, social accounts and a phone, the kind of videos;
//   - a house style (server/pro/house.ts): the closing name, end card, calm or lively, effects, their words;
//   - a look (server/pro/look.ts): captions, hook, opening credit, beat bubbles, logo place and end slide. Made here
//     from the onboarding choices, or saved later from a project they approved (which then wins);
//   - an end slide: their own image or video, or a card made from the logo and colours.
import fs from 'node:fs';
import path from 'node:path';
import { brandCaptionStyle, brandTitleStyle, cleanBrand, isColor, rgba } from '../../shared/brand';
import { CAPTION_PRESETS } from '../../shared/presets';
import type { TextStyle } from '../../shared/types';
import { createBrand, getBrand, listBrands, updateBrand } from '../brands';
import { DATA, listProjects, loadProject } from '../store';
import { getHouse, outroPath, saveHouse } from './house';
import { getLook, type Look } from './look';

export interface Social {
  instagram?: string;
  tiktok?: string;
  youtube?: string;
  facebook?: string;
  website?: string;
  phone?: string;
}
export interface Profile {
  /** The opening credit: who speaks, and what they are. */
  credit: { name: string; title: string };
  social: Social;
  /** What they film: a talk to the camera (calm or lively), or let the studio choose. */
  kind: 'calm' | 'lively' | 'auto';
  /** The caption choice of the onboarding, for editing it later. */
  captions: { preset: string; highlight: string; text: string };
  createdAt: string;
  updatedAt: string;
}

const profileFile = (id: string) => {
  if (!/^br_[a-z0-9]+$/.test(id)) throw Object.assign(new Error('Unknown client'), { status: 404 });
  return path.join(DATA, 'brands', id, 'client.json');
};

export function getProfile(id: string): Profile | null {
  try {
    return JSON.parse(fs.readFileSync(profileFile(id), 'utf8'));
  } catch {
    return null;
  }
}

const str = (v: any, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const color = (v: any, d: string) => (isColor(v) ? (String(v).startsWith('#') ? String(v) : `#${v}`).toUpperCase() : d);

function cleanProfile(b: any, cur?: Profile | null): Profile {
  const now = new Date().toISOString();
  const s = b?.social || {};
  const social: Social = {};
  for (const k of ['instagram', 'tiktok', 'youtube', 'facebook', 'website', 'phone'] as const) {
    const v = str(s[k] ?? cur?.social?.[k], 120);
    if (v) social[k] = v;
  }
  const preset = CAPTION_PRESETS.some((p) => p.id === b?.captions?.preset) ? b.captions.preset : cur?.captions?.preset || 'marker';
  return {
    credit: { name: str(b?.credit?.name ?? cur?.credit?.name, 60), title: str(b?.credit?.title ?? cur?.credit?.title, 160) },
    social,
    kind: ['calm', 'lively', 'auto'].includes(b?.kind) ? b.kind : cur?.kind || 'auto',
    captions: { preset, highlight: color(b?.captions?.highlight, cur?.captions?.highlight || '#FFFFFF'), text: color(b?.captions?.text, cur?.captions?.text || '#0400D6') },
    createdAt: cur?.createdAt || now,
    updatedAt: now,
  };
}

/** The call to action under the end card: a handle or a phone when they gave one. */
function ctaOf(p: Profile, fallback: string) {
  const s = p.social;
  const handle = s.instagram || s.tiktok || s.youtube || s.facebook;
  if (handle) return handle.startsWith('@') || /^https?:/.test(handle) ? handle : `@${handle}`;
  return s.phone || s.website || fallback;
}

/**
 * The look made from the onboarding choices: their name in their colour with a rule and their title in the first
 * seconds, big captions with the spoken word boxed in their colours, the hook as a marker in their colour, dark beat
 * bubbles, the logo in its corner, and their end slide moving in and out. The same shape as a look saved from a project.
 */
export function lookFromChoices(id: string): Look {
  const k = getBrand(id);
  const b = cleanBrand(k);
  const p = getProfile(id) || cleanProfile({});
  const font = b.fonts.body;
  // The spoken word in a box: no letter outline then (with "bold" it wrapped the box too and the word drowned in it);
  // a soft shadow keeps the white words readable on any picture.
  const cap: TextStyle = { ...brandCaptionStyle(b, p.captions.preset), fontSize: 64, fontWeight: 800, highlight: 'box', highlightColor: p.captions.highlight, highlightTextColor: p.captions.text, strokeWidth: 0, shadowColor: 'rgba(0,0,0,.6)', shadowBlur: 22, shadowY: 4 };
  const hook: TextStyle = { ...brandTitleStyle(b, 'marker-title'), fontSize: 140, bgColor: b.colors.primary, color: b.colors.dark };
  const base = (o: Partial<TextStyle>): TextStyle => ({ ...brandTitleStyle(b, 'subtitle'), fontFamily: font, bgColor: '', shadowColor: 'rgba(0,0,0,.7)', shadowBlur: 18, shadowY: 4, ...o }) as TextStyle;
  const intro: Look['intro'] = [];
  if (p.credit.name) {
    intro.push({ text: p.credit.name, start: 0.4, duration: 5.8, preset: 'lower-third', style: base({ fontWeight: 800, fontSize: 84, color: b.colors.primary, animIn: 'slide-up', animOut: 'fade', animDuration: 0.45 }), transform: { x: 0.5, y: p.credit.title ? 0.85 : 0.88, scale: 1, rotation: 0, opacity: 1 } });
    intro.push({ text: '━━━━━━━━━━━━', start: 0.6, duration: 5.6, preset: 'subtitle', style: base({ fontWeight: 800, fontSize: 34, color: b.colors.primary, shadowBlur: 10, shadowY: 2, animIn: 'fade', animOut: 'fade' }), transform: { x: 0.5, y: p.credit.title ? 0.889 : 0.92, scale: 1, rotation: 0, opacity: 1 }, tin: { type: 'wipe-left', duration: 0.6 }, tout: { type: 'fade', duration: 0.4 } });
    if (p.credit.title) intro.push({ text: p.credit.title, start: 0.8, duration: 5.4, preset: 'subtitle', style: base({ fontWeight: 700, fontSize: 54, color: b.colors.light, animIn: 'fade', animOut: 'fade' }), transform: { x: 0.5, y: 0.937, scale: 1.1, rotation: 0, opacity: 1 } });
  }
  const look: Look = {
    from: 'onboarding',
    at: new Date().toISOString(),
    captions: { style: cap, transform: { x: 0.5, y: 0.7, scale: 1.35, rotation: 0, opacity: 1 }, captionPreset: p.captions.preset },
    hook: { style: hook, transform: { x: 0.5, y: 0.2, scale: 1, rotation: 0, opacity: 1 }, preset: 'marker-title' },
    ...(intro.length ? { intro } : {}),
    overlay: { style: { ...brandTitleStyle(b, 'kicker'), fontFamily: font, fontWeight: 800, fontSize: 56, uppercase: false, color: b.colors.light, bgColor: rgba(b.colors.dark, 0.82), animIn: 'pop', animDuration: 0.25 }, transform: { x: 0.5, y: 0.176, scale: 1, rotation: 0, opacity: 1 }, preset: 'kicker' },
    logo: { corner: k.logoCorner || 'tl', size: k.logoSize ?? 0.18, opacity: k.logoOpacity ?? 1, margin: 0.03 },
    ...(outroPath(id)
      ? {
          end: {
            duration: 4,
            tin: { type: 'zoom', duration: 0.6 },
            tout: { type: 'fade', duration: 0.8 },
            keyframes: [
              { t: 0.65, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, ease: 'ease-in-out' },
              { t: 3.9, x: 0.5, y: 0.5, scale: 1.05, rotation: 0, opacity: 1, ease: 'ease-in-out' },
            ],
          },
        }
      : {}),
  };
  return look;
}

function saveLookFile(id: string, look: Look) {
  const f = path.join(DATA, 'brands', id, 'look.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(look, null, 1));
}

/** The onboarding: a new customer from their choices. The logo and the end slide are uploaded after, to their routes. */
export function createClient(b: any) {
  const name = str(b?.name, 60);
  if (!name) throw Object.assign(new Error('The customer needs a name'), { status: 400 });
  const prof = cleanProfile(b);
  const kit = createBrand({ name, colors: b?.colors, fonts: b?.fonts, captionPreset: prof.captions.preset, cta: ctaOf(prof, b?.cta || ''), logoCorner: b?.logoCorner || 'tl', logoSize: 0.18, logoOpacity: 1, isDefault: false });
  fs.mkdirSync(path.dirname(profileFile(kit.id)), { recursive: true });
  fs.writeFileSync(profileFile(kit.id), JSON.stringify(prof, null, 1));
  saveHouse(kit.id, { follow: prof.credit.name ? '' : undefined, endCard: true, style: prof.kind === 'calm' ? 'respectful' : prof.kind === 'lively' ? 'energetic' : 'auto', words: Array.isArray(b?.words) ? b.words : prof.credit.name ? [prof.credit.name] : [], ...(b?.broll ? { broll: b.broll } : {}) });
  saveLookFile(kit.id, lookFromChoices(kit.id));
  return clientView(kit.id);
}

/**
 * Edit a customer. Their look is made again from the choices unless it was saved from a project they approved
 * (that one stays, unless `rebuildLook`).
 */
export function updateClient(id: string, b: any) {
  const cur = getProfile(id);
  const prof = cleanProfile(b, cur);
  const k = getBrand(id);
  updateBrand(id, { ...(str(b?.name, 60) ? { name: str(b.name, 60) } : {}), ...(b?.colors ? { colors: b.colors } : {}), ...(b?.fonts ? { fonts: b.fonts } : {}), captionPreset: prof.captions.preset, cta: ctaOf(prof, k.cta || ''), ...(b?.logoCorner ? { logoCorner: b.logoCorner } : {}) });
  fs.mkdirSync(path.dirname(profileFile(id)), { recursive: true });
  fs.writeFileSync(profileFile(id), JSON.stringify(prof, null, 1));
  const h = getHouse(id);
  saveHouse(id, { ...h, style: prof.kind === 'calm' ? 'respectful' : prof.kind === 'lively' ? 'energetic' : 'auto', ...(Array.isArray(b?.words) ? { words: b.words } : {}), ...(b?.broll ? { broll: b.broll } : {}) });
  const look = getLook(id);
  if (!look || look.from === 'onboarding' || b?.rebuildLook === true) saveLookFile(id, lookFromChoices(id));
  return clientView(id);
}

/** Make the look from the choices again (after a new logo place or end slide). */
export function refreshLook(id: string) {
  const look = getLook(id);
  if (!look || look.from === 'onboarding') saveLookFile(id, lookFromChoices(id));
  else if (outroPath(id) && !look.end) saveLookFile(id, { ...look, end: lookFromChoices(id).end });
  return clientView(id);
}

/** Which customer each project belongs to: the brand kit its look follows. */
function projectsByClient() {
  const out = new Map<string, { count: number; last: string }>();
  for (const row of listProjects() as any[]) {
    try {
      const id = loadProject(row.id).brand?.id;
      if (!id) continue;
      const cur = out.get(id) || { count: 0, last: '' };
      out.set(id, { count: cur.count + 1, last: row.updatedAt > cur.last ? row.updatedAt : cur.last });
    } catch {}
  }
  return out;
}

export function clientView(id: string, counts?: Map<string, { count: number; last: string }>) {
  const k = listBrands().find((x) => x.id === id);
  if (!k) throw Object.assign(new Error('Unknown client'), { status: 404 });
  const look = getLook(id);
  const o = outroPath(id);
  const c = (counts || projectsByClient()).get(id);
  return {
    id,
    name: k.name,
    isDefault: !!k.isDefault,
    colors: k.colors,
    fonts: k.fonts,
    logoUrl: k.logoUrl,
    logoCorner: k.logoCorner || 'tl',
    profile: getProfile(id),
    house: getHouse(id),
    look: look ? { from: look.from, at: look.at, parts: [look.captions && 'captions', look.hook && 'hook', look.intro && 'intro', look.overlay && 'beats', look.logo && 'logo', look.end && 'end'].filter(Boolean) } : null,
    outroUrl: o ? `/api/pro/styles/${id}/outro?v=${Math.round(fs.statSync(o).mtimeMs)}` : null,
    outroKind: o ? (/\.(png|jpg|webp)$/.test(o) ? 'image' : 'video') : null,
    projects: c?.count || 0,
    lastActivity: c?.last || null,
  };
}

/** Every customer, the default (the studio owner's own brand) first. */
export function listClients() {
  const counts = projectsByClient();
  return listBrands().map((k) => clientView(k.id, counts));
}
