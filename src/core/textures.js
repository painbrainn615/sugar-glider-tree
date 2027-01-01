/**
 * Procedural canvas textures (owned by Agent A).
 * No external image files: bark, moss, forest floor, leaf clusters and glow sprites
 * are generated once at start-up so PBR materials still get real normal / roughness detail.
 */
import * as THREE from 'three';

export const TEX = { anisotropy: 8 };

/** Small fast seeded RNG (mulberry32). */
export function seededRandom(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Tileable value noise. x,y in cell units, px,py = integer period in cells. */
export function vnoise(x, y, px, py, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const wx0 = ((x0 % px) + px) % px, wx1 = (wx0 + 1) % px;
  const wy0 = ((y0 % py) + py) % py, wy1 = (wy0 + 1) % py;
  const a = hash2(wx0, wy0, seed), b = hash2(wx1, wy0, seed);
  const c = hash2(wx0, wy1, seed), d = hash2(wx1, wy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Tileable fbm (periods double each octave, so px/py must be integers). */
export function fbm(x, y, px, py, oct, seed, gain = 0.5) {
  let amp = 0.5, sum = 0, norm = 0, fx = x, fy = y, fpx = px, fpy = py;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(fx, fy, fpx, fpy, seed + i * 17);
    norm += amp;
    amp *= gain; fx *= 2; fy *= 2; fpx *= 2; fpy *= 2;
  }
  return sum / norm;
}

const sstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function canvasTexture(canvas, { srgb = false, repeat = true, anisotropy = TEX.anisotropy } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

/** Convert a tileable height field (Float32Array N*N, 0..1) to an OpenGL normal map texture. */
function heightToNormalTexture(height, size, strength, anisotropy = TEX.anisotropy) {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size, yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      let nx = -dx, ny = dy, nz = 1;
      const l = 1 / Math.hypot(nx, ny, nz);
      nx *= l; ny *= l; nz *= l;
      const o = (y * size + x) * 4;
      d[o] = (nx * 0.5 + 0.5) * 255;
      d[o + 1] = (ny * 0.5 + 0.5) * 255;
      d[o + 2] = (nz * 0.5 + 0.5) * 255;
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvasTexture(canvas, { srgb: false, anisotropy });
}

/* ------------------------------------------------------------------ bark */

export function makeBarkTextures(size = 1024) {
  const N = size;
  const height = new Float32Array(N * N);
  const colCanvas = makeCanvas(N, N), cctx = colCanvas.getContext('2d');
  const colImg = cctx.createImageData(N, N), cd = colImg.data;
  const rCanvas = makeCanvas(N, N), rctx = rCanvas.getContext('2d');
  const rImg = rctx.createImageData(N, N), rd = rImg.data;

  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      // Domain-warped vertical furrows (stretched along v).
      const warp = fbm(u * 3, v * 2, 3, 2, 3, 11) - 0.5;
      const f1 = vnoise(u * 11 + warp * 2.4, v * 1.2, 11, 2, 21);
      const f2 = vnoise(u * 23 + warp * 3.2, v * 2.0, 23, 2, 37);
      const ridge = 0.6 * f1 + 0.4 * f2;
      const plate = sstep(0.34, 0.66, ridge);
      // Thin cross cracks break the plates into segments.
      const crackN = vnoise(u * 6 + warp * 1.6, v * 13, 6, 13, 53);
      const crack = 1 - sstep(0.0, 0.022, Math.abs(crackN - 0.5));
      const fine = fbm(u * 40, v * 16, 40, 16, 3, 5);
      const lump = fbm(u * 4, v * 4, 4, 4, 4, 7);
      let h = 0.54 * plate + 0.22 * fine + 0.24 * lump - crack * 0.08;
      h = Math.max(0, Math.min(1, h));
      height[y * N + x] = h;

      const t = sstep(0.12, 0.88, h);
      let r = mix(34, 104, t), g = mix(23, 72, t), b = mix(17, 50, t);
      const hl = sstep(0.6, 1.0, t);
      r = mix(r, 176, hl * 0.75); g = mix(g, 134, hl * 0.75); b = mix(b, 96, hl * 0.75);
      // Grey-green lichen crust and damp moss in the low-frequency patches.
      const lichen = sstep(0.56, 0.7, fbm(u * 5, v * 5, 5, 5, 4, 91));
      const mossy = sstep(0.55, 0.7, fbm(u * 6 + 2, v * 3, 6, 3, 4, 131)) * sstep(0.3, 0.7, fbm(u * 2, v * 6, 2, 6, 3, 173));
      const ao = (0.68 + 0.32 * t) * (1 - 0.14 * crack);
      r = mix(r, 150, lichen * 0.5); g = mix(g, 158, lichen * 0.5); b = mix(b, 128, lichen * 0.5);
      r = mix(r, 66, mossy * 0.55); g = mix(g, 96, mossy * 0.55); b = mix(b, 40, mossy * 0.55);
      const o = (y * N + x) * 4;
      cd[o] = Math.max(0, Math.min(255, r * ao));
      cd[o + 1] = Math.max(0, Math.min(255, g * ao));
      cd[o + 2] = Math.max(0, Math.min(255, b * ao));
      cd[o + 3] = 255;

      const rough = Math.max(0.55, Math.min(0.98, 0.93 - 0.16 * t + 0.06 * lichen - 0.08 * mossy + 0.06 * (fine - 0.5)));
      const rb = rough * 255;
      rd[o] = rb; rd[o + 1] = rb; rd[o + 2] = rb; rd[o + 3] = 255;
    }
  }
  cctx.putImageData(colImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  return {
    map: canvasTexture(colCanvas, { srgb: true }),
    normalMap: heightToNormalTexture(height, N, 5.5),
    roughnessMap: canvasTexture(rCanvas, { srgb: false }),
  };
}

/* ------------------------------------------------------------------ moss */

export function makeMossTextures(size = 256) {
  const N = size;
  const height = new Float32Array(N * N);
  const colCanvas = makeCanvas(N, N), cctx = colCanvas.getContext('2d');
  const colImg = cctx.createImageData(N, N), cd = colImg.data;
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const big = fbm(u * 6, v * 6, 6, 6, 4, 301);
      const fine = fbm(u * 32, v * 32, 32, 32, 3, 317);
      const h = Math.max(0, Math.min(1, 0.6 * big + 0.4 * fine));
      height[y * N + x] = h;
      const t = sstep(0.25, 0.85, h);
      const dry = sstep(0.6, 0.8, fbm(u * 4 + 1, v * 4, 4, 4, 3, 331));
      let r = mix(34, 102, t), g = mix(60, 138, t), b = mix(24, 56, t);
      r = mix(r, 142, dry * 0.45 * t); g = mix(g, 148, dry * 0.45 * t); b = mix(b, 66, dry * 0.45 * t);
      const o = (y * N + x) * 4;
      const ao = 0.72 + 0.28 * t;
      cd[o] = r * ao; cd[o + 1] = g * ao; cd[o + 2] = b * ao; cd[o + 3] = 255;
    }
  }
  cctx.putImageData(colImg, 0, 0);
  return {
    map: canvasTexture(colCanvas, { srgb: true }),
    normalMap: heightToNormalTexture(height, N, 4.0),
  };
}

