// Checks the colour grading: the .cube parser (shared/lut.ts), the lift/gamma/gain helpers
// (shared/geometry.ts) and updateClip's clamping and pruning of grade fields (shared/ops.ts).
// Run: npm run test:color
import { lggActive, lggOf } from '../shared/geometry';
import { parseCube } from '../shared/lut';
import { addMediaClip, newProject, updateClip } from '../shared/ops';

let fail = 0;
const ok = (c: boolean, m: string) => (console.log(c ? '  ok  ' : '  FAIL', m), c || fail++);
const throws = (fn: () => void) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};

{
  // A 2-point identity cube parses, with title, comments and domain lines.
  const text = ['# a comment', 'TITLE "Identity"', 'LUT_3D_SIZE 2', 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 1 1 1', '0 0 0', '1 0 0', '0 1 0', '1 1 0', '0 0 1', '1 0 1', '0 1 1', '1 1 1'].join('\n');
  const lut = parseCube(text);
  ok(lut.title === 'Identity' && lut.size === 2 && lut.data.length === 24, `identity cube: size ${lut.size}, ${lut.data.length / 3} rows`);
  // Red fastest: the second row (r=1, g=0, b=0) maps red to red.
  ok(lut.data[3] === 1 && lut.data[4] === 0, 'row order is red-fastest');
}
{
  // Malformed cubes are refused with an error, not read halfway.
  ok(throws(() => parseCube('LUT_1D_SIZE 2\n0 0 0\n1 1 1')), '1D LUT refused');
  ok(throws(() => parseCube('LUT_3D_SIZE 2\n0 0 0')), 'too few rows refused');
  ok(throws(() => parseCube('0 0 0\n1 1 1')), 'data before LUT_3D_SIZE refused');
  ok(throws(() => parseCube('LUT_3D_SIZE 2\n' + '0 0 x\n'.repeat(8))), 'bad number refused');
  ok(throws(() => parseCube('LUT_3D_SIZE 999')), 'absurd size refused');
}
{
  // The grade helpers: neutral by default, and the formula's numbers come back as written.
  const p = newProject('t', 1920, 1080, 30);
  p.assets.push({ id: 'a', name: 'v.mp4', kind: 'video', path: '/v', duration: 100, width: 1920, height: 1080, fps: 30, hasAudio: true, thumbs: 1, size: 1 });
  const clip = addMediaClip(p, 'a', { start: 0, duration: 4 });
  ok(!lggActive(clip.fx), 'a new clip has no grade');
  updateClip(p, clip.id, { fx: { gainR: 1.4, gammaG: 0.8, liftB: 0.1 } });
  const { lift, gamma, gain } = lggOf(clip.fx);
  ok(lggActive(clip.fx) && gain[0] === 1.4 && gamma[1] === 0.8 && lift[2] === 0.1 && gain[1] === 1 && lift[0] === 0, `grade set: gainR ${gain[0]}, gammaG ${gamma[1]}, liftB ${lift[2]}`);

  // Values are clamped, and a value back at neutral leaves the fx JSON as it was.
  updateClip(p, clip.id, { fx: { gainR: 99, liftB: -5 } });
  ok(lggOf(clip.fx).gain[0] === 4 && lggOf(clip.fx).lift[2] === -1, `clamped: gainR ${lggOf(clip.fx).gain[0]}, liftB ${lggOf(clip.fx).lift[2]}`);
  updateClip(p, clip.id, { fx: { gainR: 1, gammaG: 1, liftB: 0 } });
  ok(!lggActive(clip.fx) && !('gainR' in clip.fx) && !('gammaG' in clip.fx) && !('liftB' in clip.fx), 'neutral values are pruned from the JSON');
}
{
  // clip.lut: a string sets it, null or '' removes it, anything else is refused.
  const p = newProject('t', 1920, 1080, 30);
  p.assets.push({ id: 'a', name: 'v.mp4', kind: 'video', path: '/v', duration: 100, width: 1920, height: 1080, fps: 30, hasAudio: true, thumbs: 1, size: 1 });
  const clip = addMediaClip(p, 'a', { start: 0, duration: 4 });
  updateClip(p, clip.id, { lut: 'l_abc' } as any);
  ok(clip.lut === 'l_abc', 'lut id set');
  updateClip(p, clip.id, { lut: null } as any);
  ok(clip.lut === undefined && !JSON.stringify(clip).includes('lut'), 'lut removed, gone from the JSON');
  ok(throws(() => updateClip(p, clip.id, { lut: 7 } as any)), 'a non-string lut is refused');
}
console.log(fail ? `${fail} FAILED` : 'all passed');
process.exit(fail ? 1 : 0);
