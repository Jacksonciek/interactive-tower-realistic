import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Flat, SiteData } from "./data";

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const centroid = (p: Flat): [number, number] => {
  let x = 0, z = 0;
  for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
  const n = p.length / 2;
  return [x / n, z / n];
};

/** Flat polygons (land, parks…) as one geometry lying on y = 0. */
export function flatPolygons(rings: Flat[]) {
  const geos: THREE.BufferGeometry[] = [];
  for (const p of rings) {
    if (p.length < 6) continue;
    const pts: THREE.Vector2[] = [];
    // shape space (x, -z) → after rotateX(-π/2): world (x, 0, z)
    for (let i = 0; i < p.length; i += 2) pts.push(new THREE.Vector2(p[i], -p[i + 1]));
    const g = new THREE.ShapeGeometry(new THREE.Shape(pts));
    g.deleteAttribute("uv");
    g.deleteAttribute("normal");
    geos.push(g);
  }
  const g = mergeGeometries(geos)!;
  geos.forEach((x) => x.dispose());
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * All buildings as one extruded geometry.
 * aUv: x = distance along the facade (m), y = height (m); aInfo: x = seed, y = height, z = roof flag.
 */
export function buildingGeometry(site: SiteData, maxDist: number) {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const info: number[] = [];
  site.buildings.forEach((b, bi) => {
    const [cx, cz] = centroid(b.p);
    if (Math.hypot(cx, cz) > maxDist) return;
    let ring: [number, number][] = [];
    for (let i = 0; i < b.p.length; i += 2) ring.push([b.p[i], b.p[i + 1]]);
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    if (a > 0) ring = ring.reverse(); // wall normals (−dz, dx) must point outwards
    const y0 = b.m ?? 0;
    const y1 = Math.max(b.h, y0 + 2);
    const seed = hash(bi + 0.5);
    let u = 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      // two triangles: a, b, b' and a, b', a'
      const quad = [
        [ax, y0, az, u, y0], [bx, y0, bz, u + len, y0], [bx, y1, bz, u + len, y1],
        [ax, y0, az, u, y0], [bx, y1, bz, u + len, y1], [ax, y1, az, u, y1],
      ];
      for (const [x, y, z, uu, vv] of quad) {
        pos.push(x, y, z);
        nrm.push(nx, 0, nz);
        uv.push(uu, vv);
        info.push(seed, y1, 0);
      }
      u += len;
    }
    // roof
    const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const t of tris) {
      const [p0, p1, p2] = t.map((k) => ring[k]);
      const up = (p1[1] - p0[1]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[1] - p0[1]);
      const order = up >= 0 ? [p0, p1, p2] : [p0, p2, p1];
      for (const [x, z] of order) {
        pos.push(x, y1, z);
        nrm.push(0, 1, 0);
        uv.push(x, z);
        info.push(seed, y1, 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("aUv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 3));
  g.computeBoundingSphere();
  return g;
}

// ---------- roads & rail ----------

const ROAD_W: Record<string, number> = {
  motorway: 22, trunk: 18, primary: 14, secondary: 11, tertiary: 9,
  residential: 6, unclassified: 6, living_street: 5,
};
const ROAD_GLOW: Record<string, number> = {
  motorway: 1, trunk: 1, primary: 0.8, secondary: 0.6, tertiary: 0.45,
  residential: 0.2, unclassified: 0.2, living_street: 0.15,
};

/** lanes = lanes in total (both directions unless oneway); oneway lines run in the direction of travel */
export type Line = { p: Flat; w: number; h: number; glow: number; traffic: number; lanes?: number; oneway?: boolean };

/** Road/rail centre lines with width, deck height and how brightly they are lit. */
export function lineList(site: SiteData, maxDist: number) {
  const roads: Line[] = [];
  const near = (p: Flat) => {
    for (let i = 0; i < p.length; i += 2) if (Math.hypot(p[i], p[i + 1]) < maxDist) return true;
    return false;
  };
  for (const r of site.roads) {
    if ((r.y ?? 0) < 0 || !near(r.p)) continue;
    // a one-way carriageway of a dual road is about half the road's width
    const base = r.o && !r.l ? Math.max(6, (ROAD_W[r.c] ?? 6) * 0.55) : ROAD_W[r.c] ?? 6;
    const w = r.l ? Math.min(base, 8) : r.w ? Math.max(5, Math.min(r.w * 3.4, base * 1.3)) : base;
    const h = r.b || (r.y ?? 0) > 0 ? Math.max(1, r.y ?? 1) * 7 : 0;
    const glow = ROAD_GLOW[r.c] ?? 0.2;
    roads.push({ p: r.p, w, h, glow, traffic: glow > 0.5 ? 1 : glow > 0.3 ? 0.4 : 0, lanes: r.w, oneway: r.o === 1 });
  }
  const rail: Line[] = [];
  for (const r of site.rail) {
    if ((r.y ?? 0) < 0 || !near(r.p)) continue;
    const viaduct = r.b || (r.y ?? 0) > 0 || r.c === "construction"; // the RTS Link runs on a viaduct
    rail.push({ p: r.p, w: r.c === "rail" ? 5 : 7, h: viaduct ? 13 : 0, glow: r.c === "construction" ? 1 : 0.3, traffic: 0 });
  }
  return { roads, rail };
}

export type LineProfile = {
  line: Line;
  pts: [number, number][];
  /** distance along the line at each point */
  dist: number[];
  total: number;
  /** deck height at a distance along the line */
  heightAt: (d: number) => number;
};

/**
 * Lines with their deck height profile. Elevated decks ramp down to the ground
 * at ends that do not meet another elevated deck.
 */
export function lineProfiles(lines: Line[]): LineProfile[] {
  const key = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;
  const deckEnds = new Map<string, number>();
  for (const l of lines) {
    if (!l.h) continue;
    for (const i of [0, l.p.length - 2]) {
      const k = key(l.p[i], l.p[i + 1]);
      deckEnds.set(k, (deckEnds.get(k) ?? 0) + 1);
    }
  }
  const out: LineProfile[] = [];
  for (const l of lines) {
    const n = l.p.length / 2;
    if (n < 2) continue;
    const pts: [number, number][] = [];
    for (let i = 0; i < l.p.length; i += 2) pts.push([l.p[i], l.p[i + 1]]);
    const dist = [0];
    for (let i = 1; i < n; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = dist[n - 1];
    const rampStart = l.h && (deckEnds.get(key(...pts[0])) ?? 0) < 2;
    const rampEnd = l.h && (deckEnds.get(key(...pts[n - 1])) ?? 0) < 2;
    const ramp = Math.min(120, total / 2.2);
    const heightAt = (d: number) => {
      if (!l.h) return 0;
      let k = 1;
      if (rampStart) k = Math.min(k, d / ramp);
      if (rampEnd) k = Math.min(k, (total - d) / ramp);
      return l.h * THREE.MathUtils.smoothstep(Math.max(0, k), 0, 1);
    };
    out.push({ line: l, pts, dist, total, heightAt });
  }
  return out;
}

/**
 * Ribbons for lines. Elevated decks ramp down to the ground at ends that do not
 * meet another elevated deck, so viaducts land on the streets they join.
 * aRoad: x = distance along (m), y = across (−1…1), z = glow, w = traffic.
 * aLane: x = width (m), y = lanes, z = one-way.
 */
export function ribbonGeometry(lines: Line[]) {
  const pos: number[] = [];
  const attr: number[] = [];
  const lane: number[] = [];
  const index: number[] = [];
  const pillars: [number, number, number, number][] = [];
  for (const { line: l, pts, dist, total, heightAt } of lineProfiles(lines)) {
    const n = pts.length;
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      const nx = -tz, nz = tx;
      const y = heightAt(dist[i]) + 0.05;
      const hw = l.w / 2;
      pos.push(pts[i][0] + nx * hw, y, pts[i][1] + nz * hw, pts[i][0] - nx * hw, y, pts[i][1] - nz * hw);
      attr.push(dist[i], 1, l.glow, l.traffic, dist[i], -1, l.glow, l.traffic);
      const lanes = l.lanes ?? Math.max(1, Math.round(l.w / 3.5));
      lane.push(l.w, lanes, l.oneway ? 1 : 0, l.w, lanes, l.oneway ? 1 : 0);
      if (i < n - 1) {
        const v = base + i * 2;
        index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    // pillars under elevated decks
    if (l.h) {
      for (let d = 20; d < total - 10; d += 32) {
        const y = heightAt(d);
        if (y < 4) continue;
        let i = 1;
        while (i < n - 1 && dist[i] < d) i++;
        const t = (d - dist[i - 1]) / (dist[i] - dist[i - 1] || 1);
        pillars.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, y, l.w]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aRoad", new THREE.Float32BufferAttribute(attr, 4));
  g.setAttribute("aLane", new THREE.Float32BufferAttribute(lane, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return { geometry: g, pillars };
}

/** Thick lines (rivers, canals) as flat polygons. */
export function lineToPolygon(p: Flat, w: number): Flat {
  const left: [number, number][] = [], right: [number, number][] = [];
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1) * 2, b = Math.min(n - 1, i + 1) * 2;
    let tx = p[b] - p[a], tz = p[b + 1] - p[a + 1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    left.push([p[i * 2] - (tz * w) / 2, p[i * 2 + 1] + (tx * w) / 2]);
    right.push([p[i * 2] + (tz * w) / 2, p[i * 2 + 1] - (tx * w) / 2]);
  }
  return [...left, ...right.reverse()].flat();
}

/** Random points inside wooded polygons, for instanced trees. */
export function treePoints(site: SiteData, maxDist: number, max: number) {
  const out: [number, number, number][] = [];
  let s = 3;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const inside = (p: Flat, x: number, z: number) => {
    let c = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  for (const g of site.green) {
    if (!g.t) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < g.p.length; i += 2) {
      x0 = Math.min(x0, g.p[i]); x1 = Math.max(x1, g.p[i]);
      z0 = Math.min(z0, g.p[i + 1]); z1 = Math.max(z1, g.p[i + 1]);
    }
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    if (Math.hypot(cx, cz) > maxDist) continue;
    const tries = Math.min(4000, ((x1 - x0) * (z1 - z0)) / 160);
    for (let k = 0; k < tries; k++) {
      const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
      if (inside(g.p, x, z)) out.push([x, z, 0.6 + rnd() * 0.8]);
    }
  }
  // thin evenly if over budget
  if (out.length <= max) return out;
  const step = out.length / max;
  return Array.from({ length: max }, (_, i) => out[Math.floor(i * step)]);
}

const inPolygon = (p: Flat, x: number, z: number) => {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

/** Tells whether a point lies in one of `polys` (looked up in 50 m cells), within `maxDist` of the tower. */
function polygonLookup(polys: Flat[], maxDist: number) {
  const CELL = 50;
  const grid = new Map<string, Flat[]>();
  for (const p of polys) {
    const [cx, cz] = centroid(p);
    if (Math.hypot(cx, cz) > maxDist + 100) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
    }
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
      for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
        const k = `${gx},${gz}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k)!.push(p);
      }
  }
  return (x: number, z: number) => (grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some((p) => inPolygon(p, x, z));
}

/**
 * Street trees along both kerbs of the ground-level streets near the tower:
 * palms on the main roads, rain trees on the rest, kept out of buildings and
 * off the tower's own plot. Nearest first, up to `max`. [x, z, scale, kind]
 * with kind 0 = rain tree, 2 = palm (see TREE_KINDS in City.tsx).
 */
export function streetTreePoints(site: SiteData, roads: Line[], maxDist: number, max: number, spacing = 15) {
  const blocked = polygonLookup(site.buildings.map((b) => b.p), maxDist);
  const out: [number, number, number, number][] = [];
  const taken = new Set<string>();
  for (const r of roads) {
    if (r.h || r.glow >= 0.9) continue; // no trees on viaducts or motorways
    const palm = r.glow >= 0.5;
    const off = r.w / 2 + 1.8;
    let carry = spacing / 2;
    for (let i = 2; i < r.p.length; i += 2) {
      const ax = r.p[i - 2], az = r.p[i - 1], bx = r.p[i], bz = r.p[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const tx = (bx - ax) / len, tz = (bz - az) / len;
      for (let d = carry; d < len; d += spacing) {
        const px = ax + tx * d, pz = az + tz * d;
        if (Math.hypot(px, pz) > maxDist) continue;
        for (const s of [-1, 1]) {
          const x = px - tz * off * s, z = pz + tx * off * s;
          if (Math.hypot(x, z) < 48) continue; // the tower's plot has its own trees
          const k = `${Math.round(x / 6)},${Math.round(z / 6)}`; // one tree per spot where streets meet
          if (taken.has(k) || blocked(x, z)) continue;
          taken.add(k);
          out.push([x, z, 0.75 + hash(x * 0.37 + z) * 0.45, palm ? 2 : 0]);
        }
      }
      carry = (carry - len) % spacing;
      if (carry < 0) carry += spacing;
    }
  }
  out.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
  return out.slice(0, max);
}

/**
 * Clumps of trees on the open land between buildings that the map says nothing
 * about, so it reads as overgrown plots and gardens. Keeps clear of buildings,
 * roads, water, bare ground, mapped parks (treePoints) and the tower's plot.
 */
export function infillTreePoints(site: SiteData, roads: Line[], maxDist: number) {
  const inBuilding = polygonLookup(site.buildings.map((b) => b.p), maxDist);
  const taken = polygonLookup([...site.green, ...site.bare, ...site.water.filter((w) => !w.line)].map((g) => g.p), maxDist + 1500);
  const onLand = (x: number, z: number) => site.land.some((p) => inPolygon(p, x, z));
  // points along the roads in 20 m cells
  const CELL = 20;
  const near = new Map<string, [number, number, number][]>();
  for (const r of roads)
    for (let i = 2; i < r.p.length; i += 2) {
      const ax = r.p[i - 2], az = r.p[i - 1], dx = r.p[i] - ax, dz = r.p[i + 1] - az;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 4));
      for (let k = 0; k <= n; k++) {
        const x = ax + (dx * k) / n, z = az + (dz * k) / n;
        if (Math.hypot(x, z) > maxDist + 40) continue;
        const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
        if (!near.has(key)) near.set(key, []);
        near.get(key)!.push([x, z, r.w / 2 + 5.5]);
      }
    }
  const byRoad = (x: number, z: number) => {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [px, pz, d] of near.get(`${gx + i},${gz + j}`) ?? []) if (Math.hypot(px - x, pz - z) < d) return true;
    return false;
  };
  const out: [number, number, number, number][] = [];
  const STEP = 9;
  for (let gx = -maxDist; gx <= maxDist; gx += STEP)
    for (let gz = -maxDist; gz <= maxDist; gz += STEP) {
      const h = hash(gx * 0.71 + gz * 1.37), h2 = hash(gx * 1.93 - gz * 0.47);
      // clumps 40-60 m across, with clearings between them
      const clump = Math.sin(gx / 19 + 1.3) * Math.cos(gz / 23 - 0.6) + 0.5 * Math.sin((gx + gz) / 11);
      if (clump + h * 0.9 < 0.55) continue;
      const x = gx + (h - 0.5) * STEP, z = gz + (h2 - 0.5) * STEP;
      if (Math.hypot(x, z) > maxDist || Math.hypot(x, z) < 55) continue;
      if (taken(x, z) || byRoad(x, z) || !onLand(x, z)) continue;
      if ([[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]].some(([a, b]) => inBuilding(x + a, z + b))) continue;
      out.push([x, z, 0.45 + h2 * 0.6, h < 0.55 ? 1 : h < 0.93 ? 0 : 2]);
    }
  return out;
}