/* ------------------------------------------------------------ forest floor */

export function makeGroundTextures(size = 512) {
  const N = size;
  const height = new Float32Array(N * N);
  const colCanvas = makeCanvas(N, N), ctx = colCanvas.getContext('2d');
  const img = ctx.createImageData(N, N), d = img.data;
  const rough = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const big = fbm(u * 5, v * 5, 5, 5, 4, 401);
      const fine = fbm(u * 28, v * 28, 28, 28, 3, 409);
      const h = Math.max(0, Math.min(1, 0.65 * big + 0.35 * fine));
      height[y * N + x] = h;
      const t = sstep(0.2, 0.85, h);
      let r = mix(38, 96, t), g = mix(29, 74, t), b = mix(21, 52, t);
      const mossy = sstep(0.54, 0.72, fbm(u * 4 + 3, v * 4, 4, 4, 4, 421));
      r = mix(r, 54, mossy * 0.55); g = mix(g, 84, mossy * 0.55); b = mix(b, 34, mossy * 0.55);
      const o = (y * N + x) * 4;
      const ao = 0.74 + 0.26 * t;
      d[o] = r * ao; d[o + 1] = g * ao; d[o + 2] = b * ao; d[o + 3] = 255;
      rough[y * N + x] = Math.max(0.7, 0.96 - 0.12 * t - 0.06 * mossy);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Scattered leaf litter on top of the soil (tileable: draw wrapped copies near edges).
  const rnd = seededRandom(4242);
  const palette = ['#6d4a2a', '#8a5a2b', '#7a3f25', '#a0762f', '#5a4a2c', '#8c6a3a', '#4f5a2a', '#9b5a2a'];
  for (let i = 0; i < 900; i++) {
    const px = rnd() * N, py = rnd() * N;
    const len = 4 + rnd() * 10, wid = len * (0.35 + rnd() * 0.25);
    const ang = rnd() * Math.PI * 2;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.55 + rnd() * 0.35;
    ctx.fillStyle = palette[(rnd() * palette.length) | 0];
    ctx.beginPath();
    ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,20,12,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-len * 0.8, 0); ctx.lineTo(len * 0.8, 0); ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  const rCanvas = makeCanvas(N, N), rctx = rCanvas.getContext('2d');
  const rImg = rctx.createImageData(N, N), rd = rImg.data;
  for (let i = 0; i < N * N; i++) {
    const rb = rough[i] * 255;
    rd[i * 4] = rb; rd[i * 4 + 1] = rb; rd[i * 4 + 2] = rb; rd[i * 4 + 3] = 255;
  }
  rctx.putImageData(rImg, 0, 0);
  return {
    map: canvasTexture(colCanvas, { srgb: true }),
    normalMap: heightToNormalTexture(height, N, 3.0),
    roughnessMap: canvasTexture(rCanvas, { srgb: false }),
  };
}

