/**
 * Analytic collision for the giant tree world (owned by Agent A, world polish round).
 * Split out of tree.js: solid collision (trunk, boughs, roots, ledge pads, rocks), walkable tops,
 * climb grabs and camera collision. All helpers mutate shared scratch objects (no allocations).
 */
import { clamp } from '../core/util.js';
import { FLOOR_RADIUS, TRUNK_TOP, CROWN_Y, trunkSurfaceRadius } from './geometry.js';

export function createCollision({ branches, roots, pads, rocks, camSpheres }) {
/* ---------- collision helpers ---------- */
  const scratch = { x: 0, z: 0, y: 0, hw: 0, i: 0, t: 0, d2: 0, cy: 0, cr: 0 };

  function polylineQuery(wb, x, z, out) {
    let bestD2 = Infinity, bestY = 0, bestHw = 0, bestI = 0, bestT = 0, bestCy = 0, bestCr = 0;
    const n = wb.n, X = wb.x, Z = wb.z, Y = wb.y, HW = wb.hw;
    const CY = wb.cy, CR = wb.cr;
    for (let i = 0; i < n - 1; i++) {
      const ax = X[i], az = Z[i], bx = X[i + 1], bz = Z[i + 1];
      const ex = bx - ax, ez = bz - az;
      const l2 = ex * ex + ez * ez || 1e-6;
      let t = ((x - ax) * ex + (z - az) * ez) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + ex * t, pz = az + ez * t;
      const dx = x - px, dz = z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2; bestI = i; bestT = t;
        bestY = Y[i] + (Y[i + 1] - Y[i]) * t;
        bestHw = HW[i] + (HW[i + 1] - HW[i]) * t;
        if (CY && CR) {
          bestCy = CY[i] + (CY[i + 1] - CY[i]) * t;
          bestCr = CR[i] + (CR[i + 1] - CR[i]) * t;
        }
        out.x = px; out.z = pz;
      }
    }
    out.d2 = bestD2; out.y = bestY; out.hw = bestHw; out.i = bestI; out.t = bestT;
    out.cy = bestCy; out.cr = bestCr;
    return out;
  }

  /**
   * Highest walkable surface at (x, z) whose top is <= fromY.
   * Writes { y, kind: 'ground'|'branch'|'root'|'pad'|'rock', index } into out. y = -Infinity when nothing.
   */
  function groundAt(x, z, fromY, out) {
    let best = -Infinity, kind = 'none', index = -1;
    for (let b = 0; b < branches.length; b++) {
      const wb = branches[b];
      polylineQuery(wb, x, z, scratch);
      if (scratch.d2 <= scratch.hw * scratch.hw && scratch.y <= fromY && scratch.y > best) {
        best = scratch.y; kind = 'branch'; index = b;
      }
    }
    for (let r = 0; r < roots.length; r++) {
      const wb = roots[r];
      polylineQuery(wb, x, z, scratch);
      if (scratch.d2 <= scratch.hw * scratch.hw && scratch.y <= fromY && scratch.y > best) {
        best = scratch.y; kind = 'root'; index = r;
      }
    }
    for (let p = 0; p < pads.length; p++) {
      const pd = pads[p];
      const dx = x - pd.x, dz = z - pd.z;
      if (dx * dx + dz * dz <= pd.r * pd.r && pd.y <= fromY && pd.y > best) {
        best = pd.y; kind = 'pad'; index = p;
      }
    }
    for (let r = 0; r < rocks.length; r++) {
      const rk = rocks[r];
      const dx = x - rk.x, dz = z - rk.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= rk.r * rk.r) {
        const top = rk.cy + rk.ry * Math.sqrt(Math.max(0, 1 - d2 / (rk.r * rk.r)));
        if (top <= fromY && top > best) { best = top; kind = 'rock'; index = r; }
      }
    }
    if (x * x + z * z <= FLOOR_RADIUS * FLOOR_RADIUS && 0 <= fromY && 0 > best) {
      best = 0; kind = 'ground'; index = 0;
    }
    out.y = best; out.kind = kind; out.index = index;
    return out;
  }

  /** Closest point on branch b's centreline in the XZ plane. out: {x,z,y,hw,i,t,d2} */
  function branchClosest(b, x, z, out) {
    return polylineQuery(branches[b], x, z, out);
  }

  /**
   * Find a branch ledge that the player can grab while airborne. Player feet at (x, y, z).
   * out: { ok, branch, i, cx, cz, topY, hw, nx, nz, dirx, dirz }
   */
  function findBranchGrab(x, y, z, out) {
    let bestScore = Infinity;
    out.ok = false;
    const handY = y + 1.1;
    for (let b = 0; b < branches.length; b++) {
      const wb = branches[b];
      polylineQuery(wb, x, z, scratch);
      const topY = scratch.y;
      const reach = scratch.hw + 0.85;
      if (scratch.d2 > reach * reach) continue;
      if (topY < handY - 2.4 || topY > y + 1.6) continue;
      const score = Math.abs(topY - (y + 0.55)) + Math.sqrt(scratch.d2) * 0.5;
      if (score < bestScore) {
        bestScore = score;
        let nx = x - scratch.x, nz = z - scratch.z;
        const nl = Math.hypot(nx, nz);
        if (nl < 1e-3) { nx = wb.dx; nz = wb.dz; } else { nx /= nl; nz /= nl; }
        // tangent direction pointing outward along the branch
        const i = Math.min(wb.n - 2, scratch.i);
        let tx = wb.x[i + 1] - wb.x[i], tz = wb.z[i + 1] - wb.z[i];
        const tl = Math.hypot(tx, tz) || 1;
        out.ok = true; out.branch = b; out.i = scratch.i;
        out.cx = scratch.x; out.cz = scratch.z; out.topY = topY; out.hw = scratch.hw;
        out.nx = nx; out.nz = nz; out.dirx = tx / tl; out.dirz = tz / tl;
      }
    }
    return out.ok;
  }

  /**
   * Mantle target on the trunk when climbing up past a branch root.
   * out: { ok, x, y, z, yaw }
   */
  function findTrunkMantle(angle, y, out) {
    out.ok = false;
    // crown pad
    if (y >= CROWN_Y - 1.05) {
      out.ok = true; out.x = Math.sin(angle) * 1.15; out.y = CROWN_Y; out.z = Math.cos(angle) * 1.15; out.yaw = angle + Math.PI;
      return out;
    }
    let bestD = 0.34;
    for (let b = 0; b < branches.length; b++) {
      const br = branches[b];
      if (Math.abs(br.baseY - y) > 1.15) continue;
      // climb angle is atan2(x, z); branch angles are measured from +X
      const ca = Math.PI / 2 - br.angle;
      let da = Math.atan2(Math.sin(angle - ca), Math.cos(angle - ca));
      da = Math.abs(da);
      if (da < bestD) {
        bestD = da;
        out.ok = true; out.x = br.mantle.x; out.y = br.mantle.y; out.z = br.mantle.z;
        out.yaw = Math.atan2(br.dx, br.dz); // face outward along the branch
      }
    }
    return out.ok;
  }

  /* ---------- player solid collision (trunk, branches, roots, pads, rocks) ---------- */

  // Push the player horizontally out of a solid disc and remove the inward velocity (slide along it).
  function pushOutDisc(pos, vel, cx, cz, minDist) {
    let dx = pos.x - cx, dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minDist * minDist) return false;
    let d = Math.sqrt(d2);
    if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
    const nx = dx / d, nz = dz / d;
    pos.x = cx + nx * minDist;
    pos.z = cz + nz * minDist;
    const vn = vel.x * nx + vel.z * nz;
    if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; }
    return true;
  }

  /**
   * Resolve the player against every solid part of the world.
   * pos = feet position, vel = velocity (both mutated so the player slides along surfaces).
   * radius = player capsule radius, height = capsule height, stepUp = max walkable step.
   * Obstacles whose top is <= pos.y + stepUp are treated as walkable (groundAt handles the step);
   * anything else blocks horizontally. Returns the number of contacts resolved.
   */
  function resolvePlayerCollision(pos, vel, radius, height, stepUp) {
    let hits = 0;
    const R = radius || 0.34;
    const H = height || 1.55;
    const step = stepUp === undefined ? 0.55 : stepUp;
    const footY = pos.y;
    const topY = pos.y + H;

    // 1) trunk: exact surface radius (buttress lobes, ridges, knots) at the player's angle
    if (footY < CROWN_Y - 0.45) {
      const theta = Math.atan2(pos.z, pos.x);
      const yA = clamp(footY + 0.22, 0, TRUNK_TOP);
      const yB = clamp(footY + H * 0.55, 0, TRUNK_TOP);
      const tr = Math.max(trunkSurfaceRadius(theta, yA), trunkSurfaceRadius(theta, yB)) + R * 0.94;
      const r = Math.hypot(pos.x, pos.z);
      if (r < tr) {
        const nx = r > 1e-4 ? pos.x / r : Math.cos(theta);
        const nz = r > 1e-4 ? pos.z / r : Math.sin(theta);
        pos.x = nx * tr; pos.z = nz * tr;
        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; }
        hits++;
      }
    }

    // 2) branches and roots: swept tubes with a flattened top
    for (let pass = 0; pass < 2; pass++) {
      const list = pass === 0 ? branches : roots;
      for (let b = 0; b < list.length; b++) {
        const wb = list[b];
        // broad phase: skip when the player is far above the highest point / below the lowest
        polylineQuery(wb, pos.x, pos.z, scratch);
        const cr = scratch.cr;
        const cy = scratch.cy;
        if (cr <= 0) continue;
        const surfTop = scratch.y; // cy + cr * TOP_K
        if (surfTop <= footY + step) continue;           // walkable / step up
        const bottom = cy - cr * 0.95;
        if (topY < bottom) continue;                     // obstacle entirely above the player
        if (footY > surfTop + 0.05) continue;
        const minDist = cr * 0.96 + R;
        // reuse the broad-phase distance when it is the closest segment
        const d2 = scratch.d2;
        if (d2 >= minDist * minDist) continue;
        let dx = pos.x - scratch.x, dz = pos.z - scratch.z;
        let d = Math.sqrt(d2);
        if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
        const nx = dx / d, nz = dz / d;
        pos.x = scratch.x + nx * minDist;
        pos.z = scratch.z + nz * minDist;
        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; }
        hits++;
      }
    }

    // 3) pads / ledges
    for (let p = 0; p < pads.length; p++) {
      const pd = pads[p];
      if (pd.y <= footY + step) continue;
      const bottom = pd.y - (pd.th || 0.46);
      if (topY < bottom) continue;
      if (footY > pd.y + 0.05) continue;
      if (pushOutDisc(pos, vel, pd.x, pd.z, pd.r * 0.95 + R)) hits++;
    }

    // 4) rocks (domed boulders and stones)
    for (let r = 0; r < rocks.length; r++) {
      const rk = rocks[r];
      const rockTop = rk.cy + rk.ry;
      if (rockTop <= footY + step) continue;
      if (topY < rk.y) continue;
      // approximate the dome with a slightly narrower cylinder over the player's height band
      const hFrac = clamp((footY + 0.4 - rk.cy) / rk.ry, -1, 1);
      const domeR = rk.r * Math.sqrt(Math.max(0.25, 1 - hFrac * hFrac));
      if (pushOutDisc(pos, vel, rk.x, rk.z, domeR * 0.92 + R)) hits++;
    }

    return hits;
  }

  /**
   * Distance the camera can move from (ox,oy,oz) along (dx,dy,dz) before hitting
   * the trunk, a branch, a root or the ground. Cheap sphere-march over sampled nodes.
   */
  function getCameraDistance(ox, oy, oz, dx, dy, dz, maxDist) {
    const step = 0.28;
    let hit = maxDist;
    for (let d = 0.5; d <= maxDist; d += step) {
      const px = ox + dx * d, py = oy + dy * d, pz = oz + dz * d;
      let blocked = false;
      if (py < 0.3) blocked = true;
      if (!blocked && py < TRUNK_TOP + 0.5) {
        const yy = py < 0 ? 0 : py;
        const theta = Math.atan2(pz, px);
        const tr = trunkSurfaceRadius(theta, yy) + 0.45;
        if (px * px + pz * pz < tr * tr) blocked = true;
      }
      if (!blocked) {
        for (let i = 0; i < camSpheres.length; i += 4) {
          const ax = px - camSpheres[i], ay = py - camSpheres[i + 1], az = pz - camSpheres[i + 2];
          const rr = camSpheres[i + 3];
          if (ax * ax + ay * ay + az * az < rr * rr) { blocked = true; break; }
        }
      }
      if (blocked) { hit = d - step; break; }
    }
    return Math.max(0.55, hit);
  }

  return {
    groundAt,
    branchClosest,
    findBranchGrab,
    findTrunkMantle,
    resolvePlayerCollision,
    collidePlayer: resolvePlayerCollision,
    getCameraDistance,
  };
}
