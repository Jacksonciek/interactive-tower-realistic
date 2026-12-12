"use client";

// Night traffic on the OSM roads: instanced 3D saloons, hatchbacks, SUVs/MPVs and buses with
// lit headlights and tail lights, driving on the left (as in Malaysia and
// Singapore), up and over the elevated decks. One-way carriageways carry
// traffic one way only, with as many lanes as OSM tags; cars steer smoothly
// through bends. Each lane moves at one speed, so cars in a lane keep their
// spacing. A sprite per light keeps the traffic
// readable as streams of white and red dots from far away.

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { photo } from "./PhotoCity";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useStore } from "@/lib/store";
import { lineProfiles, type Line } from "./geometry";

const noRaycast = () => null;

type Lane = { pts: Float32Array; dist: Float32Array; total: number; dir: 1 | -1; offset: number; speed: number };

// roughly the colour mix on Malaysian roads: mostly white, silver/grey and black
const PAINTS = [
  "#e8eaec", "#f2f2f0", "#dfe2e5", "#b8bcc2", "#9a9fa5", "#7a7f86", "#4a4f56",
  "#1d1f22", "#2a2a2a", "#141518", "#6b1a1a", "#1d2f4f", "#5a5f45", "#8a6a3a",
];
const BUS_PAINTS = ["#d8dcdf", "#a3342a", "#2c5d8a", "#e0e2e4"];

/**
 * Vehicle types. Lamp and glass zones are boxes in the vehicle's local frame
 * (metres, nose towards +x), read by the shader; `half` and `lampY` place the
 * far-distance light sprites.
 */
type Kind = {
  share: number;
  paints: string[];
  half: number;
  lampY: number;
  glass: [number, number, number, number]; // x0, x1, y0, y1
  head: [number, number, number, number]; // x from, y0, y1, |z| from
  tail: [number, number, number, number]; // x to, y0, y1, |z| from
  wheel: [number, number, number]; // front x, rear x, radius
};
const KINDS: Kind[] = [
  // saloon
  { share: 0.4, paints: PAINTS, half: 2.3, lampY: 0.66, glass: [-1.42, 1.12, 0.93, 1.33], head: [2.05, 0.55, 0.76, 0.42], tail: [-2.12, 0.7, 0.9, 0.38], wheel: [1.4, -1.35, 0.33] },
  // hatchback
  { share: 0.25, paints: PAINTS, half: 2.0, lampY: 0.7, glass: [-1.8, 0.92, 0.95, 1.4], head: [1.76, 0.55, 0.76, 0.4], tail: [-1.86, 0.78, 1.08, 0.5], wheel: [1.25, -1.25, 0.31] },
  // SUV / MPV
  { share: 0.29, paints: PAINTS, half: 2.4, lampY: 0.8, glass: [-2.2, 1.35, 1.1, 1.66], head: [2.15, 0.66, 0.9, 0.48], tail: [-2.22, 0.9, 1.3, 0.62], wheel: [1.5, -1.45, 0.37] },
  // city bus
  { share: 0.06, paints: BUS_PAINTS, half: 5.95, lampY: 0.9, glass: [-5.75, 5.75, 1.45, 2.85], head: [5.85, 0.7, 1.05, 0.7], tail: [-5.85, 0.9, 1.5, 0.85], wheel: [3.9, -3.6, 0.5] },
];

/** Non-indexed copy for merging, without warning when it already is. */
const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);

type Profile = [number, number][];
/** Saloon, hatchback and SUV side profiles (x along the car, y up), 0.3 m above the road. */
const PROFILES: Profile[] = [
  [[-2.25, 0.32], [2.2, 0.32], [2.27, 0.55], [2.2, 0.78], [1.15, 0.9], [0.45, 1.36], [-0.75, 1.38], [-1.45, 1.0], [-2.2, 0.92], [-2.27, 0.62]],
  [[-1.95, 0.32], [1.9, 0.32], [1.97, 0.55], [1.9, 0.78], [0.95, 0.9], [0.3, 1.42], [-1.6, 1.45], [-1.92, 1.2], [-1.97, 0.62]],
  [[-2.35, 0.38], [2.3, 0.38], [2.37, 0.65], [2.3, 0.95], [1.5, 1.05], [0.75, 1.68], [-2.15, 1.72], [-2.33, 1.45], [-2.37, 0.7]],
];

