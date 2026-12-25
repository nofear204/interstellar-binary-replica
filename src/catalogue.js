/*!
 * Seeded procedural star catalogue for 星际双规 · 蓬臂紫核版 (v6).
 *
 * Round-6 changes (latest 1–6 feedback):
 *   1. Visible, layered rotation: every disc / bulge particle now shares omegaAt(r)
 *      (inner ~1.00°/s → outer ~0.32°/s, counter-clockwise like the measured source);
 *      HAZE follows the same gradient.  Bright anchors stay somewhat steadier than
 *      dust but no longer look frozen.
 *   2. Flatter, clearly inclined perspective: REF tilt 14°, ratio 0.49 (measured
 *      on-screen PCA ≈9° tilt / 0.54 ellipse); galaxy centre shifted down to y=357.
 *   3. Complete, softer outer boundary: ARM_MAX 520→480, dense arms fade from r≈300,
 *      outer field stops at 600, fewer far stars, no bright/dark ring cut by frame.
 *   4. Wider, fluffier, broken arms: sigma 0.34–1.55× local waves with increased base
 *      width, strong beaded gaps, 170 tight star knots (30k), broad dim "fluff" layer
 *      around arms, visible forks, clustered knots on the arms.
 *   5. Stronger star contrast, granular nucleus: heavy-tail 2,600 big sharp stars with
 *      log-normal variance up to 6×, concentrated more on arms; core has 18k hard grains
 *      with heavy-tail intensity; HAZE smooth core is much weaker.
 *   6. Near-black background: mist (8,5,14) on edge (4,3,8); far stars cut to 20k+600.
 */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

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

function gradientRadius(rng, rMin, rMax, scale) {
  const span = rMax - rMin;
  const denom = 1 - Math.exp(-span / scale);
  let u = 0;
  while (u === 0) u = rng();
  return rMin - scale * Math.log(1 - u * denom);
}

