"use client";

// The city as photoreal path-traced pictures (npm run city-views, blender/photo_city.py).
// Cycles rendered the surroundings from rings of cameras round the tower. Here each picture is
// projected, like a slide, from the camera it was taken with onto a plain 3D copy of the city
// (the stand-ins), mixing the pictures taken nearest to where the visitor is looking from. From
// one of those cameras the screen shows the picture itself; in between, the stand-ins give the
// right parallax. The tower has pictures of its own, taken with its LEDs off: its live
// materials take their glass and daylight from them and light the LEDs on top (photoTower).
//
// All the pictures stay on the graphics card in full size, packed into its compressed formats by
// workers (bc.ts), so nothing has to be fetched while the camera moves. Small copies stand in till
// each is ready. Phones, and cards without those formats, keep the small copies and swap the
// nearest ones for the full pictures once the camera slows down.
// The intro flight has pictures of its own along its last stretch; higher up the live city takes over. The ground opens over a basement.

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF, useTexture } from "@react-three/drei";
import { DRACO_PATH, SITE_YAW } from "@/config";
import { useStore } from "@/lib/store";
import { levelById } from "@/data/floors";
import type { Mip } from "./bc";

const DIR = "/renders/city";
const NEAR_URL = `${DIR}/city-near.glb`, FAR_URL = `${DIR}/city-far.glb`, PHOTO_SKY_URL = `${DIR}/sky.webp`;
/** pictures mixed at once */
const MIX = 3;
/** and one that looks to the horizon, behind them, for what they leave out */
const ALL = MIX + 1;
/** the pictures take over from the live city between these heights (metres) */
const FADE = [2700, 2000] as const;
/** during the flight from the clouds only small pictures are prepared, and only above this height: lower, and in the cloud sea before it, the frames are full */
const QUIET = 5000;
const DEPTH = 1024;
/** pixels of a picture sent to the graphics card at a time: a whole one at once stops the page for some 30 ms */
const STRIP = 400_000;
/** the camera "moves" above this (radians, or parts of its distance, a second): no full pictures are sent then */
const MOVING = 0.09;
/** a full picture comes in as soft as the small one it replaces (mipmap levels) and sharpens */
const SOFT = 1.6;
/** half the opening in the ground over a basement, tower space, and how deep it goes */
const PIT = [28.6, 20.4, 9] as const;

type Spec = { target: [number, number, number]; fov: number; size: [number, number]; tower: { fov: number; size: [number, number] }; /** the last views, from index `from`: close by, with a lens of their own and no picture of the tower */ close: { from: number; target: [number, number, number]; fov: number }; /** and after those the ones along the intro flight, highest first, each with its own aim */ flight: { from: number; fov: number; targets: [number, number, number][] }; views: [number, number, number][] };
/** x, z, height of the foot, scale, kind (blender/city_detail.py tree_pieces) */
type StandInTree = [number, number, number, number, number];
export type PhotoData = { spec: Spec; trees: StandInTree[] };

let data: Promise<PhotoData | null> | null = null;
/** null when the pictures have not been rendered: the live city stays. */
export function loadPhotoCity() {
  const json = (f: string) => fetch(`${DIR}/${f}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${f}: ${r.status}`))));
  data ??= Promise.all([json("views.json"), json("trees.json")]).then(([spec, trees]) => ({ spec, trees }), () => null);
  return data;
}

type View = {
  index: number;
  camera: THREE.PerspectiveCamera;
  /** unit vector from the orbit centre to the camera, and how far */
  dir: THREE.Vector3;
  dist: number;
  matrix: THREE.Matrix4;
  towerMatrix: THREE.Matrix4;
  depth: THREE.WebGLRenderTarget | null;
  /** the small copy, and the full picture */
  low: Shot;
  full: Shot;
  /** 0..1, how far the full picture has sharpened */
  sharp: number;
  used: number;
};
type Shot = {
  state: "idle" | "loading" | "ready" | "missing";
  map: THREE.Texture | null;
  /** the tower alone, cut out, through its own narrower lens */
  tower: THREE.Texture | null;
};
const noShot = (): Shot => ({ state: "idle", map: null, tower: null });
/** the best picture there is of a view */
const shot = (v: View) => (v.full.state === "ready" ? v.full : v.low.state === "ready" ? v.low : null);
const blur = (v: View) => (v.full.state === "ready" && v.low.state === "ready" ? SOFT * (1 - v.sharp) : 0);
function clear(s: Shot) {
  s.map?.dispose();
  s.tower?.dispose();
  Object.assign(s, noShot());
}