/**
 * A car with nose towards +x: the side profile extruded across its width with
 * rounded edges, on four wheels. Glass and lamps are picked out in the shader
 * from the local position; aPart = 1 marks the wheels.
 */
function carGeometry(kind: number) {
  const k = KINDS[kind];
  const width = kind === 2 ? 1.78 : 1.66;
  const prof = PROFILES[kind];
  const side = new THREE.Shape(prof.map(([x, y]) => new THREE.Vector2(x, y)));
  let body: THREE.BufferGeometry = new THREE.ExtrudeGeometry(side, { depth: width, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 3, curveSegments: 1 });
  body.translate(0, 0, -width / 2);
  body.deleteAttribute("uv");
  body.deleteAttribute("normal");
  // shape it like a car rather than a slab: the cabin leans in above the
  // waistline (tumblehome) and the nose and tail round off in plan
  const belt = k.glass[2] - 0.05;
  const roof = Math.max(...prof.map((q) => q[1]));
  const halfLen = Math.max(...prof.map((q) => Math.abs(q[0])));
  const pos = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    let sz = 1;
    if (y > belt) sz *= 1 - 0.2 * Math.min(1, (y - belt) / (roof - belt));
    sz *= 1 - 0.12 * THREE.MathUtils.smoothstep(Math.abs(x) / halfLen, 0.78, 1.02);
    if (y < 0.45) sz *= 0.97; // sills tuck under
    pos.setZ(i, pos.getZ(i) * sz);
  }
  body = mergeVertices(body, 1e-3);
  body.computeVertexNormals();
  body = flat(body);
  body.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(body.attributes.position.count).fill(0), 1));
  const [fx, rx, r] = k.wheel;
  const wz = width / 2 - 0.08;
  const wheels = [fx, rx].flatMap((x) =>
    [wz, -wz].map((z) => {
      const w = new THREE.CylinderGeometry(r, r, 0.24, 16).rotateX(Math.PI / 2).translate(x, r, z);
      w.deleteAttribute("uv");
      w.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(w.attributes.position.count).fill(1), 1));
      return flat(w);
    }),
  );
  return mergeGeometries([body, ...wheels])!;
}

/** A city bus, 12 m long, nose towards +x, with the same glass/lamp scheme. */
function busGeometry() {
  const body = new THREE.BoxGeometry(11.8, 2.85, 2.5, 1, 1, 1).translate(0, 0.35 + 1.425, 0);
  body.deleteAttribute("uv");
  body.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(body.attributes.position.count).fill(0), 1));
  const wheels = [3.9, -3.6].flatMap((x) =>
    [1.12, -1.12].map((z) => {
      const w = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 12).rotateX(Math.PI / 2).translate(x, 0.5, z);
      w.deleteAttribute("uv");
      w.setAttribute("aPart", new THREE.Float32BufferAttribute(new Array(w.attributes.position.count).fill(1), 1));
      return w;
    }),
  );
  return mergeGeometries([flat(body), ...wheels.map(flat)])!;
}

function buildLanes(lines: Line[], mobile: boolean) {
  const lanes: Lane[] = [];
  for (const prof of lineProfiles(lines)) {
    const l = prof.line;
    if (l.glow < 0.14 || prof.total < 30) continue;
    const pts = new Float32Array(prof.pts.length * 3);
    prof.pts.forEach(([x, z], i) => pts.set([x, prof.heightAt(prof.dist[i]), z], i * 3));
    const dist = Float32Array.from(prof.dist);
    const dirs = l.oneway ? ([1] as const) : ([1, -1] as const);
    const perDir = THREE.MathUtils.clamp(Math.round(l.lanes ? l.lanes / dirs.length : l.w / dirs.length / 3.4), 1, 4);
    const laneW = Math.min(3.5, l.w / dirs.length / perDir);
    for (const dir of dirs) {
      for (let k = 0; k < perDir; k++) {
        if (mobile && k > 0) continue;
        // offset to the left of travel: two-way roads fill each half from the
        // centre line outwards, one-way roads spread across the carriageway
        const offset = l.oneway ? (perDir / 2 - k - 0.5) * laneW : (k + 0.5) * laneW;
        // keep left: the outer (left) lanes are the slow ones
        const fromRight = l.oneway ? perDir - 1 - k : k;
        const speed = (7 + 17 * l.glow) * (1 - fromRight * 0.1) * (dir > 0 ? 1 : 0.94);
        lanes.push({ pts, dist, total: prof.total, dir, offset, speed });
      }
    }
  }
  return lanes;
}

