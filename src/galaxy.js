/*!
 * 星际双规 · Interstellar Binary — procedural code recreation
 * ------------------------------------------------------------------
 * Zero image / video assets are used for the picture. Every star is
 * generated from seeded probabilities and rasterised with WebGL2:
 *
 *   seeded star catalogue → differential-rotation vertex shader
 *   → HDR additive point sprites → analytic starlight haze
 *   → two-stage bloom → filmic composite → 800 × 600 canvas
 *
 * Round 6 (fluffy violet nucleus): reference-matched ellipse (measured on screen
 * ≈10.6° incline, 0.565 axis ratio, centroid ≈(406,353)); all disc/bulge particles
 * turn counter-clockwise.  After the latest "转速太慢" request the differential
 * drift is ×2.2 faster: inner ≈4.75°/s → outer ≈1.52°/s; rotation fit is +2.5°
 * at frame 67 / +5.25° at frame 133 (source measured +1.5° / +3.5°).  Background
 * stays nearly black.
 */

import { buildCatalogue } from './catalogue.js';

const REF = Object.freeze({
  width: 800,
  height: 600,
  fps: 20,
  frames: 133,
  duration: 6.65,
  centerX: 406.0,
  centerY: 357.0,
  bulgeV: -25.0,
  tilt: (8.5 * Math.PI) / 180,
  ratio: 0.52,
  pitch: 4.35, // 半径收回到 520 px 后仍保持约 1.5 圈，螺距角 atan(1 / pitch) ≈ 12.9°
  armPhase0: (-26 * Math.PI) / 180, // first arm at r = 200 px (face-on)
  armPhase1: (154 * Math.PI) / 180, // second arm, 180° across
  ssaa: 2,
  seed: 0x51a7c0de,
});

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/* ------------------------------------------------------------------ */
/* Seeded random helpers                                               */
/* ------------------------------------------------------------------ */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianFrom(rng) {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

function exponentialFrom(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return -Math.log(u);
}

/* ------------------------------------------------------------------ */
/* Palette (defined in sRGB, stored as linear light for additive HDR)   */
/* ------------------------------------------------------------------ */

function srgbToLinearChannel(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function srgb(r, g, b) {
  return [srgbToLinearChannel(r), srgbToLinearChannel(g), srgbToLinearChannel(b)];
}
function mix3(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

const PAL = Object.freeze({
  coreWhite: srgb(1.0, 0.915, 0.98),
  pinkWhite: srgb(1.0, 0.845, 0.955),
  lavWhite: srgb(0.88, 0.79, 1.0),
  innerArm: srgb(0.74, 0.62, 0.97),
  outerArm: srgb(0.60, 0.48, 0.955),
  paleBlue: srgb(0.63, 0.68, 1.0),
  iceBlue: srgb(0.54, 0.64, 1.0),
  deepBlue: srgb(0.44, 0.37, 0.90),
  violetDust: srgb(0.50, 0.38, 0.86),
  indigo: srgb(0.37, 0.30, 0.70),
});

/* ------------------------------------------------------------------ */
/* Rotation curve measured from the reference optical-flow field       */
/* (degrees / second, counter-clockwise on screen = -theta)            */
/* ------------------------------------------------------------------ */

const OMEGA_R = [0, 45, 75, 110, 140, 170, 200, 230, 260, 300, 350, 420, 520, 760];
const OMEGA_DEG = [25.0, 22.6, 19.2, 16.3, 13.8, 12.0, 10.5, 9.5, 8.9, 8.2, 7.8, 7.2, 6.6, 6.2];

function omegaAt(r) {
  if (r <= OMEGA_R[0]) return (OMEGA_DEG[0] * Math.PI) / 180;
  for (let i = 1; i < OMEGA_R.length; i++) {
    if (r <= OMEGA_R[i]) {
      const t = (r - OMEGA_R[i - 1]) / (OMEGA_R[i] - OMEGA_R[i - 1]);
      const d = mix(OMEGA_DEG[i - 1], OMEGA_DEG[i], t);
      return (d * Math.PI) / 180;
    }
  }
  return (OMEGA_DEG[OMEGA_DEG.length - 1] * Math.PI) / 180;
}

function bulgeOmega(r) {
  return 0.035 + 0.20 * Math.exp(-r / 150);
}

/* Spiral arm centre-line; little irregularities keep it organic. */
function armTheta(r, arm) {
  const lr = Math.log(Math.max(r, 20) / 200);
  const base = arm === 0 ? REF.armPhase0 : REF.armPhase1;
  return (
    base +
    REF.pitch * lr +
    0.086 * Math.sin(lr * 8.3 + arm * 1.9 + 0.6) +
    0.036 * Math.sin(lr * 17.2 - arm * 1.1 + 0.3) +
    0.052 * Math.sin(lr * 4.1 + arm * 3.2 + 1.2)
  );
}

/* ------------------------------------------------------------------ */
/* Star catalogue                                                      */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* GLSL                                                                */
/* ------------------------------------------------------------------ */

const FULLSCREEN_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const STAR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in vec4 aParams; // size, intensity, phase, twinkle amplitude
layout(location = 3) in vec4 aExtra;  // spin rad/s, frequency Hz, seed, kind
uniform float uTime;
uniform vec2 uLogicalSize;
uniform vec2 uCenter;
uniform float uBulgeV;
uniform float uCosTilt;
uniform float uSinTilt;
uniform float uRatio;
uniform float uSceneScale;
uniform float uGain;
uniform float uSizeGain;
uniform float uGlint;
uniform float uShimmer;
uniform float uFrameIndex;
out vec3 vColor;
out float vAlpha;
out float vStyle;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  float kind = aExtra.w;
  float style = kind > 2.5 ? 1.0 : 0.0;          // big / sharp anchor star
  bool isSky = (kind > 1.5 && kind < 2.5) || kind > 4.5;
  bool isBulge = (kind > 0.5 && kind < 1.5) || (kind > 3.5 && kind < 4.5);
  float spin = isSky ? 0.0 : aExtra.x;
  float ang = -spin * uTime;                     // counter-clockwise: theta decreases
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 p = vec2(ca * aPos.x - sa * aPos.y, sa * aPos.x + ca * aPos.y);
  // The bulge is a separate, nearly stationary oval offset up-disc from the arms.
  if (isBulge) p.y += uBulgeV;

  vec2 s = vec2(
    uCenter.x + uCosTilt * p.x - uSinTilt * p.y * uRatio,
    uCenter.y + uSinTilt * p.x + uCosTilt * p.y * uRatio
  );

  // Sub-pixel scintillation: tiny, fast two-frequency dance around each anchor.
  float seed = aExtra.z;
  vec2 dance = vec2(
    sin(uTime * 12.7 + seed * 37.0) + 0.55 * sin(uTime * 19.3 + seed * 13.0),
    cos(uTime * 11.3 + seed * 23.0) + 0.55 * cos(uTime * 17.9 + seed * 31.0)
  );
  s += dance * (uShimmer * (0.55 + 0.45 * aParams.w) * (style > 0.5 ? 0.55 : 1.0));

  vec2 clip = vec2(s.x / uLogicalSize.x * 2.0 - 1.0, 1.0 - s.y / uLogicalSize.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);

  float phase = aParams.z;
  float tw = aParams.w;
  float freq = aExtra.y;
  float tws = 1.0 + tw * (
    0.62 * sin(6.2831853 * freq * uTime + phase) +
    0.38 * sin(10.882 * freq * uTime + phase * 2.3 + 1.7)
  );
  // Bright anchor stars stay almost steady so the slow rotation is readable.
  if (style > 0.5) tws = 1.0 + (tws - 1.0) * 0.55;
  tws = max(tws, 0.10);
  // Per-frame sparkle: like the source clip, neighbouring frames do not repeat.
  float glint = hash11(seed * 91.73 + uFrameIndex * 7.13 + 1.31);
  float glintStrength = uGlint * (0.28 + 1.52 * aParams.w) * (style > 0.5 ? 0.45 : 1.0);
  tws *= max(0.20, 1.0 + glintStrength * (glint * 2.0 - 1.0));
  float size = aParams.x * uSizeGain * (1.0 + 0.05 * sin(uTime * 1.12 + seed * 19.0));
  gl_PointSize = max(size * uSceneScale, 1.0);
  vColor = aColor;
  vAlpha = aParams.y * tws * uGain;
  vStyle = style;
}`;

const STAR_FS = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
in float vStyle;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  // Tight cores for crisp points; halo is deliberately small, not a soft matte.
  float core = mix(exp(-d2 * 12.0), exp(-d2 * 18.5), vStyle);
  float halo = exp(-d2 * 4.2) * mix(0.070, 0.125, vStyle);
  float window = smoothstep(1.0, 0.78, d2);
  float a = (core + halo) * window;
  outColor = vec4(vColor * (vAlpha * a), 1.0);
}`;

const HAZE_FS = `#version 300 es
precision highp float;
uniform float uTime;
uniform vec2 uLogicalSize;
uniform vec2 uCenter;
uniform float uBulgeV;
uniform float uCosTilt;
uniform float uSinTilt;
uniform float uRatio;
uniform float uSceneScale;
uniform vec3 uCoreColor;
uniform vec3 uDiscColor;
uniform vec3 uArmColor;
uniform vec3 uHaloColor;
uniform vec4 uGlow;      // core amplitude, core radius, bulge amplitude, bulge radius
uniform vec4 uDiscGlow;  // disc amplitude, disc radius, outer halo amplitude, outer radius
uniform vec4 uOuterHalo; // outer halo amplitude, radius, falloff power, wispiness
uniform float uArmGlow;
uniform float uPitch;
uniform float uPhase0;
uniform float uPhase1;
out vec4 outColor;

float wrapPi(float a) {
  return atan(sin(a), cos(a));
}

void main() {
  // gl_FragCoord is bottom-up; the rest of the project uses top-down pixels.
  vec2 sp = vec2(gl_FragCoord.x, uLogicalSize.y * uSceneScale - gl_FragCoord.y) / uSceneScale;
  vec2 rel = sp - uCenter;
  float U = uCosTilt * rel.x + uSinTilt * rel.y;
  float V = (-uSinTilt * rel.x + uCosTilt * rel.y) / uRatio;
  float r = length(vec2(U, V));
  float rb = length(vec2(U, V - uBulgeV));
  float th = atan(V, U);
  float lr = log(max(r, 1.0) / 200.0);

  vec3 col = vec3(0.0);
  // Soft, wide nucleus: compact core + broad bulge + a gentle warm halo ring.
  col += uCoreColor * (
    uGlow.x * exp(-pow(rb / uGlow.y, 2.0)) +
    uGlow.z * exp(-pow(rb / uGlow.w, 1.45)) +
    uGlow.z * 0.05 * exp(-pow((rb - 42.0) / 30.0, 2.0))
  );

  float outerMask = smoothstep(550.0, 260.0, r);
  col += uDiscColor * (
    uDiscGlow.x * exp(-r / uDiscGlow.y) * outerMask +
    uDiscGlow.z * exp(-pow(r / uDiscGlow.w, 1.55))
  );

  // Wide, slightly wispy halo that carries the violet glow past the star arms
  // and softly bridges the galaxy edge into the dark-mist background.
  float haloBase = uOuterHalo.x * exp(-pow(r / uOuterHalo.y, uOuterHalo.z));
  float haloWisp = 1.0 + uOuterHalo.w * (
    0.58 * sin(3.0 * th + 0.9 * sin(lr * 2.2 + 0.4)) +
    0.42 * sin(5.0 * th - lr * 3.5 + 1.2)
  );
  col += uHaloColor * haloBase * clamp(haloWisp, 0.45, 1.55);

  // Unresolved starlight along the same two logarithmic arms. Each radius
  // drifts at its own angular speed, matching the vertex rotation curve.
  // Counter-clockwise on screen: smaller theta over time. Inner disc turns a little faster.
  float patDeg = 4.75 - 3.21 * smoothstep(40.0, 450.0, r);
  float pattern = radians(patDeg) * uTime;
  float a1 = wrapPi(th - (uPhase0 + uPitch * lr - pattern));
  float a2 = wrapPi(th - (uPhase1 + uPitch * lr - pattern));
  float s = 0.18 + 0.060 * smoothstep(90.0, 400.0, r);
  // Beaded knots keep the unresolved arm light from becoming a smooth neon line.
  float knot1 = max(0.72 + 0.20 * sin(lr * 8.8 + 0.5) + 0.10 * sin(lr * 21.0 + 1.7), 0.22);
  float knot2 = max(0.72 + 0.20 * sin(lr * 9.2 + 2.2) + 0.10 * sin(lr * 19.4 + 0.4), 0.22);
  float armMod = exp(-a1 * a1 / (2.0 * s * s)) * knot1
               + exp(-a2 * a2 / (2.0 * s * s)) * knot2;
  col += uArmColor * armMod * uArmGlow
       * exp(-r / 132.0) * smoothstep(48.0, 104.0, r) * smoothstep(440.0, 270.0, r);

  outColor = vec4(max(col, vec3(0.0)), 1.0);
}`;

const BLOOM_DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThreshold;
in vec2 vUv;
out vec4 outColor;
vec3 bright(vec2 uv) {
  vec3 c = texture(uTex, uv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float knee = smoothstep(uThreshold, uThreshold + 0.32, l);
  return c * knee;
}
void main() {
  vec3 c = bright(vUv + uTexel * vec2(-0.5, -0.5));
  c += bright(vUv + uTexel * vec2(0.5, -0.5));
  c += bright(vUv + uTexel * vec2(-0.5, 0.5));
  c += bright(vUv + uTexel * vec2(0.5, 0.5));
  outColor = vec4(c * 0.25, 1.0);
}`;

const BLOOM_COPY_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = vec4(texture(uTex, vUv).rgb, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDirection;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 0.2270270270;
  c += texture(uTex, vUv + uDirection * 1.3846153846).rgb * 0.3162162162;
  c += texture(uTex, vUv - uDirection * 1.3846153846).rgb * 0.3162162162;
  c += texture(uTex, vUv + uDirection * 3.2307692308).rgb * 0.0702702703;
  c += texture(uTex, vUv - uDirection * 3.2307692308).rgb * 0.0702702703;
  outColor = vec4(c, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uSoftScene;
uniform sampler2D uBloomA;
uniform sampler2D uBloomB;
uniform float uSoftMix;
uniform float uExposure;
uniform float uSaturation;
uniform vec3 uColorBalance;
uniform float uDisplayGamma;
uniform float uContrast;
uniform float uBloomAWeight;
uniform float uBloomBWeight;
uniform vec2 uLogicalSize;
uniform vec3 uBgEdgeLinear;
uniform vec3 uMistColorLinear;
uniform vec4 uMistShape;   // centre x, y, radius x, radius y (logical px)
uniform vec3 uMistParams;  // radial falloff power, wisp amount, opacity
uniform float uDither;
uniform float uSeed;
in vec2 vUv;
out vec4 outColor;

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 mistBackground(vec2 uv) {
  // Soft, deep-violet mist field: never pure black, no hard cut at the galaxy rim.
  vec2 sp = vec2(uv.x * uLogicalSize.x, (1.0 - uv.y) * uLogicalSize.y);
  vec2 md = (sp - uMistShape.xy) / uMistShape.zw;
  float er = length(md);
  float mist = exp(-pow(er, uMistParams.x));
  float ang = atan(md.y, md.x);
  float wisp = 1.0 + uMistParams.y * (
    0.58 * sin(ang * 3.0 + er * 2.1 + 0.6) +
    0.30 * sin(ang * 5.0 - er * 3.4 + 1.7) +
    0.12 * sin(ang * 10.0 + er * 6.3 + 0.2)
  );
  return uBgEdgeLinear + uMistColorLinear * (mist * clamp(wisp, 0.35, 1.7) * uMistParams.z);
}

void main() {
  vec3 sharp = texture(uScene, vUv).rgb;
  vec3 soft = texture(uSoftScene, vUv).rgb;
  vec3 scene = mix(sharp, soft, uSoftMix);
  vec3 bloom = texture(uBloomA, vUv).rgb * uBloomAWeight
             + texture(uBloomB, vUv).rgb * uBloomBWeight;
  vec3 hdr = scene + bloom;
  vec3 bg = mistBackground(vUv);
  // Filmic shoulder: linear near black, asymptotic to white in dense clusters.
  vec3 col = vec3(1.0) - exp(-(hdr + bg) * uExposure);
  col = linearToSrgb(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation);
  // Colour balance only tames blue in the dust/mist; bright white highlights keep their pink-white.
  float hl = smoothstep(0.52, 0.92, l);
  col *= mix(uColorBalance, vec3(1.0), hl);
  // Gentle display gamma deepens the violet mist and background without clipping white stars.
  col = pow(max(col, vec3(0.0)), vec3(uDisplayGamma));
  // Mild S-curve: deepen dark lanes / mid-violet, keep crisp highlight separation.
  vec3 scol = col * col * (3.0 - 2.0 * col);
  col = mix(col, scol, uContrast);
  float n = hash12(gl_FragCoord.xy + vec2(uSeed * 17.13, uSeed * 9.71)) - 0.5;
  col += n * uDither;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

/* ------------------------------------------------------------------ */
/* WebGL2 renderer                                                     */
/* ------------------------------------------------------------------ */

class GalaxyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.width = REF.width;
    this.height = REF.height;
    this.sceneW = this.width * REF.ssaa;
    this.sceneH = this.height * REF.ssaa;
    this.time = 0;
    this.seed = 0;
    this.hdr = true;

    canvas.width = this.width;
    canvas.height = this.height;

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;

    if (!gl.getExtension('EXT_color_buffer_float')) {
      // Most desktop GPUs expose this. If not, 8-bit targets keep the demo alive.
      this.hdr = false;
    }
    gl.getExtension('OES_texture_float_linear');

    this.programs = {
      stars: this.makeProgram(STAR_VS, STAR_FS, 'stars'),
      haze: this.makeProgram(FULLSCREEN_VS, HAZE_FS, 'haze'),
      bloomDown: this.makeProgram(FULLSCREEN_VS, BLOOM_DOWN_FS, 'bloom-down'),
      copy: this.makeProgram(FULLSCREEN_VS, BLOOM_COPY_FS, 'bloom-copy'),
      blur: this.makeProgram(FULLSCREEN_VS, BLUR_FS, 'blur'),
      composite: this.makeProgram(FULLSCREEN_VS, COMPOSITE_FS, 'composite'),
    };

    this.vaoEmpty = gl.createVertexArray();
    this.makeBuffers();
    this.makeTargets();

    const exposure = 1.04;
    this.look = {
      gain: 2.45,
      sizeGain: 0.88,
      glint: 1.40,
      shimmer: 0.23,
      exposure,
      saturation: 1.30,
      colorBalance: [1.0, 1.0, 0.84],
      displayGamma: 1.06,
      contrast: 0.11,
      bgSRGB: [10, 10, 11],
      // Very faint dark-violet mist backdrop; edges stay near-black but never pure black.
      bgEdgeLinear: srgb(4 / 255, 3 / 255, 8 / 255),
      mistColorLinear: srgb(8 / 255, 5 / 255, 14 / 255),
      mistShape: [405.0, 352.0, 430.0, 315.0],
      mistParams: [2.50, 0.20, 1.0],
      bloomThreshold: 0.68,
      bloomAWeight: 0.23,
      bloomBWeight: 0.25,
      dither: 0.35 / 255,
      softMix: 0.21,
      glow: [0.48, 15.8, 0.26, 90.0],
      discGlow: [0.110, 135.0, 0.005, 265.0],
      armGlow: 0.010,
      outerHalo: [0.005, 275.0, 1.55, 0.18],
      coreColor: srgb(1.0, 0.90, 0.97),
      discColor: srgb(0.40, 0.27, 0.94),
      armColor: srgb(0.55, 0.38, 0.99),
      haloColor: srgb(0.38, 0.24, 0.95),
    };
  }

  compile(type, source, name) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile failed (${name}): ${log}`);
    }
    return shader;
  }

  makeProgram(vsSource, fsSource, name) {
    const gl = this.gl;
    const vs = this.compile(gl.VERTEX_SHADER, vsSource, name + '.vs');
    const fs = this.compile(gl.FRAGMENT_SHADER, fsSource, name + '.fs');
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Program link failed (${name}): ${log}`);
    }
    const uniforms = {};
    const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      const key = info.name.replace(/\[0\]$/, '');
      uniforms[key] = gl.getUniformLocation(program, info.name);
    }
    return { program, uniforms };
  }

  makeBuffers() {
    const gl = this.gl;
    this.particles = buildCatalogue(REF);
    this.particleCount = this.particles.length / 13;

    this.starVao = gl.createVertexArray();
    gl.bindVertexArray(this.starVao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.particles, gl.STATIC_DRAW);
    const stride = 13 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 2 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 5 * 4);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 9 * 4);
    gl.bindVertexArray(null);
  }

  makeTexture(w, h, filter) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.hdr) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  makeTarget(w, h, filter) {
    const gl = this.gl;
    const tex = this.makeTexture(w, h, filter);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(`Framebuffer incomplete (${w}×${h}): 0x${status.toString(16)}`);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  makeTargets() {
    const gl = this.gl;
    this.sceneTarget = this.makeTarget(this.sceneW, this.sceneH, gl.LINEAR);
    this.bloomSmall = this.makeTarget(200, 150, gl.LINEAR);
    this.bloomA0 = this.makeTarget(400, 300, gl.LINEAR);
    this.bloomA1 = this.makeTarget(400, 300, gl.LINEAR);
    this.bloomA2 = this.makeTarget(400, 300, gl.LINEAR);
    this.bloomB0 = this.makeTarget(200, 150, gl.LINEAR);
    this.bloomB1 = this.makeTarget(200, 150, gl.LINEAR);
    this.bloomB2 = this.makeTarget(200, 150, gl.LINEAR);
    this.softA = this.makeTarget(this.width, this.height, gl.LINEAR);
    this.softB = this.makeTarget(this.width, this.height, gl.LINEAR);
  }

  bindTarget(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.width, target ? target.h : this.height);
  }

  fullscreen() {
    const gl = this.gl;
    gl.bindVertexArray(this.vaoEmpty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  renderAt(t, frameIndex = -1) {
    const gl = this.gl;
    const time = ((t % REF.duration) + REF.duration) % REF.duration;
    this.time = time;
    this.seed = frameIndex >= 0 ? frameIndex : time * 60.0;
    const look = this.look;
    const tilt = REF.tilt;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    /* 1 — HDR scene: particles + analytic starlight haze. */
    this.bindTarget(this.sceneTarget);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);

    let p = this.programs.stars;
    gl.useProgram(p.program);
    gl.uniform1f(p.uniforms.uTime, time);
    gl.uniform2f(p.uniforms.uLogicalSize, this.width, this.height);
    gl.uniform2f(p.uniforms.uCenter, REF.centerX, REF.centerY);
    gl.uniform1f(p.uniforms.uBulgeV, REF.bulgeV);
    gl.uniform1f(p.uniforms.uCosTilt, Math.cos(tilt));
    gl.uniform1f(p.uniforms.uSinTilt, Math.sin(tilt));
    gl.uniform1f(p.uniforms.uRatio, REF.ratio);
    gl.uniform1f(p.uniforms.uSceneScale, REF.ssaa);
    gl.uniform1f(p.uniforms.uGain, look.gain);
    gl.uniform1f(p.uniforms.uSizeGain, look.sizeGain);
    gl.uniform1f(p.uniforms.uGlint, look.glint);
    gl.uniform1f(p.uniforms.uShimmer, look.shimmer);
    gl.uniform1f(p.uniforms.uFrameIndex, frameIndex >= 0 ? frameIndex : Math.floor(time * REF.fps + 0.0001));
    gl.bindVertexArray(this.starVao);
    gl.drawArrays(gl.POINTS, 0, this.particleCount);

    p = this.programs.haze;
    gl.useProgram(p.program);
    gl.uniform1f(p.uniforms.uTime, time);
    gl.uniform2f(p.uniforms.uLogicalSize, this.width, this.height);
    gl.uniform2f(p.uniforms.uCenter, REF.centerX, REF.centerY);
    gl.uniform1f(p.uniforms.uBulgeV, REF.bulgeV);
    gl.uniform1f(p.uniforms.uCosTilt, Math.cos(tilt));
    gl.uniform1f(p.uniforms.uSinTilt, Math.sin(tilt));
    gl.uniform1f(p.uniforms.uRatio, REF.ratio);
    gl.uniform1f(p.uniforms.uSceneScale, REF.ssaa);
    gl.uniform3fv(p.uniforms.uCoreColor, look.coreColor);
    gl.uniform3fv(p.uniforms.uDiscColor, look.discColor);
    gl.uniform3fv(p.uniforms.uArmColor, look.armColor);
    gl.uniform3fv(p.uniforms.uHaloColor, look.haloColor);
    gl.uniform4fv(p.uniforms.uGlow, look.glow);
    gl.uniform4fv(p.uniforms.uDiscGlow, look.discGlow);
    gl.uniform4fv(p.uniforms.uOuterHalo, look.outerHalo);
    gl.uniform1f(p.uniforms.uArmGlow, look.armGlow);
    gl.uniform1f(p.uniforms.uPitch, REF.pitch);
    gl.uniform1f(p.uniforms.uPhase0, REF.armPhase0);
    gl.uniform1f(p.uniforms.uPhase1, REF.armPhase1);
    this.fullscreen();

    gl.disable(gl.BLEND);

    /* 2 — Threshold + downsample, then two scales of separable bloom. */
    const runQuad = (prog, target, setup) => {
      this.bindTarget(target);
      gl.useProgram(prog.program);
      setup(prog.uniforms);
      this.fullscreen();
    };
    const bindTex = (unit, tex, loc) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc, unit);
    };

    // A subtle optical soft-focus layer. It blends unresolved starlight into
    // the sharp point-sprite layer, matching the hazy texture of the source.
    const blurPass = (src, tmp, dst, w, h) => {
      runQuad(this.programs.blur, tmp, (u) => {
        bindTex(0, src.tex, u.uTex);
        gl.uniform2f(u.uDirection, 1 / w, 0);
      });
      runQuad(this.programs.blur, dst, (u) => {
        bindTex(0, tmp.tex, u.uTex);
        gl.uniform2f(u.uDirection, 0, 1 / h);
      });
    };
    blurPass(this.sceneTarget, this.softA, this.softB, this.width, this.height);

    runQuad(this.programs.bloomDown, this.bloomA0, (u) => {
      bindTex(0, this.sceneTarget.tex, u.uTex);
      gl.uniform2f(u.uTexel, 1 / this.sceneW, 1 / this.sceneH);
      gl.uniform1f(u.uThreshold, look.bloomThreshold);
    });
    // A: 400×300 — first a close glow (A0), then a wider glow (A1).
    blurPass(this.bloomA0, this.bloomA1, this.bloomA2, 400, 300);
    runQuad(this.programs.copy, this.bloomA0, (u) => bindTex(0, this.bloomA2.tex, u.uTex));
    runQuad(this.programs.copy, this.bloomA1, (u) => bindTex(0, this.bloomA0.tex, u.uTex));
    runQuad(this.programs.blur, this.bloomA2, (u) => {
      bindTex(0, this.bloomA1.tex, u.uTex);
      gl.uniform2f(u.uDirection, 1 / 400, 0);
    });
    runQuad(this.programs.blur, this.bloomA1, (u) => {
      bindTex(0, this.bloomA2.tex, u.uTex);
      gl.uniform2f(u.uDirection, 0, 1 / 300);
    });
    const bloomAClose = this.bloomA0;
    const bloomAWide = this.bloomA1;

    // B: 200×150, wide soft glow.
    runQuad(this.programs.copy, this.bloomB0, (u) => bindTex(0, bloomAWide.tex, u.uTex));
    blurPass(this.bloomB0, this.bloomB1, this.bloomB2, 200, 150);
    runQuad(this.programs.copy, this.bloomB0, (u) => bindTex(0, this.bloomB2.tex, u.uTex));
    runQuad(this.programs.copy, this.bloomB1, (u) => bindTex(0, this.bloomB0.tex, u.uTex));
    runQuad(this.programs.blur, this.bloomB2, (u) => {
      bindTex(0, this.bloomB1.tex, u.uTex);
      gl.uniform2f(u.uDirection, 1 / 200, 0);
    });
    runQuad(this.programs.blur, this.bloomB1, (u) => {
      bindTex(0, this.bloomB2.tex, u.uTex);
      gl.uniform2f(u.uDirection, 0, 1 / 150);
    });

    /* 3 — Tone-map + composite to the 800×600 canvas. */
    runQuad(this.programs.composite, null, (u) => {
      bindTex(0, this.sceneTarget.tex, u.uScene);
      bindTex(3, this.softB.tex, u.uSoftScene);
      bindTex(1, bloomAClose.tex, u.uBloomA);
      bindTex(2, this.bloomB1.tex, u.uBloomB);
      gl.uniform1f(u.uSoftMix, look.softMix);
      gl.uniform1f(u.uExposure, look.exposure);
      gl.uniform1f(u.uSaturation, look.saturation);
      gl.uniform3fv(u.uColorBalance, look.colorBalance);
      gl.uniform1f(u.uDisplayGamma, look.displayGamma);
      gl.uniform1f(u.uContrast, look.contrast);
      gl.uniform1f(u.uBloomAWeight, look.bloomAWeight);
      gl.uniform1f(u.uBloomBWeight, look.bloomBWeight);
      gl.uniform2f(u.uLogicalSize, this.width, this.height);
      gl.uniform3fv(u.uBgEdgeLinear, look.bgEdgeLinear);
      gl.uniform3fv(u.uMistColorLinear, look.mistColorLinear);
      gl.uniform4fv(u.uMistShape, look.mistShape);
      gl.uniform3fv(u.uMistParams, look.mistParams);
      gl.uniform1f(u.uDither, look.dither);
      gl.uniform1f(u.uSeed, this.seed);
    });
    gl.bindVertexArray(null);
    gl.flush();
  }
}

/* ------------------------------------------------------------------ */
/* Boot, interactive player, and deterministic offline capture API    */
/* ------------------------------------------------------------------ */

const captureMode = new URLSearchParams(location.search).get('capture') === '1';
const canvas = document.getElementById('galaxy');
const body = document.body;

try {
  const renderer = new GalaxyRenderer(canvas);
  window.__GALAXY_INFO__ = {
    width: REF.width,
    height: REF.height,
    fps: REF.fps,
    frames: REF.frames,
    duration: REF.duration,
    particles: renderer.particleCount,
    hdr: renderer.hdr,
  };

  if (captureMode) {
    body.classList.add('capture');
    renderer.renderAt(0, 0);
    window.__GALAXY__ = {
      ready: true,
      info: window.__GALAXY_INFO__,
      ref: REF,
      renderAt: (t, frameIndex = -1) => renderer.renderAt(t, frameIndex),
      renderFrame: (i) => renderer.renderAt(i / REF.fps, i),
      toDataURL: () => canvas.toDataURL('image/png'),
      look: renderer.look,
    };
    document.getElementById('boot')?.classList.add('is-done');
  } else {
    initPlayer(renderer);
  }
} catch (err) {
  console.error(err);
  const fallback = document.getElementById('fallback');
  const boot = document.getElementById('boot');
  if (boot) boot.classList.add('is-done');
  if (fallback) {
    fallback.hidden = false;
    const p = fallback.querySelector('p');
    if (p) p.textContent = String(err && err.message ? err.message : err);
  }
  window.__GALAXY_ERROR__ = String(err && err.stack ? err.stack : err);
}

function initPlayer(renderer) {
  const ui = {
    play: document.getElementById('play'),
    timeline: document.getElementById('timeline'),
    clock: document.getElementById('clock'),
    loop: document.getElementById('loop'),
    sound: document.getElementById('sound'),
    fullscreen: document.getElementById('fullscreen'),
    bgm: document.getElementById('bgm'),
    hud: document.getElementById('hud'),
    hint: document.getElementById('hint'),
    boot: document.getElementById('boot'),
  };

  const state = {
    playing: true,
    looping: true,
    soundOn: false,
    t: 0,
    lastNow: performance.now(),
    hideTimer: 0,
    scrubbing: false,
  };

  const fmt = (n) => n.toFixed(2).padStart(5, '0');

  function paintUi() {
    const pct = Math.min(100, Math.max(0, (state.t / REF.duration) * 100));
    ui.timeline.value = String(state.t);
    ui.timeline.style.setProperty('--seek', pct + '%');
    ui.clock.textContent = `${fmt(state.t)} / ${fmt(REF.duration)}`;
    ui.play.classList.toggle('is-paused', !state.playing);
    ui.play.setAttribute('aria-label', state.playing ? '暂停' : '播放');
    ui.play.title = state.playing ? '暂停（空格）' : '播放（空格）';
  }

  function showUi(sticky = false) {
    body.classList.add('ui-visible');
    if (state.hideTimer) clearTimeout(state.hideTimer);
    if (sticky) return;
    state.hideTimer = window.setTimeout(() => {
      if (!state.scrubbing && !ui.hud.matches(':hover')) body.classList.remove('ui-visible');
    }, 2700);
  }

  function syncAudio(force = false) {
    if (!ui.bgm) return;
    if (state.soundOn) {
      if (force || Math.abs(ui.bgm.currentTime - state.t) > 0.09) {
        try { ui.bgm.currentTime = state.t; } catch (_) { /* not loaded yet */ }
      }
      if (state.playing && ui.bgm.paused) {
        ui.bgm.play().catch(() => {
          state.soundOn = false;
          ui.sound.classList.remove('is-on');
          ui.sound.setAttribute('aria-pressed', 'false');
        });
      } else if (!state.playing && !ui.bgm.paused) {
        ui.bgm.pause();
      }
    } else if (ui.bgm && !ui.bgm.paused) {
      ui.bgm.pause();
    }
  }

  function setPlaying(v, opts = {}) {
    state.playing = v;
    state.lastNow = performance.now();
    if (opts.keepAudioSync !== false) syncAudio(false);
    paintUi();
    showUi();
  }

  function seek(t, opts = {}) {
    state.t = clamp(t, 0, REF.duration);
    state.lastNow = performance.now();
    renderer.renderAt(state.t, -1);
    if (opts.audio !== false) syncAudio();
    paintUi();
  }

  function togglePlay() {
    if (!state.playing && state.t >= REF.duration - 0.002) state.t = 0;
    setPlaying(!state.playing);
  }

  ui.play.addEventListener('click', togglePlay);
  canvas.addEventListener('click', (e) => {
    // A single click on the picture toggles playback; the HUD stays interactive.
    if (!e.target.closest('#hud')) {
      togglePlay();
      showUi();
      window.setTimeout(() => { if (!ui.hud.matches(':hover')) body.classList.remove('ui-visible'); }, 1300);
    }
  });
  let lastTap = 0;
  canvas.addEventListener('pointerup', () => {
    const now = performance.now();
    if (now - lastTap < 280) toggleFullscreen();
    lastTap = now;
  });

  ui.timeline.addEventListener('input', () => {
    state.scrubbing = true;
    seek(parseFloat(ui.timeline.value), { audio: false });
    showUi(true);
  });
  ui.timeline.addEventListener('change', () => {
    state.scrubbing = false;
    seek(parseFloat(ui.timeline.value));
  });
  ui.timeline.addEventListener('pointerup', () => { state.scrubbing = false; });

  ui.loop.addEventListener('click', () => {
    state.looping = !state.looping;
    ui.loop.classList.toggle('is-on', state.looping);
    ui.loop.setAttribute('aria-pressed', String(state.looping));
    showUi();
  });

  ui.sound.addEventListener('click', () => {
    state.soundOn = !state.soundOn;
    ui.sound.classList.toggle('is-on', state.soundOn);
    ui.sound.setAttribute('aria-pressed', String(state.soundOn));
    ui.sound.setAttribute('aria-label', state.soundOn ? '关闭声音' : '开启声音');
    if (state.soundOn) {
      // Starting from the top gives the short sound design its intended arc.
      if (ui.bgm) {
        state.t = 0;
        try { ui.bgm.currentTime = 0; } catch (_) { /* ignore */ }
      }
      syncAudio(true);
    } else {
      syncAudio(false);
    }
    showUi();
  });

  function toggleFullscreen() {
    const root = document.documentElement;
    if (!document.fullscreenElement) {
      (root.requestFullscreen || root.webkitRequestFullscreen || (() => {})).call(root);
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document);
    }
    showUi();
  }
  ui.fullscreen.addEventListener('click', toggleFullscreen);

  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) {
      if (e.code === 'KeyM' || e.code === 'Space') {
        // Let the range input keep arrow keys; still advertise global shortcuts.
      } else {
        return;
      }
    }
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.code === 'KeyR') { seek(0); setPlaying(true); }
    else if (e.code === 'KeyF') { e.preventDefault(); toggleFullscreen(); }
    else if (e.code === 'KeyM') { ui.sound.click(); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); seek(state.t + 0.05); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); seek(state.t - 0.05); }
    else if (e.code === 'Home') { e.preventDefault(); seek(0); }
    else if (e.code === 'End') { e.preventDefault(); seek(REF.duration); }
  });

  let pointerTimer = 0;
  const wake = () => {
    showUi();
    document.body.classList.add('ui-visible');
    if (pointerTimer) clearTimeout(pointerTimer);
    pointerTimer = window.setTimeout(() => {
      if (!state.scrubbing && !ui.hud.matches(':hover') && state.playing) body.classList.remove('ui-visible');
    }, 3200);
  };
  window.addEventListener('pointermove', wake, { passive: true });
  window.addEventListener('pointerdown', wake, { passive: true });
  window.addEventListener('touchstart', wake, { passive: true });
  ui.hud.addEventListener('pointerenter', () => {
    if (state.hideTimer) clearTimeout(state.hideTimer);
    body.classList.add('ui-visible');
  });
  ui.hud.addEventListener('pointerleave', () => showUi());
  document.addEventListener('visibilitychange', () => {
    state.lastNow = performance.now();
    syncAudio(false);
  });
  document.addEventListener('fullscreenchange', showUi);

  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - state.lastNow) / 1000));
    state.lastNow = now;
    if (state.playing && !state.scrubbing) {
      state.t += dt;
      if (state.t >= REF.duration) {
        if (state.looping) {
          state.t = state.t % REF.duration;
          if (state.soundOn) {
            try { ui.bgm.currentTime = state.t; } catch (_) { /* ignore */ }
          }
        } else {
          state.t = REF.duration;
          setPlaying(false, { keepAudioSync: false });
          syncAudio(false);
        }
      }
      renderer.renderAt(state.t, -1);
      paintUi();
    }
    requestAnimationFrame(frame);
  }

  // First paint, then dissolve the boot veil.
  renderer.renderAt(0, 0);
  paintUi();
  window.setTimeout(() => ui.boot?.classList.add('is-done'), 180);
  showUi();
  state.hideTimer = window.setTimeout(() => {
    if (!ui.hud.matches(':hover')) body.classList.remove('ui-visible');
  }, 4200);
  requestAnimationFrame((now) => { state.lastNow = now; requestAnimationFrame(frame); });

  window.__GALAXY__ = {
    ready: true,
    info: window.__GALAXY_INFO__,
    renderAt: (t, frameIndex = -1) => { seek(t, { audio: false }); renderer.renderAt(t, frameIndex); },
    state,
  };
}
