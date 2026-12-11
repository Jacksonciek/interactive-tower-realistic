// Builds the 3D site context around the tower from OpenStreetMap data:
// coastline (Johor Strait), the Causeway, roads, rail, parks and every
// building footprint within a few km, converted to local metres.
//
//   node scripts/build-site.mjs            # uses the cached extract if present
//   node scripts/build-site.mjs --fetch    # re-downloads from Overpass
//
// Output: public/assets/site/jbcc-site.json (loaded by src/scene/City.tsx).
// Map data © OpenStreetMap contributors, ODbL.
//
// World frame (matches the tower): metres, tower at the origin,
// +x = east, +z = south (towards Singapore), y up.

import fs from "node:fs";
import path from "node:path";

const LAT0 = 1.4571652;
const LON0 = 103.7645984;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110574;

// clip rectangle in metres (east, north)
const R = { minE: -3400, maxE: 3600, minN: -2600, maxN: 3200 };
const BBOX = [
  LAT0 + R.minN / KY - 0.002,
  LON0 + R.minE / KX - 0.002,
  LAT0 + R.maxN / KY + 0.002,
  LON0 + R.maxE / KX + 0.002,
].map((v) => v.toFixed(5));
const COAST_BBOX = [LAT0 - 0.07, LON0 - 0.1, LAT0 + 0.07, LON0 + 0.1].map((v) => v.toFixed(5));

const CACHE = "scripts/.cache/osm-jbcc.json";
const OUT = "public/assets/site/jbcc-site.json";

const b = BBOX.join(",");
const QUERY = `[out:json][timeout:180];
(
  way["building"](${b});
  relation["building"](${b});
  way["building:part"](${b});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|residential|unclassified|living_street)$"](${b});
  way["railway"~"^(rail|light_rail|subway|construction|monorail)$"](${b});
  way["natural"="coastline"](${COAST_BBOX.join(",")});
  way["natural"~"^(water|wood|scrub|grassland|wetland|sand|bare_rock|beach)$"](${b});
  relation["natural"~"^(water|wood|wetland)$"](${b});
  way["landuse"~"^(grass|forest|recreation_ground|cemetery|construction|brownfield|meadow|village_green|landfill)$"](${b});
  way["leisure"~"^(park|pitch|golf_course|garden|marina|nature_reserve|stadium)$"](${b});
  way["man_made"~"^(pier|breakwater|groyne)$"](${b});
  way["waterway"~"^(river|canal)$"](${b});
);
out body geom qt;`;

async function fetchOsm() {
  const urls = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
  for (let attempt = 0; attempt < 6; attempt++) {
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "osm-site-context-script/1.0" },
          body: "data=" + encodeURIComponent(QUERY),
        });
        const text = await res.text();
        if (res.ok && text.startsWith("{")) return text;
        console.warn(`${url}: ${res.status} ${text.slice(0, 80).replace(/\s+/g, " ")}`);
      } catch (e) {
        console.warn(`${url}: ${e.message}`);
      }
    }
    const wait = 10000 * 2 ** attempt;
    console.warn(`retrying in ${wait / 1000}s`);
    await new Promise((r) => setTimeout(r, wait));
  }
  throw new Error("Overpass unavailable");
}

const toEN = (p) => [(p.lon - LON0) * KX, (p.lat - LAT0) * KY];
const r1 = (v) => Math.round(v * 2) / 2; // 0.5 m precision
// flat [x, z, x, z…] in world frame
const flat = (en) => en.flatMap(([e, n]) => [r1(e), r1(-n)]);

function hash(n) {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

function area(en) {
  let a = 0;
  for (let i = 0, j = en.length - 1; i < en.length; j = i++) a += (en[j][0] + en[i][0]) * (en[j][1] - en[i][1]);
  return a / 2; // >0 = clockwise in (e, n)
}

const inRect = ([e, n]) => e >= R.minE && e <= R.maxE && n >= R.minN && n <= R.maxN;

/** Simplify a ring/polyline (Douglas–Peucker) */
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, z] = stack.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[z];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let max = 0, idx = -1;
    for (let i = a + 1; i < z; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, z]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Simplify a closed ring (no repeated end point) */
function simplifyRing(ring, tol) {
  if (ring.length < 5) return ring;
  let far = 1, max = 0;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > max) { max = d; far = i; }
  }
  const a = simplify(ring.slice(0, far + 1), tol);
  const b = simplify([...ring.slice(far), ring[0]], tol);
  return [...a, ...b.slice(1, -1)];
}