// crowns as squashed balls: [centre height, radius, half height] of a tree of scale 1
const CROWN: [number, number, number][] = [[7.2, 6.8, 2.9], [7.6, 5.9, 3.2], [6.4, 3.8, 3.6], [7.4, 3.2, 4.3], [8.4, 2.9, 1.5]];

const PROJECT_GLSL = /* glsl */ `
  uniform sampler2D uMap[${ALL}];
  uniform sampler2D uDepth[${ALL}];
  uniform mat4 uMatrix[${ALL}];
  uniform float uWeight[${ALL}];
  uniform float uBlur[${ALL}];
  // (colour, how much this picture says about the point)
  vec4 slide(sampler2D map, sampler2D depth, mat4 m, float weight, float soft, vec3 p) {
    if (weight <= 0.0) return vec4(0.0);
    vec4 c = m * vec4(p, 1.0);
    vec3 q = c.xyz / c.w * 0.5 + 0.5;
    vec2 px = min(fwidth(q.xy), 0.002) * 0.75;
    vec2 e = min(q.xy, 1.0 - q.xy);
    float inside = smoothstep(0.0, 0.1, min(e.x, e.y)) * step(0.0, c.w);
    if (inside <= 0.0) return vec4(0.0);
    // hidden from that camera by something in front of it: only a last resort
    // (far off, one depth pixel covers a long stretch of flat ground)
    float slack = 1.5e-5 * c.w * c.w;
    float lo = 1.5 + slack, hi = 5.0 + 2.0 * slack;
    float seen = 1.0 - smoothstep(lo, hi, c.w - texture2D(depth, q.xy).r);
    // the sea mirrors each camera another sky: soft edges where the pictures take turns
    if (p.y < -0.5)
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 2.4, r = 0.0016 * float(i + 1);
        seen += (1.0 - smoothstep(lo, hi, c.w - texture2D(depth, q.xy + r * vec2(cos(a), 1.78 * sin(a))).r));
      }
    if (p.y < -0.5) seen /= 9.0;
    // crisper: what a point has over the points round it, a little stronger
    vec3 t = texture2D(map, q.xy, soft).rgb;
    vec3 about = texture2D(map, q.xy + px, soft).rgb + texture2D(map, q.xy - px, soft).rgb + texture2D(map, q.xy + vec2(px.x, -px.y), soft).rgb + texture2D(map, q.xy + vec2(-px.x, px.y), soft).rgb;
    t = clamp(t + (t - about * 0.25) * 0.5, t * 0.6, t * 1.5);
    return vec4(t, weight * inside * mix(0.0004, 1.0, seen));
  }
`;

/** An empty texture on the graphics card, and the steps that fill it, each short enough for a frame, from `bitmap`. */
function inStrips(gl: THREE.WebGLRenderer, bitmap: ImageBitmap): { texture: THREE.Texture; steps: (() => void)[] } {
  const { width, height } = bitmap;
  const texture = new THREE.DataTexture(null, width, height);
  texture.source.dataReady = false; // make room only
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  const from = new THREE.Texture(bitmap);
  const rows = Math.ceil(STRIP / width);
  const steps = [() => gl.initTexture(texture)];
  for (let y = 0; y < height; y += rows)
    steps.push(() => {
      const end = Math.min(height, y + rows);
      texture.generateMipmaps = end === height; // once, when it is all there
      gl.copyTextureToTexture(from, texture, new THREE.Box2(new THREE.Vector2(0, y), new THREE.Vector2(width, end)), new THREE.Vector2(0, y));
      if (end === height) bitmap.close(); // gives its memory (some 19 MB) back now, not at some later clean-up
    });
  return { texture, steps };
}

