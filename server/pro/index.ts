// PRO (private edition only). server/index.ts loads this folder when it exists; the open-source export leaves
// it out (scripts/oss-export.mjs), so the public studio simply has no such routes.
import { splitTitle } from '../../shared/cover';
import { DESTINATIONS, cleanChoice } from '../../shared/destinations';
import { coverKit, coverTitle, makeCover, platePath, plates, setCover, usualCover } from './cover';
import { otherShape, setPlaces, shapeOf, versionsOf } from './variant';
import { shapeFromText } from '../../shared/shape';
import type express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { newProject } from '../../shared/ops';
import { applyBrand } from '../brands';
import { DIRS, deleteProject, listProjects, loadProject, mutate, saveProject, startJob } from '../store';
import { mcpExtensions } from '../mcp';
import { mountConcepts } from './concepts';
import { mountAiEdit } from './aiEdit';
import { mountUpgrade } from './upgrade';
import { mountDepth } from './depth';
import { mountWordEffect } from './wordEffect';
import { mountAnim } from './anim';
import { cleanShortsOptions, lastRun, makeReadyClips, saveRun } from './shorts';
import { mountGooglePhotos } from './gphotos';
import { mountPublish } from './publish/routes';
import { mountResults } from './results';
import { resultsTools } from './results/mcp';
import { narratorReady } from './narrator';
import { buildReel, checkNarration, cleanReelOptions, type ReelOptions } from './reel';
import { autoChoices, autoPlan, autoRequest, voiceReady } from './autoedit';
import { uid, type Word } from '../../shared/types';
import { proofread } from './proofread';
import { raw as expressRaw } from 'express';
import { captureLook, getLook, removeLook } from './look';
import { clientView, createClient, listClients, refreshLook, updateClient } from './clients';
import { addOutroSlide, getHouse, lastStyle, listStyles, outroFromAsset, outroPath, pickStyle, rememberStyle, removeOutro, saveHouse, setOutro, stripStyle } from './house';
import { addTasteNote, getTaste, saveTaste } from './taste';
import { currentMember } from '../who';
import { mountUsage, withUsage } from './usage';

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;

