/**
 * Procedural canvas textures (owned by Agent A, world polish round).
 * No external image files: bark, moss, forest floor, rock, leaf clusters and glow sprites
 * are generated once at start-up so PBR materials still get real normal / roughness / AO detail.
 * All textures are tileable and generated in code, so the single-file offline build works.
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

/** Ridged fbm: sharp creases, good for bark plates and rock cracks. */
export function ridgeNoise(x, y, px, py, oct, seed) {
  let amp = 0.5, sum = 0, norm = 0, fx = x, fy = y, fpx = px, fpy = py;
  for (let i = 0; i < oct; i++) {
    const n = vnoise(fx, fy, fpx, fpy, seed + i * 23);
    const r = 1 - Math.abs(n * 2 - 1);
    sum += amp * r * r;
    norm += amp;
    amp *= 0.5; fx *= 2; fy *= 2; fpx *= 2; fpy *= 2;
  }
  return sum / norm;
}

const sstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const sat255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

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

/** Build an HTML canvas wrapping a grayscale Float32 height field (for canvas compositing). */
function heightToCanvas(height, size) {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = sat255(height[i] * 255);
    d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function grayCanvasTexture(canvas, anisotropy = TEX.anisotropy) {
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
  const aoCanvas = makeCanvas(N, N), actx = aoCanvas.getContext('2d');
  const aoImg = actx.createImageData(N, N), ad = aoImg.data;

  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      // Domain-warped vertical furrows (stretched along v so the grain follows the trunk).
      const warp = fbm(u * 3, v * 2, 3, 2, 3, 11) - 0.5;
      const longRidge = ridgeNoise(u * 9 + warp * 2.2, v * 2, 9, 2, 2, 21);
      const f1 = vnoise(u * 11 + warp * 2.6, v * 2, 11, 2, 23);
      const f2 = vnoise(u * 23 + warp * 3.4, v * 3, 23, 3, 37);
      const f3 = vnoise(u * 47 + warp * 4.2, v * 6, 47, 6, 53);
      const ridge = 0.46 * f1 + 0.26 * f2 + 0.12 * f3 + 0.16 * longRidge;
      const plate = sstep(0.34, 0.64, ridge);
      // Deep fissures between the bark plates (dark, low).
      const fissN = vnoise(u * 13 + warp * 2.1, v * 2, 13, 2, 71);
      const fissure = 1 - sstep(0.0, 0.075, Math.abs(fissN - 0.5));
      // Thin cross cracks break the plates into segments.
      const crackN = vnoise(u * 6 + warp * 1.6, v * 13, 6, 13, 61);
      const crack = 1 - sstep(0.0, 0.024, Math.abs(crackN - 0.5));
      const fine = fbm(u * 52, v * 26, 52, 26, 2, 5);
      const lump = fbm(u * 4, v * 4, 4, 4, 3, 7);
      let h = 0.50 * plate + 0.20 * (1 - fissure) + 0.14 * fine + 0.16 * lump - 0.13 * crack;
      h = h < 0 ? 0 : h > 1 ? 1 : h;
      height[y * N + x] = h;

      const t = sstep(0.1, 0.9, h);
      // Deep brown crevices -> warm mid bark -> sunlit pale ridges.
      let r = mix(26, 88, t), g = mix(17, 60, t), b = mix(12, 40, t);
      const hl = sstep(0.58, 0.98, t);
      r = mix(r, 164, hl * 0.56); g = mix(g, 124, hl * 0.56); b = mix(b, 88, hl * 0.56);
      // Cool grey-brown undertone variation along the trunk.
      const tint = fbm(u * 2 + 3, v * 2, 2, 2, 3, 83) - 0.5;
      r += tint * 26; g += tint * 18; b += tint * 14;
      // Grey-green lichen crust and damp moss in the low-frequency patches.
      const lichen = sstep(0.54, 0.72, fbm(u * 5, v * 5, 5, 5, 4, 91));
      const mossy = sstep(0.52, 0.72, fbm(u * 6 + 2, v * 3, 6, 3, 4, 131)) * sstep(0.28, 0.7, fbm(u * 2, v * 6, 2, 6, 3, 173));
      const ao = Math.max(0.35, Math.min(1, (0.62 + 0.38 * t) * (1 - 0.18 * crack) * (1 - 0.1 * fissure)));
      r = mix(r, 158, lichen * 0.45); g = mix(g, 166, lichen * 0.45); b = mix(b, 138, lichen * 0.45);
      r = mix(r, 58, mossy * 0.62); g = mix(g, 92, mossy * 0.62); b = mix(b, 36, mossy * 0.62);
      const o = (y * N + x) * 4;
      cd[o] = sat255(r * ao);
      cd[o + 1] = sat255(g * ao);
      cd[o + 2] = sat255(b * ao);
      cd[o + 3] = 255;

      const rough = Math.max(0.55, Math.min(0.99, 0.9 - 0.15 * t + 0.06 * lichen - 0.05 * mossy + 0.08 * (fine - 0.5) + 0.06 * crack));
      const rb = rough * 255;
      rd[o] = rb; rd[o + 1] = rb; rd[o + 2] = rb; rd[o + 3] = 255;
      const ab = ao * 255;
      ad[o] = ab; ad[o + 1] = ab; ad[o + 2] = ab; ad[o + 3] = 255;
    }
  }
  cctx.putImageData(colImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  actx.putImageData(aoImg, 0, 0);
  return {
    map: canvasTexture(colCanvas, { srgb: true }),
    normalMap: heightToNormalTexture(height, N, 6.5),
    roughnessMap: canvasTexture(rCanvas, { srgb: false }),
    aoMap: canvasTexture(aoCanvas, { srgb: false }),
  };
}

