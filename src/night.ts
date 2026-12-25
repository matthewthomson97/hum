// The colours behind Drift: pools that wander across black, and a band of light that sweeps over.
// The graphics card works them out for each dot of the screen, in fractions of a shade, and rounds them
// by the same fine pattern as the picture behind the pages. The pattern stays where it is while the
// colours move under it, so it can't be seen to crawl. Where nothing shines it's black, fully.
import { TILE } from "./wash";

/** From 0 to 1 and back at an even pace, turning gently: a sine would linger at the ends. */
export const sway = (t: number, seconds: number, from: number) => 0.5 + Math.asin(0.985 * Math.sin((t / seconds + from) * 2 * Math.PI)) / (2 * Math.asin(0.985));

/** Where a pool is and how far it reaches, in parts of the width and height. */
const pool = (s: number, i: number) => ({ x: sway(s, 97 + i * 31, i * 0.37) * 1.3 - 0.15, y: sway(s, 71 + i * 23, i * 0.61) * 1.3 - 0.15, r: 0.3 + 0.07 * i });
const band = (s: number) => ((s / 46) % 1) * 1.8 - 0.4;

/** Paints it as it is at `s` seconds. `level` dims it: done here, as dimming the finished picture would bring lines back. */
export type Night = (s: number, tints: number[][], level: number) => void;

const EVERY = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0, 1); }`;
const DOT = `#version 300 es
precision highp float;
uniform vec2 size; uniform vec3 at[3]; uniform vec3 tint[3]; uniform float band, level, reach; uniform highp sampler2D fine;
out vec4 colour;
float pattern(ivec2 p) { return texelFetch(fine, p % ${TILE}, 0).r * 255. / 256. + 1. / 512.; }
vec3 shade(vec3 v, vec3 u) { return floor(v + .5 + (u - .5) * min(vec3(reach), 1. + 2. * v)); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec3 c = vec3(0);
  for (int i = 0; i < 3; i++) { vec2 d = (p - at[i].xy) / at[i].z; c += tint[i] * .21 * pow(max(0., 1. - dot(d, d)), 3.); }
  vec2 way = vec2(.32 * size.x, .24 * size.y);
  float b = dot(p - vec2(band * size.x, .5 * size.y), way) / dot(way, way);
  if (abs(b) < .5) c += tint[0] * .065 * (1. + cos(6.2831853 * b));
  ivec2 q = ivec2(gl_FragCoord.xy);
  colour = vec4(shade(c * level, vec3(pattern(q), pattern(q + ivec2(71, 47)), pattern(q + ivec2(29, 89)))) / 255., 1);
}`;

/** By the graphics card. Nothing if there isn't one that can: it would keep the processor busy instead. */
export function night(canvas: HTMLCanvasElement, fine: Float32Array, reach: number): Night | undefined {
  const g = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
  if (!g) return;
  if (g.isContextLost()) return;
  const program = g.createProgram()!;
  for (const [kind, text] of [[g.VERTEX_SHADER, EVERY], [g.FRAGMENT_SHADER, DOT]] as const) {
    const part = g.createShader(kind)!;
    g.shaderSource(part, text);
    g.compileShader(part);
    g.attachShader(program, part);
  }
  g.linkProgram(program);
  g.useProgram(program);
  g.bindTexture(g.TEXTURE_2D, g.createTexture());
  g.texImage2D(g.TEXTURE_2D, 0, g.R8, TILE, TILE, 0, g.RED, g.UNSIGNED_BYTE, Uint8Array.from(fine, (v) => v * 256));
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
  const [size, at, tint, bar, dim, far] = ["size", "at", "tint", "band", "level", "reach"].map((n) => g.getUniformLocation(program, n));
  return (s, tints, level) => {
    const { width: w, height: h } = canvas;
    g.viewport(0, 0, w, h);
    g.uniform2f(size, w, h);
    g.uniform3fv(at, tints.flatMap((_, i) => { const { x, y, r } = pool(s, i); return [x * w, y * h, r * w]; }));
    g.uniform3fv(tint, tints.flat());
    g.uniform1f(bar, band(s));
    g.uniform1f(dim, level);
    g.uniform1f(far, reach);
    g.drawArrays(g.TRIANGLES, 0, 3);
  };
}

/** The same without a graphics card: small and stretched, which is light work but not as smooth. */
export function plainNight(canvas: HTMLCanvasElement): Night {
  const x = canvas.getContext("2d")!, w = (canvas.width = 192), h = (canvas.height = 108);
  return (s, tints, level) => {
    const ink = (c: number[], a: number) => `rgba(${c.map(Math.round).join()},${a * level})`;
    const fill = (g: CanvasGradient, stops: [number, number][], c: number[]) => {
      for (const [where, a] of stops) g.addColorStop(where, ink(c, a));
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
    };
    x.globalCompositeOperation = "source-over";
    x.fillStyle = "#000";
    x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = "lighter";
    tints.forEach((c, i) => {
      const p = pool(s, i);
      fill(x.createRadialGradient(p.x * w, p.y * h, 0, p.x * w, p.y * h, p.r * w), [[0, 0.3], [0.35, 0.16], [0.7, 0.04], [1, 0]], c);
    });
    const at = band(s) * w, mid = h * 0.5;
    fill(x.createLinearGradient(at - w * 0.16, mid - h * 0.12, at + w * 0.16, mid + h * 0.12), [[0, 0], [0.5, 0.13], [1, 0]], tints[0]);
  };
}
