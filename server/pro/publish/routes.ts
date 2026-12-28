// PRO publishing: the routes of the publishing center. One owner for now ("local", the person at this studio); the
// online studio will pass the signed-in user instead, and every query is already per owner.
import crypto from 'node:crypto';
import type express from 'express';
import { approve, nextSlot, startWorker } from './engine';
import { COMING, PROVIDERS } from './providers';
import { mountShare } from './sharelink';
import { prepareReel, whoAmI as igWhoAmI } from './providers/instagram';
import fs from 'node:fs';
import path from 'node:path';
import { FFMPEG, run } from '../../media';
import { DIRS } from '../../store';
import { saveAppCreds } from './providers/common';
import { forgetAccount } from '../results/store';
import { botState, checkToken, pairCode, setBotDefaults, setBotToken, startBot, stopBot, unpair } from './telegram';
import { cancelPost, getRules, listAccounts, listPosts, type Network, type Rules, removeAccount, retryDelivery, saveAccount, setRules, upsertPost, getAccount } from './store';

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;
const OWNER = 'local';
const fail = (m: string, status = 400) => Object.assign(new Error(m), { status });
const network = (v: unknown): Network => {
  const n = String(v) as Network;
  if (!PROVIDERS[n]) throw fail('Unknown network');
  return n;
};

function redirectUri(req: express.Request, n: Network) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim() === 'https' ? 'https' : 'http';
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  if (!/^[\w.-]+(:\d+)?$/.test(host)) throw fail('Bad host');
  return `${proto}://${host}/api/pro/publish/callback/${n}`;
}
/** OAuth state -> what started it. One use, 10 minutes. */
const states = new Map<string, { network: Network; owner: string; redirect: string; at: number }>();

function cleanRules(b: any): Rules {
  const slots = (Array.isArray(b?.slots) ? b.slots : [])
    .map((s: any) => ({ day: Math.round(Number(s?.day)), time: String(s?.time || '') }))
    .filter((s: any) => s.day >= 0 && s.day <= 6 && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time))
    .slice(0, 50);
  let tz = 'Asia/Jerusalem';
  try {
    if (b?.tz) (new Intl.DateTimeFormat('en', { timeZone: String(b.tz) }), (tz = String(b.tz)));
  } catch {}
  const accounts = (Array.isArray(b?.accounts) ? b.accounts : []).map(String).filter((id: string) => !!getAccount(OWNER, id));
  return { accounts, timing: ['asap', 'slots', 'ask'].includes(b?.timing) ? b.timing : 'ask', slots, tz };
}

