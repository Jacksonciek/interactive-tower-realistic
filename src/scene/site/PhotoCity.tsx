"use client";

// The city as photoreal path-traced pictures (npm run city-views, blender/photo_city.py).
// Cycles rendered the surroundings from rings of cameras round the tower. Here each picture is
// projected, like a slide, from the camera it was taken with onto a plain 3D copy of the city
// (the stand-ins), mixing the pictures taken nearest to where the visitor is looking from. From
// one of those cameras the screen shows the picture itself; in between, the stand-ins give the
// right parallax. The tower has pictures of its own, taken with its LEDs off: its live
// materials take their glass and daylight from them and light the LEDs on top (photoTower).
//
// Pictures load as they are needed, nearest first, and a few stay on the graphics card.
// High up (the intro flight) the live city takes over. The ground opens over a basement.

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF, useTexture } from "@react-three/drei";
import { DRACO_PATH, SITE_YAW } from "@/config";
import { useStore } from "@/lib/store";
import { levelById } from "@/data/floors";

const DIR = "/renders/city";
const NEAR_URL = `${DIR}/city-near.glb`, FAR_URL = `${DIR}/city-far.glb`, PHOTO_SKY_URL = `${DIR}/sky.webp`;
/** pictures mixed at once */
const MIX = 3;
/** and one that looks to the horizon, behind them, for what they leave out */
const ALL = MIX + 1;
/** the pictures take over from the live city between these heights (metres) */
const FADE = [900, 520] as const;
const DEPTH = 1024;
/** half the opening in the ground over a basement, tower space, and how deep it goes */
const PIT = [28.6, 20.4, 9] as const;

type Spec = { target: [number, number, number]; fov: number; size: [number, number]; tower: { fov: number; size: [number, number] }; /** the last views, from index `from`: close by, with a lens of their own and no picture of the tower */ close: { from: number; target: [number, number, number]; fov: number }; views: [number, number, number][] };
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
  map: THREE.Texture | null;
  /** the tower alone, cut out, through its own narrower lens */
  tower: THREE.Texture | null;
  towerMatrix: THREE.Matrix4;
  depth: THREE.WebGLRenderTarget | null;
  state: "idle" | "loading" | "ready";
  used: number;
};

// crowns as squashed balls: [centre height, radius, half height] of a tree of scale 1
const CROWN: [number, number, number][] = [[7.2, 6.8, 2.9], [7.6, 5.9, 3.2], [6.4, 3.8, 3.6], [7.4, 3.2, 4.3], [8.4, 2.9, 1.5]];

const PROJECT_GLSL = /* glsl */ `
  uniform sampler2D uMap[${ALL}];
  uniform sampler2D uDepth[${ALL}];
  uniform mat4 uMatrix[${ALL}];
  uniform float uWeight[${ALL}];
  // (colour, how much this picture says about the point)
  vec4 slide(sampler2D map, sampler2D depth, mat4 m, float weight, vec3 p) {
    if (weight <= 0.0) return vec4(0.0);
    vec4 c = m * vec4(p, 1.0);
    vec3 q = c.xyz / c.w * 0.5 + 0.5;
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
    return vec4(texture2D(map, q.xy).rgb, weight * inside * mix(0.0004, 1.0, seen));
  }
`;

