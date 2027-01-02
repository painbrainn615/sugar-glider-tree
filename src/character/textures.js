/**
 * Agent B - procedural canvas textures (fur, membrane, metal, polymer, sprites).
 * Everything is generated in code; no external image files.
 */
import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function hash2(x, y, seed) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 1442695041;
  h = (h ^ (h >>> 13)) * 1274126177;
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}

function vnoise(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, seed, oct = 4) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f, y * f, seed + i * 17);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return s / n;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function finishTexture(canvas, { srgb = false, repeat = 1, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * Fur texture set: albedo (map), height (bumpMap), roughness (roughnessMap).
 * Fur strands are stretched along V so they read as combed fur on spheres and limbs.
 */
export function makeFurTextureSet({ base = [112, 98, 86], dark = [50, 42, 37], light = [168, 150, 130], seed = 1, size = 512, repeat = 2.2 }) {
  const c = makeCanvas(size, size);
  const hc = makeCanvas(size, size);
  const rc = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const hctx = hc.getContext('2d');
  const rctx = rc.getContext('2d');
  const img = ctx.createImageData(size, size);
  const himg = hctx.createImageData(size, size);
  const rimg = rctx.createImageData(size, size);
  const d = img.data;
  const hd = himg.data;
  const rd = rimg.data;
  const inv = 1 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const v = y * inv;
      // Long strands along V, plus clumps and a little fine grain.
      const strand = fbm(x * 0.115, y * 0.011, seed, 4);
      const strand2 = fbm(x * 0.31 + 40, y * 0.018 + 7, seed + 31, 3);
      const clump = fbm(x * 0.016, y * 0.02, seed + 5, 3);
      const grain = hash2(x, y, seed + 9);
      const t = clamp01(0.5 + (strand - 0.5) * 0.85 + (strand2 - 0.5) * 0.35 + (clump - 0.5) * 0.6);
      const i = (y * size + x) * 4;
      const g = 0.96 + grain * 0.08;
      // dark -> light strand ramp, pulled toward the base colour
      let r = dark[0] + (light[0] - dark[0]) * t;
      let gg = dark[1] + (light[1] - dark[1]) * t;
      let b = dark[2] + (light[2] - dark[2]) * t;
      r = (r * 0.46 + base[0] * 0.54) * g;
      gg = (gg * 0.46 + base[1] * 0.54) * g;
      b = (b * 0.46 + base[2] * 0.54) * g;
      d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
      d[i + 1] = gg < 0 ? 0 : gg > 255 ? 255 : gg;
      d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      d[i + 3] = 255;
      const h = clamp01(strand * 0.55 + strand2 * 0.3 + clump * 0.25 - 0.05) * 255;
      hd[i] = hd[i + 1] = hd[i + 2] = h;
      hd[i + 3] = 255;
      const ro = clamp01(0.86 - strand * 0.22 + (clump - 0.5) * 0.12) * 255;
      rd[i] = rd[i + 1] = rd[i + 2] = ro;
      rd[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  hctx.putImageData(himg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  return {
    map: finishTexture(c, { srgb: true, repeat }),
    bump: finishTexture(hc, { repeat }),
    rough: finishTexture(rc, { repeat }),
  };
}

/** Patagium membrane: mottled skin with fine veins. Albedo + bump. */
export function makeMembraneTextures({ seed = 7, size = 512 } = {}) {
  const w = size;
  const h = size / 2;
  const c = makeCanvas(w, h);
  const hc = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const hctx = hc.getContext('2d');
  const img = ctx.createImageData(w, h);
  const himg = hctx.createImageData(w, h);
  const d = img.data;
  const hd = himg.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const mott = fbm(x * 0.02, y * 0.02, seed, 4);
      const fine = fbm(x * 0.09, y * 0.09, seed + 11, 2);
      const grain = hash2(x, y, seed + 3);
      const i = (y * w + x) * 4;
      // Grey-pink skin, darker along the trailing edge (v -> 1 at the bottom).
      const edge = clamp01((y / h - 0.72) * 2.2);
      const t = clamp01(0.35 + (mott - 0.5) * 0.9 + (fine - 0.5) * 0.35);
      d[i] = (126 + t * 62) * (1 - edge * 0.42) + grain * 6;
      d[i + 1] = (98 + t * 50) * (1 - edge * 0.46) + grain * 5;
      d[i + 2] = (88 + t * 44) * (1 - edge * 0.44) + grain * 5;
      d[i + 3] = 255;
      const hv = clamp01(0.4 + (mott - 0.5) * 0.7 + (fine - 0.5) * 0.4) * 255;
      hd[i] = hd[i + 1] = hd[i + 2] = hv;
      hd[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  hctx.putImageData(himg, 0, 0);
  // Veins: branching curves drawn in both canvases.
  for (const c2 of [ctx, hctx]) {
    c2.lineCap = 'round';
    let s = seed * 7919 + 13;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let k = 0; k < 22; k++) {
      const fromLeft = k % 2 === 0;
      let px = fromLeft ? 0 : w;
      let py = (0.12 + rnd() * 0.7) * h;
      const dir = fromLeft ? 1 : -1;
      c2.beginPath();
      c2.moveTo(px, py);
      let ang = (rnd() - 0.5) * 0.5;
      for (let step = 0; step < 26; step++) {
        ang += (rnd() - 0.5) * 0.42;
        ang *= 0.86;
        ang += dir * 0.045;
        px += Math.cos(ang) * dir * (w / 26);
        py += Math.sin(ang) * (h / 26) * 0.9;
        c2.lineTo(px, py);
        if (rnd() < 0.13) {
          const bx = px + dir * 12;
          const by = py + (rnd() - 0.5) * 24;
          c2.moveTo(px, py);
          c2.lineTo(bx, by);
          c2.moveTo(px, py);
        }
      }
      if (c2 === ctx) {
        c2.strokeStyle = 'rgba(84,52,58,0.26)';
        c2.lineWidth = 1.6 + rnd() * 1.6;
      } else {
        c2.strokeStyle = 'rgba(210,210,210,0.55)';
        c2.lineWidth = 2 + rnd() * 2;
      }
      c2.stroke();
    }
  }
  return {
    map: finishTexture(c, { srgb: true }),
    bump: finishTexture(hc),
  };
}

/** Brushed gunmetal: streaked roughness / bump, cool dark albedo. */
export function makeBrushedMetalTextures({ seed = 21, size = 256, base = [92, 96, 102] } = {}) {
  const c = makeCanvas(size, size);
  const hc = makeCanvas(size, size);
  const rc = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const hctx = hc.getContext('2d');
  const rctx = rc.getContext('2d');
  const img = ctx.createImageData(size, size);
  const himg = hctx.createImageData(size, size);
  const rimg = rctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const streak = fbm(x * 0.008, y * 0.42, seed, 3);
      const fine = fbm(x * 0.02, y * 1.35, seed + 13, 2);
      const blotch = fbm(x * 0.03, y * 0.03, seed + 7, 3);
      // sparse scuffs / scratches (thin diagonal marks)
      const scuff = Math.pow(fbm((x * 0.9 + y * 0.35) * 0.05, (y * 0.9 - x * 0.25) * 0.32, seed + 29, 2), 5);
      const i = (y * size + x) * 4;
      const shade = 0.72 + streak * 0.36 + (fine - 0.5) * 0.16 + (blotch - 0.5) * 0.22 + scuff * 0.22;
      img.data[i] = base[0] * shade;
      img.data[i + 1] = base[1] * shade;
      img.data[i + 2] = base[2] * shade * 1.03;
      img.data[i + 3] = 255;
      const hv = clamp01(0.3 + streak * 0.42 + (fine - 0.5) * 0.3 + (blotch - 0.5) * 0.18 - scuff * 0.2) * 255;
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv;
      himg.data[i + 3] = 255;
      const rv = clamp01(0.24 + (1 - streak) * 0.24 + (fine - 0.5) * 0.14 + (blotch - 0.5) * 0.22 - scuff * 0.16) * 255;
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rv;
      rimg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  hctx.putImageData(himg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  return { map: finishTexture(c, { srgb: true }), bump: finishTexture(hc), rough: finishTexture(rc) };
}

/** Stippled polymer: soft noise for grip texture. */
export function makePolymerTextures({ seed = 41, size = 256 } = {}) {
  const c = makeCanvas(size, size);
  const hc = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const hctx = hc.getContext('2d');
  const img = ctx.createImageData(size, size);
  const himg = hctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const stipple = fbm(x * 0.38, y * 0.38, seed, 2);
      const grain = hash2(x, y, seed + 11);
      const cloud = fbm(x * 0.03, y * 0.03, seed + 5, 3);
      const i = (y * size + x) * 4;
      // dark charcoal polymer with a faint blue cast, lighter worn patches and a dusty speckle
      const shade = 0.8 + cloud * 0.32 + (grain - 0.5) * 0.08;
      img.data[i] = 31 * shade;
      img.data[i + 1] = 35 * shade;
      img.data[i + 2] = 38 * shade;
      img.data[i + 3] = 255;
      const hv = clamp01(0.2 + stipple * 0.62 + grain * 0.18) * 255;
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv;
      himg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  hctx.putImageData(himg, 0, 0);
  return { map: finishTexture(c, { srgb: true }), bump: finishTexture(hc) };
}

/** Soft radial glow sprite. */
export function makeGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,200,120,0.55)', size = 128) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.28, mid);
  g.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Four-point muzzle flash star. */
export function makeFlashTexture(size = 128) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.translate(size / 2, size / 2);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.22);
  g.addColorStop(0, 'rgba(255,255,240,1)');
  g.addColorStop(0.5, 'rgba(255,196,96,0.9)');
  g.addColorStop(1, 'rgba(255,120,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,220,140,0.9)';
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.3;
    const len = size * (0.26 + (k % 2) * 0.2);
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.035);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, size * 0.035);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Irregular dust / bark puff. */
export function makePuffTexture(seed = 5, size = 128) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / size - 0.5) * 2;
      const dy = (y / size - 0.5) * 2;
      const r = Math.sqrt(dx * dx + dy * dy);
      const n = fbm(x * 0.06, y * 0.06, seed, 3);
      const a = clamp01((1 - r) * 1.5 - 0.25 + (n - 0.5) * 0.9);
      const i = (y * size + x) * 4;
      const shade = 0.75 + n * 0.4;
      img.data[i] = 214 * shade;
      img.data[i + 1] = 180 * shade;
      img.data[i + 2] = 138 * shade;
      img.data[i + 3] = a * a * 235;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Thin glowing ring for shockwaves. */
export function makeRingTexture(size = 128) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.24, size / 2, size / 2, size * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.62, 'rgba(255,225,170,0.85)');
  g.addColorStop(0.8, 'rgba(255,170,90,0.35)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