export function mountPublish(app: express.Express, h: { wrap: Wrap; base: string; token: string }) {
  mountShare(app);
  /**
   * Instagram, end to end WITHOUT posting: the account behind the token, a 3-second test video downloaded by Instagram
   * from a one-time link and processed. media_publish is never called; the container expires by itself.
   */
  app.post(
    '/api/pro/publish/instagram/check',
    h.wrap(async () => {
      const t = process.env.INSTAGRAM_ACCESS_TOKEN;
      if (!t) throw fail('No INSTAGRAM_ACCESS_TOKEN on this studio', 409);
      const me = await igWhoAmI(t);
      const file = path.join(DIRS.tmp, `ig-check-${crypto.randomBytes(6).toString('hex')}.mp4`);
      await run(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x17bccf:s=720x1280:d=3,format=yuv420p', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', '-y', file]);
      try {
        const t0 = Date.now();
        const container = await prepareReel(t, me.userId, file, 'studio check (not published)');
        return { ok: true, account: me.username, container, seconds: Math.round((Date.now() - t0) / 1000), published: false };
      } finally {
        fs.rmSync(file, { force: true });
      }
    }),
  );
  startWorker(h.base);
  void startBot(h.base, h.token);

  // ----- the Telegram bot (telegram.ts) -----
  app.get('/api/pro/telegram/state', h.wrap(() => botState()));
  /** The bot's token from @BotFather, stored encrypted (or TELEGRAM_BOT_TOKEN in the environment). */
  app.post(
    '/api/pro/telegram/token',
    h.wrap(async (req) => {
      const t = String(req.body?.token || '').trim();
      if (!/^\d{5,15}:[\w-]{30,60}$/.test(t)) throw fail('That does not look like a bot token from @BotFather (digits, a colon, then letters).');
      await checkToken(t).catch((e) => {
        throw fail(String(e.message || e));
      });
      stopBot();
      setBotToken(t);
      await new Promise((r) => setTimeout(r, 300));
      await startBot(h.base, h.token);
      const s = botState();
      if (!s.running) throw fail(`Telegram refused the token: ${s.error}`);
      return s;
    }),
  );
  app.post('/api/pro/telegram/pair', h.wrap(() => pairCode()));
  app.delete('/api/pro/telegram/chats/:id', h.wrap((req) => (unpair(Number(req.params.id)), botState())));
  app.put(
    '/api/pro/telegram/defaults',
    h.wrap((req) => {
      const b = req.body || {};
      setBotDefaults({
        count: Math.max(1, Math.min(12, Math.round(Number(b.count)) || 3)),
        maxSec: [30, 45, 60, 90].includes(Number(b.maxSec)) ? Number(b.maxSec) : 60,
        aspect: b.aspect === '16:9' || b.aspect === '1:1' ? b.aspect : '9:16',
        style: b.style === 'respectful' || b.style === 'energetic' ? b.style : 'auto',
      });
      return botState();
    }),
  );

  /** Everything the center shows: the networks (set up or not), the connected accounts, the rules and the posts. */
  app.get(
    '/api/pro/publish/state',
    h.wrap(() => {
      const rules = getRules(OWNER);
      const accounts = listAccounts(OWNER);
      const next = rules.timing === 'slots' ? nextSlot(rules, accounts.filter((a) => rules.accounts.includes(a.id))) : null;
      return {
        networks: Object.values(PROVIDERS).map((p) => ({ network: p!.network, label: p!.label, ...p!.ready() })),
        coming: COMING,
        accounts,
        rules,
        nextSlot: next?.toISOString() || null,
        posts: listPosts(OWNER, 100),
      };
    }),
  );

  /** The app credentials of a network (client id and secret of the user's own developer app), stored encrypted. */
  app.post(
    '/api/pro/publish/app/:network',
    h.wrap((req) => {
      const n = network(req.params.network);
      const clientId = String(req.body?.clientId || '').trim();
      const clientSecret = String(req.body?.clientSecret || '').trim();
      if (!/^[\w.\-~]{8,200}$/.test(clientId) || !/^[\w.\-~]{8,300}$/.test(clientSecret)) throw fail('That client ID or secret does not look right.');
      saveAppCreds(n, { clientId, clientSecret });
      return { ok: true, redirectUri: redirectUri(req, n) };
    }),
  );
  app.get('/api/pro/publish/redirect-uri/:network', h.wrap((req) => ({ redirectUri: redirectUri(req, network(req.params.network)) })));

  /** Opens in a popup: on to the network's own consent page. */
  app.get(
    '/api/pro/publish/connect/:network',
    h.wrap((req, res) => {
      const n = network(req.params.network);
      const p = PROVIDERS[n]!;
      const ready = p.ready();
      if (!ready.ok) throw fail(ready.why?.en || 'Not set up', 409);
      for (const [k, v] of states) if (Date.now() - v.at > 600_000) states.delete(k);
      const state = crypto.randomBytes(24).toString('base64url');
      const redirect = redirectUri(req, n);
      states.set(state, { network: n, owner: OWNER, redirect, at: Date.now() });
      res.redirect(p.connect(redirect, state).url);
    }),
  );
  /** The network sends the user back here: save the account, tell the center, close. */
  app.get('/api/pro/publish/callback/:network', async (req, res) => {
    const page = (ok: boolean, text: string) =>
      res
        .status(ok ? 200 : 400)
        .type('html')
        .send(
          `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Publishing</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#08080c;color:#fff;font:600 18px Assistant,system-ui,sans-serif;text-align:center;padding:24px"><p dir="auto">${text.replace(/[<>&]/g, '')}</p><script>try{window.opener&&window.opener.postMessage({publish:${ok ? "'connected'" : "'failed'"}},location.origin)}catch(e){}setTimeout(function(){window.close()},${ok ? 900 : 8000})</script>`,
        );
    const state = String(req.query.state || '');
    const s = states.get(state);
    states.delete(state);
    if (!s || Date.now() - s.at > 600_000 || s.network !== req.params.network) return void page(false, 'The sign-in link expired. Close this window and try again. / פג תוקף. סוגרים ומנסים שוב.');
    if (req.query.error) return void page(false, 'The account was not connected. / החשבון לא חובר.');
    try {
      const p = PROVIDERS[s.network]!;
      const c = await p.finish(String(req.query.code || ''), s.redirect, { state });
      saveAccount(s.owner, s.network, c.label, c.meta, c.secret);
      page(true, `${c.label} is connected. / ${c.label} חובר.`);
    } catch (e: any) {
      page(false, `${String(e?.message || e).slice(0, 200)}`);
    }
  });
  app.delete(
    '/api/pro/publish/accounts/:id',
    h.wrap((req) => {
      removeAccount(OWNER, String(req.params.id));
      // Its results go with it (YouTube's terms ask for it, and it is what "disconnect" means).
      forgetAccount(String(req.params.id));
      const r = getRules(OWNER);
      setRules(OWNER, { ...r, accounts: r.accounts.filter((x) => x !== req.params.id) });
      return { ok: true };
    }),
  );

  app.put('/api/pro/publish/rules', h.wrap((req) => (setRules(OWNER, cleanRules(req.body)), { rules: getRules(OWNER) })));

  /** A clip waiting for approval (one per clip project; asking again updates its text). */
  app.post(
    '/api/pro/publish/posts',
    h.wrap((req) => {
      const b = req.body || {};
      const projectId = String(b.projectId || '');
      if (!/^p_\w+$/.test(projectId)) throw fail('Bad project');
      return upsertPost(OWNER, {
        projectId,
        sourceId: b.sourceId ? String(b.sourceId) : undefined,
        title: String(b.title || '').slice(0, 200),
        caption: String(b.caption || '').slice(0, 3000),
        hashtags: (Array.isArray(b.hashtags) ? b.hashtags : []).map((x: any) => String(x).replace(/\s+/g, '')).filter(Boolean).slice(0, 15),
        cover: b.cover ? String(b.cover).slice(0, 300) : undefined,
      });
    }),
  );
  /** Approve: by the user's choice if given, else by the saved rules; without either, it answers what is missing. */
  app.post(
    '/api/pro/publish/posts/:id/approve',
    h.wrap((req) => {
      const b = req.body || {};
      return approve(OWNER, String(req.params.id), { accounts: Array.isArray(b.accounts) ? b.accounts.map(String) : undefined, at: b.at ? String(b.at) : undefined });
    }),
  );
  app.post('/api/pro/publish/posts/:id/cancel', h.wrap((req) => (cancelPost(OWNER, String(req.params.id)), { ok: true })));
  app.post('/api/pro/publish/deliveries/:id/retry', h.wrap((req) => (retryDelivery(OWNER, String(req.params.id)), { ok: true })));
}