/* ------------------------------------------------------------------ moss */

export function makeMossTextures(size = 512) {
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
      const big = fbm(u * 6, v * 6, 6, 6, 4, 301);
      const clump = fbm(u * 16 + big * 0.8, v * 16, 16, 16, 3, 311);
      const fine = fbm(u * 56, v * 56, 56, 56, 2, 317);
      const h = Math.max(0, Math.min(1, 0.42 * big + 0.36 * clump + 0.22 * fine));
      height[y * N + x] = h;
      const t = sstep(0.22, 0.85, h);
      const dry = sstep(0.58, 0.8, fbm(u * 4 + 1, v * 4, 4, 4, 3, 331));
      // Deep green shadow -> lush moss green -> yellow-green tips.
      let r = mix(22, 84, t), g = mix(42, 128, t), b = mix(16, 44, t);
      const tip = sstep(0.62, 1.0, clump) * t;
      r = mix(r, 128, tip * 0.45); g = mix(g, 156, tip * 0.45); b = mix(b, 58, tip * 0.45);
      r = mix(r, 148, dry * 0.42 * t); g = mix(g, 142, dry * 0.42 * t); b = mix(b, 66, dry * 0.42 * t);
      const o = (y * N + x) * 4;
      const ao = 0.58 + 0.42 * t;
      cd[o] = sat255(r * ao); cd[o + 1] = sat255(g * ao); cd[o + 2] = sat255(b * ao); cd[o + 3] = 255;
      const rb = Math.max(0.72, Math.min(0.99, 0.95 - 0.1 * t + 0.05 * (fine - 0.5))) * 255;
      rd[o] = rb; rd[o + 1] = rb; rd[o + 2] = rb; rd[o + 3] = 255;
    }
  }
  cctx.putImageData(colImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  return {
    map: canvasTexture(colCanvas, { srgb: true }),
    normalMap: heightToNormalTexture(height, N, 4.5),
    roughnessMap: canvasTexture(rCanvas, { srgb: false }),
  };
}

/* ------------------------------------------------------------ forest floor */

function drawLitterLeaf(ctx, x, y, len, wid, ang, fill, vein) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(-len, 0);
  ctx.bezierCurveTo(-len * 0.35, -wid, len * 0.45, -wid * 0.9, len, 0);
  ctx.bezierCurveTo(len * 0.45, wid * 0.9, -len * 0.35, wid, -len, 0);
  ctx.fill();
  if (vein) {
    ctx.strokeStyle = vein;
    ctx.lineWidth = Math.max(1, len * 0.055);
    ctx.beginPath(); ctx.moveTo(-len * 0.95, 0); ctx.lineTo(len * 0.9, 0); ctx.stroke();
    ctx.lineWidth = Math.max(1, len * 0.03);
    for (let i = -2; i <= 2; i++) {
      const bx = i * len * 0.3;
      ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + len * 0.18, -wid * 0.55); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + len * 0.18, wid * 0.55); ctx.stroke();
    }
  }
  ctx.restore();
}

