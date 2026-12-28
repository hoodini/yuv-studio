// The owner can sell the code: nobody else's work is in the history without a signature, and every package allows
// commercial use. See docs/LICENSING.md. Run: npm run test:rights
// With "-- --prs" it also compares every outside pull request with our code (needs the gh command).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

/** The owner's accounts, and the AI tools he works with. */
const OWN = /^(hoodini|Yuval Avidani|Claude|Claude (Fable|Opus|Sonnet|Haiku) [\d.]+|Copilot|Codex)$/;
/** People whose code was merged after they signed CLA.md: Git name, and a link to the signing comment. */
const SIGNED: Record<string, string> = {};
const RUNS = /^(MIT|MIT-0|ISC|0BSD|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|Unlicense|CC0-1\.0|OFL-1\.1|BlueOak-1\.0\.0|Python-2\.0)$/;
const BUILDS = /^(MPL-2\.0|CC-BY-4\.0)$/;

let bad = 0;
const check = (name: string, wrong: string[]) => {
  if (wrong.length) bad++, console.error(`FAIL ${name}:\n  ${wrong.join('\n  ')}`);
  else console.log('ok  ', name);
};
const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });

const people = new Set(git('log', '--format=%an%n%(trailers:key=Co-Authored-By,valueonly)').split('\n').map((l) => l.replace(/<.*/, '').trim()).filter(Boolean));
check('every author is the owner or has signed', [...people].filter((p) => !OWN.test(p) && !SIGNED[p]));

const packages = Object.entries(JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages as Record<string, { license?: string; dev?: boolean }>);
const allowed = (license: string, dev?: boolean) => {
  const one = (l: string) => RUNS.test(l) || (!!dev && BUILDS.test(l));
  const l = license.replace(/[()]/g, '');
  return / OR /.test(l) ? l.split(' OR ').some(one) : l.split(' AND ').every(one);
};
/** Some old packages carry the license only as a file. */
const fromFile = (dir: string) => {
  const f = fs.existsSync(dir) && fs.readdirSync(dir).find((x) => /^licen[cs]e/i.test(x));
  return f && /Permission is hereby granted, free of charge/.test(fs.readFileSync(`${dir}/${f}`, 'utf8')) ? 'MIT' : 'unknown';
};
check('every package allows commercial use', packages.filter(([dir]) => dir).map(([dir, p]) => ({ dir, license: p.license || fromFile(dir), dev: p.dev })).filter((p) => !allowed(p.license, p.dev)).map((p) => `${p.dir}: ${p.license}`));

if (process.argv.includes('--prs')) {
  const repo = 'hoodini/yuv-studio';
  const gh = (...a: string[]) => execFileSync('gh', [...a, '-R', repo], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const squeeze = (s: string) => s.replace(/\s+/g, '');
  const read = (rev: string) => {
    const lines = new Map<string, string>();
    for (const f of git('ls-tree', '-r', '--name-only', rev).split('\n')) if (/\.(tsx?|css|py|mjs|md|yml)$/.test(f)) for (const l of git('show', `${rev}:${f}`).split('\n')) lines.set(squeeze(l), f);
    return lines;
  };
  const ours = read('HEAD');
  const before = new Map<string, Map<string, string>>();
  for (const pr of JSON.parse(gh('pr', 'list', '--state', 'all', '--limit', '200', '--json', 'number,author,createdAt')) as { number: number; author: { login: string }; createdAt: string }[]) {
    if (pr.author.login === 'hoodini' || SIGNED[pr.author.login]) continue;
    const base = git('rev-list', '-1', `--before=${pr.createdAt}`, 'HEAD').trim();
    if (!before.has(base)) before.set(base, read(base));
    const added = gh('pr', 'diff', String(pr.number)).split('\n').filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1).trim());
    const same = added.filter((l) => squeeze(l).length >= 25 && ours.has(squeeze(l)) && !before.get(base)!.has(squeeze(l)));
    console.log(`#${pr.number} ${pr.author.login}: ${same.length} of ${added.length} added lines are also ours`);
    for (const l of same) console.log(`     ${ours.get(squeeze(l))} | ${l.slice(0, 140)}`);
  }
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
