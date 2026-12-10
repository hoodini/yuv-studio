// User-uploaded 3D LUTs (.cube). Global, like fonts: they live in data/luts with an index.json,
// clips reference them by id (clip.lut), and the export passes the file to ffmpeg's lut3d filter.
import fs from 'node:fs';
import path from 'node:path';
import { parseCube } from '../shared/lut';
import { uid } from '../shared/types';
import { DATA } from './store';

const LUT_DIR = path.join(DATA, 'luts');
const INDEX = path.join(LUT_DIR, 'index.json');
fs.mkdirSync(LUT_DIR, { recursive: true });

export interface LutEntry {
  id: string;
  name: string;
  /** File size in bytes. */
  size: number;
  /** LUT_3D_SIZE: points per axis. */
  points: number;
  createdAt: string;
}

const read = (): LutEntry[] => {
  try {
    return JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  } catch {
    return [];
  }
};
const write = (list: LutEntry[]) => fs.writeFileSync(INDEX, JSON.stringify(list, null, 1));

export const listLuts = () => read();

/** Absolute path of a LUT file, for ffmpeg and for serving. Throws 404 when the id is unknown. */
export function lutPath(id: string) {
  if (!/^l_\w+$/.test(String(id)) || !read().some((l) => l.id === id)) throw Object.assign(new Error('No such LUT'), { status: 404 });
  return path.join(LUT_DIR, `${id}.cube`);
}

/** Validate and store an uploaded .cube file. The temp file is removed either way. */
export function addLut(tmp: string, originalName: string): LutEntry {
  try {
    const text = fs.readFileSync(tmp, 'utf8');
    let points: number;
    try {
      points = parseCube(text).size;
    } catch (e: any) {
      throw Object.assign(new Error(`Not a usable .cube LUT: ${e?.message || e}`), { status: 400 });
    }
    const name = path.basename(originalName, path.extname(originalName)).trim().slice(0, 80) || 'LUT';
    const entry: LutEntry = { id: uid('l_'), name, size: fs.statSync(tmp).size, points, createdAt: new Date().toISOString() };
    fs.copyFileSync(tmp, path.join(LUT_DIR, `${entry.id}.cube`));
    write([...read(), entry]);
    return entry;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function removeLut(id: string) {
  const list = read();
  const hit = list.find((l) => l.id === id);
  if (!hit) throw Object.assign(new Error('No such LUT'), { status: 404 });
  fs.rmSync(path.join(LUT_DIR, `${hit.id}.cube`), { force: true });
  write(list.filter((l) => l !== hit));
  return { removed: hit.id };
}