export default function PhotoCity({ data, live }: { data: PhotoData; live: React.RefObject<THREE.Group | null> }) {
  const { spec, trees } = data;
  const mobile = useStore((s) => s.mobile);
  const gl = useThree((s) => s.gl);
  const near = useGLTF(NEAR_URL, DRACO_PATH);
  const far = useGLTF(FAR_URL, DRACO_PATH);
  const sky = useTexture(PHOTO_SKY_URL);
  const group = useRef<THREE.Group>(null);
  const keep = mobile ? 6 : 8;
  const pit = useRef<THREE.Mesh>(null);

  const views = useMemo<View[]>(() => {
    const target = new THREE.Vector3(...spec.target);
    const lens = new THREE.Matrix4();
    return spec.views.map((p, index) => {
      const close = index >= spec.close.from;
      const camera = new THREE.PerspectiveCamera(close ? spec.close.fov : spec.fov, spec.size[0] / spec.size[1], close ? 1 : 5, 30000);
      camera.position.set(...p);
      if (close) camera.lookAt(...spec.close.target);
      else camera.lookAt(target);
      camera.updateMatrixWorld();
      return {
        index, camera, dir: camera.position.clone().sub(target).normalize(), dist: camera.position.distanceTo(target),
        matrix: new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        map: null, tower: null, towerMatrix: lens.multiplyMatrices(lens.makePerspective(...frustum(spec.tower)), camera.matrixWorldInverse).clone(),
        depth: null, state: "idle", used: 0,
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
          ${Array.from({ length: MIX }, (_, i) => `{ vec4 c = slide(uMap[${i}], uDepth[${i}], uMatrix[${i}], uWeight[${i}], vWorld); s += vec4(c.rgb * c.a, c.a); }`).join("\n          ")}
          vec4 b = slide(uMap[${MIX}], uDepth[${MIX}], uMatrix[${MIX}], uWeight[${MIX}], vWorld);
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

  useEffect(
    () => () => {
      for (const v of views) {
        v.map?.dispose();
        v.tower?.dispose();
        v.depth?.dispose();
        Object.assign(v, { map: null, tower: null, depth: null, state: "idle" });
      }
    },
    [views],
  );

  const load = (v: View) => {
    v.state = "loading";
    const n = String(v.index).padStart(3, "0");
    const picture = async (file: string) => {
      const r = await fetch(`${DIR}/${file}.webp`);
      if (!r.ok) throw new Error(`${file}: ${r.status}`);
      const t = new THREE.Texture(await createImageBitmap(await r.blob(), { imageOrientation: "flipY", premultiplyAlpha: "premultiply" }));
      t.flipY = false; // the bitmap is flipped already
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      t.needsUpdate = true;
      return t;
    };
    Promise.all([picture(`view-${n}${mobile ? "-m" : ""}`), v.index < spec.close.from ? picture(`tower-${n}`) : null])
      .then(([t, tower]) => {
        // what this camera saw, how far away
        const rt = new THREE.WebGLRenderTarget(DEPTH, Math.round((DEPTH * spec.size[1]) / spec.size[0]), { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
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
        gl.initTexture(t);
        if (tower) gl.initTexture(tower);
        v.map = t;
        v.tower = tower;
        v.depth = rt;
        v.state = "ready";
      })
      .catch(() => {
        v.state = "idle";
        v.used = Infinity; // not there: don't ask again
      });
  };

  const shown = useRef(0);
  const frame = useRef(0);
  const d = useMemo(() => new THREE.Vector3(), []);
  const centre = useMemo(() => new THREE.Vector3(...spec.target), [spec]);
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
    const order = views
      .filter((v) => v.used !== Infinity)
      .map((v) => ({ v, a: v.dir.angleTo(d), off: 0.35 * Math.abs(Math.log(away / v.dist)) }))
      .sort((a, b) => a.a + a.off - b.a - b.off);
    const towers = order.filter((o) => o.v.index < spec.close.from);
    const level = order.filter((o) => o.v.dir.y < 0.3 && o.v.index < spec.close.from);
    if (dist < 8000) {
      const wanted = [...new Set([...[...order.slice(0, 2), ...level.slice(0, 1)].map((o) => o.v), ...order.flatMap((o, i) => [o.v, ...(towers[i] ? [towers[i].v] : [])])])].slice(0, keep - 2);
      let busy = views.filter((v) => v.state === "loading").length;
      for (const v of wanted) {
        v.used = frame.current;
        if (busy < 2 && v.state === "idle") {
          load(v);
          busy++;
        }
      }
      // let go of the pictures looked at longest ago
      const held = views.filter((v) => v.state === "ready").sort((a, b) => a.used - b.used);
      for (const v of held.slice(0, Math.max(0, held.length - keep))) {
        v.map!.dispose();
        v.tower?.dispose();
        v.depth!.dispose();
        Object.assign(v, { map: null, tower: null, depth: null, state: "idle", used: 0 });
      }
    }
    const ready = order.filter((o) => o.v.state === "ready").slice(0, MIX);
    weigh(ready, u.uWeight.value);
    const behind = level.find((o) => o.v.state === "ready");
    u.uWeight.value[MIX] = behind ? 1 : 0;
    if (behind) ready[MIX] = behind;
    for (let i = 0; i < ALL; i++) {
      const o = ready[i];
      u.uMap.value[i] = o ? o.v.map : u.uBlank.value;
      u.uDepth.value[i] = o ? o.v.depth!.texture : u.uBlank.value;
      if (o) u.uMatrix.value[i].copy(o.v.matrix);
    }

    const tu = photoTower.uniforms;
    const readyTowers = towers.filter((o) => o.v.state === "ready").slice(0, MIX);
    weigh(readyTowers, tu.uTWeight.value);
    for (let i = 0; i < MIX; i++) {
      const o = readyTowers[i];
      tu.uTMap.value[i] = o ? o.v.tower! : u.uBlank.value;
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
    shown.current = THREE.MathUtils.damp(shown.current, want, 5, Math.min(dt, 0.1));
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

/** How much each picture counts, nearest first: the last fades to nothing before another takes its place. */
function weigh(ready: { a: number; off: number }[], out: number[]) {
  const base = Math.min(...ready.map((o) => o.off));
  const a = ready.map((o) => o.a + o.off - base);
  for (let i = 0; i < MIX; i++)
    out[i] = i >= ready.length ? 0 : i === MIX - 1 ? 1e-5 : Math.pow(1 / (a[i] + 0.004), 2) * (ready.length < MIX ? 1 : Math.pow(1 - Math.min(a[i] / Math.max(a[MIX - 1], 1e-6), 1), 2) + 1e-5);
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
    uTPhoto: { value: 0 },
  },
  glsl: /* glsl */ `
    uniform sampler2D uTMap[${MIX}];
    uniform mat4 uTMatrix[${MIX}];
    uniform vec3 uTEye[${MIX}];
    uniform float uTWeight[${MIX}];
    uniform float uTPhoto;
    vec4 towerSlide(sampler2D map, mat4 m, vec3 eye, float weight, vec3 p, vec3 n) {
      if (weight <= 0.0) return vec4(0.0);
      vec4 c = m * vec4(p, 1.0);
      vec2 q = c.xy / c.w * 0.5 + 0.5;
      if (c.w <= 0.0 || min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y)) < 0.0) return vec4(0.0);
      vec4 t = texture2D(map, q); // premultiplied
      // a face that camera hardly saw tells little
      float facing = smoothstep(0.0, 0.2, dot(n, normalize(eye - p)));
      return t * weight * max(facing, 0.001);
    }
    vec4 towerSlides(vec3 p, vec3 n) {
      vec4 s = vec4(0.0);
      ${Array.from({ length: MIX }, (_, i) => `s += towerSlide(uTMap[${i}], uTMatrix[${i}], uTEye[${i}], uTWeight[${i}], p, n);`).join("\n      ")}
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