/** Join multipolygon member ways (any direction) into closed rings */
function joinRings(lines) {
  const same = (a, b) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01;
  const pool = lines.map((l) => [...l]);
  const rings = [];
  while (pool.length) {
    let cur = pool.shift();
    let grew = true;
    while (!same(cur[0], cur[cur.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const l = pool[i];
        const end = cur[cur.length - 1];
        if (same(end, l[0])) cur = [...cur, ...l.slice(1)];
        else if (same(end, l[l.length - 1])) cur = [...cur, ...[...l].reverse().slice(1)];
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (same(cur[0], cur[cur.length - 1]) && cur.length > 3) rings.push(cur.slice(0, -1));
  }
  return rings;
}

function ringOf(geom) {
  const en = geom.map(toEN);
  if (en.length > 1) {
    const [a, z] = [en[0], en[en.length - 1]];
    if (a[0] === z[0] && a[1] === z[1]) en.pop();
  }
  return en;
}

// ---------- heights ----------
function parseHeight(tags) {
  const h = parseFloat(tags.height ?? tags["building:height"]);
  if (Number.isFinite(h) && h > 0) return h;
  const lv = parseFloat(tags["building:levels"]);
  if (Number.isFinite(lv) && lv > 0) return lv * 3.3 + 1.5;
  return null;
}

function guessHeight(tags, a, id, sg) {
  const r = hash(id);
  const t = tags.building;
  if (["house", "detached", "semidetached_house", "bungalow", "terrace", "hut", "shed", "roof", "garage", "garages", "kiosk", "carport"].includes(t))
    return 4 + r * 5;
  if (["industrial", "warehouse", "service", "transportation"].includes(t)) return 8 + r * 6;
  if (["apartments", "residential", "hotel", "dormitory"].includes(t)) {
    if (sg) return 40 + r * 25; // Woodlands HDB blocks
    if (a > 5000) return 18 + r * 12; // whole-estate outlines are podiums, not towers
    if (a > 700) return 45 + r * 60;
    if (a > 300) return 25 + r * 30;
  }
  if (["commercial", "office", "retail", "public", "government", "hospital", "school", "university", "civic"].includes(t)) {
    if (a > 4000) return 16 + r * 14;
    if (a > 900) return 20 + r * 45;
    return 9 + r * 12;
  }
  // building=yes: JB City Centre is mostly 2–4 storey shophouses
  if (a < 220) return 7 + r * 6;
  if (a < 800) return 10 + r * 14;
  if (a < 2500) return 14 + r * 30;
  return 14 + r * 20;
}

// ---------- coastline → land polygons ----------
function joinChains(ways) {
  const chains = ways.map((w) => ({ ids: [...w.nodes], pts: [...w.geometry] }));
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < chains.length && !merged; i++) {
      for (let j = 0; j < chains.length && !merged; j++) {
        if (i === j) continue;
        const a = chains[i], c = chains[j];
        if (a.ids[a.ids.length - 1] === c.ids[0] && a.ids[0] !== a.ids[a.ids.length - 1]) {
          a.ids.push(...c.ids.slice(1));
          a.pts.push(...c.pts.slice(1));
          chains.splice(j, 1);
          merged = true;
        }
      }
    }
  }
  return chains.map((c) => ({ closed: c.ids[0] === c.ids[c.ids.length - 1], en: c.pts.map(toEN) }));
}

// The coastline is clipped to a much larger rectangle than the buildings, so the
// strait and both shores run on into the fog instead of stopping at an edge.
const C = { minE: -10000, maxE: 10000, minN: -7000, maxN: 7000 };
const inC = ([e, n]) => e >= C.minE && e <= C.maxE && n >= C.minN && n <= C.maxN;

// boundary parameter, counter-clockwise from the SW corner (0..4)
const W = C.maxE - C.minE, H = C.maxN - C.minN;
function tOf([e, n]) {
  const eps = 1e-6;
  if (Math.abs(n - C.minN) < eps) return (e - C.minE) / W; // south edge →
  if (Math.abs(e - C.maxE) < eps) return 1 + (n - C.minN) / H; // east edge ↑
  if (Math.abs(n - C.maxN) < eps) return 2 + (C.maxE - e) / W; // north edge ←
  return 3 + (C.maxN - n) / H; // west edge ↓
}
const CORNERS = [
  [1, [C.maxE, C.minN]],
  [2, [C.maxE, C.maxN]],
  [3, [C.minE, C.maxN]],
  [4, [C.minE, C.minN]],
];

function clipSegment(p, q) {
  // Liang–Barsky; returns [t0, t1] or null
  let t0 = 0, t1 = 1;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const tests = [[-dx, p[0] - C.minE], [dx, C.maxE - p[0]], [-dy, p[1] - C.minN], [dy, C.maxN - p[1]]];
  for (const [pp, qq] of tests) {
    if (pp === 0) { if (qq < 0) return null; continue; }
    const t = qq / pp;
    if (pp < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
    else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [t0, t1];
}
const lerp2 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

function clipPolyline(en) {
  const pieces = [];
  let cur = null;
  for (let i = 0; i < en.length - 1; i++) {
    const p = en[i], q = en[i + 1];
    const c = clipSegment(p, q);
    if (!c) { if (cur) { pieces.push(cur); cur = null; } continue; }
    const [t0, t1] = c;
    const a = lerp2(p, q, t0), z = lerp2(p, q, t1);
    if (!cur) cur = { pts: [a], entry: t0 > 0 || !inC(p) };
    cur.pts.push(z);
    if (t1 < 1) { cur.exit = true; pieces.push(cur); cur = null; }
  }
  if (cur) pieces.push(cur);
  return pieces;
}

function landPolygons(coastWays) {
  const chains = joinChains(coastWays);
  const rings = [];
  const open = [];
  for (const c of chains) {
    let en = c.en;
    if (c.closed && en.every(inC)) { rings.push(en.slice(0, -1)); continue; }
    if (c.closed) {
      // rotate so the ring starts outside the rectangle
      const k = en.findIndex((p) => !inC(p));
      if (k < 0) continue;
      en = [...en.slice(k, -1), ...en.slice(0, k + 1)];
    }
    for (const piece of clipPolyline(en)) {
      if (piece.entry && piece.exit) open.push(piece.pts);
      else if (piece.pts.length > 2) console.warn("dangling coastline piece ignored", piece.pts.length);
    }
  }
  // stitch pieces along the boundary, land on the left (walk boundary CCW)
  const used = new Array(open.length).fill(false);
  for (let s = 0; s < open.length; s++) {
    if (used[s]) continue;
    const ring = [];
    let i = s;
    while (!used[i]) {
      used[i] = true;
      ring.push(...open[i]);
      const tExit = tOf(open[i][open[i].length - 1]);
      let best = -1, bestD = Infinity;
      for (let j = 0; j < open.length; j++) {
        const d = (tOf(open[j][0]) - tExit + 4) % 4;
        if (d < bestD && (!used[j] || j === s)) { bestD = d; best = j; }
      }
      // corners between exit and the next entry
      for (const [ct, cp] of [...CORNERS, ...CORNERS.map(([t, p]) => [t + 4, p])]) {
        if (ct > tExit && ct < tExit + bestD) ring.push(cp);
      }
      i = best;
    }
    rings.push(ring);
  }
  return rings;
}

// ---------- main ----------
let raw;
if (!process.argv.includes("--fetch") && fs.existsSync(CACHE)) raw = fs.readFileSync(CACHE, "utf8");
else {
  console.log("Downloading OSM extract…");
  raw = await fetchOsm();
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, raw);
}
const osm = JSON.parse(raw);
const els = osm.elements;
console.log(`${els.length} OSM elements`);

const out = { attribution: "© OpenStreetMap contributors (ODbL)", origin: [LAT0, LON0], rect: [R.minE, -R.maxN, R.maxE, -R.minN], land: [], green: [], bare: [], water: [], buildings: [], roads: [], rail: [], piers: [], marks: {} };

const coast = els.filter((e) => e.type === "way" && e.tags?.natural === "coastline" && e.geometry);
for (const ring of landPolygons(coast)) {
  const s = simplifyRing(ring, 2.5);
  if (s.length >= 3 && Math.abs(area(s)) > 400) out.land.push(flat(s));
}

const SITE_R = 38; // the tower's own plot: replaced by the tower model
const polysOf = (e) => {
  if (e.type === "way" && e.geometry) return e.nodes[0] === e.nodes[e.nodes.length - 1] ? [ringOf(e.geometry)] : [];
  if (e.type === "relation" && e.members)
    return joinRings(e.members.filter((m) => m.role === "outer" && m.geometry).map((m) => m.geometry.map(toEN)));
  return [];
};

const isSg = (en) => {
  // the Singapore shore is south of the strait; centroid north < -500 m and not on the JB side
  const n = en.reduce((s, p) => s + p[1], 0) / en.length;
  return n < -700;
};

// The reclaimed plot between the tower and the strait (bare, sandy ground in the
// photos; untagged land in OSM). Traced from the coastline, world x/z.
out.bare.push({ p: [-205, 232, 150, 140, 155, 352, -322, 552, -352, 446, -328, 352, -196, 312] });

for (const e of els) {
  const t = e.tags ?? {};
  if (t.building || t["building:part"]) {
    for (const en0 of polysOf(e)) {
      if (en0.length < 3 || !en0.some(inRect)) continue;
      const en = simplifyRing(en0, 0.4);
      if (en.length < 3) continue;
      const a = Math.abs(area(en));
      if (a < 25) continue;
      const ce = en.reduce((s, p) => s + p[0], 0) / en.length;
      const cn = en.reduce((s, p) => s + p[1], 0) / en.length;
      if (Math.hypot(ce, cn) < SITE_R) continue;
      const known = parseHeight(t);
      const h = known ?? guessHeight(t, a, e.id, isSg(en));
      const minH = parseFloat(t.min_height) || (parseFloat(t["building:min_level"]) || 0) * 3.3;
      const ring = area(en) > 0 ? [...en].reverse() : en; // counter-clockwise in (e, n)
      out.buildings.push({ p: flat(ring), h: Math.round(h * 10) / 10, ...(minH > 0 ? { m: Math.round(minH) } : {}), ...(known ? { k: 1 } : {}), ...(t.name ? { n: t.name } : {}) });
    }
    continue;
  }
  if (e.type === "way" && t.highway && e.geometry) {
    const en = simplify(e.geometry.map(toEN), 0.8);
    if (!en.some(inRect)) continue;
    const cls = t.highway.replace("_link", "");
    const link = t.highway.endsWith("_link");
    const layer = parseInt(t.layer) || 0;
    const bridge = t.bridge && t.bridge !== "no";
    // one-way: tagged, or implied by motorways and roundabouts; "-1" runs against the drawing direction
    const oneway = t.oneway === "yes" || t.oneway === "1" || t.oneway === "-1" || (t.oneway !== "no" && (cls === "motorway" || t.junction === "roundabout"));
    const pts = t.oneway === "-1" ? [...en].reverse() : en;
    out.roads.push({ c: cls, ...(link ? { l: 1 } : {}), ...(bridge ? { b: 1 } : {}), ...(layer ? { y: layer } : {}), ...(t.lanes ? { w: parseInt(t.lanes) } : {}), ...(oneway ? { o: 1 } : {}), ...(t.name ? { n: t.name } : {}), p: flat(pts) });
    continue;
  }
  if (e.type === "way" && t.railway && e.geometry) {
    const en = simplify(e.geometry.map(toEN), 0.8);
    if (!en.some(inRect)) continue;
    const bridge = t.bridge && t.bridge !== "no";
    out.rail.push({ c: t.railway, ...(bridge ? { b: 1 } : {}), ...(parseInt(t.layer) ? { y: parseInt(t.layer) } : {}), ...(t.name ? { n: t.name } : {}), p: flat(en) });
    continue;
  }
  if (t.man_made && e.geometry) {
    const en = simplify(e.geometry.map(toEN), 0.8);
    if (en.some(inRect)) out.piers.push({ closed: e.geometry.length > 2 && e.geometry[0].lat === e.geometry.at(-1).lat && e.geometry[0].lon === e.geometry.at(-1).lon, p: flat(en) });
    continue;
  }
  if (t.waterway && e.geometry) {
    const en = simplify(e.geometry.map(toEN), 1);
    if (en.some(inRect)) out.water.push({ line: 1, w: t.waterway === "river" ? 18 : 10, p: flat(en) });
    continue;
  }
  const kind =
    t.natural === "water" ? "water"
    : ["sand", "bare_rock", "beach"].includes(t.natural) || ["construction", "brownfield", "landfill"].includes(t.landuse) ? "bare"
    : t.natural || t.landuse || t.leisure ? "green"
    : null;
  if (!kind) continue;
  for (const en0 of polysOf(e)) {
    if (en0.length < 3 || !en0.some(inRect)) continue;
    const en = simplifyRing(en0, 1);
    if (en.length < 3 || Math.abs(area(en)) < 150) continue;
    const ring = area(en) > 0 ? [...en].reverse() : en;
    const item = { p: flat(ring), ...(t.natural === "wood" || t.landuse === "forest" || t.natural === "wetland" || t.leisure === "park" || t.leisure === "nature_reserve" ? { t: 1 } : {}) };
    out[kind === "water" ? "water" : kind].push(kind === "water" ? { ...item } : item);
  }
}

// land rings: world-frame winding (x = e, z = -n) for three.js shapes
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
console.log(
  `wrote ${OUT} (${kb} KB): ${out.land.length} land, ${out.buildings.length} buildings (${out.buildings.filter((b) => b.k).length} with height), ${out.roads.length} roads, ${out.rail.length} rail, ${out.green.length} green, ${out.bare.length} bare, ${out.water.length} water`,
);