export function makeGroundTextures(size = 1024) {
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
      const med = fbm(u * 14, v * 14, 14, 14, 3, 409);
      const fine = fbm(u * 64, v * 64, 64, 64, 2, 419);
      const h = Math.max(0, Math.min(1, 0.42 * big + 0.34 * med + 0.24 * fine));
      height[y * N + x] = h;
      const t = sstep(0.2, 0.85, h);
      // Damp dark soil -> warm loam.
      let r = mix(24, 78, t), g = mix(17, 56, t), b = mix(11, 34, t);
      const damp = sstep(0.62, 0.82, fbm(u * 3 + 5, v * 3, 3, 3, 3, 431));
      r *= 1 - damp * 0.28; g *= 1 - damp * 0.24; b *= 1 - damp * 0.2;
      const mossy = sstep(0.55, 0.74, fbm(u * 5 + 3, v * 5, 5, 5, 4, 421));
      r = mix(r, 46, mossy * 0.55); g = mix(g, 74, mossy * 0.55); b = mix(b, 30, mossy * 0.55);
      const o = (y * N + x) * 4;
      const ao = 0.66 + 0.34 * t;
      d[o] = sat255(r * ao); d[o + 1] = sat255(g * ao); d[o + 2] = sat255(b * ao); d[o + 3] = 255;
      rough[y * N + x] = Math.max(0.68, 0.95 - 0.1 * t - 0.05 * mossy - 0.04 * damp);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Height canvas for the leaf litter relief.
  const hCanvas = heightToCanvas(height, N);
  const hctx = hCanvas.getContext('2d');
  hctx.fillStyle = '#000';
  const rCanvas = makeCanvas(N, N), rctx = rCanvas.getContext('2d');
  const rImg = rctx.createImageData(N, N), rd = rImg.data;
  for (let i = 0; i < N * N; i++) {
    const rb = rough[i] * 255;
    rd[i * 4] = rb; rd[i * 4 + 1] = rb; rd[i * 4 + 2] = rb; rd[i * 4 + 3] = 255;
  }
  rctx.putImageData(rImg, 0, 0);

  // Scattered leaf litter on top of the soil (tileable: draw wrapped copies near edges).
  const rnd = seededRandom(4242);
  const palette = ['#6d4a2a', '#8a5a2b', '#7a3f25', '#a0762f', '#5a4a2c', '#8c6a3a', '#4f5a2a', '#9b5a2a', '#b58a45', '#5d3a22', '#7e6a35', '#3f4a26'];
  const dens = size / 512;
  const leafCount = Math.round(1150 * dens * dens);
  for (let i = 0; i < leafCount; i++) {
    // Cluster the litter a little so some soil shows through between leaf drifts.
    const px = rnd() * N, py = rnd() * N;
    const len = (3.6 + rnd() * 8.5) * dens, wid = len * (0.32 + rnd() * 0.26);
    const ang = rnd() * Math.PI * 2;
    const fill = palette[(rnd() * palette.length) | 0];
    const alpha = 0.62 + rnd() * 0.34;
    const vein = 'rgba(28,18,10,0.42)';
    const hgt = 120 + rnd() * 115;
    for (let ox = -N; ox <= N; ox += N) {
      for (let oy = -N; oy <= N; oy += N) {
        const x = px + ox, y = py + oy;
        if (x < -len * 2 || x > N + len * 2 || y < -len * 2 || y > N + len * 2) continue;
        // Contact shadow then the leaf itself, on colour and on height.
        ctx.save();
        ctx.globalAlpha = alpha * 0.5;
        ctx.fillStyle = '#0b0704';
        ctx.translate(x + len * 0.16, y + len * 0.18); ctx.rotate(ang);
        ctx.beginPath(); ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = alpha;
        drawLitterLeaf(ctx, x, y, len, wid, ang, fill, vein);
        ctx.restore();
        hctx.save();
        hctx.globalAlpha = 1;
        drawLitterLeaf(hctx, x, y, len, wid, ang, `rgb(${hgt | 0},${hgt | 0},${hgt | 0})`, null);
        hctx.restore();
        rctx.save();
        rctx.globalAlpha = 1;
        drawLitterLeaf(rctx, x, y, len, wid, ang, 'rgb(168,168,168)', null);
        rctx.restore();
      }
    }
  }
  // Twigs and a few small pebbles.
  for (let i = 0; i < 70 * dens; i++) {
    const px = rnd() * N, py = rnd() * N, len = (9 + rnd() * 22) * dens, ang = rnd() * Math.PI * 2;
    const w = 1.2 * dens;
    for (let ox = -N; ox <= N; ox += N) for (let oy = -N; oy <= N; oy += N) {
      const x = px + ox, y = py + oy;
      if (x < -len || x > N + len || y < -len || y > N + len) continue;
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      ctx.strokeStyle = 'rgba(52,36,22,0.9)'; ctx.lineWidth = w; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-len * 0.5, 0); ctx.quadraticCurveTo(0, (rnd() - 0.5) * 4 * dens, len * 0.5, 0); ctx.stroke();
      ctx.restore();
      hctx.save(); hctx.translate(x, y); hctx.rotate(ang);
      hctx.strokeStyle = 'rgb(210,210,210)'; hctx.lineWidth = w * 1.2; hctx.beginPath(); hctx.moveTo(-len * 0.5, 0); hctx.lineTo(len * 0.5, 0); hctx.stroke();
      hctx.restore();
    }
  }
  for (let i = 0; i < 46 * dens; i++) {
    const px = rnd() * N, py = rnd() * N, rr = (1.5 + rnd() * 4.5) * dens;
    const g = 120 + rnd() * 55;
    for (let ox = -N; ox <= N; ox += N) for (let oy = -N; oy <= N; oy += N) {
      const x = px + ox, y = py + oy;
      if (x < -rr * 2 || x > N + rr * 2 || y < -rr * 2 || y > N + rr * 2) continue;
      ctx.save(); ctx.fillStyle = `rgb(${(g * 0.95) | 0},${(g * 0.9) | 0},${(g * 0.82) | 0})`; ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.ellipse(x, y, rr, rr * (0.65 + rnd() * 0.3), rnd() * 3, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      hctx.save(); hctx.fillStyle = 'rgb(235,235,235)'; hctx.beginPath(); hctx.ellipse(x, y, rr, rr * 0.8, 0, 0, Math.PI * 2); hctx.fill(); hctx.restore();
    }
  }

  // Height from the composited canvas (soil fbm + raised litter).
  const hd = hctx.getImageData(0, 0, N, N).data;
  for (let i = 0; i < N * N; i++) {
    height[i] = Math.max(height[i] * 0.62, hd[i * 4] / 255);
  }
  return {
    map: canvasTexture(colCanvas, { srgb: true }),
    normalMap: heightToNormalTexture(height, N, 4.2),
    roughnessMap: canvasTexture(rCanvas, { srgb: false }),
  };
}