function srgbToLinearChannel(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function srgb(r, g, b) {
  return [srgbToLinearChannel(r), srgbToLinearChannel(g), srgbToLinearChannel(b)];
}
function mix3(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

/* Deeper, more saturated violet palette; warm white only for core & sharp highlights. */
const PAL = Object.freeze({
  coreWhite: srgb(1.0, 0.94, 0.98),
  pinkWhite: srgb(0.98, 0.84, 0.94),
  lavWhite: srgb(0.86, 0.78, 1.0),
  innerArm: srgb(0.62, 0.46, 1.0),
  outerArm: srgb(0.46, 0.34, 0.96),
  deepBlue: srgb(0.35, 0.29, 0.95),
  violetDust: srgb(0.40, 0.28, 0.90),
  indigo: srgb(0.26, 0.20, 0.72),
  paleBlue: srgb(0.55, 0.62, 1.0),
  iceBlue: srgb(0.44, 0.52, 1.0),
});

/* Counter-clockwise rotation in degrees/s.  Inner noticeably faster than outer,
 * average ≈0.55°/s → about 3.6° of whole-galaxy rotation over 6.6 s. */
const OMEGA_R = [0, 40, 85, 110, 140, 170, 200, 230, 260, 300, 350, 420, 520, 650, 800, 1100];
const OMEGA_DEG = [4.75, 4.66, 4.42, 4.18, 3.96, 3.72, 3.48, 3.23, 2.99, 2.77, 2.46, 2.20, 1.89, 1.76, 1.61, 1.52];

function omegaAt(r) {
  if (r <= OMEGA_R[0]) return (OMEGA_DEG[0] * Math.PI) / 180;
  for (let i = 1; i < OMEGA_R.length; i++) {
    if (r <= OMEGA_R[i]) {
      const t = (r - OMEGA_R[i - 1]) / (OMEGA_R[i] - OMEGA_R[i - 1]);
      return (mix(OMEGA_DEG[i - 1], OMEGA_DEG[i], t) * Math.PI) / 180;
    }
  }
  return (OMEGA_DEG[OMEGA_DEG.length - 1] * Math.PI) / 180;
}

export function buildCatalogue(model) {
  const rng = mulberry32(model.seed);
  const data = [];
  const PITCH = model.pitch;
  const PHASE0 = model.armPhase0;
  const PHASE1 = model.armPhase1;
  const SEC_PITCH = PITCH - 0.42;
  const SEC_OFFSET = [0.60, -0.50];
  const ARM_MAX = 410;

  function armTheta(r, arm) {
    const lr = Math.log(Math.max(r, 20) / 200);
    const base = arm === 0 ? PHASE0 : PHASE1;
    return (
      base +
      PITCH * lr +
      0.074 * Math.sin(lr * 7.9 + arm * 1.9 + 0.6) +
      0.035 * Math.sin(lr * 16.7 - arm * 1.1 + 0.3) +
      0.045 * Math.sin(lr * 3.7 + arm * 3.2 + 1.2)
    );
  }

  function secTheta(r, arm) {
    const lr = Math.log(Math.max(r, 20) / 200);
    const base = (arm === 0 ? PHASE0 : PHASE1) + SEC_OFFSET[arm];
    return base + SEC_PITCH * lr + 0.11 * Math.sin(lr * 6.2 + arm * 2.5 + 1.4);
  }

  function push(U, V, col, size, intensity, c, spin, seed, kind) {
    data.push(U, V, col[0], col[1], col[2], size, intensity, c.phase, c.twAmp, spin, c.freq, seed, kind);
  }

  function cosmetic(twMin = 0.10, twMax = 0.38, fMin = 0.42, fMax = 2.37) {
    return {
      phase: TAU * rng(),
      twAmp: twMin + (twMax - twMin) * Math.pow(rng(), 1.15),
      freq: fMin + (fMax - fMin) * rng(),
    };
  }

  /* Main-arm radius: dense body r 60–350, soft diffuse tail to 480. */
  function armRadius() {
    let r;
    let guard = 0;
    do {
      const q = rng();
      if (q < 0.62) {
        r = 62 + 78 * (exponentialFrom(rng) + exponentialFrom(rng));
      } else if (q < 0.89) {
        r = 62 + 128 * exponentialFrom(rng);
      } else {
        r = 225 + 180 * Math.pow(rng(), 0.92);
      }
      if (rng() > 0.05 + 0.95 * smoothstep(ARM_MAX + 2, 285, r)) r = 5000;
      guard++;
    } while ((r > ARM_MAX || r < 60) && guard < 50);
    return clamp(r, 60, ARM_MAX);
  }

  /* ---- 1. Primary arms: wide, fluffy, strongly broken chains -------- */
  for (let i = 0; i < 60000; i++) {
    const r = armRadius();
    const arm = rng() < 0.5 ? 0 : 1;
    let theta = armTheta(r, arm);
    const lr = Math.log(r / 200);
    const outT = smoothstep(250, 480, r);

    const bead = 0.52 + 0.34 * Math.sin(9.4 * lr + arm * 2.1 + 0.4)
      + 0.20 * Math.sin(20.1 * lr - arm * 0.7 + 1.9);
    if (rng() > clamp(bead, 0.035, 1.0)) {
      i--;
      continue;
    }
    if (rng() < 0.17 + 0.07 * outT) {
      theta += (rng() < 0.5 ? -1 : 1) * (0.12 + 0.22 * rng()) * (0.80 + r / 700);
    } else if (rng() < 0.05 + 0.05 * outT) {
      theta += (rng() - 0.5) * (0.38 + 0.30 * outT);
    }

    const widthWave = 0.68 + 0.40 * Math.sin(lr * 5.7 + arm * 2.3 + 0.7)
      + 0.22 * Math.sin(lr * 12.4 - arm * 1.1 + 1.8);
    const sigmaPerp = (10.5 + 0.072 * r) * clamp(widthWave, 0.34, 1.55) * (1 + 0.35 * outT);
    const k = rng();
    const wf = k < 0.46 ? 0.64 : k < 0.80 ? 1.12 : 2.15;
    theta += (gaussianFrom(rng) * sigmaPerp * wf) / r;

    const U = r * Math.cos(theta);
    const V = r * Math.sin(theta);
    const rt = clamp((r - 62) / 420, 0, 1);
    let col = mix3(PAL.innerArm, PAL.outerArm, rt);
    const u = rng();
    const pick = rng();
    if (u > 0.95) {
      if (pick < 0.42) col = mix3(col, PAL.lavWhite, 0.30 + 0.24 * rng());
      else if (pick < 0.60) col = mix3(col, PAL.pinkWhite, 0.18 + 0.22 * rng());
      else if (pick < 0.84) col = mix3(col, PAL.paleBlue, 0.30 + 0.24 * rng());
    } else {
      if (pick < 0.40) col = mix3(col, PAL.deepBlue, 0.34 + 0.36 * rng());
      else if (pick < 0.60) col = mix3(col, PAL.paleBlue, 0.14 + 0.20 * rng());
      else if (pick < 0.80) col = mix3(col, PAL.violetDust, 0.22 + 0.30 * rng());
    }

    let intensity = 0.050 + 0.58 * Math.pow(u, 2.05);
    if (rng() < 0.012) intensity *= 1.6 + 0.9 * rng();
    intensity *= 1 - 0.48 * smoothstep(250, 480, r);
    let size = 0.98 + 0.86 * Math.pow(u, 1.70) + 0.08 * rng();
    if (u > 0.988) size += 0.40 + 0.44 * rng();

    push(U, V, col, size, intensity, cosmetic(0.20, 0.50, 0.65, 2.9),
      omegaAt(r) * (1 + 0.010 * gaussianFrom(rng)), rng(), 0);
  }

  /* ---- 1b. Broad dim fluff following the arm envelope -------------- */
  for (let i = 0; i < 20000; i++) {
    const r = armRadius();
    const arm = rng() < 0.5 ? 0 : 1;
    const spread = (12.0 + 0.078 * r) * (1.45 + 1.05 * rng());
    const th = armTheta(r, arm) + (gaussianFrom(rng) * spread) / r;
    const U = r * Math.cos(th);
    const V = r * Math.sin(th);
    let col = mix3(PAL.violetDust, PAL.deepBlue, 0.25 + 0.45 * rng());
    if (rng() < 0.15) col = mix3(col, PAL.paleBlue, 0.22 + 0.18 * rng());
    if (rng() < 0.16) col = mix3(col, PAL.outerArm, 0.3);
    const u = rng();
    const intensity = (0.016 + 0.15 * Math.pow(u, 2.1)) * (1 - 0.38 * smoothstep(260, 480, r));
    const size = 0.80 + 0.70 * Math.pow(u, 1.65) + 0.05 * rng();
    push(U, V, col, size, intensity, cosmetic(0.15, 0.38, 0.55, 2.5), omegaAt(r), rng(), 0);
  }

  /* ---- 1c. Bright inner-arm ridge: knotty eye around the core ------- */
  for (let i = 0; i < 20000; i++) {
    const r = 70 + 152 * Math.pow(rng(), 1.12);
    const arm = rng() < 0.5 ? 0 : 1;
    let theta = armTheta(r, arm) + gaussianFrom(rng) * (7.4 + 0.045 * r) / r;
    if (rng() < 0.23) theta += (rng() < 0.5 ? -1 : 1) * (0.09 + 0.18 * rng());
    const lr = Math.log(r / 200);
    const knot = 0.56 + 0.33 * Math.sin(10.4 * lr + arm * 1.6 + 0.7)
      + 0.19 * Math.sin(22.0 * lr - arm * 0.8 + 2.1);
    if (rng() > clamp(knot, 0.07, 1.0)) {
      i--;
      continue;
    }
    const U = r * Math.cos(theta);
    const V = r * Math.sin(theta);
    const u = rng();
    let col = mix3(PAL.innerArm, PAL.outerArm, clamp((r - 70) / 260, 0, 1) * 0.32);
    const pick = rng();
    if (u > 0.88) {
      if (pick < 0.42) col = mix3(col, PAL.lavWhite, 0.36 + 0.28 * rng());
      else if (pick < 0.60) col = mix3(col, PAL.pinkWhite, 0.20 + 0.24 * rng());
      else if (pick < 0.82) col = mix3(col, PAL.paleBlue, 0.32 + 0.28 * rng());
    } else if (pick < 0.32) {
      col = mix3(col, PAL.deepBlue, 0.28 + 0.30 * rng());
    }
    let intensity = 0.062 + 0.66 * Math.pow(u, 1.82);
    if (rng() < 0.010) intensity *= 1.45 + 0.8 * rng();
    const size = 0.98 + 0.86 * Math.pow(u, 1.62) + 0.07 * rng();
    push(U, V, col, size, intensity, cosmetic(0.22, 0.50, 0.70, 2.9), omegaAt(r), rng(), 0);
  }

  /* ---- 1d. Tight luminous knots: bright clumps concentrated on arms -- */
  const clusterDefs = [];
  for (let c = 0; c < 170; c++) {
    const type = rng() < 0.68 ? 0 : 1;
    const arm = rng() < 0.5 ? 0 : 1;
    const r = 74 + 325 * Math.pow(rng(), 1.12);
    const base = type === 0 ? armTheta(r, arm) : secTheta(r, arm);
    const th = base + (rng() - 0.5) * 0.13;
    clusterDefs.push({
      r,
      th,
      sr: 6.0 + 11.0 * rng(),
      st: (6.2 + 9.5 * rng()) / Math.max(r, 82),
      amp: 0.62 + 0.90 * rng(),
      warm: rng(),
    });
  }
  for (let i = 0; i < 30000; i++) {
    const cl = clusterDefs[Math.floor(rng() * clusterDefs.length)];
    const r = clamp(cl.r + gaussianFrom(rng) * cl.sr, 60, ARM_MAX - 4);
    const theta = cl.th + gaussianFrom(rng) * cl.st * (cl.r / Math.max(r, 82));
    const U = r * Math.cos(theta);
    const V = r * Math.sin(theta);
    const rt = clamp((r - 62) / 420, 0, 1);
    let col = mix3(PAL.innerArm, PAL.outerArm, rt);
    const u = rng();
    const pick = rng();
    if (cl.warm > 0.56 && pick < 0.40) col = mix3(col, PAL.lavWhite, 0.34 + 0.30 * rng());
    else if (pick < 0.24) col = mix3(col, PAL.paleBlue, 0.30 + 0.26 * rng());
    else if (pick < 0.44) col = mix3(col, PAL.deepBlue, 0.28 + 0.30 * rng());
    else if (pick < 0.54) col = mix3(col, PAL.pinkWhite, 0.20 + 0.22 * rng());
    let intensity = (0.085 + 0.82 * Math.pow(u, 1.82)) * cl.amp;
    if (rng() < 0.018) intensity *= 1.55 + 0.9 * rng();
    intensity *= 1 - 0.46 * smoothstep(250, 480, r);
    let size = 1.00 + 0.90 * Math.pow(u, 1.62) + 0.07 * rng();
    if (u > 0.986) size += 0.38 + 0.42 * rng();
    push(U, V, col, size, intensity, cosmetic(0.22, 0.50, 0.68, 2.9),
      omegaAt(r) * (1 + 0.012 * gaussianFrom(rng)), rng(), 0);
  }

  /* ---- 2. Secondary arms: broken, shorter, more open -- */
  for (let i = 0; i < 18000; i++) {
    let r;
    let guard = 0;
    do {
      r = 82 + 90 * (exponentialFrom(rng) + exponentialFrom(rng));
      if (rng() < 0.08) r = 215 + 175 * Math.pow(rng(), 0.92);
      if (rng() > 0.05 + 0.95 * smoothstep(ARM_MAX + 2, 285, r)) r = 5000;
      guard++;
    } while ((r > ARM_MAX || r < 80) && guard < 45);
    r = clamp(r, 80, ARM_MAX);

    const arm = rng() < 0.5 ? 0 : 1;
    let theta = secTheta(r, arm);
    const lr = Math.log(r / 200);
    const gaps = 0.44 + 0.34 * Math.sin(8.6 * lr + arm * 1.7 + 1.2)
      + 0.22 * Math.sin(19.1 * lr - arm * 0.9 + 0.4);
    if (rng() > clamp(gaps, 0.05, 1.0)) {
      i--;
      continue;
    }
    if (rng() < 0.24) {
      theta += (rng() < 0.5 ? -1 : 1) * (0.15 + 0.22 * rng()) * (0.78 + r / 650);
    }
    const widthWave = 0.75 + 0.30 * Math.sin(lr * 6.1 + arm * 2.0 + 1.2);
    const sigmaPerp = (9.5 + 0.068 * r) * clamp(widthWave, 0.45, 1.40);
    theta += (gaussianFrom(rng) * sigmaPerp * (rng() < 0.55 ? 0.82 : 1.72)) / r;

    const U = r * Math.cos(theta);
    const V = r * Math.sin(theta);
    const rt = clamp((r - 80) / 400, 0, 1);
    let col = mix3(PAL.deepBlue, PAL.outerArm, 0.28 + 0.55 * rt);
    if (rng() < 0.22) col = mix3(col, PAL.violetDust, 0.35 + 0.3 * rng());
    if (rng() < 0.10) col = mix3(col, PAL.paleBlue, 0.28 + 0.22 * rng());
    const u = rng();
    let intensity = 0.052 + 0.55 * Math.pow(u, 2.1) + (rng() < 0.008 ? 0.10 : 0);
    intensity *= 1 - 0.48 * smoothstep(280, 480, r);
    const size = 0.95 + 0.84 * Math.pow(u, 1.70) + 0.07 * rng();
    push(U, V, col, size, intensity, cosmetic(0.20, 0.48, 0.65, 2.8),
      omegaAt(r) * (1 + 0.012 * gaussianFrom(rng)), rng(), 0);
  }

  /* ---- 3. Forked feathers: broad, loose branches off primary arms -- */
  const branchDefs = [];
  const starts = [95, 130, 168, 205, 245, 285, 325, 360, 390];
  for (let arm = 0; arm < 2; arm++) {
    for (let j = 0; j < starts.length; j++) {
      if ((j + arm) % 5 === 4) continue;
      const r0 = starts[j];
      const r1 = Math.min(ARM_MAX, r0 + 70 + ((j * 53 + arm * 31) % 7) * 14);
      const side = ((j + arm) % 2 === 0) ? 1 : -1;
      const dK = (j % 3 === 0) ? -1.35 : (j % 3 === 1 ? 1.15 : 1.85);
      branchDefs.push({ arm, r0, r1, side, dK, phase: j * 1.37 + arm * 2.2 });
    }
  }
  for (let i = 0; i < 26000; i++) {
    let def;
    let attempts = 0;
    do {
      def = branchDefs[Math.floor(rng() * branchDefs.length)];
      attempts++;
    } while (rng() > (def.r1 - def.r0) / 130 && attempts < 14);
    const t = Math.pow(rng(), 0.86);
    const r = def.r0 + (def.r1 - def.r0) * t;
    if (rng() > 1 - 0.32 * t * t) {
      i--;
      continue;
    }
    const delta = Math.log(r / def.r0);
    let theta = armTheta(r, def.arm)
      + def.dK * delta
      + def.side * (0.24 + 0.48 * t + 0.060 * Math.sin(t * 8.0 + def.phase));
    const sigmaPerp = 8.5 + 0.056 * r;
    theta += (gaussianFrom(rng) * sigmaPerp) / r;

    const U = r * Math.cos(theta);
    const V = r * Math.sin(theta);
    let col = mix3(PAL.innerArm, PAL.outerArm, clamp((r - 60) / 420, 0, 1));
    if (rng() < 0.38) col = mix3(col, PAL.deepBlue, 0.35 + 0.35 * rng());
    if (rng() < 0.12) col = mix3(col, PAL.violetDust, 0.35);
    if (rng() < 0.05) col = mix3(col, PAL.paleBlue, 0.38);
    if (t < 0.30 && rng() < 0.22) col = mix3(col, PAL.lavWhite, 0.22);
    const u = rng();
    const intensity = (0.052 + 0.55 * Math.pow(u, 2.05)) * (1 - 0.22 * t);
    const size = 0.95 + 0.84 * Math.pow(u, 1.70) + 0.07 * rng();
    push(U, V, col, size, intensity, cosmetic(0.20, 0.48, 0.65, 2.8),
      omegaAt(r) * (1 + 0.012 * gaussianFrom(rng)), rng(), 0);
  }

  /* ---- 4. Sparse inter-arm dark field (also rotates with the disc) -- */
  for (let i = 0; i < 36000; i++) {
    const r = gradientRadius(rng, 26, 450, 120);
    let th;
    if (rng() < 0.28 && r > 74) {
      const arm = rng() < 0.5 ? 0 : 1;
      th = armTheta(r, arm) + gaussianFrom(rng) * (0.30 + 0.32 * rng());
    } else if (rng() < 0.13 && r > 110) {
      const arm = rng() < 0.5 ? 0 : 1;
      th = secTheta(r, arm) + gaussianFrom(rng) * (0.24 + 0.26 * rng());
    } else {
      th = rng() * TAU - Math.PI;
    }
    const U = r * Math.cos(th);
    const V = r * Math.sin(th);
    const u = rng();
    let col = mix3(PAL.violetDust, PAL.deepBlue, rng());
    const pick = rng();
    if (pick < 0.30) col = mix3(col, PAL.indigo, 0.40 + 0.30 * rng());
    else if (pick < 0.42) col = mix3(col, PAL.outerArm, 0.35 + 0.30 * rng());
    else if (u > 0.90 && pick < 0.56) col = mix3(col, PAL.paleBlue, 0.28);
    const rim = 1 - 0.44 * smoothstep(250, 450, r);
    const intensity = (0.017 + 0.18 * Math.pow(u, 2.0) + (rng() < 0.006 ? 0.065 : 0)) * rim;
    const size = 0.82 + 0.72 * Math.pow(u, 1.65) + 0.06 * rng();
    push(U, V, col, size, intensity, cosmetic(0.18, 0.40, 0.60, 2.6), omegaAt(r), rng(), 0);
  }

  /* ---- 5. Sparse outer field, rotating with the disc, near-black bg --- */
  for (let i = 0; i < 16000; i++) {
    const r = gradientRadius(rng, 70, 520, 145);
    let th = rng() * TAU - Math.PI;
    if (rng() < 0.18 && r > 130 && r < 410) {
      const arm = rng() < 0.5 ? 0 : 1;
      th = armTheta(r, arm) + gaussianFrom(rng) * (0.34 + 0.36 * rng());
    }
    const u = rng();
    let col = mix3(PAL.outerArm, PAL.indigo, 0.26 + 0.50 * rng());
    const pick = rng();
    if (pick < 0.26) col = mix3(col, PAL.deepBlue, 0.35 + 0.30 * rng());
    else if (pick < 0.42) col = mix3(col, PAL.violetDust, 0.35 + 0.30 * rng());
    else if (pick < 0.51) col = mix3(col, PAL.paleBlue, 0.30 + 0.24 * rng());
    else if (pick < 0.56) col = mix3(col, PAL.lavWhite, 0.22 + 0.22 * rng());
    const rim = (1 - 0.55 * smoothstep(225, 520, r));
    const intensity = (0.019 + 0.17 * Math.pow(u, 2.25) + (rng() < 0.007 ? 0.075 : 0)) * rim;
    const size = 0.80 + 0.68 * Math.pow(u, 1.62) + 0.05 * rng();
    push(r * Math.cos(th), r * Math.sin(th), col, size, intensity,
      cosmetic(0.16, 0.38, 0.55, 2.5), omegaAt(r), rng(), 0);
  }

  /* ---- 6a. Granular nucleus: dense hard bright grains, no smooth core - */
  for (let i = 0; i < 18000; i++) {
    let rr;
    let guard = 0;
    do {
      rr = 20 * (exponentialFrom(rng) + exponentialFrom(rng));
      guard++;
    } while (rr > 105 && guard < 24);
    rr = clamp(rr, 1.2, 105);
    const th = rng() * TAU;
    const U = rr * Math.cos(th);
    const V = rr * Math.sin(th);
    const u = rng();
    let col = PAL.coreWhite;
    if (rng() < 0.38) col = mix3(col, PAL.pinkWhite, 0.22 + 0.32 * rng());
    if (rng() < 0.60) col = mix3(col, PAL.lavWhite, 0.15 + 0.36 * rng());
    if (rng() < 0.10) col = mix3(col, PAL.paleBlue, 0.28);
    const grainVar = clamp(Math.exp(0.30 * gaussianFrom(rng)), 0.45, 2.3);
    const intensity = (0.070 + 1.05 * Math.pow(u, 2.15)) * grainVar;
    let size = 0.87 + 0.82 * Math.pow(u, 1.62) + 0.07 * rng();
    if (u > 0.987) size += 0.30 + 0.34 * rng();
    push(U, V, col, size, intensity, cosmetic(0.05, 0.15, 0.45, 2.4), omegaAt(Math.max(rr, 12)), rng(), 1);
  }

  /* ---- 6b. Broad old bulge, now turning with the inner disc -------- */
  for (let i = 0; i < 30000; i++) {
    let rr;
    let th;
    if (rng() < 0.10) {
      rr = 50 + 135 * Math.pow(rng(), 0.85);
      const arm = rng() < 0.5 ? 0 : 1;
      th = armTheta(Math.max(rr, 92), arm) + gaussianFrom(rng) * (0.23 + 0.20 * rng());
    } else {
      rr = 34 * (exponentialFrom(rng) + exponentialFrom(rng));
      th = rng() * TAU - Math.PI;
      const want = 1 + 0.07 * Math.cos(2 * (th - armTheta(Math.max(rr, 88), 0)));
      if (rng() > want / 1.07) th += Math.PI;
    }
    rr = clamp(rr, 2, 205);
    const U = rr * Math.cos(th);
    const V = rr * Math.sin(th);
    const u = rng();
    let col = mix3(PAL.lavWhite, PAL.innerArm, 0.46 + 0.40 * rng());
    const pick = rng();
    if (pick < 0.05) col = mix3(col, PAL.pinkWhite, 0.18 + 0.24 * rng());
    else if (pick < 0.24) col = mix3(col, PAL.paleBlue, 0.24 + 0.26 * rng());
    else if (pick < 0.58) col = mix3(col, PAL.deepBlue, 0.28 + 0.32 * rng());
    else if (pick < 0.64) col = mix3(col, PAL.coreWhite, 0.12 + 0.16 * rng());
    const intensity = 0.034 + 0.36 * Math.pow(u, 1.90) + (rng() < 0.004 ? 0.065 : 0);
    const size = 0.84 + 0.78 * Math.pow(u, 1.68) + 0.06 * rng();
    push(U, V, col, size, intensity, cosmetic(0.08, 0.24, 0.45, 2.3), omegaAt(Math.max(rr, 25)), rng(), 1);
  }

  /* ---- 6c. Faint bulge envelope ------------------------------------ */
  for (let i = 0; i < 3000; i++) {
    let rr;
    let guard = 0;
    do {
      rr = 14 + 42 * (exponentialFrom(rng) + exponentialFrom(rng));
      guard++;
    } while (rr > 205 && guard < 20);
    rr = clamp(rr, 3, 205);
    const th = rng() * TAU;
    let col = mix3(PAL.innerArm, PAL.deepBlue, 0.25 + 0.45 * rng());
    if (rng() < 0.25) col = mix3(col, PAL.paleBlue, 0.3);
    const u = rng();
    const intensity = 0.018 + 0.16 * Math.pow(u, 2.15);
    const size = 0.77 + 0.67 * Math.pow(u, 1.7) + 0.05 * rng();
    push(rr * Math.cos(th), rr * Math.sin(th), col, size, intensity,
      cosmetic(0.10, 0.26, 0.45, 2.3), omegaAt(Math.max(rr, 25)), rng(), 1);
  }

  /* ---- 7. Medium sparkles: heavy-tailed, fewer, concentrated on arms - */
  for (let i = 0; i < 12000; i++) {
    let U;
    let V;
    let spin;
    let kind = 0;
    let baseCol;
    const where = rng();
    if (where < 0.62) {
      const r = armRadius();
      const arm = rng() < 0.5 ? 0 : 1;
      let th = armTheta(r, arm) + gaussianFrom(rng) * (0.12 + 0.12 * rng());
      if (rng() < 0.30) th += (rng() < 0.5 ? -1 : 1) * (0.18 + 0.24 * rng());
      U = r * Math.cos(th);
      V = r * Math.sin(th);
      spin = omegaAt(r);
      baseCol = mix3(PAL.innerArm, PAL.outerArm, clamp((r - 60) / 420, 0, 1));
    } else if (where < 0.88) {
      const rr = 10 + 195 * Math.pow(rng(), 0.9);
      const th = rng() * TAU;
      U = rr * Math.cos(th);
      V = rr * Math.sin(th);
      spin = omegaAt(Math.max(rr, 25));
      kind = 1;
      baseCol = mix3(PAL.lavWhite, PAL.innerArm, 0.38 + 0.42 * rng());
    } else {
      const r = 75 + 325 * rng();
      const th = rng() * TAU - Math.PI;
      U = r * Math.cos(th);
      V = r * Math.sin(th);
      spin = omegaAt(r);
      baseCol = mix3(PAL.innerArm, PAL.outerArm, 0.35 + 0.45 * rng());
    }
    const pick = rng();
    if (pick < 0.30) baseCol = mix3(baseCol, PAL.lavWhite, 0.32 + 0.28 * rng());
    else if (pick < 0.54) baseCol = mix3(baseCol, PAL.paleBlue, 0.32 + 0.28 * rng());
    else if (pick < 0.64) baseCol = mix3(baseCol, PAL.pinkWhite, 0.20 + 0.22 * rng());
    const u = rng();
    const lumVar = clamp(Math.exp(0.58 * gaussianFrom(rng)), 0.35, 3.2);
    const size = 1.10 + 0.96 * Math.pow(u, 1.52);
    const intensity = (0.30 + 0.76 * Math.pow(rng(), 1.5)) * lumVar;
    push(U, V, baseCol, size, intensity, cosmetic(0.15, 0.38, 0.60, 2.8), spin, rng(), kind);
  }

  /* ---- 8. Big sharp anchor stars: extreme bright tail, arm-dominated -- */
  for (let i = 0; i < 2000; i++) {
    let U;
    let V;
    let spin;
    let kind = 3;
    let baseCol;
    const where = rng();
    if (where < 0.65) {
      const r = armRadius();
      const arm = rng() < 0.5 ? 0 : 1;
      let th = armTheta(r, arm) + gaussianFrom(rng) * (0.12 + 0.12 * rng());
      if (rng() < 0.36) th += (rng() < 0.5 ? -1 : 1) * (0.20 + 0.26 * rng());
      U = r * Math.cos(th);
      V = r * Math.sin(th);
      spin = omegaAt(r);
      baseCol = mix3(PAL.innerArm, PAL.outerArm, clamp((r - 60) / 420, 0, 1));
    } else if (where < 0.885) {
      const rr = 8 + 185 * Math.pow(rng(), 0.9);
      const th = rng() * TAU;
      U = rr * Math.cos(th);
      V = rr * Math.sin(th);
      spin = omegaAt(Math.max(rr, 25));
      kind = 4;
      baseCol = mix3(PAL.lavWhite, PAL.innerArm, 0.24 + 0.42 * rng());
    } else if (where < 0.985) {
      const r = 135 + 250 * Math.pow(rng(), 0.9);
      const th = rng() * TAU - Math.PI;
      U = r * Math.cos(th);
      V = r * Math.sin(th);
      spin = omegaAt(r);
      baseCol = mix3(PAL.innerArm, PAL.outerArm, 0.45 + 0.35 * rng());
    } else {
      const th = rng() * TAU;
      const sd = 120 + 220 * Math.pow(rng(), 0.85);
      const sx = model.centerX + Math.cos(th) * sd;
      const sy = model.centerY + Math.sin(th) * sd;
      const dx = sx - model.centerX;
      const dy = sy - model.centerY;
      U = Math.cos(model.tilt) * dx + Math.sin(model.tilt) * dy;
      V = (-Math.sin(model.tilt) * dx + Math.cos(model.tilt) * dy) / model.ratio;
      spin = 0;
      kind = 5;
      baseCol = PAL.paleBlue;
    }
    const pick = rng();
    if (pick < 0.38) baseCol = mix3(baseCol, PAL.lavWhite, 0.42 + 0.34 * rng());
    else if (pick < 0.64) baseCol = mix3(baseCol, PAL.paleBlue, 0.40 + 0.32 * rng());
    else if (pick < 0.82) baseCol = mix3(baseCol, PAL.pinkWhite, 0.24 + 0.26 * rng());
    else baseCol = mix3(baseCol, PAL.coreWhite, 0.30 + 0.28 * rng());

    const u = rng();
    const brightVar = clamp(Math.exp(0.68 * gaussianFrom(rng)), 0.28, 5.0);
    const intensity = (1.15 + 0.80 * u) * brightVar;
    const size = (2.18 + 1.00 * Math.pow(u, 1.3)) * Math.pow(brightVar, 0.21);
    push(U, V, baseCol, size, intensity, cosmetic(0.03, 0.10, 0.50, 1.9), spin, rng(), kind);
  }

  /* ---- 9. Only a handful of far-sky stars -------------------------- */
  const ct = Math.cos(model.tilt);
  const st = Math.sin(model.tilt);
  let skyAdded = 0;
  let skyGuard = 0;
  while (skyAdded < 400 && skyGuard < 40000) {
    skyGuard++;
    const sx = rng() * model.width;
    const sy = rng() * model.height;
    const sd = Math.hypot(sx - model.centerX, sy - model.centerY);
    const accept = 0.16 + 0.84 * Math.exp(-sd / 220);
    if (rng() > accept) continue;
    const dx = sx - model.centerX;
    const dy = sy - model.centerY;
    const U = ct * dx + st * dy;
    const V = (-st * dx + ct * dy) / model.ratio;
    let col = mix3(PAL.violetDust, PAL.paleBlue, 0.2 + 0.62 * rng());
    if (rng() < 0.24) col = mix3(col, PAL.deepBlue, 0.4);
    if (rng() < 0.18) col = mix3(col, PAL.lavWhite, 0.24 + 0.26 * rng());
    const u = rng();
    const intensity = 0.026 + 0.22 * Math.pow(u, 2.4);
    const size = 0.76 + 0.64 * Math.pow(u, 1.62);
    push(U, V, col, size, intensity, cosmetic(0.06, 0.20, 0.45, 2.2), 0, rng(), 2);
    skyAdded++;
  }

  return new Float32Array(data);
}
