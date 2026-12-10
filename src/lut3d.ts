// Live preview of a clip's 3D LUT (clip.lut). The stage swaps the clip's media element for a WebGL
// canvas that redraws each frame through the LUT, so the preview matches ffmpeg's lut3d in the export.
import { parseCube } from '../shared/lut';
import type { CubeLut } from '../shared/lut';
import { lutUrl } from './api';

const cubes = new Map<string, Promise<CubeLut>>();
/** The parsed .cube, fetched once per LUT id. */
export function fetchCube(id: string) {
  let c = cubes.get(id);
  if (!c) {
    c = fetch(lutUrl(id)).then(async (res) => {
      if (!res.ok) throw new Error(`LUT ${id}: ${res.status}`);
      return parseCube(await res.text());
    });
    c.catch(() => cubes.delete(id));
    cubes.set(id, c);
  }
  return c;
}

const VERT = `#version 300 es
void main() {
  // one triangle over the whole canvas
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D src;
uniform sampler3D lut;
uniform vec3 dMin, dMax;
uniform float size;
out vec4 outColor;
void main() {
  vec4 c = texelFetch(src, ivec2(gl_FragCoord.xy), 0);
  vec3 x = clamp((c.rgb - dMin) / (dMax - dMin), 0.0, 1.0);
  // sample at texel centres so x=0 and x=1 land exactly on the first and last LUT points
  outColor = vec4(texture(lut, x * (size - 1.0) / size + 0.5 / size).rgb, c.a);
}`;

type Source = HTMLVideoElement | HTMLImageElement;

/** One canvas per clip with a LUT. `render(video)` draws the current frame through the LUT. */
export class LutLayer {
  readonly canvas = document.createElement('canvas');
  /** True once the LUT texture is loaded; until then the stage keeps showing the plain element. */
  ready = false;
  /** No WebGL2 or a broken LUT: the stage falls back to the ungraded element. */
  failed = false;
  /** Called when a LUT finishes loading, so the stage repaints even while paused. */
  onReady?: () => void;
  private gl: WebGL2RenderingContext | null;
  private lutId = '';
  private lastSrc = '';
  private locs: Record<string, WebGLUniformLocation | null> = {};

  constructor() {
    this.canvas.className = 'stage-media';
    // preserveDrawingBuffer: the agent's frame capture (stageCapture) drawImages this canvas outside our draw call.
    this.gl = this.canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true });
    const gl = this.gl;
    if (!gl) {
      this.failed = true;
      return;
    }
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      this.failed = true;
      return;
    }
    gl.useProgram(prog);
    for (const u of ['src', 'lut', 'dMin', 'dMax', 'size']) this.locs[u] = gl.getUniformLocation(prog, u);
    gl.uniform1i(this.locs.src, 0);
    gl.uniform1i(this.locs.lut, 1);
    const srcTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  }

  /** Load (or swap to) a LUT. Async; `ready` turns true when the texture is on the GPU. */
  setLut(id: string) {
    const gl = this.gl;
    if (!gl || id === this.lutId) return;
    this.lutId = id;
    this.ready = false;
    fetchCube(id).then(
      (cube) => {
        if (this.lutId !== id || !this.gl) return;
        // RGBA8 is plenty next to the 8-bit yuv420p export; row order of .cube (red fastest) is
        // exactly texImage3D's (width fastest), so (r, g, b) sample the texture directly.
        const n = cube.size ** 3;
        const px = new Uint8Array(4 * n);
        for (let i = 0; i < n; i++) {
          for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.max(0, Math.min(255, Math.round(cube.data[i * 3 + c] * 255)));
          px[i * 4 + 3] = 255;
        }
        const tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_3D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); // a non-default value makes texImage3D error
        for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, cube.size, cube.size, cube.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
        gl.uniform3fv(this.locs.dMin, cube.min);
        gl.uniform3fv(this.locs.dMax, cube.max);
        gl.uniform1f(this.locs.size, cube.size);
        this.lastSrc = '';
        this.ready = true;
        this.onReady?.();
      },
      () => {
        if (this.lutId === id) this.failed = true;
      },
    );
  }

  /** Draw the element's current frame through the LUT. */
  render(src: Source) {
    const gl = this.gl;
    if (!gl || !this.ready) return;
    const video = src instanceof HTMLVideoElement ? src : null;
    if (video && video.readyState < 2) return;
    const w = video ? video.videoWidth : (src as HTMLImageElement).naturalWidth;
    const h = video ? video.videoHeight : (src as HTMLImageElement).naturalHeight;
    if (!w || !h) return;
    // a still image only needs one upload; a video has a new frame (almost) every call
    if (!video && this.lastSrc === src.src) return;
    this.lastSrc = src.src;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.activeTexture(gl.TEXTURE0);
    try {
      // GL textures start at the bottom row; the canvas (and texelFetch by gl_FragCoord) at the top.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } catch {
      return;
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = null;
    this.canvas.remove();
  }
}