/* ---------------------------------------------------------------- foliage */

function drawLeaf(ctx, rnd, len, wid, hueShift, useGradient) {
  // Leaf drawn pointing along +X from the origin at the petiole.
  const tip = len, mid = len * 0.48;
  if (useGradient) {
    const gr = ctx.createLinearGradient(0, -wid, tip, wid);
    const h1 = 96 + hueShift, g1 = 138 + rnd() * 26, b1 = 46;
    gr.addColorStop(0, `rgb(${h1 - 26},${g1 - 22},${b1})`);
    gr.addColorStop(0.55, `rgb(${h1},${g1},${b1 + 8})`);
    gr.addColorStop(1, `rgb(${h1 + 38},${g1 + 12},${b1 - 4})`);
    ctx.fillStyle = gr;
  } else {
    ctx.fillStyle = `rgb(${112 + rnd() * 34},${142 + rnd() * 34},${52 + rnd() * 18})`;
  }
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.18, -wid, len * 0.68, -wid * 0.95, tip, 0);
  ctx.bezierCurveTo(len * 0.68, wid * 0.95, len * 0.18, wid, 0, 0);
  ctx.fill();
  // midrib + side veins
  ctx.strokeStyle = 'rgba(214,226,150,0.5)';
  ctx.lineWidth = Math.max(1, len * 0.022);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(mid, -wid * 0.08, tip * 0.96, 0); ctx.stroke();
  ctx.lineWidth = Math.max(1, len * 0.012);
  ctx.strokeStyle = 'rgba(200,214,140,0.3)';
  const veins = 6;
  for (let i = 1; i <= veins; i++) {
    const t = i / (veins + 1);
    const bx = len * t, bw = wid * (1 - Math.abs(t - 0.45) * 1.2) * 0.82;
    ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + len * 0.12, -bw); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + len * 0.12, bw); ctx.stroke();
  }
}

/** A sprig: 12-18 leaves fanning from the centre. Transparent background, alpha-tested in game. */
export function makeLeafClusterTexture(size = 512) {
  const canvas = makeCanvas(size, size), ctx = canvas.getContext('2d');
  const rnd = seededRandom(777);
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  // stem
  ctx.strokeStyle = 'rgba(74,56,34,0.95)';
  ctx.lineWidth = size * 0.014;
  ctx.lineCap = 'round';
  const branches = 7;
  for (let b = 0; b < branches; b++) {
    const baseAng = (b / branches) * Math.PI * 2 + rnd() * 0.5;
    const stemLen = size * (0.24 + rnd() * 0.12);
    const sx = c + Math.cos(baseAng) * size * 0.04, sy = c + Math.sin(baseAng) * size * 0.04;
    const ex = c + Math.cos(baseAng) * stemLen, ey = c + Math.sin(baseAng) * stemLen;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
    const perStem = 2 + ((rnd() * 2) | 0);
    for (let i = 0; i < perStem; i++) {
      const t = 0.55 + (i / perStem) * 0.5 + rnd() * 0.1;
      const lx = sx + (ex - sx) * t, ly = sy + (ey - sy) * t;
      const ang = baseAng + (rnd() - 0.5) * 1.25;
      const len = size * (0.17 + rnd() * 0.11);
      const wid = len * (0.3 + rnd() * 0.12);
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      drawLeaf(ctx, rnd, len, wid, (rnd() - 0.5) * 30, true);
      ctx.restore();
    }
  }
  // centre rosette to fill the middle
  for (let i = 0; i < 5; i++) {
    const ang = rnd() * Math.PI * 2;
    const len = size * (0.14 + rnd() * 0.08);
    ctx.save(); ctx.translate(c, c); ctx.rotate(ang); drawLeaf(ctx, rnd, len, len * 0.36, 10, true); ctx.restore();
  }
  return canvasTexture(canvas, { srgb: true, repeat: false });
}

/** Single leaf for falling-leaf particles and ground ferns. */
export function makeSingleLeafTexture(size = 128) {
  const canvas = makeCanvas(size, size), ctx = canvas.getContext('2d');
  const rnd = seededRandom(909);
  ctx.clearRect(0, 0, size, size);
  ctx.translate(size * 0.08, size * 0.5);
  drawLeaf(ctx, rnd, size * 0.84, size * 0.26, 6, true);
  return canvasTexture(canvas, { srgb: true, repeat: false });
}

/** Soft radial glow sprite for pollen motes. */
export function makeGlowTexture(size = 64) {
  const canvas = makeCanvas(size, size), ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,244,214,1)');
  g.addColorStop(0.35, 'rgba(255,224,170,0.55)');
  g.addColorStop(1, 'rgba(255,210,150,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
