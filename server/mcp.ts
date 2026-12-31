// MCP server for YUV.AI Studio. Every tool is a thin wrapper over the REST API, so the same code
// serves the built-in HTTP endpoint (/mcp) and the stdio launcher (server/mcp-stdio.ts).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { CAPTION_LANGS, CAPTION_PRESETS, EXPORT_PRESETS, FX_PRESETS, LAYOUTS, SFX, TITLE_PRESETS, TRANSITIONS } from '../shared/presets';
import { STARTERS } from '../shared/starters';
import { addAgentTools } from './agentTools';
import { serverEvent } from './analytics';
import { currentMember } from './who';

const CAPTION_LANG_IDS = Object.keys(CAPTION_LANGS) as [string, ...string[]];
const VERSION: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

/** `remote`: the client reached the studio from the internet, so tools that read files by path are refused. */
export function createMcp(base: string, token = '', source: 'agent' | 'mcp' = 'mcp', remote = false) {
  const api = async (method: string, url: string, body?: any) => {
    // Ids from a tool call land in the path: one carrying "..", "#", "\" or an encoded dot could reach another route.
    // The path the URL parser makes of it must be exactly the one written (no dot segments, no encoded tricks).
    const path = url.split('?')[0];
    if (/\.\.|#|\\|%|[\s\x00-\x1f\x7f]/.test(path) || new URL(base + url).pathname !== path) throw new Error('Bad id');
    const headers: Record<string, string> = {};
    if (body) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    // The assistant working for a customer stays inside that customer's projects (server/who.ts).
    const me = currentMember();
    if (me) headers['x-studio-as'] = me.id;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `${method} ${url} failed with ${res.status}`);
    return data;
  };
  const waitJob = async (id: string) => {
    for (;;) {
      const job = await api('GET', `/api/jobs/${id}?wait=1`);
      if (job.status === 'done') return job.result;
      if (job.status === 'error') throw new Error(job.error);
    }
  };
  const LINKED = 'true: captions, sounds, titles and pictures that sit on the footage go with it, on every piece that moves. Use it whenever footage of a captioned video is moved or deleted, or the captions slip out of time. Default false';
  const op = (projectId: string, name: string, args: any) => api('POST', `/api/projects/${projectId}/ops`, { op: name, args });

  const server = new McpServer({ name: 'yuv-studio', version: VERSION }, { instructions: `YUV.AI Studio is a video editor. Times are seconds on the timeline. Tracks are layers: the first track is the top layer. Positions (x, y) are the centre of an item as a fraction of the frame (0.5, 0.5 = centre); scale 1 fits a clip inside the frame. Call get_project to see the timeline before editing, and look_at_video to see the picture itself, before and after visual changes. To make the picture move (zoom in on a point, pan, fade) use add_zoom for a ready-made zoom or set_keyframe for full control; moves between keyframes are eased. To use material made elsewhere (AI video or image generators), pass its direct link to import_media_url. To put a clip in between others without overlaps use insert_clip; to change speed use set_speed (it moves the clips after it). For narration use list_voices and speak. The editor UI at ${base} updates live as you edit.` });
  /** Any other id that goes into a URL path: letters, digits, _ and - only. */
  const sid = z.string().regex(/^[\w-]+$/, 'Not a valid id');
  const pid = z.string().regex(/^p_\w+$/, 'A project id looks like p_abc123').describe('Project id, from list_projects or create_project');
  // Tell the open editor what the AI is doing, so it can show it (glow, guided cursor). Never blocks or fails a tool.
  const announce = (projectId: unknown, name: string, args: any, phase: 'start' | 'end', ok?: boolean) => {
    if (typeof projectId !== 'string' || !projectId) return;
    const hint: Record<string, any> = {};
    for (const k of ['clipId', 'trackId', 'assetId', 'start', 'end', 'time', 'preset', 'language', 'presetId', 'mode']) if (args?.[k] != null && typeof args[k] !== 'object') hint[k] = typeof args[k] === 'string' ? String(args[k]).slice(0, 80) : args[k];
    if (Array.isArray(args?.clipIds)) hint.clipIds = args.clipIds.slice(0, 20).map(String);
    if (typeof args?.text === 'string') hint.text = args.text.slice(0, 60);
    api('POST', '/api/activity', { projectId, tool: name, phase, ok, source, hint }).catch(() => {});
  };
  // A tool with a picture (opts.ui) answers { text, structured }: the text for the model, the data for the page that chat
  // apps with MCP Apps show inside the conversation. Other apps show the text.
  const tool = (name: string, description: string, shape: Record<string, z.ZodTypeAny>, fn: (a: any) => Promise<any>, opts?: { ui?: string; pictures?: boolean }) =>
    server.registerTool(name, { description, inputSchema: shape, ...(opts?.ui ? { _meta: { ui: { resourceUri: opts.ui } } } : {}) }, async (args: any) => {
      announce(args?.projectId, name, args, 'start');
      const t0 = Date.now();
      // Which agent (Claude, Codex, Copilot...) uses which tool, how long it takes and whether it works: the tool's
      // name and timing only, never its arguments (server/analytics.ts).
      const who = `mcp:${String((server as any).server?.getClientVersion?.()?.name || 'agent').replace(/[^\w.-]/g, '').slice(0, 30) || 'agent'}`;
      try {
        const out = await fn(args);
        announce(args?.projectId, name, args, 'end', true);
        serverEvent('mcp_tool', { tool: name, ok: true, ms: Date.now() - t0 }, who);
        // Pictures: each with its words before it, in the order the tool gave them.
        if (opts?.pictures) return { content: out.map((x: any) => (x.jpeg ? { type: 'image' as const, data: x.jpeg, mimeType: 'image/jpeg' } : { type: 'text' as const, text: String(x.text) })) };
        const text = opts?.ui ? out.text : out;
        return { content: [{ type: 'text' as const, text: typeof text === 'string' ? text : JSON.stringify(text, null, 1) }], ...(opts?.ui ? { structuredContent: out.structured } : {}) };
      } catch (e: any) {
        announce(args?.projectId, name, args, 'end', false);
        serverEvent('mcp_tool', { tool: name, ok: false, ms: Date.now() - t0 }, who);
        return { isError: true, content: [{ type: 'text' as const, text: String(e?.message || e) }] };
      }
    });

  tool('list_projects', 'List the projects in the studio, one by one. For a person looking for a video use list_videos: it has each video once.', {}, () => api('GET', '/api/projects'));
  tool(
    'list_videos',
    'The projects as the user sees them: each video once, with every version made from the same footage inside (the original, edits, short clips), the customer it is for, and dates. Newest first. Use it to find a video, its latest version, or all that was made for one customer.',
    { query: z.string().optional().describe('Words in a name'), client: z.string().optional().describe("A customer (brand kit) by name or id; 'none' for videos with no customer"), since: z.string().optional().describe('ISO date: changed on it or after it'), hidden: z.boolean().optional().describe('Also what is hidden from the list') },
    async ({ query, client, since, hidden }) => {
      const { videos, clients } = (await api('GET', '/api/shelf')) as any;
      const name = (id: string) => clients.find((c: any) => c.id === id)?.name || null;
      const q = query?.toLowerCase();
      return videos
        .map((v: any) => ({ ...v, versions: v.versions.filter((x: any) => hidden || !x.hidden) }))
        .filter((v: any) => v.versions.length && (!client || (client === 'none' ? !v.client : v.client === client || name(v.client)?.toLowerCase() === client.toLowerCase())) && (!since || v.updatedAt >= since) && (!q || [v.name, ...v.versions.map((x: any) => x.name)].some((n: string) => n.toLowerCase().includes(q))))
        .map((v: any) => ({ name: v.name, customer: name(v.client), updatedAt: v.updatedAt, ...(v.hidden ? { hidden: true } : {}), versions: v.versions.map((x: any) => ({ projectId: x.id, name: x.name, kind: x.kind, duration: Math.round(x.duration), updatedAt: x.updatedAt, ...(x.hidden ? { hidden: true } : {}) })) }));
    },
  );
  tool(
    'organize_videos',
    'Put the list of videos in order. join: these projects belong with the video of withProjectId. split: these stand alone. hide / show: off the list or back on it. name: what the video is called in the list. customer: whose video it is. Only the list changes: no project is edited, moved or deleted. For hide, name and customer give every version of the video (list_videos).',
    { action: z.enum(['join', 'split', 'hide', 'show', 'name', 'customer']), projectIds: z.array(pid).min(1), withProjectId: pid.optional(), name: z.string().optional(), client: z.string().optional().describe("Brand kit id or name; '' for no customer") },
    async ({ action, projectIds, withProjectId, name, client }) => {
      let who = client ?? '';
      if (action === 'customer' && who) who = ((await api('GET', '/api/shelf')) as any).clients.find((c: any) => c.id === who || c.name.toLowerCase() === who.toLowerCase())?.id || who;
      const [what, more] = ({ join: ['join', { with: withProjectId }], split: ['split', {}], hide: ['hide', { hide: true }], show: ['hide', { hide: false }], name: ['name', { name: name ?? '' }], customer: ['client', { client: who }] } as const)[action as 'join'];
      return api('POST', `/api/shelf/${what}`, { ids: projectIds, ...more });
    },
  );
  tool(
    'create_project',
    `Create a project. The first video added sets the frame size and frame rate unless you set them here (1920x1080 for 16:9, 1080x1920 for 9:16, 1080x1350 for 4:5, 1080x1080 square). layout arranges the video layers from the start: ${LAYOUTS.map((l) => `${l.id} (${l.label.toLowerCase()})`).join(', ')}. starterId starts from a ready-made starter (${STARTERS.map((s) => `${s.id}: ${s.label.toLowerCase()}`).join(', ')}): canvas, caption look and placeholder titles in place. templateId starts from a saved template (list_templates). brandId puts a brand kit on it (list_brands; "default" for the default kit).`,
    {
      name: z.string(),
      width: z.number().optional(),
      height: z.number().optional(),
      fps: z.number().optional(),
      layout: z.enum(LAYOUTS.map((l) => l.id) as [string, ...string[]]).optional(),
      starterId: z.enum(STARTERS.map((s) => s.id) as [string, ...string[]]).optional(),
      templateId: z.string().optional(),
      brandId: z.string().optional(),
      lang: z.enum(['he', 'en']).optional().describe('Language of the placeholder titles of a starter'),
    },
    (a) => api('POST', '/api/projects', a).then((p) => ({ projectId: p.id, name: p.name, width: p.width, height: p.height, layout: p.layout, brand: p.brand?.name, editorUrl: `${base}/?project=${p.id}` })),
  );
  tool('list_templates', 'List the ready-made starters and the saved project templates (canvas size, layers, layout, titles, logo) with their ids, for create_project (starterId or templateId).', {}, async () => ({ starters: await api('GET', '/api/starters'), templates: await api('GET', '/api/templates') }));
  tool('list_brands', 'List the brand kits: name, colours, fonts, caption look, call to action, whether it has a logo, and which one is the default.', {}, () => api('GET', '/api/brands').then((list: any[]) => list.map(({ logoUrl, logo, ...k }) => ({ ...k, hasLogo: !!logo }))));
  tool(
    'save_brand',
    'Create a brand kit, or change one (with brandId). Colours are hex: primary (buttons, pills), accent (the highlighted word, markers), light (text over video), dark (text on light pills, dark boxes). Fonts are family names from the studio (bundled, uploaded or imported from Google Fonts). captionPreset is the caption look new captions start from. cta is the line of the outro card. To set the logo, import the image into a project first and pass logoFrom.',
    {
      brandId: sid.optional(),
      name: z.string().optional(),
      colors: z.object({ primary: z.string().optional(), accent: z.string().optional(), light: z.string().optional(), dark: z.string().optional() }).optional(),
      fonts: z.object({ heading: z.string().optional(), body: z.string().optional() }).optional(),
      captionPreset: z.enum(CAPTION_PRESETS.map((c) => c.id) as [string, ...string[]]).optional(),
      cta: z.string().optional(),
      logoFrom: z.object({ projectId: z.string(), assetId: z.string() }).optional().describe('An image asset in a project to use as the logo'),
      logoCorner: z.enum(['tl', 'tr', 'bl', 'br']).optional(),
      logoSize: z.number().optional().describe('Logo width as a fraction of the shorter side, 0.03-0.6'),
      isDefault: z.boolean().optional(),
    },
    ({ brandId, ...rest }) => (brandId ? api('PUT', `/api/brands/${brandId}`, rest) : api('POST', '/api/brands', rest)).then(({ logoUrl, logo, ...k }: any) => ({ ...k, hasLogo: !!logo })),
  );
  tool(
    'apply_brand',
    'Put a brand kit on a project: every caption track and title takes its colours and fonts (sizes, places and animations stay), its logo goes in the corner, and new titles and captions follow it. remove: stop following the brand (what is there stays).',
    { projectId: pid, brandId: z.string().optional().describe('Default: the default kit'), logo: z.boolean().optional().describe('false: leave the logo out'), remove: z.boolean().optional() },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/brand`, rest),
  );
  tool(
    'add_brand_card',
    "Add the brand's intro card at the start (the whole edit moves later by its length) or its outro card at the end: a background in the brand colours, the logo, and the brand name (intro) or its call to action (outro). Uses the project's brand (apply_brand first), or a neutral look.",
    { projectId: pid, kind: z.enum(['intro', 'outro']), duration: z.number().optional().describe('Seconds; intro 2.5, outro 3.5 by default'), text: z.string().optional().describe('Instead of the name / call to action; empty for none') },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/bumper`, rest),
  );
  tool('save_template', 'Save a project as a template: its canvas, layers, layout, titles and logo, without its video, audio or captions. New projects can start from it.', { projectId: pid, name: z.string() }, (a) => api('POST', '/api/templates', a));
  tool('get_project', 'Read the timeline: assets, tracks (top layer first) and every clip with its start and end time.', { projectId: pid }, (a) => api('GET', `/api/projects/${a.projectId}/summary`));
  tool('set_project', 'Change the project name, frame size or frame rate (e.g. 1080x1920 for vertical, fps 60).', { projectId: pid, name: z.string().optional(), width: z.number().optional(), height: z.number().optional(), fps: z.number().optional() }, ({ projectId, ...rest }) => op(projectId, 'set_project', rest));
  tool(
    'import_media',
    'Import a video, audio or image file from this computer by its absolute path. With addToTimeline it is also placed on the timeline (broll: on a layer above the main video, muted).',
    { projectId: pid, path: z.string().describe('Absolute file path'), addToTimeline: z.boolean().optional(), broll: z.boolean().optional(), start: z.number().optional().describe('Timeline time for the clip; default: after the last clip') },
    async (a) => {
      if (remote) throw new Error('Importing by file path works only on the computer itself. Use import_media_url with a direct link, or upload the file in the editor.');
      const asset = await api('POST', `/api/projects/${a.projectId}/assets/import`, { path: a.path });
      const clip = a.addToTimeline || a.broll ? await op(a.projectId, 'add_clip', { assetId: asset.id, broll: a.broll, start: a.start }) : undefined;
      return { asset, clip: clip?.result };
    },
  );
  tool('list_uploads', 'Videos the user already uploaded to the studio, in any project, each once (newest first). Use it when they want to work again on a video they sent before: reuse_upload puts it in another project with no new upload. list_library also has pictures and sounds.', {}, async () => ((await api('GET', '/api/uploads')) as any).videos.map(({ thumb, ...v }: any) => v));
  tool('list_library', 'The media library: every video, picture and sound the user ever sent to the studio, each once (newest first), also when the project it came with was deleted. reuse_upload puts one into a project with no new upload.', { kind: z.enum(['video', 'image', 'audio']).optional() }, async ({ kind }) => ((await api('GET', '/api/library')) as any).items.filter((x: any) => !kind || x.kind === kind).map(({ thumb, projectId, ...v }: any) => v));
  tool(
    'reuse_upload',
    'Put a file that is already in the studio (from list_library or list_uploads) into a project, with no upload. With addToTimeline it is also placed on the timeline.',
    { projectId: pid, fromProjectId: z.string().optional().describe('Not needed for a file of the library'), assetId: z.string(), addToTimeline: z.boolean().optional() },
    async (a) => {
      const asset: any = await api('POST', `/api/projects/${a.projectId}/assets/reuse`, { projectId: a.fromProjectId, assetId: a.assetId });
      const clip = a.addToTimeline ? await op(a.projectId, 'add_clip', { assetId: asset.id }) : undefined;
      return { asset, clip: clip?.result };
    },
  );
  tool(
    'import_media_url',
    'Download a video, audio or image file from a public https link and add it to the project. Use it to bring in a clip made by another tool (for example a video generated with Higgsfield, or any file an AI tool returned as a link). The link must point at the file itself, not at a web page. With addToTimeline it is also placed on the timeline (broll: on a layer above the main video).',
    { projectId: pid, url: z.string().describe('Direct https link to the media file'), name: z.string().optional().describe('Name shown in the media list'), addToTimeline: z.boolean().optional(), broll: z.boolean().optional(), start: z.number().optional().describe('Timeline time for the clip; default: after the last clip') },
    async ({ projectId, ...rest }) => waitJob((await api('POST', `/api/projects/${projectId}/assets/import-url`, rest)).id),
  );
  tool(
    'add_clip',
    'Put an imported asset on the timeline. Use broll for B-roll or an overlay above the main video; use in/duration to take only part of the source.',
    { projectId: pid, assetId: z.string(), start: z.number().optional(), trackId: z.string().optional(), broll: z.boolean().optional(), in: z.number().optional().describe('Offset into the source, seconds'), duration: z.number().optional() },
    ({ projectId, ...rest }) => op(projectId, 'add_clip', rest),
  );
  tool(
    'add_text',
    `Add a title or text layer. Presets: ${TITLE_PRESETS.map((p) => p.id).join(', ')}. Hebrew and English are both supported.`,
    { projectId: pid, text: z.string(), preset: z.string().optional(), start: z.number(), duration: z.number().optional(), x: z.number().optional(), y: z.number().optional(), scale: z.number().optional(), style: z.record(z.string(), z.any()).optional().describe('Overrides: fontFamily, fontWeight, fontSize, color, bgColor, strokeColor, strokeWidth, animIn, animOut...') },
    ({ projectId, x, y, scale, ...rest }) => op(projectId, 'add_text', { ...rest, transform: { ...(x != null && { x }), ...(y != null && { y }), ...(scale != null && { scale }) } }),
  );
  tool(
    'update_clip',
    `Change a clip. patch fields: start, duration, in, speed (set_speed also moves the clips after it), volume (1 = as recorded, 0..2), muted, fadeIn / fadeOut (audio fade, seconds; null = follow the clip's transition), text, transform {x,y,scale,rotation,opacity}, fx {brightness,contrast,saturation,blur}, backdrop ('blur' = a blurred copy of the clip fills the frame behind a picture of another shape, e.g. 16:9 in 9:16; null = off), tin / tout {type,duration} (transition in / out: ${TRANSITIONS.map((t) => t.id).join(', ')}), style {...} for text.`,
    { projectId: pid, clipId: z.string(), patch: z.record(z.string(), z.any()) },
    ({ projectId, ...rest }) => op(projectId, 'update_clip', rest),
  );
  tool(
    'add_zoom',
    'Animate a zoom on a video, image or text clip. The picture moves smoothly towards a point and, when `end` is given, back to where it was. scale is how much closer (1.5 = one and a half times; below 1 zooms out). x / y are the point to zoom towards as fractions of the frame (0.5, 0.5 = centre; use the place of a face or of the thing being discussed). Without `end` the clip stays zoomed until it ends; with ramp equal to the clip length it becomes a slow push-in. It writes ordinary keyframes, which get_project shows.',
    { projectId: pid, clipId: z.string(), start: z.number().optional().describe('Timeline time the zoom starts. Default: the start of the clip'), end: z.number().optional().describe('Timeline time the picture is back to normal'), scale: z.number().optional().describe('Default 1.5'), x: z.number().optional(), y: z.number().optional(), ramp: z.number().optional().describe('Seconds each move takes. Default 0.6'), ease: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'hold']).optional().describe('Default ease-in-out') },
    ({ projectId, ...rest }) => op(projectId, 'add_zoom', rest),
  );
  tool(
    'set_keyframe',
    'Pin how a clip looks at one moment: a keyframe. Between keyframes the clip glides from one to the next, so two keyframes with different scale make a zoom, different x / y make a pan, different opacity a fade. transform fields: x, y (centre, as fractions of the frame), scale (1 = fits the frame), rotation (degrees), opacity (0..1); fields left out keep what the clip shows at that time. ease shapes the move that ARRIVES at this keyframe: ease-in-out (smooth, the default), ease-in, ease-out, linear, or hold (stay, then jump). Calling it again at the same time changes that keyframe.',
    { projectId: pid, clipId: z.string(), time: z.number().describe('Timeline time, seconds'), transform: z.object({ x: z.number().optional(), y: z.number().optional(), scale: z.number().optional(), rotation: z.number().optional(), opacity: z.number().optional() }).optional(), ease: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'hold']).optional() },
    ({ projectId, ...rest }) => op(projectId, 'set_keyframe', rest),
  );
  tool('remove_keyframes', 'Remove the keyframe at a timeline time, or all the animation of a clip when no time is given. The clip keeps the look of its first keyframe.', { projectId: pid, clipId: z.string(), time: z.number().optional() }, ({ projectId, ...rest }) => op(projectId, 'remove_keyframes', rest));
  tool('move_clip', 'Move a clip to a new start time, optionally to another track of the same kind.', { projectId: pid, clipId: z.string(), start: z.number(), trackId: z.string().optional() }, ({ projectId, ...rest }) => op(projectId, 'move_clip', rest));
  tool(
    'insert_clip',
    'Put a clip in between others, the way dragging does in the editor: it goes in at `start` and the clips from there on move right to make room, so nothing overlaps. If `start` falls inside another clip, it goes before it (first half) or after it (second half). With ripple (default) the gap the clip left behind closes. trackId moves it to another layer of the same kind. Works for video, audio, caption and title clips. Use move_clip instead to place a clip freely, overlaps allowed.',
    { projectId: pid, clipId: z.string(), start: z.number().describe('Timeline time to put it in at'), trackId: z.string().optional(), ripple: z.boolean().optional(), linked: z.boolean().optional().describe(LINKED) },
    ({ projectId, ...rest }) => op(projectId, 'insert_clip', rest),
  );
  tool(
    'copy_clips',
    'Copy clips to another time, as Ctrl+C and Ctrl+V do in the editor. A copied piece of footage takes along the captions, sounds, titles and pictures that sit on it (linked, default), goes in at `start` (a clip under that time is split) and everything after it moves right, in sync. Other clips are laid on their own layer at `start`, or on a new layer when there is no room. To move instead of copy, delete the originals with delete_clips and linked: true.',
    { projectId: pid, clipIds: z.array(z.string()).min(1), start: z.number().describe('Timeline time the copy starts at'), linked: z.boolean().optional() },
    ({ projectId, ...rest }) => op(projectId, 'copy_clips', rest),
  );
  tool(
    'set_speed',
    'Change the speed of a video or audio clip: 0.5 is half speed (twice as long), 2 is double speed; 0.1 to 8. It keeps the same piece of the source, so the clip gets longer or shorter. Slower pushes the clips after it on its layer right so nothing overlaps; faster, with ripple (default), pulls them in. Keyframes stretch with the clip.',
    { projectId: pid, clipId: z.string(), speed: z.number(), ripple: z.boolean().optional() },
    ({ projectId, ...rest }) => op(projectId, 'set_speed', rest),
  );
  tool(
    'detach_audio',
    'Split the sound of a video clip off onto an audio layer as its own clip, at the same time, and mute the video clip. Then the sound can be moved, trimmed, faded or sped up on its own. Returns the new audio clip.',
    { projectId: pid, clipId: z.string() },
    ({ projectId, ...rest }) => op(projectId, 'detach_audio', rest),
  );
  tool(
    'duplicate_clip',
    'Copy a clip with all its settings (transform, keyframes, looks, speed, fades) and put the copy right after it on the same layer, in the first free space.',
    { projectId: pid, clipId: z.string() },
    ({ projectId, ...rest }) => op(projectId, 'duplicate_clip', rest),
  );
  tool(
    'move_clip_to_new_track',
    "Move a clip onto a new layer of its kind, made above the top layer of that kind ('above', e.g. to overlay it) or below the lowest one ('below'). start moves it in time as well.",
    { projectId: pid, clipId: z.string(), where: z.enum(['above', 'below']), start: z.number().optional() },
    ({ projectId, ...rest }) => op(projectId, 'move_clip_to_new_track', rest),
  );
  tool(
    'apply_layout',
    `Arrange the video layers on the frame: ${LAYOUTS.map((l) => `${l.id} (${l.label.toLowerCase()})`).join(', ')}. The top video layer gets the first place, the next layer the second (in pip the top layer is the small picture, the next one the full frame). Clips on those layers are fitted in, and clips added to them later too; animated clips keep their own motion. 'single' puts everything back full frame. Add layers first if needed; missing video layers are made.`,
    { projectId: pid, layout: z.enum(LAYOUTS.map((l) => l.id) as [string, ...string[]]) },
    ({ projectId, ...rest }) => op(projectId, 'apply_layout', rest),
  );
  tool(
    'set_watermark',
    "Put a logo on every frame of the export (and the preview). assetId is an image already in the project (import_media first; a PNG with a transparent background works best). corner: tl, tr, bl or br (default br). size is its width as a fraction of the frame width (default 0.14), opacity 0..1 (default 0.85), margin from the edges as a fraction (default 0.035). Called again it changes only what is given. remove: true takes the logo off.",
    { projectId: pid, assetId: z.string().optional(), corner: z.enum(['tl', 'tr', 'bl', 'br']).optional(), size: z.number().optional(), opacity: z.number().optional(), margin: z.number().optional(), remove: z.boolean().optional() },
    ({ projectId, ...rest }) => op(projectId, 'set_watermark', rest),
  );
  tool(
    'reshape_project',
    'Change the frame shape and lay the picture out again, e.g. a horizontal recording into a 9:16 reel (1080x1920) or back to 16:9 (1920x1080). Full-frame video and image clips are re-fitted: fill (default) covers the frame and crops the sides, fit shows the whole picture on a blurred copy of itself (no black bars; the usual choice for a talking head). Captions stay inside the new frame. Prefer this over exporting with a preset of another shape, which crops the finished frame and can cut captions.',
    { projectId: pid, width: z.number(), height: z.number(), mode: z.enum(['fill', 'fit']).optional() },
    ({ projectId, ...rest }) => op(projectId, 'reshape', rest),
  );
  tool(
    'set_blend',
    "How a video or image clip mixes with the layers under it: normal, screen (black disappears, only the light stays: light leaks, dust, flares, film burns on black), lighten, multiply (white disappears: paper, texture, shade) or overlay (adds contrast: grain, textures). Works in the preview and the export.",
    { projectId: pid, clipId: z.string(), blend: z.enum(['normal', 'screen', 'lighten', 'multiply', 'overlay']) },
    ({ projectId, ...rest }) => op(projectId, 'set_blend', rest),
  );
  tool(
    'move_keyframe',
    'Move one keyframe of a clip to another moment, keeping its values. from and to are timeline times in seconds; get_project lists the keyframes (t is seconds from the clip start). Fails if another keyframe is already at the new time.',
    { projectId: pid, clipId: z.string(), from: z.number(), to: z.number() },
    ({ projectId, ...rest }) => op(projectId, 'move_keyframe', rest),
  );
  tool(
    'move_keyframes',
    'Move several keyframes together by the same number of seconds, on one clip or many, keeping the distances between them. Each is named by its clip and its timeline time. They stop together at the edge of a clip; movedBy is 0 when one would land on another keyframe.',
    { projectId: pid, keyframes: z.array(z.object({ clipId: z.string(), time: z.number() })).min(1), by: z.number().describe('Seconds to move by') },
    ({ projectId, ...rest }) => op(projectId, 'move_keyframes', rest),
  );
  tool(
    'search_stock',
    'Search free stock media to use in the video: kind video (B-roll, overlays such as "light leak", "film grain", "dust particles"), image or audio (music and sound effects). Sources: commons (Wikimedia: REAL footage and photos of real things, a specific aircraft, place, animal, machine or event, no key: the first place to look for evidence), nasa (space, flight and science, no key), openverse (images and audio, no key, CC licences: keep the credit), pexels and pixabay (video and images, need a free key the user enters in the Stock tab; no credit needed). Returns items with url, size, duration, licence and credit; pass one to add_stock.',
    { source: z.enum(['commons', 'nasa', 'inaturalist', 'openverse', 'pexels', 'pixabay']), kind: z.enum(['video', 'image', 'audio']), query: z.string().describe('In English works best, e.g. "city night", "ocean drone", "whoosh"'), page: z.number().optional() },
    async (a) => {
      const r = await api('GET', `/api/stock/search?${new URLSearchParams({ source: a.source, kind: a.kind, q: a.query, page: String(a.page || 1) })}`);
      return r.items.slice(0, 16).map((i: any) => ({ url: i.url, title: i.title, kind: i.kind, width: i.width, height: i.height, duration: i.duration, license: i.license, credit: i.credit || undefined, page: i.pageUrl, source: i.source }));
    },
  );
  tool(
    'add_stock',
    "Download a stock item found with search_stock into the project. as 'broll' puts it on a layer above the main video at `start`; 'overlay' puts it over the whole frame on a new top layer with the screen blend (for light leaks, grain, dust...); 'media' only adds it to the media list. The licence and credit are kept with the file (the editor can copy all credits for the video description). Waits until the download ends.",
    { projectId: pid, url: z.string(), title: z.string().optional(), as: z.enum(['media', 'broll', 'overlay']).optional(), start: z.number().optional(), source: z.string().optional().describe('commons, nasa, openverse, pexels or pixabay'), license: z.string().optional(), credit: z.string().optional(), page: z.string().optional().describe('The page of the item on its site') },
    async ({ projectId, url, title, as, start, source, license, credit, page }) =>
      waitJob(
        (
          await api('POST', `/api/projects/${projectId}/assets/import-url`, {
            url,
            name: title,
            start,
            broll: as === 'broll',
            addToTimeline: as === 'broll',
            overlay: as === 'overlay',
            source: { name: source || '', url: page || '', license: license || '', credit: credit || '' },
          })
        ).id,
      ),
  );
  tool(
    'move_clips',
    'Move several clips together by the same number of seconds, on one layer or many, keeping the distances between them (negative by = earlier). Where there is room they slide. If they land on other clips or pass over one, they go in between: the clips after them move right on the layers involved, and with ripple (default) the time they left empty closes. trackId moves them to another layer of the same kind, only when they all come from one layer.',
    { projectId: pid, clipIds: z.array(z.string()).min(1), by: z.number().describe('Seconds to move by'), trackId: z.string().optional(), ripple: z.boolean().optional(), linked: z.boolean().optional().describe(LINKED) },
    ({ projectId, ...rest }) => op(projectId, 'move_clips', rest),
  );
  tool(
    'close_gap',
    'Close a gap that is empty on every layer: everything after it moves left together, so the layers stay in sync. time is any moment inside the gap; without it every shared gap closes. A time covered by any clip, music included, is not a gap.',
    { projectId: pid, time: z.number().optional() },
    ({ projectId, ...rest }) => op(projectId, 'close_gap', rest),
  );
  tool('trim_clip', "Trim the start or the end of a clip to a timeline time (edge 'start' cuts the beginning, 'end' cuts the end). Either edge can also be pulled out again to bring back what was cut from the source file. A longer clip stops at its neighbour; with push: true everything after it moves right to make room, captions and sounds with it. This is how to restore part of a removed pause. With push a shorter clip also closes the time it leaves (ripple: false keeps it empty).", { projectId: pid, clipId: z.string(), edge: z.enum(['start', 'end']), time: z.number(), push: z.boolean().optional(), ripple: z.boolean().optional(), linked: z.boolean().optional().describe(LINKED) }, ({ projectId, ...rest }) => op(projectId, 'trim_clip', rest));
  tool('split', 'Split clips at a timeline time. Without clipId every clip under that time is split.', { projectId: pid, time: z.number(), clipId: z.string().optional() }, ({ projectId, ...rest }) => op(projectId, 'split', rest));
  tool('delete_clips', 'Delete clips. With ripple (default) the clips after them move left to close the gap.', { projectId: pid, clipIds: z.array(z.string()), ripple: z.boolean().optional(), linked: z.boolean().optional().describe(LINKED) }, ({ projectId, ...rest }) => op(projectId, 'delete_clips', rest));
  tool(
    'cut_range',
    'Remove a time range from the whole timeline (all tracks) and close the gap. This is the tool for cutting out a mistake or a boring part. When making several cuts, go from the end of the timeline to the start so earlier times stay valid.',
    { projectId: pid, start: z.number(), end: z.number() },
    ({ projectId, ...rest }) => op(projectId, 'cut_range', rest),
  );
  tool(
    'remove_silences',
    'Find silent pauses and cut them out. dryRun only lists the ranges.',
    { projectId: pid, thresholdDb: z.number().optional().describe('Default -34'), minSilence: z.number().optional().describe('Shortest pause to cut, seconds. Default 0.6'), padding: z.number().optional().describe('Silence kept around speech, seconds. Default 0.12'), dryRun: z.boolean().optional() },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/remove-silences`, rest),
  );
  const lang = z.enum(['he', 'en', 'auto']).optional().describe('Spoken language; default auto');
  tool(
    'get_words',
    'The spoken words on the timeline, one by one, with timeline times, an index, and fillers marked ("hesitation", "repeat", "soft"). Use it to edit by text: pick the indices of words to remove and pass them to cut_words. Transcribes first if needed.',
    { projectId: pid, language: lang, aggressive: z.boolean().optional().describe('Also mark soft fillers such as "basically", "you know", "כאילו"') },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/words`, rest).then((j) => waitJob(j.id)),
  );
  tool(
    'cut_words',
    'Edit the video by deleting text: cut the given words (indices from get_words) from every track, with the pause after each, and close the gaps. Captions follow.',
    { projectId: pid, indices: z.array(z.number().int()), language: lang },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/cut-words`, rest).then((j) => waitJob(j.id)),
  );
  tool(
    'remove_fillers',
    'Cut the filler words in Hebrew and English: hesitations (um, uh, אה, אממ) and stutters (a word said twice), and with aggressive also soft fillers (basically, you know, כאילו, בעצם). dryRun only lists them.',
    { projectId: pid, language: lang, aggressive: z.boolean().optional(), dryRun: z.boolean().optional() },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/remove-fillers`, rest).then((j) => waitJob(j.id)),
  );
  tool(
    'enhance_voice',
    'Clean the voice of a media file: reduce background noise and hum, even out the level, bring it to streaming loudness. Makes a cleaned copy and puts it in place of the original on the timeline (the original stays in the media list). strength: light (default) or strong for noisy rooms.',
    { projectId: pid, assetId: sid, strength: z.enum(['light', 'strong']).optional() },
    ({ projectId, assetId, ...rest }) => api('POST', `/api/projects/${projectId}/assets/${assetId}/enhance-voice`, rest).then((j) => waitJob(j.id)),
  );
  tool(
    'remove_background',
    'Remove the background from behind the people in a video clip (no green screen; Robust Video Matting, GPU when available). The clip is replaced by a transparent version. background: none (layers below show through), blur (the original blurred below: portrait mode), original (the original below, so text can go behind the person). With background original and text, a big title is put between the person and the background: text behind the person. quality: quality (default) or fast.',
    { projectId: pid, clipId: sid, background: z.enum(['none', 'blur', 'original']).optional(), text: z.string().optional(), quality: z.enum(['quality', 'fast']).optional() },
    ({ projectId, clipId, ...rest }) => api('POST', `/api/projects/${projectId}/clips/${clipId}/remove-background`, rest).then((j) => waitJob(j.id)),
  );
  tool(
    'auto_reframe',
    'Make the project vertical (default 1080x1920) or another narrower size, and keep the speaker in the frame: the main video clips get keyframes that follow the face like a camera operator. Clips that already have keyframes are left alone.',
    { projectId: pid, width: z.number().optional(), height: z.number().optional() },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/reframe`, rest).then((j) => waitJob(j.id)),
  );
  tool(
    'find_shorts',
    'Find the moments of a long video that work on their own as Reels, TikToks or Shorts: each with start, end (timeline seconds), a title, the hook and why it works. Uses the text model set in the studio\'s AI agent tab. Then call make_short for the ones to keep.',
    { projectId: pid, count: z.number().int().optional().describe('Default 5, max 10'), minSec: z.number().optional().describe('Default 20'), maxSec: z.number().optional().describe('Default 60'), language: lang },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/find-shorts`, rest).then((j) => waitJob(j.id)),
  );
  tool(
    'make_short',
    'Make a new project from one moment of this project (everything between start and end: video, captions, titles, sounds), vertical 1080x1920 with the speaker followed by default. The original project is not changed. Returns the new projectId.',
    { projectId: pid, start: z.number(), end: z.number(), title: z.string().optional(), width: z.number().optional(), height: z.number().optional(), reframe: z.boolean().optional().describe('Default true') },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/make-short`, rest).then((j) => waitJob(j.id)),
  );
  tool('add_track', 'Add a layer. Video tracks hold video and images, text tracks hold titles.', { projectId: pid, kind: z.enum(['video', 'audio', 'text', 'caption']), name: z.string().optional() }, ({ projectId, ...rest }) => op(projectId, 'add_track', rest));
  tool('remove_track', 'Delete a layer and its clips.', { projectId: pid, trackId: z.string() }, ({ projectId, ...rest }) => op(projectId, 'remove_track', rest));
  tool('update_track', 'Rename, mute, hide or move a track. patch: { name, muted, hidden, index } (index 0 = the top layer).', { projectId: pid, trackId: z.string(), patch: z.record(z.string(), z.any()) }, ({ projectId, ...rest }) => op(projectId, 'update_track', rest));
  tool(
    'get_transcript',
    'Transcribe the speech on the timeline (Hebrew or English) and return it as lines with timeline times. Use it to decide what to cut. The first call for a file takes a while.',
    { projectId: pid, language: z.enum(['he', 'en', 'auto']), engine: z.enum(['auto', 'local', 'cloud']).optional().describe('local = Whisper on this computer, cloud = the configured API. Default: the studio setting') },
    async ({ projectId, ...rest }) => waitJob((await api('POST', `/api/projects/${projectId}/timeline-transcript`, rest)).id),
  );
  tool(
    'generate_captions',
    `Transcribe and build the caption track. Captions follow every cut already made. language is the language SPOKEN in the video. translateTo shows the captions in another language (e.g. Hebrew speech with English captions): the speech is transcribed, then the text is translated by the model set in the studio's AI agent tab, keeping every caption's timing. Caption languages: ${CAPTION_LANG_IDS.join(', ')}. Presets: ${CAPTION_PRESETS.map((p) => p.id).join(', ')}.`,
    { projectId: pid, language: z.enum(['he', 'en', 'auto']), translateTo: z.enum(CAPTION_LANG_IDS).optional().describe('Language of the captions, when it differs from the speech'), preset: z.string().optional(), maxWords: z.number().optional(), maxChars: z.number().optional(), engine: z.enum(['auto', 'local', 'cloud']).optional(), force: z.boolean().optional().describe('Transcribe again instead of using the saved transcript'), proofread: z.boolean().optional().describe('Put misheard words right from the sense of the whole talk before the captions are made (needs a connected AI model)'), brandId: z.string().optional().describe("A brand kit (list_brands) or 'default': captions in its look, and its logo in the corner") },
    async ({ projectId, ...rest }) => waitJob((await api('POST', `/api/projects/${projectId}/captions`, rest)).id),
  );
  tool(
    'set_caption_style',
    'Restyle or reposition all captions. transform: {x, y, scale}. style overrides: fontFamily, fontSize, color, highlight (none|color|box|reveal), highlightColor (the box behind the spoken word), highlightTextColor (the spoken word itself; with highlight "color", highlightColor alone sets it too)...',
    { projectId: pid, preset: z.string().optional(), style: z.record(z.string(), z.any()).optional(), transform: z.record(z.string(), z.any()).optional() },
    ({ projectId, ...rest }) => op(projectId, 'set_caption_style', rest),
  );
  tool(
    'translate_captions',
    `Translate the captions that are already on the timeline (for example after proofreading them) into another language, keeping every caption's timing and style. Uses the model set in the studio's AI agent tab. keepOriginal puts the translation on a new caption layer just under the original (smaller, not bold, in capitals for Latin-script languages), for captions in two languages; remove a caption layer with remove_track; without it the text is replaced. Languages: ${CAPTION_LANG_IDS.join(', ')}. Waits until done.`,
    { projectId: pid, to: z.enum(CAPTION_LANG_IDS), keepOriginal: z.boolean().optional(), trackId: z.string().optional().describe('Caption track to translate; default the first one with captions') },
    async ({ projectId, ...rest }) => waitJob((await api('POST', `/api/projects/${projectId}/captions/translate`, rest)).id),
  );
  tool('get_captions','List every caption with its id, start, end and text. Use it to proofread the transcription.', { projectId: pid }, (a) => api('GET', `/api/projects/${a.projectId}/captions`));
  tool('edit_caption', 'Correct the text of one caption. Word timings are kept when the number of words stays the same.', { projectId: pid, clipId: z.string(), text: z.string() }, (a) => op(a.projectId, 'update_clip', { clipId: a.clipId, patch: { text: a.text } }));
  tool('replace_in_captions', 'Replace a word or phrase in all captions at once, e.g. a name the transcription keeps getting wrong.', { projectId: pid, find: z.string(), replace: z.string() }, ({ projectId, ...rest }) => op(projectId, 'replace_in_captions', rest));
  tool('add_caption', 'Add a caption by hand at a timeline time.', { projectId: pid, start: z.number(), text: z.string(), duration: z.number().optional() }, ({ projectId, ...rest }) => op(projectId, 'add_caption', rest));
  tool(
    'import_captions',
    'Put subtitles from a subtitle file on the video: pass the text of an .srt, .vtt or .sbv (YouTube) file and each line goes on the caption layer at its own time, in the current caption style. Use it when the user already has a subtitle file instead of generating captions from the speech. replace=true clears the existing captions first.',
    { projectId: pid, text: z.string().describe('The whole content of the .srt, .vtt or .sbv file'), replace: z.boolean().optional() },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/captions/import`, rest),
  );
  tool('merge_captions', 'Join a caption with the one after it.', { projectId: pid, clipId: z.string() }, ({ projectId, ...rest }) => op(projectId, 'merge_captions', rest));
  tool('add_sfx', `Add a built-in sound effect at a timeline time. Sounds: ${SFX.map((s) => s.id).join(', ')}.`, { projectId: pid, sfx: z.string(), start: z.number(), volume: z.number().optional() }, ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/sfx`, rest));
  tool(
    'list_voices',
    'List text-to-speech voices (Cartesia). mine = only the voices of this account, including cloned ones. Returns id, name, language and gender. Use the id with speak.',
    { q: z.string().optional().describe('Search by name or description'), language: z.string().optional().describe('Language code, e.g. he, en'), mine: z.boolean().optional() },
    (a) => api('GET', `/api/voice/voices?${new URLSearchParams({ ...(a.q ? { q: a.q } : {}), ...(a.language ? { language: a.language } : {}), ...(a.mine ? { mine: '1' } : {}) })}`),
  );
  tool(
    'speak',
    'Turn text into speech (narration / voice-over) with Cartesia and add it to the project as an audio clip. Hebrew and English are detected from the text unless language is given. Without voiceId the last voice used in the studio is used. With start the clip is placed on the timeline at that time; without it the audio is only added to the media list. Each call uses Cartesia credits.',
    { projectId: pid, text: z.string(), voiceId: z.string().optional(), language: z.string().optional().describe('he, en, ... or auto (default)'), start: z.number().optional().describe('Timeline time in seconds'), speed: z.number().optional().describe('0.6 to 1.5, default 1'), emotion: z.string().optional().describe('e.g. neutral, calm, excited, happy, sad, angry') },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/speak`, rest),
  );
  tool(
    'clone_voice',
    'Create a new Cartesia voice from speech that is already in the project: a timeline clip (clipId) or part of an asset (assetId, from, duration). Needs 3 to 30 seconds of one person speaking clearly. Only clone a voice the user has the right to use. Returns the new voice id, which also becomes the default voice for speak.',
    { projectId: pid, name: z.string().describe('Name for the new voice'), language: z.string().optional().describe('Language the voice speaks, e.g. he or en. Default he'), clipId: z.string().optional(), assetId: z.string().optional(), from: z.number().optional().describe('Offset into the asset, seconds'), duration: z.number().optional() },
    ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/clone-voice`, rest),
  );
  tool('list_presets', 'List caption styles, title styles, transitions, effects (looks) and sound effects.', {}, async () => ({
    captionPresets: CAPTION_PRESETS.map((p) => p.id),
    titlePresets: TITLE_PRESETS.map((p) => p.id),
    transitions: TRANSITIONS.map((t) => t.id),
    fxPresets: FX_PRESETS.map((f) => ({ id: f.id, fx: f.fx })),
    sfx: SFX.map((s) => s.id),
  }));
  tool(
    'export',
    `Render the timeline to an MP4 file (H.264 + AAC, at the project frame rate, up to 60 fps). audio 'lossless' keeps the full sound quality (ALAC, a bigger file) for an archive, further editing or YouTube; other networks always get AAC. The whole mix is moved to about -14 LUFS, the level the networks play at; loudness 'keep' leaves it as mixed. Waits until the file is ready and returns its path. preset sizes it for a platform: ${EXPORT_PRESETS.map((x) => `${x.id} (${x.width}x${x.height})`).join(', ')}; a preset of another shape than the project reframes it: reframe 'fit' keeps the whole picture over a blurred copy, 'fill' crops the middle.`,
    { projectId: pid, preset: z.enum(EXPORT_PRESETS.map((x) => x.id) as [string, ...string[]]).optional(), reframe: z.enum(['fit', 'fill']).optional(), quality: z.enum(['high', 'medium', 'draft']).optional(), height: z.number().optional().describe('Output height, e.g. 720'), fps: z.number().optional(), start: z.number().optional(), end: z.number().optional(), filename: z.string().optional(), audio: z.enum(['lossless', 'aac']).optional().describe('Default aac'), loudness: z.enum(['social', 'keep']).optional().describe('Default social (-14 LUFS)') },
    async ({ projectId, ...rest }) => waitJob((await api('POST', `/api/projects/${projectId}/export`, rest)).id),
  );
  tool('get_job', 'Check a background job (export, transcription).', { jobId: sid }, (a) => api('GET', `/api/jobs/${a.jobId}`));
  tool('list_jobs', 'The recent background jobs (exports, transcriptions, automatic edits) with their status. Use it before restarting anything, or to find a job the user started in the editor.', {}, async () =>
    ((await api('GET', '/api/jobs')) as any[]).map((j) => ({ id: j.id, kind: j.kind, projectId: j.projectId, status: j.status, progress: j.progress, error: j.error })),
  );
  tool('list_fonts', 'The fonts installed in the studio (family names to use in a text or caption style), Hebrew and Latin.', {}, () => api('GET', '/api/fonts'));
  tool('add_google_font', 'Install a font from Google Fonts by its family name (e.g. "Rubik", "Assistant") so titles and captions can use it.', { family: z.string() }, (a) => api('POST', '/api/fonts/google', { family: a.family }));
  tool(
    'export_srt',
    'The captions of the timeline as an .srt subtitle file (text), for uploading next to the video on YouTube or a course platform.',
    { projectId: pid },
    async ({ projectId }) => {
      const res = await fetch(`${base}/api/projects/${projectId}/captions.srt`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(`No captions to export (${res.status})`);
      return res.text();
    },
  );
  tool('move_track', 'Move a layer up or down: index 0 is the top layer (drawn over everything).', { projectId: pid, trackId: z.string(), index: z.number().int() }, ({ projectId, ...rest }) => op(projectId, 'move_track', rest));
  tool(
    'add_overlay',
    'Lay a media file (light leak, film grain, dust, a transparent graphic) over the whole picture on its own top layer, with a blend mode. blend: screen (light leaks), overlay, multiply, soft-light, add...',
    { projectId: pid, assetId: z.string(), start: z.number().optional(), duration: z.number().optional(), blend: z.string().optional() },
    ({ projectId, ...rest }) => op(projectId, 'add_overlay', rest),
  );
  tool('remove_asset', 'Remove a file from the project media list (and its clips from the timeline).', { projectId: pid, assetId: z.string() }, ({ projectId, ...rest }) => op(projectId, 'remove_asset', rest));
  tool(
    'delete_project',
    'Delete a whole project for good (its timeline and media). Only when the user asked for it in so many words: pass confirm=true after telling them what will be deleted. This cannot be undone.',
    { projectId: pid, confirm: z.literal(true).describe('true only after the user confirmed') },
    ({ projectId }) => api('DELETE', `/api/projects/${projectId}`),
  );
  addAgentTools({ tool, api, waitJob, pid, base, remote });
  // Tools added by optional modules (the private edition's server/pro registers its own here at startup).
  const page = (uri: string, name: string, html: string) =>
    void server.registerResource(name, uri, { mimeType: 'text/html;profile=mcp-app' }, async () => ({ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: html, _meta: { ui: { prefersBorder: true } } }] }));
  for (const add of mcpExtensions) add({ tool, api, waitJob, pid, z, page, remote });
  return server;
}

type ToolFn = (name: string, description: string, shape: Record<string, z.ZodTypeAny>, fn: (a: any) => Promise<any>, opts?: { ui?: string }) => unknown;
/** Optional modules add MCP tools here; each is called for every MCP server the studio creates. */
/** `remote`: see createMcp. A tool that takes a file path must refuse when it is true: its own call to the API comes from this computer. */
export const mcpExtensions: ((h: { remote: boolean; tool: ToolFn; api: (method: string, url: string, body?: any) => Promise<any>; waitJob: (id: string) => Promise<any>; pid: z.ZodTypeAny; z: typeof z; page?: (uri: string, name: string, html: string) => void }) => void)[] = [];
