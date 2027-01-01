/**
 * Agent B - geometry assembly helpers (merged, dense, smooth meshes per material).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();

/** Compose a matrix from position, euler rotation and uniform/non-uniform scale. */
export function TRS(px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx, ry, rz, 'XYZ');
  _q.setFromEuler(_e);
  _v.set(px, py, pz);
  _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_v, _q, _s);
}

/**
 * Collects transformed geometries per material and merges them into one mesh
 * per material when commit() is called. Keeps draw calls low with dense meshes.
 */
export class Builder {
  constructor() {
    this.buckets = new Map();
  }

  /** Add a geometry (cloned, non-indexed, position/normal/uv only) with an optional matrix. */
  add(geometry, material, matrix) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    g.morphAttributes = {};
    g.clearGroups();
    let list = this.buckets.get(material);
    if (!list) {
      list = [];
      this.buckets.set(material, list);
    }
    list.push(g);
    return this;
  }

  commit(parent, { cast = true, receive = false, name = '' } = {}) {
    const meshes = [];
    for (const [material, list] of this.buckets) {
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!merged) {
        for (const g of list) g.dispose();
        continue;
      }
      if (list.length > 1) for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      if (name) mesh.name = name;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.buckets.clear();
    return meshes;
  }
}

/**
 * Taper the +Y end of a geometry toward a point (used for ears, tufts, claws).
 * yTop is the maximum Y of the geometry; amount 0.85 leaves an 15% tip width.
 */
export function taperTop(geo, yTop, power = 1.6, amount = 0.85) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 0) {
      const t = Math.pow(Math.min(1, y / yTop), power);
      const k = 1 - t * amount;
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Taper the -Z end (tail fur tufts point along -Z). */
export function taperBack(geo, zMin, power = 1.4, amount = 0.9) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < 0) {
      const t = Math.pow(Math.min(1, -z / -zMin), power);
      const k = 1 - t * amount;
      pos.setX(i, pos.getX(i) * k);
      pos.setY(i, pos.getY(i) * k);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Squash/stretch a unit sphere geometry in place (x, y, z radii). */
export function ellipsoid(rx, ry, rz, wSeg = 24, hSeg = 18) {
  const g = new THREE.SphereGeometry(1, wSeg, hSeg);
  g.scale(rx, ry, rz);
  return g;
}

/** Capsule centered on its middle, length is the cylinder part. */
export function capsule(radius, length, radial = 14, cap = 6) {
  return new THREE.CapsuleGeometry(radius, length, cap, radial);
}

/** Cone tuft pointing +Y with its base at the origin. */
export function tuft(len, radius, seg = 6) {
  const g = new THREE.ConeGeometry(radius, len, seg, 1, false);
  g.translate(0, len * 0.5, 0);
  return g;
}
