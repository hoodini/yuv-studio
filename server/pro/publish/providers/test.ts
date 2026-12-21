// A connector that publishes to a folder on this computer: the whole flow (approval, rules, queue, render, retries)
// can be tried end to end before any network account is connected.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from '../../../store';
import type { Provider } from '../provider';

const DIR = path.join(DATA, 'publish-test');

export const testProvider: Provider = {
  network: 'test',
  label: { he: 'בדיקה (תיקייה במחשב)', en: 'Test (a folder on this computer)' },
  limits: { maxBytes: 4 * 1024 ** 3, maxSec: 3600 },
  ready: () => ({ ok: true }),
  connect: (redirectUri, state) => ({ url: `${redirectUri}?code=local&state=${encodeURIComponent(state)}` }),
  finish: async () => ({ label: 'publish-test', meta: { remoteId: 'local-folder' }, secret: { ok: true } }),
  async publish({ post, file }) {
    fs.mkdirSync(DIR, { recursive: true });
    const out = path.join(DIR, `${post.id}${path.extname(file) || '.mp4'}`);
    fs.copyFileSync(file, out);
    fs.writeFileSync(`${out}.txt`, `${post.title}\n\n${post.caption}\n\n${post.hashtags.join(' ')}\n`);
    return { remoteId: path.basename(out), url: '', note: out };
  },
};