/** Point at distance d along a lane's polyline (in drawing order), starting the segment search at hint. */
function sampleLane(L: Lane, d: number, hint: number, out: THREE.Vector3) {
  let k = hint;
  const last = L.dist.length - 2;
  while (k < last && L.dist[k + 1] < d) k++;
  while (k > 0 && L.dist[k] > d) k--;
  const a = k * 3, b = a + 3, P = L.pts;
  const t = THREE.MathUtils.clamp((d - L.dist[k]) / (L.dist[k + 1] - L.dist[k] || 1), 0, 1);
  out.set(P[a] + (P[b] - P[a]) * t, P[a + 1] + (P[b + 1] - P[a + 1]) * t, P[a + 2] + (P[b + 2] - P[a + 2]) * t);
  return k;
}

export default function Traffic({ lines }: { lines: Line[] }) {
  const mobile = useStore((s) => s.mobile);
  const budget = mobile ? 1400 : 7000;

  const sim = useMemo(() => {
    const lanes = buildLanes(lines, mobile);
    // spread vehicles over the lanes in proportion to length × importance
    let seed = 17;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pickKind = () => {
      let r = rnd();
      for (let k = 0; k < KINDS.length; k++) if ((r -= KINDS[k].share) < 0) return k;
      return 0;
    };
    const weight = lanes.map((l) => l.total * (l.speed / 24) ** 1.5);
    const sum = weight.reduce((a, b) => a + b, 0) || 1;
    const lane: number[] = [], s: number[] = [], kind: number[] = [];
    lanes.forEach((l, i) => {
      const n = Math.min(Math.floor((weight[i] / sum) * budget + rnd()), Math.floor(l.total / 10));
      // random spacing along the lane: about 10 m nose to nose, more behind a bus
      const offsets = Array.from({ length: n }, () => rnd() * l.total).sort((a, b) => a - b);
      let last = -1e9, lastBig = false;
      for (const o of offsets) {
        const k = pickKind();
        const gap = k === 3 || lastBig ? 17 : 9.5;
        if (o - last < gap) continue;
        last = o;
        lastBig = k === 3;
        lane.push(i);
        s.push(o);
        kind.push(k);
      }
    });
    const n = lane.length;
    // index of each vehicle inside the instanced mesh of its kind
    const slot = new Int32Array(n);
    const counts = KINDS.map(() => 0);
    for (let i = 0; i < n; i++) slot[i] = counts[kind[i]]++;
    return { lanes, n, counts, slot, lane: Int32Array.from(lane), s: Float32Array.from(s), seg: new Int32Array(n), kind: Uint8Array.from(kind) };
  }, [lines, mobile, budget]);

  const geos = useMemo(() => KINDS.map((_, k) => (k === 3 ? busGeometry() : carGeometry(k))), []);
  const mats = useMemo(() => KINDS.map((k, i) => createVehicleMaterial(k, i === 3)), []);
  const glowMat = useMemo(createGlowMaterial, []);
  const glowGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(sim.n * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const c = new Float32Array(sim.n * 2 * 3);
    for (let i = 0; i < sim.n; i++) c.set([1, 0.92, 0.78, 1, 0.12, 0.06], i * 6);
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    return g;
  }, [sim.n]);

  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const points = useRef<THREE.Points>(null);

  useLayoutEffect(() => {
    const c = new THREE.Color();
    KINDS.forEach((k, i) => {
      const count = sim.counts[i];
      const colors = new Float32Array(Math.max(1, count) * 3);
      for (let j = 0; j < count; j++) {
        c.set(k.paints[(j * 7 + (j >> 3) + i * 3) % k.paints.length]).convertSRGBToLinear();
        colors.set([c.r, c.g, c.b], j * 3);
      }
      geos[i].setAttribute("aColor", new THREE.InstancedBufferAttribute(colors, 3));
      const mesh = meshes.current[i];
      if (!mesh) return;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
    });
    if (points.current) points.current.frustumCulled = false;
  }, [sim, geos]);

  const tmp = useMemo(
    () => ({
      m: new THREE.Matrix4(),
      f: new THREE.Vector3(),
      u: new THREE.Vector3(0, 1, 0),
      z: new THREE.Vector3(),
      up: new THREE.Vector3(),
      p: new THREE.Vector3(),
      q: new THREE.Vector3(),
      r: new THREE.Vector3(),
    }),
    [],
  );

  useFrame((state, dt) => {
    const list = meshes.current;
    if (!list[0]) return;
    // under the photographed city (PhotoCity) no car is drawn: nothing to move
    if (photo.value >= 1) return;
    const far = state.camera.position.y > 7000;
    for (const mesh of list) if (mesh) mesh.visible = !far;
    if (points.current) points.current.visible = !far;
    if (far) return;
    const step = useStore.getState().reducedMotion ? 0 : Math.min(dt, 0.1);
    const glow = glowGeo.attributes.position as THREE.BufferAttribute;
    const g = glow.array as Float32Array;
    const { m, f, u, z, up, p, q, r } = tmp;
    for (let i = 0; i < sim.n; i++) {
      const L = sim.lanes[sim.lane[i]];
      let s = sim.s[i] + L.speed * step;
      if (s > L.total) s -= L.total;
      sim.s[i] = s;
      // distance along the polyline in its own direction
      const d = L.dir > 0 ? s : L.total - s;
      const kind = KINDS[sim.kind[i]];
      // centre, and two points a wheelbase apart to steer smoothly through bends
      const k = sampleLane(L, d, sim.seg[i], p);
      sim.seg[i] = k;
      const reach = kind.half * 0.7;
      sampleLane(L, Math.min(L.total, d + reach), k, q);
      sampleLane(L, Math.max(0, d - reach), k, r);
      f.subVectors(q, r).multiplyScalar(L.dir);
      if (f.lengthSq() < 1e-6) f.set(1, 0, 0);
      f.normalize();
      // keep left: offset towards the left of the direction of travel
      const lx = f.z, lz = -f.x;
      const ll = Math.hypot(lx, lz) || 1;
      p.x += (lx / ll) * L.offset;
      p.z += (lz / ll) * L.offset;
      p.y += 0.06;
      z.crossVectors(f, u).normalize();
      up.crossVectors(z, f);
      // vehicles grow in and out over the first and last few metres of a way
      // instead of popping where OSM ways join
      const ends = Math.min(s, L.total - s);
      const grow = Math.min(1, ends / 3);
      m.makeBasis(f, up, z);
      if (grow < 1) m.scale(r.setScalar(grow));
      m.setPosition(p);
      list[sim.kind[i]]!.setMatrixAt(sim.slot[i], m);
      const half = kind.half * grow;
      const hy = kind.lampY * grow;
      g[i * 6] = p.x + f.x * half;
      g[i * 6 + 1] = p.y + hy + f.y * half;
      g[i * 6 + 2] = p.z + f.z * half;
      g[i * 6 + 3] = p.x - f.x * half;
      g[i * 6 + 4] = p.y + hy - f.y * half;
      g[i * 6 + 5] = p.z - f.z * half;
    }
    for (const mesh of list) if (mesh) mesh.instanceMatrix.needsUpdate = true;
    glow.needsUpdate = true;
  });

  if (!sim.n) return null;
  return (
    <group>
      {KINDS.map((_, i) =>
        sim.counts[i] > 0 ? (
          <instancedMesh
            key={i}
            ref={(o) => {
              meshes.current[i] = o;
            }}
            args={[geos[i], mats[i], sim.counts[i]]}
            raycast={noRaycast}
          />
        ) : null,
      )}
      <points ref={points} geometry={glowGeo} material={glowMat} raycast={noRaycast} />
    </group>
  );
}

