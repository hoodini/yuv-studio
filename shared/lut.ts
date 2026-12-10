// Parser for Adobe/IRIDAS .cube 3D LUT files. Used by the browser (WebGL preview texture)
// and by the server (upload validation). The export applies the same file via ffmpeg's lut3d.
export interface CubeLut {
  title?: string;
  /** Points per axis (LUT_3D_SIZE). */
  size: number;
  min: [number, number, number];
  max: [number, number, number];
  /** RGB triples, 3·size³ floats, red axis fastest (the .cube row order). */
  data: Float32Array;
}

/** Parse .cube text. Throws a descriptive Error on anything malformed. */
export function parseCube(text: string): CubeLut {
  let title: string | undefined;
  let size = 0;
  const min: [number, number, number] = [0, 0, 0];
  const max: [number, number, number] = [1, 1, 1];
  let data: Float32Array | null = null;
  let filled = 0;
  for (let line of text.split('\n')) {
    const hash = line.indexOf('#');
    if (hash >= 0) line = line.slice(0, hash);
    line = line.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    if (key === 'TITLE') {
      title = line.slice(5).trim().replace(/^"|"$/g, '');
    } else if (key === 'LUT_1D_SIZE') {
      throw new Error('1D LUTs are not supported, only LUT_3D_SIZE');
    } else if (key === 'LUT_3D_SIZE') {
      size = Number(parts[1]);
      if (!Number.isInteger(size) || size < 2 || size > 128) throw new Error(`bad LUT_3D_SIZE: ${parts[1]}`);
      data = new Float32Array(3 * size * size * size);
    } else if (key === 'DOMAIN_MIN' || key === 'DOMAIN_MAX') {
      const t = key === 'DOMAIN_MIN' ? min : max;
      for (let i = 0; i < 3; i++) {
        const v = Number(parts[i + 1]);
        if (!Number.isFinite(v)) throw new Error(`bad ${key}`);
        t[i] = v;
      }
    } else if (/^[-+.\d]/.test(key)) {
      if (!data) throw new Error('data before LUT_3D_SIZE');
      if (parts.length !== 3) throw new Error(`expected 3 numbers per row, got: ${line}`);
      if (filled + 3 > data.length) throw new Error('more data rows than size³');
      for (const s of parts) {
        const v = Number(s);
        if (!Number.isFinite(v)) throw new Error(`bad number in data row: ${line}`);
        data[filled++] = v;
      }
    }
    // Unknown keywords (e.g. LUT_IN_VIDEO_RANGE) are ignored.
  }
  if (!data || !size) throw new Error('missing LUT_3D_SIZE');
  if (filled !== data.length) throw new Error(`expected ${data.length / 3} data rows, got ${filled / 3}`);
  if (max[0] <= min[0] || max[1] <= min[1] || max[2] <= min[2]) throw new Error('DOMAIN_MAX must exceed DOMAIN_MIN');
  return { title, size, min, max, data };
}