/* ------------------------------------------------------------------ rock */

export function makeRockTextures(size = 512) {
  const N = size;
  const height = new Float32Array(N * N);
  const colCanvas = makeCanvas(N, N), ctx = colCanvas.getContext('2d');
  const img = ctx.createImageData(N, N), d = img.data;
  const rCanvas = makeCanvas(N, N), rctx = rCanvas.getContext('2d');
  const rImg = rctx.createImageData(N, N), rd = rImg.data;
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const big = fbm(u * 4, v * 4, 4, 4, 4, 601);
      const med = fbm(u * 10, v * 10, 10, 10, 3, 613);
      const fine = fbm(u * 40, v * 40, 40, 40, 2, 619);
      const crackN = ridgeNoise(u * 5 + big * 0.7, v * 5, 5, 5, 3, 631);
      const crack = sstep(0.62, 0.9, crackN);
      const speck = vnoise(u * 96, v * 96, 96, 96, 641);
      let h = 0.4 * big + 0.28 * med + 0.2 * fine + 0.12 * speck - 0.24 * crack;
      h = Math.max(0, Math.min(1, h));
      height[y * N + x] = h;
      const t = sstep(0.15, 0.85, h);
      // Cool grey stone with a warm brown cast in the low spots.
      let r = mix(52, 138, t), g = mix(50, 136, t), b = mix(48, 130, t);
      const warm = sstep(0.45, 0.75, fbm(u * 3 + 2, v * 3, 3, 3, 3, 653));
      r = mix(r, 118, warm * 0.35); g = mix(g, 96, warm * 0.35); b = mix(b, 72, warm * 0.35);
      const lichen = sstep(0.56, 0.74, fbm(u * 7, v * 7, 7, 7, 3, 661));
      r = mix(r, 158, lichen * 0.5); g = mix(g, 168, lichen * 0.5); b = mix(b, 128, lichen * 0.5);
      const mossy = sstep(0.6, 0.78, fbm(u * 5 + 4, v * 5, 5, 5, 3, 677)) * sstep(0.3, 0.7, fbm(u * 3, v * 3, 3, 3, 2, 683));
      r = mix(r, 54, mossy * 0.6); g = mix(g, 86, mossy * 0.6); b = mix(b, 36, mossy * 0.6);
      const ao = (0.58 + 0.42 * t) * (1 - 0.25 * crack);
      const o = (y * N + x) * 4;
      d[o] = sat255(r * ao); d[o + 1] = sat255(g * ao); d[o + 2] = sat255(b * ao); d[o + 3] = 255;
      const rb = Math.max(0.6, Math.min(0.98, 0.88 - 0.12 * t + 0.08 * (fine - 0.5) + 0.05 * mossy)) * 255;
      rd[o] = rb; rd[o + 1] = rb; rd[o + 2] = rb; rd[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  return {
    map: canvasTexture(colCanvas, { srgb: true }),
    normalMap: heightToNormalTexture(height, N, 5.0),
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

/** Single leaf for falling-leaf particles and ground ferns (rich gradient, veins, soft edge). */
export function makeSingleLeafTexture(size = 128) {
  const canvas = makeCanvas(size, size), ctx = canvas.getContext('2d');
  const rnd = seededRandom(909);
  ctx.clearRect(0, 0, size, size);
  const L = size * 0.88, W = size * 0.27, ox = size * 0.06, oy = size * 0.5;
  // leaf blade with a gentle curl: two bezier edges + a warm-to-deep green gradient
  const blade = () => {
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.bezierCurveTo(ox + L * 0.2, oy - W * 1.15, ox + L * 0.72, oy - W * 1.05, ox + L, oy - W * 0.08);
    ctx.bezierCurveTo(ox + L * 0.7, oy + W * 0.95, ox + L * 0.2, oy + W * 1.08, ox, oy);
    ctx.closePath();
  };
  const gr = ctx.createLinearGradient(ox, oy - W, ox + L, oy + W);
  gr.addColorStop(0, 'rgb(52,86,30)');
  gr.addColorStop(0.45, 'rgb(104,148,48)');
  gr.addColorStop(0.8, 'rgb(160,180,74)');
  gr.addColorStop(1, 'rgb(196,160,70)');
  blade();
  ctx.fillStyle = gr;
  ctx.fill();
  // faint dark rim for readability at distance
  ctx.strokeStyle = 'rgba(28,42,16,0.5)';
  ctx.lineWidth = Math.max(1, size * 0.012);
  ctx.stroke();
  // soft sunlit half
  ctx.save();
  blade();
  ctx.clip();
  const hl = ctx.createLinearGradient(0, oy - W, 0, oy + W * 0.2);
  hl.addColorStop(0, 'rgba(255,246,190,0.28)');
  hl.addColorStop(0.6, 'rgba(255,246,190,0.02)');
  ctx.fillStyle = hl;
  ctx.fillRect(ox, oy - W * 1.3, L, W * 2.6);
  ctx.restore();
  // midrib + side veins
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(224,236,168,0.62)';
  ctx.lineWidth = Math.max(1, size * 0.024);
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.quadraticCurveTo(ox + L * 0.48, oy - W * 0.1, ox + L * 0.96, oy - W * 0.07);
  ctx.stroke();
  ctx.lineWidth = Math.max(1, size * 0.011);
  ctx.strokeStyle = 'rgba(214,230,150,0.36)';
  for (let i = 1; i <= 6; i++) {
    const t = i / 7;
    const bx = ox + L * t, bw = W * (1 - Math.abs(t - 0.42) * 1.15) * 0.86;
    ctx.beginPath(); ctx.moveTo(bx, oy - W * 0.04 * t); ctx.lineTo(bx + L * 0.11, oy - bw); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx, oy - W * 0.04 * t); ctx.lineTo(bx + L * 0.11, oy + bw * 0.92); ctx.stroke();
  }
  // tiny stem
  ctx.strokeStyle = 'rgba(74,56,34,0.9)';
  ctx.lineWidth = Math.max(1, size * 0.026);
  ctx.beginPath(); ctx.moveTo(ox - size * 0.05, oy + W * 0.06); ctx.lineTo(ox, oy); ctx.stroke();
  void rnd;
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

export { grayCanvasTexture };