export function mount(app: express.Express, h: { wrap: Wrap; pid: (req: express.Request) => string; base: string; token: string }) {
  app.get('/api/pro', h.wrap(() => ({ features: ['reel', 'gphotos', 'shorts', 'concepts', 'publish', 'depth', 'words', 'anims'] })));
  mountGooglePhotos(app, h);
  mountConcepts(app, h);
  mountPublish(app, h);
  mountResults(app, h);
  resultsTools(h.base);
  mountDepth(app, h);
  mountAiEdit(app, h);
  mountUpgrade(app, h);
  mountWordEffect(app, h);
  mountAnim(app, h);
  mountUsage(app, h);

  // ----- clips ready to post (server/pro/shorts.ts) -----
  /** Make the clips: a job; its result is the run (each clip a new project, with its cover and post text). */
  app.post(
    '/api/projects/:id/pro/shorts',
    h.wrap((req) => {
      const p = loadProject(h.pid(req));
      const o = cleanShortsOptions(req.body || {});
      return startJob('smart', p.id, (update) => withUsage({ kind: 'shorts' }, () => makeReadyClips(p.id, o, h.base, update)));
    }),
  );
  /** The last run for this video, so the review screen comes back after a reload; clips deleted since are left out. */
  app.get(
    '/api/projects/:id/pro/shorts',
    h.wrap((req) => {
      const r = lastRun(h.pid(req));
      if (!r) return { run: null };
      const alive = new Set(listProjects().map((x: any) => x.id));
      return { run: { ...r, clips: r.clips.filter((c) => alive.has(c.projectId)) } };
    }),
  );
  /** Throw one clip away: its project is deleted and it leaves the run. */
  app.delete(
    '/api/projects/:id/pro/shorts/:cid',
    h.wrap((req) => {
      const r = lastRun(h.pid(req));
      const cid = String(req.params.cid);
      if (!r || !r.clips.some((c) => c.projectId === cid)) throw Object.assign(new Error('That clip is not in this run'), { status: 404 });
      try {
        deleteProject(cid);
      } catch {}
      saveRun({ ...r, clips: r.clips.filter((c) => c.projectId !== cid) });
      return { ok: true };
    }),
  );
  /** Take one picked item back out of the reel's media, before the reel is made (nothing on the timeline uses it yet). */
  app.delete(
    '/api/projects/:id/pro/reel/assets/:aid',
    h.wrap((req) => {
      const p = loadProject(h.pid(req));
      const aid = String(req.params.aid);
      if (p.tracks.some((t: any) => t.clips?.some((c: any) => c.assetId === aid))) throw Object.assign(new Error('This item is already in the edit'), { status: 409 });
      if (p.assets.some((a) => a.id === aid)) mutate(p.id, (d) => void (d.assets = d.assets.filter((a) => a.id !== aid)), String(req.headers['x-client-id'] || 'api'));
      return { ok: true };
    }),
  );
  /** The reel's shape, chosen after the media started uploading: a project that has no clips yet just changes size. */
  app.post(
    '/api/projects/:id/pro/reel/shape',
    h.wrap((req) => {
      const p = loadProject(h.pid(req));
      const wide = (req.body?.aspect || shapeFromText(String(req.body?.context || req.body?.prompt || ''))) === '16:9';
      const [w, hgt] = wide ? [1920, 1080] : [1080, 1920];
      if (p.width !== w || p.height !== hgt) {
        if (p.tracks.some((t: any) => t.clips?.length)) throw Object.assign(new Error('The project already has an edit'), { status: 409 });
        mutate(p.id, (d) => void ((d.width = w), (d.height = hgt)), String(req.headers['x-client-id'] || 'api'));
      }
      return { ok: true };
    }),
  );
  /** Can the narration be spoken with this voice? (No balance API at Cartesia: a word of speech is the test.) */
  app.get(
    '/api/pro/reel/voice-check',
    h.wrap((req) => {
      const voice = ['male', 'female', 'record'].includes(String(req.query.voice)) ? (String(req.query.voice) as any) : 'mine';
      return checkNarration(voice, req.query.lang === 'en' ? 'en' : 'he');
    }),
  );
  /** Turn the clips and photos of a project into one fast social edit. Returns a job; the result notes what fell short. */
  /**
   * The auto reel on a project. A project that already has an edit on its timeline is never overwritten: the auto
   * edit is made in a copy (same media, its own timeline), and the job's result says which project to open.
   */
  const prepareReel = async (srcId: string, o: ReelOptions, b: any, client: string) => {
    const src = loadProject(srcId);
    let target = src.id;
    if (src.tracks.some((t) => t.clips.length) && b.inPlace !== true) {
      const fresh = newProject(`${src.name} · ${o.ui === 'en' ? 'auto edit' : 'עריכה אוטומטית'}`.slice(0, 120), src.width, src.height, src.fps);
      const copy = { ...structuredClone(src), id: fresh.id, from: src.id, twin: undefined, dests: undefined, name: fresh.name, rev: 0, createdAt: fresh.createdAt, updatedAt: fresh.updatedAt, tracks: [] as any[], markIn: null, markOut: null };
      saveProject(copy as any);
      target = copy.id;
    }
    // The customer's brand kit when one was chosen (logo, colours, fonts on the whole edit); the default on request.
    const kitId = typeof b.brandId === 'string' && /^br_[a-z0-9]+$/.test(b.brandId) ? b.brandId : b.brand === true ? 'default' : '';
    if (kitId) await applyBrand(target, kitId, client).catch(() => {});
    return target;
  };
  const startReel = async (srcId: string, o: ReelOptions, b: any, client: string) => {
    const target = await prepareReel(srcId, o, b, client);
    return startJob('smart', target, (update) =>
      withUsage({ kind: 'reel' }, async () => {
        const made = await buildReel(target, o, (f, m) => update(Math.min(f, 0.96), m));
        const more = await finish([target], b, update);
        return { kind: 'reel', ...made, notes: [...made.notes, ...more.notes], also: more.also, projectId: target, copied: target !== srcId };
      }),
    );
  };
  app.post(
    '/api/projects/:id/pro/reel',
    h.wrap(async (req) => startReel(h.pid(req), cleanReelOptions(req.body || {}), req.body || {}, String(req.headers['x-client-id'] || 'api'))),
  );

  /**
   * What was chosen on top of the edit itself: where it goes (the export starts from it), the same video in the other
   * shape too, and a cover for each. None of it can fail the edit: the video is there already.
   */
  const finish = async (ids: string[], b: any, update: (f: number, m?: string) => void) => {
    const { dest, dests, shapes } = cleanChoice(b);
    const M = (he: string, en: string) => (b.ui === 'en' ? en : he);
    const also: { projectId: string; shape: string }[] = [];
    const notes: string[] = [];
    if (dest) for (const id of ids) mutate(id, (d) => {
      const mine = dests.filter((x) => x.shape === shapeOf(d)).map((x) => x.id);
      if (mine.length) ((d.dest = mine[0]), (d.dests = mine));
    }, 'auto');
    if (shapes === 'both') {
      update(0.97, M('מתאים גם לצורה השנייה', 'Fitting the other shape too'));
      for (const id of ids)
        try {
          also.push(await otherShape(id, dests.map((d) => d.id)));
        } catch (e: any) {
          notes.push(M(`הגרסה בצורה השנייה לא נוצרה: ${String(e?.message || e).slice(0, 140)}`, `The other shape was not made: ${String(e?.message || e).slice(0, 140)}`));
        }
    }
    if (b.cover === true) {
      update(0.98, M('מכין קאבר', 'Making the cover'));
      for (const id of ids)
        try {
          const p = loadProject(id);
          const has = Object.values(p.covers || {})[0];
          const words = has?.main ? { pre: has.pre, main: has.main } : await coverTitle(p, b.ui === 'en' ? 'en' : 'he');
          for (const target of [id, ...also.filter((x) => ids.indexOf(id) === also.indexOf(x)).map((x) => x.projectId)]) {
            const q = loadProject(target);
            const shape = shapeOf(q);
            if (!q.covers?.[shape]) await makeCover(target, { ...words, shape, ...(await usualCover(q, shape)) });
          }
        } catch (e: any) {
          console.error('[auto cover]', e?.message || e);
          notes.push(M(`הקאבר לא נוצר: ${String(e?.message || e).slice(0, 140)}`, `The cover was not made: ${String(e?.message || e).slice(0, 140)}`));
        }
    }
    return { also, notes };
  };

  // ----- the same video for other places (server/pro/variant.ts) -----
  app.get('/api/projects/:id/versions', h.wrap((req) => ({ versions: versionsOf(h.pid(req)) })));
  app.post('/api/projects/:id/versions', h.wrap(async (req) => ({ versions: await setPlaces(h.pid(req), req.body?.dests) })));
  /** What was changed here goes to the other shape too, framed anew. What was changed there by hand is replaced. */
  app.post('/api/projects/:id/versions/refresh', h.wrap(async (req) => {
    const id = h.pid(req);
    const other = versionsOf(id)[1];
    if (!other) throw Object.assign(new Error('This video has one shape only'), { status: 400 });
    await otherShape(id, [], other.id);
    return { versions: versionsOf(id) };
  }));

  // ----- covers (server/pro/cover.ts) -----
  app.get('/api/projects/:id/cover', h.wrap(async (req) => {
    const p = loadProject(h.pid(req));
    const kit = coverKit();
    const hook = p.tracks.find((t) => t.kind === 'text' && t.name === 'Hook')?.clips[0]?.text || '';
    return { covers: p.covers || {}, shape: shapeOf(p), title: splitTitle(hook || p.name.replace(/ · .*/, '')), usual: await usualCover(p, shapeOf(p)), own: kit ? { plates: await plates(), request: kit.request } : null };
  }));
  app.post('/api/projects/:id/cover', h.wrap((req) => makeCover(h.pid(req), req.body || {})));
  app.post('/api/projects/:id/cover/title', h.wrap((req) => coverTitle(loadProject(h.pid(req)), req.body?.ui === 'en' ? 'en' : 'he')));
  /** A picture made elsewhere: by path from an agent on this computer, or uploaded from any screen. */
  app.post('/api/projects/:id/cover/file', h.wrap((req) => {
    if ((req as any).remote || currentMember()) throw Object.assign(new Error('A file path works only on the computer itself. Upload the picture instead.'), { status: 403 });
    return setCover(h.pid(req), String(req.body?.path || ''), req.body?.shape);
  }));
  app.put('/api/projects/:id/cover/file', expressRaw({ type: () => true, limit: '25mb' }), h.wrap(async (req) => {
    const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as Record<string, string>)[String(req.headers['content-type'] || '').split(';')[0]];
    if (!ext || !Buffer.isBuffer(req.body)) throw Object.assign(new Error('Choose a PNG, JPG or WEBP picture.'), { status: 400 });
    const id = h.pid(req);
    loadProject(id);
    const tmp = path.join(DIRS.tmp, `${uid('cover_')}.${ext}`);
    fs.writeFileSync(tmp, req.body);
    try {
      return await setCover(id, tmp, req.query.shape);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }));
  app.get('/api/pro/cover-plates/:file', (req, res) => {
    const f = platePath(String(req.params.file));
    if (!f) return void res.status(404).end();
    res.set('cache-control', 'private, max-age=86400').sendFile(f);
  });

  // ----- "edit it for me": one button for any upload (server/pro/autoedit.ts) -----
  /** What it would make of this project, before it runs. */
  app.get(
    '/api/projects/:id/pro/auto',
    h.wrap((req) => {
      const p = loadProject(h.pid(req));
      // The style to offer first: the project's own brand, else the one last used for an automatic edit, else the default.
      const styles = listStyles();
      const own = styles.find((s) => s.id === p.brand?.id)?.id || styles.find((s) => s.id === lastStyle())?.id || styles.find((s) => s.isDefault)?.id || null;
      return { plan: autoPlan(p, String(req.query.want || ''), req.query.narrated === '1'), taste: getTaste(), voiceReady: voiceReady(), narrator: narratorReady(), styles, styleId: own };
    }),
  );
  /** Run it: the auto reel, or clips from the talk, with the creator's taste, in the chosen house style. */
  app.post(
    '/api/projects/:id/pro/auto',
    h.wrap(async (req) => {
      const id = h.pid(req);
      const b = req.body || {};
      const choices = autoChoices(b);
      const plan = autoPlan(loadProject(id), String(b.want || ''), b.narrated === true);
      let context = typeof b.context === 'string' ? b.context.slice(0, 4000) : '';
      // "בסגנון של סטודיו נגה" in the context works as well as choosing it; the words then leave the context, so they
      // do not steer what the edit is about.
      const brandId = choices.brand === false ? undefined : pickStyle({ brandId: b.brandId, style: b.style, context });
      if (brandId) context = stripStyle(context, brandId);
      if (brandId && !currentMember()) rememberStyle(brandId);
      const pick = cleanChoice(b);
      const r = autoRequest(id, plan, { ...choices, context, dest: pick.dest?.id, ...(b.length !== undefined ? { length: pick.length } : {}), aspect: b.aspect || (pick.shapes === 'both' ? undefined : pick.shapes) || (shapeFromText(context) ? undefined : pick.dest?.shape), ui: b.ui, brandId, ...(typeof b.broll === 'boolean' ? { broll: b.broll } : {}), ...(b.own === false ? { own: false } : {}), ...(['none', 'mine', 'record'].includes(b.narration) ? { narration: b.narration } : {}), ...(typeof b.follow === 'string' ? { follow: b.follow.slice(0, 60) } : {}) });
      if (plan.kind === 'prompt' && String(b.context || '').trim().length < 12) throw Object.assign(new Error(b.ui === 'en' ? 'Write what the video is about (a sentence or two).' : 'כתבו על מה הסרטון (משפט או שניים).'), { status: 400 });
      if (r.kind === 'reel') return Object.assign(await startReel(id, r.options, { ...b, brandId }, String(req.headers['x-client-id'] || 'api')), { auto: id });
      return Object.assign(startJob('smart', id, (update) => withUsage({ kind: 'shorts' }, async () => {
        try {
          const run = await makeReadyClips(id, r.options, h.base, (f, m) => update(Math.min(f, 0.96), m));
          const more = await finish(run.clips.map((c) => c.projectId), b, update);
          return { kind: plan.kind, sourceId: id, run: { ...run, notes: [...run.notes, ...more.notes] }, also: more.also };
        } catch (e: any) {
          // Nobody speaks in it after all: the same footage as pictures and music.
          if (e?.code !== 'nospeech' || plan.kind !== 'polish') throw e;
          const o = cleanReelOptions({ aspect: r.options.aspect, length: 90, narration: { on: false, lang: b.ui }, captions: true, cta: { on: false }, context, ui: b.ui, assets: [plan.main!.assetId], broll: false, follow: r.options.follow || false });
          const target = await prepareReel(id, o, { brandId }, 'auto');
          const made = await buildReel(target, o, (f, m) => update(Math.min(f, 0.96), m));
          const more = await finish([target], b, update);
          return { kind: 'reel', ...made, notes: [...made.notes, ...more.notes], also: more.also, projectId: target, copied: target !== id };
        }
      })), { auto: id });
    }),
  );

  // ----- house styles: a brand kit plus how automatic edits treat it (server/pro/house.ts) -----
  app.get('/api/pro/styles', h.wrap(() => listStyles()));
  app.put('/api/pro/styles/:bid', h.wrap((req) => saveHouse(String(req.params.bid), req.body || {})));
  // The style's end slide, like CapCut's fixed ending: uploaded once (or taken from a project), added to every video.
  app.put('/api/pro/styles/:bid/outro', expressRaw({ type: () => true, limit: '25mb' }), h.wrap((req) => setOutro(String(req.params.bid), req.body as Buffer, String(req.headers['content-type'] || ''))));
  app.post('/api/pro/styles/:bid/outro/from', h.wrap((req) => outroFromAsset(String(req.params.bid), String(req.body?.projectId || ''), String(req.body?.assetId || ''))));
  app.delete('/api/pro/styles/:bid/outro', h.wrap((req) => removeOutro(String(req.params.bid))));
  app.get('/api/pro/styles/:bid/outro', (req, res) => {
    const f = outroPath(String(req.params.bid));
    if (!f) return void res.status(404).end();
    res.set('cache-control', 'private, max-age=86400').sendFile(f);
  });
  // ----- customers: one onboarding, then every upload in their look (server/pro/clients.ts) -----
  app.get('/api/pro/clients', h.wrap(() => listClients()));
  app.post('/api/pro/clients', h.wrap((req) => createClient(req.body || {})));
  app.get('/api/pro/clients/:bid', h.wrap((req) => clientView(String(req.params.bid))));
  app.put('/api/pro/clients/:bid', h.wrap((req) => updateClient(String(req.params.bid), req.body || {})));
  /** After a new logo or end slide: the look made from the choices again. */
  app.post('/api/pro/clients/:bid/refresh', h.wrap((req) => refreshLook(String(req.params.bid))));
  // The look of an approved project (captions, hook, opening credit, beats, logo, end slide) kept for the style.
  app.post('/api/pro/styles/:bid/look/from', h.wrap((req) => captureLook(String(req.params.bid), String(req.body?.projectId || ''))));
  app.get('/api/pro/styles/:bid/look', h.wrap((req) => getLook(String(req.params.bid))));
  app.delete('/api/pro/styles/:bid/look', h.wrap((req) => removeLook(String(req.params.bid))));
  /** Put the style's end slide on a project now (an edit made before it was set). */
  app.post('/api/projects/:id/pro/outro', h.wrap(async (req) => ({ added: await addOutroSlide(h.pid(req), String(req.body?.brandId || ''), String(req.headers['x-client-id'] || 'api')) })));

  // ----- the creator's taste (server/pro/taste.ts) -----
  app.get('/api/pro/taste', h.wrap(() => getTaste()));
  app.put('/api/pro/taste', h.wrap((req) => saveTaste(req.body || {})));
  app.post('/api/pro/taste/notes', h.wrap((req) => addTasteNote(String(req.body?.note || ''))));

  // The AI agent (and MCP clients) run the same auto edit, rather than cutting dozens of clips one op at a time.
  mcpExtensions.push(({ tool, api, waitJob, pid, z, remote }) => {
    tool(
      'edit_for_me',
      "The one-button automatic edit, in the creator's own taste: it looks at the project and makes the right thing. Many clips and photos -> one fast story video (narration, music, captions, effects); one long talk (a class, a lecture, a podcast) -> clips ready to post; one short talk -> one polished clip. Use it when the user asks to 'edit it for me' or for an automatic edit without saying which kind. context: what it is about (who, where, what matters), optional. Takes minutes.",
      {
        projectId: pid,
        context: z.string().optional(),
        want: z.enum(['one', 'clips', 'reel']).optional().describe("What to make: 'one' = this one video, edited, in the speaker's own voice; 'clips' = several short videos from a talk; 'reel' = one story from many clips and photos. Default: chosen from the footage (a talk of 2.5 minutes or more becomes clips)"),
        broll: z.boolean().optional().describe('Show pictures of what is said, over the speaker: official footage and free stock. Other videos and photos in the project are used this way by themselves'),
        own: z.boolean().optional().describe('false leaves those other videos and photos of the project out'),
        narration: z.enum(['none', 'mine', 'record']).optional().describe('Only for a story from many clips: a spoken narration or none'),
        narrated: z.boolean().optional().describe('With narration: a narration tells the story INSTEAD of the voice in the footage, also when it is one video of someone talking. Only when the user asked for a narration'),
        silences: z.boolean().optional().describe('false keeps the pauses and fillers of a talk'),
        shorten: z.boolean().optional().describe('false keeps everything that was said, in its order and speed; default: cut to the essence, opened with the strongest sentence'),
        music: z.boolean().optional().describe('Background music; default: the taste'),
        effects: z.boolean().optional().describe('Effects, stickers, graphics and their sounds; default: the taste'),
        captions: z.boolean().optional(),
        brand: z.boolean().optional().describe('false: no brand on this video (no logo, colours or closing name)'),
        dest: z.enum(DESTINATIONS.map((d) => d.id) as [string, ...string[]]).optional().describe('Where the video goes: sets its shape, its usual and longest length, and the export (file size limit included). ' + DESTINATIONS.map((d) => `${d.id}: ${d.shape}${d.max ? `, up to ${d.max} s` : ''}`).join('; ')),
        dests: z.array(z.enum(DESTINATIONS.map((d) => d.id) as [string, ...string[]])).optional().describe('Several places at once, the main one first: places of one shape share a video, places of both shapes make two projects. The length is limited by the shortest maximum'),
        length: z.number().optional().describe('Length in seconds (10-900); 0 = as long as the material holds up. Never longer than what can be shown without repeating footage. Default: the usual for dest, else by the material'),
        aspect: z.enum(['9:16', '16:9']).optional().describe('The shape the user asked for. Without it: the shape of dest, or what their words in context say, else 9:16'),
        shapes: z.enum(['9:16', '16:9', 'both']).optional().describe("'both': the finished video in 9:16 and in 16:9, each framed for its shape, as two projects"),
        cover: z.boolean().optional().describe('Also make a cover image in the shape of the video'),
        follow: z.string().optional().describe("Name in the closing 'follow NAME' card; '' for none (when the speaker is not the creator). Default: the house style's name, else the taste's creator."),
        style: z.string().optional().describe("The house style (a customer / brand kit) by name or id, e.g. 'סטודיו נגה', or 'mine' for the default kit: its logo, colours, fonts, captions, saved look, end slide and closing name go on every clip. list_clients lists them. Without it: the project's own brand, else the last style used."),
      },
      async ({ projectId, ...rest }) => {
        const job = await api('POST', `/api/projects/${projectId}/pro/auto`, rest);
        const r = await waitJob(job.id);
        return r.kind === 'reel' ? { ...r, editorUrl: `${h.base}/?project=${r.projectId}` } : { kind: r.kind, also: r.also, topic: r.run?.topic, notes: r.run?.notes, clips: (r.run?.clips || []).map((c: any) => ({ title: c.title, duration: c.duration, projectId: c.projectId, editorUrl: `${h.base}/?project=${c.projectId}` })) };
      },
    );
    tool('get_versions', 'The shapes of this video (tall, wide), each a project of its own, and the places each goes to.', { projectId: pid }, ({ projectId }) => api('GET', `/api/projects/${projectId}/versions`));
    tool('set_destinations', 'Convert a finished video for other places: give ALL the places it goes to. A place of the other shape makes a version framed anew for it (a project of its own, returned here), with the whole edit kept: cuts, captions, titles, music, effects. Nothing is deleted. Then look at the new version with look_at_video, and export each project with the preset of each place.', { projectId: pid, dests: z.array(z.enum(DESTINATIONS.map((d) => d.id) as [string, ...string[]])).min(1) }, ({ projectId, dests }) => api('POST', `/api/projects/${projectId}/versions`, { dests }));
    tool('refresh_version', 'After changes in this project: make its other shape again from it. Changes made by hand in the other version are replaced, so ask first.', { projectId: pid }, ({ projectId }) => api('POST', `/api/projects/${projectId}/versions/refresh`));
    tool(
      'make_cover',
      "Make a cover (thumbnail) for a video from its own footage: a sharp frame, a big two-line title, the brand's colours and logo, in the shape of the video. It is saved with the project and returned as a file. Without a title one is written from what is said in the video. frame: another frame (0 = the sharpest, 1, 2...). template 'own' uses the owner's cover kit, when there is one.",
      { projectId: pid, pre: z.string().optional().describe('The small first line, 1-4 words'), main: z.string().optional().describe('The big line, 1-3 words'), shape: z.enum(['9:16', '16:9']).optional(), template: z.enum(['bold', 'card', 'block', 'light', 'own']).optional(), frame: z.number().optional() },
      ({ projectId, ...rest }) => api('POST', `/api/projects/${projectId}/cover`, rest),
    );
    tool(
      'set_cover',
      'Keep a cover made elsewhere (by an image model, for example) with the video: the full path of a PNG, JPG or WEBP file on this computer. It is cropped to the shape and shows up in the studio, ready to download and to post.',
      { projectId: pid, path: z.string(), shape: z.enum(['9:16', '16:9']).optional() },
      ({ projectId, ...rest }) => {
        if (remote) throw new Error('A file path works only on the computer itself. Upload the picture in the cover window of the studio instead.');
        return api('POST', `/api/projects/${projectId}/cover/file`, rest);
      },
    );
    tool(
      'make_video',
      "Make a finished short video from a prompt alone, with no footage from the user: the studio researches the subject, fetches official footage of it (the keynote, the product film) and official logos, writes the story, narrates it in the creator's voice, adds music, captions and effects, and returns the project to open. Use it for 'make me a video about X' when the user has uploaded nothing. For footage the user did upload, use edit_for_me on that project instead.",
      { prompt: z.string().describe('What the video is about and what must be in it, in the words of the user'), name: z.string().optional(), aspect: z.enum(['9:16', '16:9']).optional(), follow: z.string().optional(), style: z.string().optional().describe('House style by name or id (list_clients); default the last one used') },
      async ({ prompt, name, aspect, follow, style }) => {
        aspect ||= shapeFromText(prompt) || '9:16';
        const wide = aspect === '16:9';
        const p = await api('POST', '/api/projects', { name: (name || prompt).slice(0, 60), width: wide ? 1920 : 1080, height: wide ? 1080 : 1920, fps: 30 });
        const job = await api('POST', `/api/projects/${p.id}/pro/auto`, { context: prompt, aspect, follow, style });
        const r = await waitJob(job.id);
        return { ...r, editorUrl: `${h.base}/?project=${r.projectId}` };
      },
    );
    tool(
      'publishing_state',
      "Publishing and scheduling: which social accounts are connected (YouTube, X, Instagram), the timing rules (publish at once, at the weekly slots, or ask each time), and the queue of posts with their state. Read-only.",
      {},
      () => api('GET', '/api/pro/publish/state'),
    );
    tool(
      'prepare_post',
      "Put a finished video in the publishing queue as a post WAITING FOR THE CREATOR'S APPROVAL: title, caption and hashtags for a project. It is never published by this tool: the creator approves it (now, at the next slot, or at a time they choose) in the studio's publishing center or in the Telegram bot. Tell the user it is waiting for their approval.",
      { projectId: pid, title: z.string(), caption: z.string().optional(), hashtags: z.array(z.string()).optional() },
      ({ projectId, title, caption, hashtags }) => api('POST', '/api/pro/publish/posts', { projectId, title, caption, hashtags }),
    );
    tool(
      'set_taste',
      "Change the creator's taste for automatic edits. Only the fields given change: creator (name), follow (end with 'follow NAME'), narration ('mine' cloned voice, 'record', 'none'), tempo (1-1.4), music ('compose', 'beat', 'none'), fx ('full', 'light', 'off'), landing (words that land on the strongest moment, when there is one), logo, notes (the full list of standing rules, to edit or remove one), pronounce (words the narration must say differently: {word, say} or {word, why} to keep it on screen only). Use add_taste_note to add a single rule.",
      { creator: z.string().optional(), follow: z.boolean().optional(), narration: z.enum(['mine', 'record', 'none']).optional(), tempo: z.number().optional(), music: z.enum(['compose', 'beat', 'none']).optional(), fx: z.enum(['full', 'light', 'off']).optional(), landing: z.boolean().optional(), anims: z.boolean().optional().describe('Ready animations where a number, a list or a comparison is said'), logo: z.boolean().optional(), notes: z.array(z.string()).optional(), pronounce: z.array(z.object({ word: z.string(), say: z.string().optional(), why: z.string().optional() })).optional() },
      async (patch) => api('PUT', '/api/pro/taste', { ...(await api('GET', '/api/pro/taste')), ...patch }),
    );
    tool('get_taste', "The creator's taste for automatic edits: name, narration, pace, music, effects, logo, their standing notes and the pronunciation list.", {}, () => api('GET', '/api/pro/taste'));
    tool(
      'add_taste_note',
      "Remember one rule of the creator's taste for every future automatic edit (e.g. 'open on a question, not a statement', 'no music under Torah classes'). Use it when the user corrects an automatic edit in a way that should hold next time. One short sentence in the user's own words.",
      { note: z.string() },
      ({ note }) => api('POST', '/api/pro/taste/notes', { note }),
    );
    tool(
      'auto_edit',
      "Make the studio's automatic high-energy edit from the project's clips and photos: the AI watches every clip, picks the best moments and builds a fast social edit (a new shot every 1-2 s cut on the beat, push-in zooms on the subject, a hook title, short on-screen lines or captions, whooshes, music (the studio's own beat when there is none), and an optional 'comment WORD' call to action). Use it whenever the user asks for an automatic, fast or energetic edit of many clips, instead of cutting by hand. A project that already has an edit is never overwritten: the auto edit is built in a new copy, and the result says which project (projectId, editorUrl). Takes a few minutes, longer for dozens of clips. Narration: none by default (text on screen); 'record' writes a script the user records with the teleprompter; 'mine', 'male', 'female' speak it (costs voice credits).",
      {
        projectId: pid,
        aspect: z.enum(['9:16', '16:9']).optional().describe('Default 9:16'),
        length: z.enum(['90', '180', 'long']).optional().describe('Target seconds; long = as long as the material holds up. Default 90'),
        narration: z.enum(['none', 'record', 'mine', 'male', 'female']).optional(),
        lang: z.enum(['he', 'en']).optional().describe('Language of the titles and narration; default he'),
        context: z.string().optional().describe("What the media is about, in the user's words: where, who, what to stress"),
        ctaWord: z.string().optional().describe('The word for "comment WORD"; omit for no call to action'),
        ctaOffer: z.string().optional().describe('What they get for commenting'),
        follow: z.string().optional().describe("The creator's name: the video ends with 'follow NAME for more', spoken and on screen"),
        style: z.string().optional().describe('House style by name or id (list_clients): its logo, colours, fonts and captions'),
      },
      async ({ projectId, aspect, length, narration, lang, context, ctaWord, ctaOffer, follow, style }) => {
        const n = narration || 'none';
        let brandId: string | undefined;
        if (style) {
          const all: any[] = await api('GET', '/api/pro/styles');
          const q = String(style).trim().toLowerCase();
          brandId = (all.find((s) => s.id === style) || all.find((s) => String(s.name || '').toLowerCase() === q) || all.find((s) => String(s.name || '').toLowerCase().includes(q)) || (q === 'mine' ? all.find((s) => s.isDefault) : undefined))?.id;
          if (!brandId) throw new Error(`No house style called "${style}". list_clients lists them.`);
        }
        const job = await api('POST', `/api/projects/${projectId}/pro/reel`, {
          ...(brandId ? { brandId } : {}),
          aspect: aspect || shapeFromText(context || '') || '9:16',
          length: length === 'long' ? 'long' : Number(length || 90),
          narration: { on: n !== 'none', voice: n === 'none' ? 'mine' : n, lang: lang || 'he' },
          captions: true,
          context,
          cta: ctaWord ? { on: true, word: ctaWord, offer: ctaOffer } : { on: false },
          follow,
          ui: lang || 'he',
        });
        const r = await waitJob(job.id);
        return { ...r, editorUrl: `${h.base}/?project=${r.projectId}` };
      },
    );

    // ----- planning before running -----
    tool(
      'plan_edit_for_me',
      "What edit_for_me would make of a project before it runs (a story video from many clips, clips from a long talk, or one polished clip), the house styles it can use, and the one it would pick. Read-only; use it to tell the user the plan and ask which style when it is not obvious.",
      { projectId: pid },
      ({ projectId }) => api('GET', `/api/projects/${projectId}/pro/auto`).then((r: any) => ({ plan: r.plan, styleId: r.styleId, styles: (r.styles || []).map((s: any) => ({ id: s.id, name: s.name, isDefault: s.isDefault })) })),
    );

    // ----- clips ready to post, with every option -----
    tool(
      'make_ready_clips',
      "Cut a long talk (a class, a lecture, a podcast, an interview) into clips ready to post, with every option. Each clip becomes its own editable project with captions, a hook, cover and post text, in the house style. whole=true makes ONE video of the whole talk instead (its story kept: the strongest hook up front, the conclusion kept). pace 'fast' (default) is the Gen Z rhythm (pauses cut, slight speed-up, a zoom every few seconds); 'calm' keeps the speaker's breath. Takes minutes.",
      {
        projectId: pid,
        count: z.number().int().optional().describe('How many clips, 1-12; default 3'),
        maxSec: z.enum(['30', '45', '60', '90']).optional().describe('Longest clip, seconds; default 60'),
        aspect: z.enum(['9:16', '16:9', '1:1']).optional(),
        brandId: z.string().optional().describe('The house style (from list_clients or list_brands)'),
        style: z.enum(['respectful', 'energetic', 'auto']).optional(),
        pace: z.enum(['fast', 'calm']).optional(),
        whole: z.boolean().optional(),
        focus: z.string().optional().describe('What to look for, in the user words'),
        language: z.enum(['he', 'en', 'auto']).optional(),
        broll: z.boolean().optional().describe('Cut to pictures of what is talked about'),
        fx: z.enum(['full', 'light', 'off']).optional(),
        endCard: z.boolean().optional().describe("Add the style's end slide"),
        follow: z.string().optional().describe("Name for the closing 'follow NAME'; '' for none"),
        words: z.array(z.string()).optional().describe('Names and terms the captions must spell exactly'),
        captions: z.boolean().optional(),
        cover: z.boolean().optional(),
      },
      async ({ projectId, maxSec, ...rest }) => {
        const job = await api('POST', `/api/projects/${projectId}/pro/shorts`, { ...rest, ...(maxSec ? { maxSec: Number(maxSec) } : {}) });
        const run = await waitJob(job.id);
        return { topic: run?.topic, notes: run?.notes, clips: (run?.clips || []).map((c: any) => ({ title: c.title, duration: c.duration, projectId: c.projectId, editorUrl: `${h.base}/?project=${c.projectId}` })) };
      },
    );
    tool('list_ready_clips', 'The clips made last time from this talk (each a project), with title, length and link.', { projectId: pid }, async ({ projectId }) => {
      const { run } = await api('GET', `/api/projects/${projectId}/pro/shorts`);
      return run ? { topic: run.topic, clips: run.clips.map((c: any) => ({ title: c.title, duration: c.duration, projectId: c.projectId, editorUrl: `${h.base}/?project=${c.projectId}` })) } : { clips: [] };
    });

    /** A brand kit / customer id: only this shape reaches a URL. */
    const bid = z.string().regex(/^br_[a-z0-9]+$/, 'A style id looks like br_abc123 (list_clients)');
    // ----- customers: a brand kit plus who they are, their captions and their kind of edit -----
    const social = z.object({ instagram: z.string().optional(), tiktok: z.string().optional(), youtube: z.string().optional(), facebook: z.string().optional(), website: z.string().optional(), phone: z.string().optional() }).optional();
    const captions = z.object({ preset: z.string().optional(), highlight: z.string().optional().describe('Hex colour of the box behind the spoken word'), text: z.string().optional().describe('Hex colour of the caption text') }).optional();
    const clientShape = {
      name: z.string().optional(),
      credit: z.object({ name: z.string().optional(), title: z.string().optional() }).optional().describe("The speaker's name and title, shown in the first seconds"),
      social,
      kind: z.enum(['calm', 'lively', 'auto']).optional().describe('calm = respectful edits (Torah, lectures), lively = energetic'),
      captions,
      colors: z.object({ primary: z.string().optional(), accent: z.string().optional(), light: z.string().optional(), dark: z.string().optional() }).optional(),
      fonts: z.object({ heading: z.string().optional(), body: z.string().optional() }).optional(),
      logoCorner: z.enum(['tl', 'tr', 'bl', 'br']).optional(),
      words: z.array(z.string()).optional().describe('Names and terms their captions must spell exactly'),
      broll: z.enum(['auto', 'on', 'off']).optional(),
    };
    /** A logo or end slide taken from a file already in a project. */
    const fromAsset = z.object({ projectId: pid, assetId: z.string().regex(/^[\w-]+$/) }).optional();
    const attach = async (bid: string, logoFrom?: { projectId: string; assetId: string }, outroFrom?: { projectId: string; assetId: string }) => {
      if (logoFrom) await api('PUT', `/api/brands/${bid}`, { logoFrom });
      if (outroFrom) await api('POST', `/api/pro/styles/${bid}/outro/from`, outroFrom);
      return logoFrom || outroFrom ? api('POST', `/api/pro/clients/${bid}/refresh`) : api('GET', `/api/pro/clients/${bid}`);
    };
    tool('list_clients', 'The customers (each a brand kit with its profile): name, credit, social, caption colours, kind of edit, logo, end slide, look, and how many projects. The id works as brandId / style everywhere.', {}, () => api('GET', '/api/pro/clients'));
    tool('get_client', 'One customer in full.', { clientId: bid }, (a) => api('GET', `/api/pro/clients/${a.clientId}`));
    tool(
      'create_client',
      "Onboard a customer once, so every later upload of theirs comes out in their look: name, speaker credit, social handles (the end card's call to action), caption colours, calm or lively, and optionally their logo and end slide from files already imported into a project (logoFrom / outroFrom). Returns the customer; use its id as brandId.",
      { ...clientShape, name: z.string(), logoFrom: fromAsset, outroFrom: fromAsset },
      async ({ logoFrom, outroFrom, ...b }) => {
        const c = await api('POST', '/api/pro/clients', b);
        return attach(c.id, logoFrom, outroFrom);
      },
    );
    tool(
      'update_client',
      'Change a customer: only the fields given change. rebuildLook=true remakes their look from these choices even if it was saved from a project.',
      { clientId: bid, ...clientShape, rebuildLook: z.boolean().optional(), logoFrom: fromAsset, outroFrom: fromAsset },
      async ({ clientId, logoFrom, outroFrom, ...b }) => {
        await api('PUT', `/api/pro/clients/${clientId}`, b);
        return attach(clientId, logoFrom, outroFrom);
      },
    );

    // ----- house styles: how automatic edits treat a brand kit -----
    tool(
      'set_house_style',
      "How automatic edits treat a brand kit: follow (closing name; '' for none), endCard (add the end slide), style (respectful/energetic/auto), fx, broll, pace, words (exact spellings). The whole style is replaced, so pass what should stay too (get it with list_clients).",
      {
        brandId: bid,
        follow: z.string().optional(),
        endCard: z.boolean().optional(),
        style: z.enum(['respectful', 'energetic', 'auto']).optional(),
        fx: z.enum(['full', 'light', 'off']).optional(),
        broll: z.enum(['auto', 'on', 'off']).optional(),
        pace: z.enum(['fast', 'calm']).optional(),
        words: z.array(z.string()).optional(),
      },
      ({ brandId, ...b }) => api('PUT', `/api/pro/styles/${brandId}`, b),
    );
    tool(
      'save_look_from_project',
      "Keep the look of a project the user approved (captions, hook, opening credit, beats, logo, end slide) for a style, so every automatic edit in that style comes out the same. Use it when the user says 'like this one' or 'save this style'.",
      { brandId: bid, projectId: pid },
      (a) => api('POST', `/api/pro/styles/${a.brandId}/look/from`, { projectId: a.projectId }),
    );
    tool('clear_look', "Forget a style's saved look (its next edits use the plain choices).", { brandId: bid }, (a) => api('DELETE', `/api/pro/styles/${a.brandId}/look`));
    tool(
      'set_style_outro',
      "Set a style's fixed end slide (like CapCut's fixed ending) from an image or short video already in a project: it closes every video in that style. remove=true takes it away.",
      { brandId: bid, projectId: pid.optional(), assetId: z.string().regex(/^[\w-]+$/).optional(), remove: z.boolean().optional() },
      async ({ brandId, projectId, assetId, remove }) => {
        if (remove) return api('DELETE', `/api/pro/styles/${brandId}/outro`);
        if (!projectId || !assetId) throw new Error('projectId and assetId of the image or video are needed');
        return api('POST', `/api/pro/styles/${brandId}/outro/from`, { projectId, assetId });
      },
    );
    tool('add_end_slide', "Put a style's end slide at the end of a project now (an edit made before the slide was set).", { projectId: pid, brandId: bid }, (a) => api('POST', `/api/projects/${a.projectId}/pro/outro`, { brandId: a.brandId }));
  });
}

/** For the captions of the core (server/index.ts): misheard words put right, and a brand's own caption look. */
export const captionExtras = {
  proofread: (tr: Record<string, Word[]>, brandId?: string) => proofread(tr, { words: brandId ? getHouse(brandId).words : [] }),
  look(projectId: string, brandId: string) {
    const look = getLook(brandId);
    const p = loadProject(projectId);
    // A saved look was made for a tall picture.
    if (!look || p.width > p.height) return;
    mutate(projectId, (d) => {
      const t = d.tracks.find((x) => x.kind === 'caption' && x.clips.length);
      if (t && look.captions) {
        t.style = structuredClone(look.captions.style);
        if (look.captions.transform) t.transform = structuredClone(look.captions.transform);
        if (look.captions.captionPreset) t.captionPreset = look.captions.captionPreset;
      }
      if (d.watermark && look.logo) d.watermark = { ...d.watermark, ...look.logo };
    }, 'captions');
  },
};