/**
 * Painted bodies with a clear coat that reflects the night sky and picks up
 * glints from the sodium street lamps overhead, darker sills, tinted glass,
 * lit head and tail lamps, and tyres with alloy rims. Glass, lamps and rims are
 * found from the position on the (unscaled) vehicle, using the boxes of its Kind.
 */
function createVehicleMaterial(k: Kind, bus: boolean) {
  return new THREE.ShaderMaterial({
    fog: true,
    defines: bus ? { BUS: 1 } : {},
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uGlass: { value: new THREE.Vector4(...k.glass) },
        uHead: { value: new THREE.Vector4(...k.head) },
        uTail: { value: new THREE.Vector4(...k.tail) },
        uWheel: { value: new THREE.Vector3(...k.wheel) },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute float aPart;
      attribute vec3 aColor;
      varying float vPart;
      varying vec3 vColor;
      varying vec3 vN;
      varying vec3 vNL;
      varying vec3 vWorld;
      varying vec3 vLocal;
      void main() {
        mat4 m = modelMatrix * instanceMatrix;
        vec4 wp = m * vec4(position, 1.0);
        vWorld = wp.xyz;
        vLocal = position;
        vN = normalize(mat3(m) * normal);
        vNL = normal;
        vPart = aPart;
        vColor = aColor;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform vec4 uGlass, uHead, uTail;
      uniform vec3 uWheel;
      varying float vPart;
      varying vec3 vColor;
      varying vec3 vN;
      varying vec3 vNL;
      varying vec3 vWorld;
      varying vec3 vLocal;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(cameraPosition - vWorld);
        float ndv = max(dot(n, v), 0.0);
        float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
        vec3 moon = normalize(vec3(-0.4, 0.45, 1.0));
        vec3 p = vLocal;
        // sodium lamps every ~30 m along the road light the car from above as it passes
        float lampPool = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(vWorld.x * 0.11 + vWorld.z * 0.13), 3.0);
        vec3 sodium = vec3(0.60, 0.33, 0.12) * lampPool;
        vec3 light = vec3(0.07, 0.09, 0.12) * (0.6 + 0.4 * n.y)
          + vec3(0.30, 0.34, 0.45) * max(dot(n, moon), 0.0) * 0.5
          + sodium * 0.35 * (0.35 + 0.65 * max(n.y, 0.0));
        // clear coat: reflection of the sky gradient and a glint of the lamp above
        vec3 r = reflect(-v, n);
        vec3 sky = mix(vec3(0.03, 0.035, 0.04), vec3(0.10, 0.15, 0.22), smoothstep(-0.1, 0.6, r.y));
        vec3 h = normalize(v + vec3(0.0, 1.0, 0.0));
        float glint = pow(max(dot(n, h), 0.0), 60.0) * lampPool;
        // ambient occlusion: sills and the underside are darker
        float ao = smoothstep(0.25, 0.75, p.y);
        vec3 paint = vColor * light * (0.45 + 0.55 * ao) + sky * fres * 0.9 + sodium * glint * 1.2;

        float glass = step(uGlass.x, p.x) * step(p.x, uGlass.y) * step(uGlass.z, p.y) * step(p.y, uGlass.w);
        float head = step(uHead.x, p.x) * step(uHead.y, p.y) * step(p.y, uHead.z) * step(uHead.w, abs(p.z));
        float tail = step(p.x, uTail.x) * step(uTail.y, p.y) * step(p.y, uTail.z) * step(uTail.w, abs(p.z));
        #ifdef BUS
          glass = max(glass, step(uHead.x, p.x) * step(1.3, p.y));
        #else
          // door pillar between the front and rear side windows
          float pillar = (1.0 - step(0.07, abs(p.x - (uGlass.x + uGlass.y) * 0.5))) * step(0.6, abs(vNL.z));
          glass *= 1.0 - pillar;
        #endif
        vec3 tint = vec3(0.006, 0.008, 0.011) + sky * (0.15 + fres * 0.85) + sodium * glint * 0.8;
        vec3 col = mix(paint, tint, glass);
        // lamps: bright lens, slightly softer towards the edge of the cluster
        col = mix(col, vec3(1.0, 0.95, 0.86) * 3.2, head);
        col = mix(col, vec3(1.0, 0.06, 0.03) * 2.0, tail);
        if (vPart > 0.5) {
          // tyre, with an alloy rim on the outer face
          float wx = abs(p.x - uWheel.x) < abs(p.x - uWheel.y) ? uWheel.x : uWheel.y;
          float rad = length(vec2(p.x - wx, p.y - uWheel.z)) / uWheel.z;
          float side = step(0.5, abs(vNL.z));
          float rim = side * (1.0 - smoothstep(0.55, 0.62, rad));
          vec3 rimCol = vec3(0.10, 0.105, 0.11) * (0.6 + 0.4 * sin(atan(p.y - uWheel.z, p.x - wx) * 5.0)) + sky * 0.4;
          col = mix(vec3(0.012) + vec3(0.03) * fres, rimCol, rim);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

/** Soft additive light sprites, a few pixels wide whatever the distance. */
function createGlowMaterial() {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vColor;
      void main() {
        vColor = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(1200.0 / -mvPosition.z, 2.0, 11.0);
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      varying vec3 vColor;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-r * r * 5.0) * (1.0 - r);
        if (a <= 0.0) discard;
        gl_FragColor = vec4(vColor * a * 0.75, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}
