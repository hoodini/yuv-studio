// Keys from the vault (server/vault.ts): found by name, tested, connected only when chosen, and never on disk or in
// an answer. A pretend vault and pretend services: nothing leaves this computer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-test-'));
process.env.STUDIO_DATA = dir;
process.env.INFISICAL_API_URL = 'https://vault.test';
process.env.INFISICAL_UNIVERSAL_AUTH_CLIENT_ID = 'id';
process.env.INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET = 'machine-secret';
for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GROQ_API_KEY', 'STUDIO_STT_KEY']) delete process.env[k];

const SECRETS: Record<string, string> = { OLD_CLAUDE_API_KEY: 'sk-dead-0001', ANTHROPIC_API_KEY: 'sk-good-0002', OPENAI_API_KEY: 'sk-oai-0003', ANTHROPIC_ADMIN_KEY: 'sk-admin', DATABASE_URL: 'postgres://x', GROQ_API_KEY: 'gsk-0004' };
const asked: string[] = [];
let valuesAskedInList = false;
let good = new Set(['sk-good-0002', 'gsk-0004']);
globalThis.fetch = (async (url: any, init: any = {}) => {
  const u = new URL(String(url));
  const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
  if (u.host === 'vault.test') {
    if (u.pathname.endsWith('/login')) return json({ accessToken: 'tok', expiresIn: 600 });
    if (init.headers?.authorization !== 'Bearer tok') return json({}, 401);
    if (u.pathname === '/api/v1/projects') return json({ projects: [{ id: 'p1', name: 'Mine', environments: [{ slug: 'dev' }, { slug: 'prod' }] }] });
    if (u.pathname === '/api/v4/secrets') {
      if (u.searchParams.get('viewSecretValue') !== 'false') valuesAskedInList = true;
      return json({ secrets: u.searchParams.get('environment') === 'dev' ? Object.keys(SECRETS).map((secretKey) => ({ secretKey, secretPath: '/' })) : [] });
    }
    const name = u.pathname.split('/').pop()!;
    asked.push(name);
    return json({ secret: { secretValue: SECRETS[name] } });
  }
  const key = init.headers?.['x-api-key'] || String(init.headers?.authorization || '').replace('Bearer ', '');
  return good.has(key) ? json({ data: [] }) : json({}, 401);
}) as any;

const { findKeys, chooseKey, providerOf, vaultKey, refreshKeys } = await import('../server/vault');
const { publicAgentSettings, saveAgentSettings } = await import('../server/agent');
const { sttConfig, saveSettings } = await import('../server/settings');
let failed = 0;
const ok = (name: string, pass: boolean, more: unknown = '') => (console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}`, pass ? '' : JSON.stringify(more)), pass || failed++);
const onDisk = () => fs.readdirSync(dir, { recursive: true, withFileTypes: true } as any).filter((f: any) => f.isFile()).map((f: any) => fs.readFileSync(path.join(f.parentPath || f.path, f.name), 'latin1')).join('\n');

ok('names are understood', providerOf('MY-CLAUDE-KEY') === 'anthropic' && providerOf('OPENROUTER_API_KEY') === 'openrouter' && providerOf('X_AI_TOKEN') === 'xai' && !providerOf('OPENAI_ORG_ID') && !providerOf('ANTHROPIC_ADMIN_KEY') && !providerOf('X_CLIENT_SECRET'));
const list = await findKeys(['anthropic', 'openai']);
ok('a working Claude key comes first', list[0].name === 'ANTHROPIC_API_KEY' && list[0].test === 'works', list);
ok('the dead ones are marked', list.filter((f) => f.test === 'rejected').length === 2, list);
ok('listing asked for names only, and nothing else was read', !valuesAskedInList && !asked.includes('DATABASE_URL') && !asked.includes('ANTHROPIC_ADMIN_KEY') && !asked.includes('GROQ_API_KEY'), asked);
ok('no value in the answer', !/sk-|gsk-/.test(JSON.stringify(list)));
ok('nothing is connected before a choice', !vaultKey('anthropic') && !publicAgentSettings().providers.find((p: any) => p.id === 'anthropic')!.hasKey);
await chooseKey(list.find((f) => f.name === 'OLD_CLAUDE_API_KEY')!.id).then(() => ok('a dead key is refused', false), (e) => ok('a dead key is refused, by name', /Anthropic.*rejected.*OLD_CLAUDE/.test(e.message) && !/sk-/.test(e.message), e.message));
await chooseKey(list[0].id);
saveAgentSettings({ provider: 'anthropic', model: '', key: '' });
const a: any = publicAgentSettings().providers.find((p: any) => p.id === 'anthropic');
ok('chosen: it is in use', vaultKey('anthropic') === 'sk-good-0002' && a.hasKey && a.vault === 'ANTHROPIC_API_KEY', a);
ok('no value and no machine secret on disk', !/sk-|machine-secret/.test(onDisk()), onDisk());
SECRETS.ANTHROPIC_API_KEY = 'sk-new-0005';
good = new Set(['sk-new-0005', 'gsk-0004']);
await refreshKeys(true);
ok('replaced in the vault: the studio follows', vaultKey('anthropic') === 'sk-new-0005');
const g = (await findKeys(['groq']))[0];
await chooseKey(g.id, 'stt:');
saveSettings({ transcription: { provider: 'groq', apiKey: '' } });
ok('transcription uses its own choice', sttConfig().apiKey === 'gsk-0004' && !vaultKey('groq'));
saveAgentSettings({ provider: 'anthropic', key: 'typed-by-hand' });
ok('a key typed by hand takes over', !vaultKey('anthropic') && publicAgentSettings().providers.find((p: any) => p.id === 'anthropic')!.hasKey);
await chooseKey('k_made_up').then(() => ok('a made-up id is refused', false), () => ok('a made-up id is refused', true));
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