/** a few workers that fetch and pack pictures (bc.worker.ts) */
function packers() {
  const n = THREE.MathUtils.clamp(Math.floor((navigator.hardwareConcurrency || 4) / 4), 1, 3);
  const waiting = new Map<number, (mips: Mip[] | null) => void>();
  const pool = Array.from({ length: n }, () => {
    const w = new Worker(new URL("./bc.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = ({ data }: MessageEvent<{ id: number; mips: Mip[] | null }>) => {
      waiting.get(data.id)?.(data.mips);
      waiting.delete(data.id);
    };
    return w;
  });
  let id = 0;
  return {
    n,
    get: (file: string, alpha: boolean) =>
      new Promise<Mip[] | null>((done) => {
        waiting.set(++id, done);
        pool[id % n].postMessage({ id, url: new URL(`${DIR}/${file}.webp`, window.location.href).href, alpha });
      }),
    end: () => pool.forEach((w) => w.terminate()),
  };
}

function packed(mips: Mip[], alpha: boolean) {
  const t = new THREE.CompressedTexture(mips, mips[0].width, mips[0].height, alpha ? THREE.RGBA_S3TC_DXT5_Format : THREE.RGB_S3TC_DXT1_Format);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  t.onUpdate = () => void (t.mipmaps = []); // the card has it: let go of ours
  return t;
}

export default function PhotoCity({ data, live }: { data: PhotoData; live: React.RefObject<THREE.Group | null> }) {
  const { spec, trees } = data;
  // phones take smaller "full" pictures
  const small = useStore((s) => s.mobile);
  const gl = useThree((s) => s.gl);
  /** all of them in full size */
  const hd = useMemo(() => !small && gl.extensions.has("WEBGL_compressed_texture_s3tc") && gl.extensions.has("WEBGL_compressed_texture_s3tc_srgb"), [gl, small]);
  const near = useGLTF(NEAR_URL, DRACO_PATH);
  const far = useGLTF(FAR_URL, DRACO_PATH);
  const sky = useTexture(PHOTO_SKY_URL);
  const group = useRef<THREE.Group>(null);
  /** full pictures held, and small ones (phones: those round about only) */
  const keep = hd ? Infinity : 6;
  const keepLow = small ? 48 : Infinity;
  const pit = useRef<THREE.Mesh>(null);

  const views = useMemo<View[]>(() => {
    const target = new THREE.Vector3(...spec.target);
    const lens = new THREE.Matrix4();
    return spec.views.map((p, index) => {
      const flown = index >= spec.flight.from, close = !flown && index >= spec.close.from;
      const camera = new THREE.PerspectiveCamera(flown ? spec.flight.fov : close ? spec.close.fov : spec.fov, spec.size[0] / spec.size[1], close ? 1 : 5, 30000);
      camera.position.set(...p);
      if (flown) camera.lookAt(...spec.flight.targets[index - spec.flight.from]);
      else if (close) camera.lookAt(...spec.close.target);
      else camera.lookAt(target);
      camera.updateMatrixWorld();
      return {
        index, camera, dir: camera.position.clone().sub(target).normalize(), dist: camera.position.distanceTo(target),
        matrix: new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        towerMatrix: lens.multiplyMatrices(lens.makePerspective(...frustum(spec.tower)), camera.matrixWorldInverse).clone(),
        depth: null, low: noShot(), full: noShot(), sharp: 0, used: 0,
      };
    });
  }, [spec]);

  const { scene, material, depthMaterial } = useMemo(() => {
    sky.colorSpace = THREE.SRGBColorSpace;
    sky.generateMipmaps = false;
    sky.minFilter = THREE.LinearFilter;
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    blank.needsUpdate = true;
    const uniforms = {
      uMap: { value: Array.from({ length: ALL }, () => blank as THREE.Texture) },
      uDepth: { value: Array.from({ length: ALL }, () => blank as THREE.Texture) },
      uMatrix: { value: Array.from({ length: ALL }, () => new THREE.Matrix4()) },
      uWeight: { value: new Array<number>(ALL).fill(0) },
      uBlur: { value: new Array<number>(ALL).fill(0) },
      uSky: { value: sky },
      uBlank: { value: blank },
      uOpacity: { value: 0 },
      uPit: { value: 0 },
    };
    const vertexShader = /* glsl */ `
      varying vec3 vWorld;
      varying float vTree;
      void main() {
        vec4 p = vec4(position, 1.0);
        vTree = 0.0;
        #ifdef USE_INSTANCING
          vTree = 1.0;
          p = instanceMatrix * p;
        #endif
        vec4 w = modelMatrix * p;
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `;
    // the pictures are graded already: no tone mapping, no fog
    const material = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      transparent: true,
      toneMapped: false,
      fog: false,
      vertexShader,
      fragmentShader: /* glsl */ `
        uniform sampler2D uSky;
        uniform float uOpacity;
        uniform float uPit;
        varying vec3 vWorld;
        varying float vTree;
        ${PROJECT_GLSL}
        void main() {
          vec2 t = vec2(vWorld.x * ${Math.cos(SITE_YAW)} - vWorld.z * ${Math.sin(SITE_YAW)}, vWorld.x * ${Math.sin(SITE_YAW)} + vWorld.z * ${Math.cos(SITE_YAW)});
          if (vWorld.y < 1.5 && abs(t.x) < uPit * ${PIT[0].toFixed(1)} && abs(t.y) < uPit * ${PIT[1].toFixed(1)}) discard;
          vec4 s = vec4(0.0);
          ${Array.from({ length: MIX }, (_, i) => `{ vec4 c = slide(uMap[${i}], uDepth[${i}], uMatrix[${i}], uWeight[${i}], uBlur[${i}], vWorld); s += vec4(c.rgb * c.a, c.a); }`).join("\n          ")}
          vec4 b = slide(uMap[${MIX}], uDepth[${MIX}], uMatrix[${MIX}], uWeight[${MIX}], uBlur[${MIX}], vWorld);
          if (s.a + b.a <= 0.0) discard;
          // the one behind shows through where the others end
          float cover = s.a / max(${Array.from({ length: MIX }, (_, i) => `uWeight[${i}]`).join(" + ")}, 1e-9);
          vec3 c = s.a > 0.0 ? mix(s.rgb / s.a, b.rgb, b.a * (1.0 - smoothstep(0.0, 0.12, cover))) : b.rgb;
          // round the leaves a crown's ball catches the black shade under the tower: not the tree
          if (vTree > 0.5 && max(c.r, max(c.g, c.b)) < 0.006) discard;
          gl_FragColor = vec4(c, uOpacity);
          #include <colorspace_fragment>
        }
      `,
    });
    // distance from the picture's camera, for the test whether a point was visible from it
    const depthMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: vertexShader.replace("varying vec3 vWorld;", "varying float vW;").replace("vWorld = w.xyz;", "").replace("* w;", "* w; vW = gl_Position.w;"),
      fragmentShader: "varying float vW; void main() { gl_FragColor = vec4(vW, 0.0, 0.0, 1.0); }",
    });
    const scene = new THREE.Scene();
    for (const src of [near, far])
      src.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const c = new THREE.Mesh(m.geometry, material);
        c.frustumCulled = false;
        c.renderOrder = 1;
        scene.add(c);
      });
    const ball = new THREE.IcosahedronGeometry(1, 1);
    const inst = new THREE.InstancedMesh(ball, material, trees.length);
    const m4 = new THREE.Matrix4();
    trees.forEach(([x, z, y, s, k], i) => {
      const [cy, r, h] = CROWN[k] ?? CROWN[0];
      inst.setMatrixAt(i, m4.makeScale(r * s, h * s, r * s).setPosition(x, y + cy * s, z));
    });
    inst.frustumCulled = false;
    inst.renderOrder = 1;
    scene.add(inst);
    scene.traverse((o) => (o.raycast = () => {}));
    return { scene, material, depthMaterial };
  }, [near, far, sky, trees]);

  useLayoutEffect(() => {
    const g = group.current!;
    g.add(scene);
    return () => void g.remove(scene);
  }, [scene]);

  /** pictures on their way to the graphics card */
  const jobs = useRef<{ view: View; to: Shot; steps: (() => void)[]; drop: () => void }[]>([]);
  /** counts clean-ups: what was asked for before one is not wanted after it */
  const era = useRef(0);

  const forget = (full: boolean) => {
    era.current++;
    for (const j of jobs.current) j.drop();
    jobs.current = [];
    for (const v of views) {
      clear(v.full);
      v.sharp = 0;
      if (v.low.state === "loading") v.low.state = "idle";
      if (full) continue;
      clear(v.low);
      v.depth?.dispose();
      v.depth = null;
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => forget(true), [small]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => forget(false), [views]);

  const pool = useRef<ReturnType<typeof packers> | null>(null);
  useEffect(() => {
    if (!hd) return;
    const p = (pool.current = packers());
    return () => {
      p.end();
      pool.current = null;
    };
  }, [hd]);

  /** the full picture, packed */
  const loadPacked = (v: View) => {
    const to = v.full, n = String(v.index).padStart(3, "0"), asked = era.current;
    to.state = "loading";
    void Promise.all([pool.current!.get(`view-${n}`, false), v.index < spec.close.from ? pool.current!.get(`tower-${n}`, true) : undefined]).then(([view, tower]) => {
      if (asked !== era.current) return;
      if (!view || tower === null) return void (to.state = "missing");
      const map = packed(view, false), cut = tower ? packed(tower, true) : null;
      jobs.current.push({
        view: v,
        to,
        steps: [
          () => gl.initTexture(map),
          ...(cut ? [() => gl.initTexture(cut)] : []),
          () => {
            v.depth ??= depthOf(v);
            Object.assign(to, { map, tower: cut, state: "ready" });
          },
        ],
        drop: () => {
          map.dispose();
          cut?.dispose();
        },
      });
    });
  };

  const load = (v: View, to: Shot, size: "" | "-m" | "-s") => {
    to.state = "loading";
    const n = String(v.index).padStart(3, "0");
    const picture = async (file: string) => {
      const r = await fetch(`${DIR}/${file}.webp`);
      if (!r.ok) throw new Error(`${file}: ${r.status}`);
      return createImageBitmap(await r.blob(), { imageOrientation: "flipY", premultiplyAlpha: "premultiply" });
    };
    const asked = era.current;
    Promise.all([picture(`view-${n}${size}`), v.index < spec.close.from ? picture(`tower-${n}${size === "-s" ? size : ""}`) : null])
      .then((bitmaps) => {
        if (asked !== era.current) return bitmaps.forEach((b) => b?.close());
        const view = inStrips(gl, bitmaps[0]);
        const tower = bitmaps[1] && inStrips(gl, bitmaps[1]);
        jobs.current.push({
          view: v,
          to,
          steps: [
            ...view.steps,
            ...(tower?.steps ?? []),
            () => {
              v.depth ??= depthOf(v);
              Object.assign(to, { map: view.texture, tower: tower?.texture ?? null, state: "ready" });
            },
          ],
          drop: () => {
            view.texture.dispose();
            tower?.texture.dispose();
            bitmaps.forEach((b) => b?.close());
          },
        });
      })
      .catch(() => {
        if (asked === era.current) to.state = "missing"; // don't ask again
      });
  };

  /** what a picture's camera saw, how far away */
  const depthOf = (v: View) => {
    const rt = new THREE.WebGLRenderTarget(DEPTH, Math.round((DEPTH * spec.size[1]) / spec.size[0]), { type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const old = gl.getRenderTarget();
    const clear = gl.getClearColor(new THREE.Color()), alpha = gl.getClearAlpha();
    scene.overrideMaterial = depthMaterial;
    gl.setRenderTarget(rt);
    gl.setClearColor(0xffffff, 1);
    gl.clear();
    const visible = group.current!.visible;
    group.current!.remove(scene); // render the stand-ins alone
    gl.render(scene, v.camera);
    group.current!.add(scene);
    group.current!.visible = visible;
    scene.overrideMaterial = null;
    gl.setRenderTarget(old);
    gl.setClearColor(clear, alpha);
    return rt;
  };

  /** where the camera was a frame ago, and for how long it has been (nearly) still */
  const last = useMemo(() => ({ dir: new THREE.Vector3(0, 1, 0), dist: 1, calm: 0 }), []);
  const shown = useRef(0);
  const frame = useRef(0);
  const d = useMemo(() => new THREE.Vector3(), []);
  const centre = useMemo(() => new THREE.Vector3(...spec.target), [spec]);
  /** those along the intro flight, and those round the tower */
  const [flown, round] = useMemo(() => [views.slice(spec.flight.from), views.slice(0, spec.flight.from)], [views, spec]);
  useFrame(({ camera }, dt) => {
    const s = useStore.getState();
    const lv = levelById(s.levelId);
    const below = (s.phase === "floor" || s.phase === "unit") && !!lv && lv.elevation < 0;
    const high = camera.position.y;
    frame.current++;
    const u = material.uniforms;

    // the pictures taken nearest to where the visitor is, by direction from the tower and by
    // distance; during the intro those it ends on
    d.copy(camera.position).sub(centre);
    const dist = d.length();
    if (s.phase === "splash" || s.phase === "descent") d.copy(views[0].dir).multiplyScalar(views[0].dist);
    const away = Math.max(d.length(), 60);
    d.normalize();
    const speed = Math.max(d.angleTo(last.dir), Math.abs(Math.log(away / last.dist))) / Math.max(dt, 1e-3);
    last.dir.copy(d);
    last.dist = away;
    last.calm = speed > MOVING ? 0 : last.calm + dt;
    const calm = last.calm > 0.15;

    const flying = s.phase === "splash" || s.phase === "descent";
    const busyFlight = s.phase === "descent" && high < QUIET;
    // a step or two a frame (some 3 ms); unpacked full pictures wait while the camera moves
    for (let i = busyFlight ? 0 : s.phase === "splash" ? 2 : 1; i > 0; i--) {
      const at = jobs.current.findIndex((j) => (hd && s.phase !== "descent") || (!hd && calm) || j.to === j.view.low);
      if (at < 0) break;
      const job = jobs.current[at];
      job.steps.shift()!();
      if (!job.steps.length) jobs.current.splice(at, 1);
    }
    for (const v of views) if (v.full.state === "ready" && v.sharp < 1) {
      v.sharp = Math.min(1, v.sharp + dt / 0.3);
      if (hd && v.sharp === 1) clear(v.low); // done standing in
    }

    if (!flying && flown.some((v) => v.full.state === "ready" || v.low.state === "ready"))
      for (const v of flown) {
        // the flight is over for good
        clear(v.full);
        clear(v.low);
        v.depth?.dispose();
        v.depth = null;
      }

    const order = round
      .map((v) => ({ v, a: v.dir.angleTo(d), off: 0.35 * Math.abs(Math.log(away / v.dist)) }))
      .sort((a, b) => a.a + a.off - b.a - b.off);
    const towers = order.filter((o) => o.v.index < spec.close.from);
    const level = order.filter((o) => o.v.dir.y < 0.3 && o.v.index < spec.close.from);
    if (!busyFlight && (dist < 8000 || s.phase === "descent")) {
      const loading = (k: "low" | "full") => views.filter((v) => v[k].state === "loading").length;
      // the small ones, nearest first, till they are all there
      const first = order.slice(0, keepLow);
      // the flight's come first while it is still to come, in full size as soon as they can
      if (flying) first.splice(2, 0, ...flown.map((v) => ({ v, a: 0, off: 0 })));
      for (let free = 4 - loading("low"), i = 0; free > 0 && i < first.length; i++)
        if (first[i].v.low.state === "idle" && first[i].v.full.state !== "ready") {
          load(first[i].v, first[i].v.low, "-s");
          free--;
        }
      for (const { v } of order.slice(keepLow + 8))
        if (v.low.state === "ready" && v.full.state !== "ready") {
          clear(v.low);
          v.depth?.dispose();
          v.depth = null;
        }

      const line = order.map((o) => o.v);
      if (flying) line.splice(1, 0, ...flown);
      if (hd && pool.current && s.phase !== "descent" && order.slice(0, 4).every((o) => shot(o.v) || o.v.low.state === "missing"))
        for (let free = pool.current.n + 1 - loading("full"), i = 0; free > 0 && i < line.length; i++)
          if (line[i].full.state === "idle") {
            loadPacked(line[i]);
            free--;
          }

      const wanted = hd ? [] : [...new Set([...order.slice(0, 2), ...level.slice(0, 1), ...towers.slice(0, 2), ...order.slice(2)].map((o) => o.v))].slice(0, keep - 2);
      let busy = loading("full");
      for (const v of wanted) {
        v.used = frame.current;
        if (calm && busy < 2 && v.full.state === "idle") {
          load(v, v.full, small ? "-m" : "");
          busy++;
        }
      }
      // the camera has moved on from these before they were up: make way for the ones it needs now
      jobs.current = jobs.current.filter((j) => {
        if (hd || j.to === j.view.low || j.view.used === frame.current) return true;
        j.drop();
        j.to.state = "idle";
        return false;
      });
      // let go of the full pictures looked at longest ago
      const held = views.filter((v) => v.full.state === "ready").sort((a, b) => a.used - b.used);
      for (const v of held.slice(0, Math.max(0, held.length - keep))) {
        clear(v.full);
        v.sharp = 0;
      }
    }
    let ready = order.filter((o) => shot(o.v)).slice(0, MIX);
    weigh(ready, u.uWeight.value);
    let behind = level.find((o) => shot(o.v));
    if (flying) {
      // between two pictures of the flight the lower one takes over from the higher, which keeps
      // showing what lies outside it
      const path = [...flown, views[0]].filter((v) => shot(v)).map((v) => ({ v, a: 0, off: 0 }));
      const far = (o: { v: View }) => Math.log(o.v.camera.position.distanceTo(centre));
      const here = Math.log(dist);
      let i = 0;
      while (i < path.length - 2 && far(path[i + 1]) > here) i++;
      const [upper, lower] = [path[i], path[i + 1]];
      if (upper && lower) {
        const k = THREE.MathUtils.smoothstep((far(upper) - here) / Math.max(far(upper) - far(lower), 1e-6), 0, 1);
        ready = [upper, lower];
        u.uWeight.value.splice(0, MIX, Math.max(1 - k, 1e-3), Math.max(k, 1e-3), 0);
        behind = path[Math.max(i - 1, 0)];
      }
    }
    u.uWeight.value[MIX] = behind ? 1 : 0;
    if (behind) ready[MIX] = behind;
    for (let i = 0; i < ALL; i++) {
      const o = ready[i];
      u.uMap.value[i] = o ? shot(o.v)!.map : u.uBlank.value;
      u.uDepth.value[i] = o ? o.v.depth!.texture : u.uBlank.value;
      u.uBlur.value[i] = o ? blur(o.v) : 0;
      if (o) u.uMatrix.value[i].copy(o.v.matrix);
    }

    const tu = photoTower.uniforms;
    const readyTowers = towers.filter((o) => shot(o.v)).slice(0, MIX);
    weigh(readyTowers, tu.uTWeight.value);
    for (let i = 0; i < MIX; i++) {
      const o = readyTowers[i];
      tu.uTMap.value[i] = o ? shot(o.v)!.tower! : u.uBlank.value;
      tu.uTBlur.value[i] = o ? blur(o.v) : 0;
      if (o) {
        tu.uTMatrix.value[i].copy(o.v.towerMatrix);
        tu.uTEye.value[i].copy(o.v.camera.position);
      }
    }

    u.uPit.value = THREE.MathUtils.damp(u.uPit.value, below ? 1 : 0, 5, Math.min(dt, 0.1));
    if (u.uPit.value < 0.01) u.uPit.value = 0;
    pit.current!.visible = u.uPit.value > 0 && photo.value > 0;
    pit.current!.scale.set(u.uPit.value, 1, u.uPit.value);

    const want = ready.length ? 1 - THREE.MathUtils.smoothstep(high, FADE[1], FADE[0]) : 0;
    shown.current = THREE.MathUtils.damp(shown.current, want, flying ? 25 : 5, Math.min(dt, 0.1));
    if (Math.abs(shown.current - want) < 0.004) shown.current = want;
    const o = shown.current;
    u.uOpacity.value = o;
    material.depthWrite = o > 0.5;
    group.current!.visible = o > 0;
    photo.value = o;
    tu.uTPhoto.value = o;
    if (live.current) live.current.visible = o < 1;
  });

  return (
    <>
      <group ref={group} visible={false} />
      <group rotation={[0, SITE_YAW, 0]}>
        <mesh ref={pit} position={[0, -PIT[2] / 2 - 0.1, 0]} visible={false} raycast={() => null}>
          <boxGeometry args={[PIT[0] * 2, PIT[2], PIT[1] * 2]} />
          <meshBasicMaterial color="#39342f" side={THREE.BackSide} transparent />
        </mesh>
      </group>
      <PhotoSky map={sky} />
    </>
  );
}

/** How much each picture counts, nearest first, the nearest by far the most (two at once look like a double image): the last fades to nothing before another takes its place. */
function weigh(ready: { a: number; off: number }[], out: number[]) {
  const base = Math.min(...ready.map((o) => o.off));
  const a = ready.map((o) => o.a + o.off - base);
  for (let i = 0; i < MIX; i++)
    out[i] = i >= ready.length ? 0 : i === MIX - 1 ? 1e-5 : Math.pow(1 / (a[i] + 0.004), 4) * (ready.length < MIX ? 1 : Math.pow(1 - Math.min(a[i] / Math.max(a[MIX - 1], 1e-6), 1), 2) + 1e-5);
}

/** left, right, top, bottom, near, far of a picture's lens, for Matrix4.makePerspective */
function frustum({ fov, size }: { fov: number; size: [number, number] }): [number, number, number, number, number, number] {
  const h = 5 * Math.tan((fov * Math.PI) / 360), w = (h * size[0]) / size[1];
  return [-w, w, h, -h, 5, 30000];
}

const nothing = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
nothing.needsUpdate = true;

/**
 * The pictures of the tower, for the shaders of its live materials (tower/materials.ts, GlbTower).
 * towerSlides(p, n): the tower as rendered at world point p with normal n, display colour already
 * turned linear; a = how much to trust it (0 where no picture shows that spot).
 */
export const photoTower = {
  uniforms: {
    uTMap: { value: Array.from({ length: MIX }, () => nothing as THREE.Texture) },
    uTMatrix: { value: Array.from({ length: MIX }, () => new THREE.Matrix4()) },
    uTEye: { value: Array.from({ length: MIX }, () => new THREE.Vector3()) },
    uTWeight: { value: new Array<number>(MIX).fill(0) },
    uTBlur: { value: new Array<number>(MIX).fill(0) },
    uTPhoto: { value: 0 },
  },
  glsl: /* glsl */ `
    uniform sampler2D uTMap[${MIX}];
    uniform mat4 uTMatrix[${MIX}];
    uniform vec3 uTEye[${MIX}];
    uniform float uTWeight[${MIX}];
    uniform float uTBlur[${MIX}];
    uniform float uTPhoto;
    vec4 towerSlide(sampler2D map, mat4 m, vec3 eye, float weight, float soft, vec3 p, vec3 n) {
      if (weight <= 0.0) return vec4(0.0);
      vec4 c = m * vec4(p, 1.0);
      vec2 q = c.xy / c.w * 0.5 + 0.5;
      if (c.w <= 0.0 || min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y)) < 0.0) return vec4(0.0);
      vec4 t = texture2D(map, q, soft); // premultiplied
      // a face that camera hardly saw tells little
      float facing = smoothstep(0.0, 0.2, dot(n, normalize(eye - p)));
      return t * weight * max(facing, 0.001);
    }
    vec4 towerSlides(vec3 p, vec3 n) {
      vec4 s = vec4(0.0);
      ${Array.from({ length: MIX }, (_, i) => `s += towerSlide(uTMap[${i}], uTMatrix[${i}], uTEye[${i}], uTWeight[${i}], uTBlur[${i}], p, n);`).join("\n      ")}
      float total = ${Array.from({ length: MIX }, (_, i) => `uTWeight[${i}]`).join(" + ")};
      return s.a > 1e-6 ? vec4(s.rgb / s.a, uTPhoto * smoothstep(0.0, 0.0005, s.a / max(total, 1e-6))) : vec4(0.0);
    }
  `,
};

/** How far the pictures have taken over from the live city, 0..1 (GlbTower hides its own plaza under them). */
export const photo = { value: 0 };

/** The pictures' sky, over the live one. */
function PhotoSky({ map }: { map: THREE.Texture }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        transparent: true,
        toneMapped: false,
        fog: false,
        uniforms: { uMap: { value: map }, uOpacity: { value: 0 } },
        vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform float uOpacity;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            d.y = max(d.y, 0.0); // haze all the way down
            vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5);
            gl_FragColor = vec4(textureLod(uMap, uv, 0.0).rgb, uOpacity);
            #include <colorspace_fragment>
          }
        `,
      }),
    [map],
  );
  useFrame(({ camera }) => {
    ref.current!.position.copy(camera.position);
    ref.current!.visible = photo.value > 0;
    mat.uniforms.uOpacity.value = photo.value;
  });
  return (
    <mesh ref={ref} material={mat} rotation={[0, SITE_YAW, 0]} renderOrder={-9} frustumCulled={false} visible={false} raycast={() => null}>
      <sphereGeometry args={[7000, 64, 32]} />
    </mesh>
  );
}
