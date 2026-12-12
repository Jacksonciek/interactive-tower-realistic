"use client";

// A facility floor as an architect's model on a beige table: slab, floor finishes, walls cut
// at chest height with their tops inked in, and the furniture of each room (furnish.ts).
// It arrives out of the tower in clay and is then given its colours (View).
// Once there it stands still, so a picture is drawn only when something changes (frameloop "demand")
// and the shadows once per floor. The canvas is made while the visitor looks at the tower and kept.

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import gsap from "gsap";
import { useStore } from "@/lib/store";
import type { FacilityPlan as Plan, Room, RoomUse } from "@/data/facilityPlans";
import { SITE_YAW } from "@/config";
import { CLAY, SLAB_TOP } from "@/scene/unit/unitShape";
import { PLAN_CX, PLAN_CY, TOWER_VIEW } from "@/scene/tower/geometry";
import { furnish, type Part, type Shape } from "./furnish";

const WALL = 1.7;
const THICK = 0.2;
const DOOR = 2.2;
const FOV = 28;
/** seconds from the click till the tower's camera has reached the floor (CameraRig) */
const ARRIVE = 1.4;

/** one visit to a floor: from the tower or from another plan, when, and how high it is */
export type Show = { tower: boolean; at: number; elevation: number };
/** the tower may turn beige; the plan is in its place */
export type PlanStage = "wash" | "landed";

/** the sweep that turns the clay into colours: where it is, and where it starts and ends (metres, along SWEEP_GLSL) */
const sweepAt = { value: 0 };
const SWEEP = [-42, 46] as const;
/** put into every material of the model; one function, so they can share their shaders */
function swept(sh: THREE.WebGLProgramParametersWithUniforms) {
  sh.uniforms.uSweep = sweepAt;
  sh.uniforms.uClay = CLAY_COLOUR;
  sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAlong;").replace(
    "#include <project_vertex>",
    /* glsl */ `#include <project_vertex>
    vec4 sweepP = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      sweepP = instanceMatrix * sweepP;
    #endif
    sweepP = modelMatrix * sweepP;
    vAlong = sweepP.x * 0.9 + sweepP.z * 0.35 + sweepP.y * 0.6;`,
  );
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vAlong;\nuniform float uSweep;\nuniform vec3 uClay;")
    .replace("#include <color_fragment>", "#include <color_fragment>\nfloat done = 1.0 - smoothstep(uSweep - 4.0, uSweep, vAlong);\ndiffuseColor.rgb = mix(uClay, diffuseColor.rgb, done);")
    // a warm line of light runs along its edge
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.62, 0.3) * pow(4.0 * done * (1.0 - done), 2.0) * 0.45;");
}
const CLAY_COLOUR = { value: new THREE.Color(CLAY) };

type Finish = "tile" | "wood" | "carpet" | "concrete" | "deck" | "grass" | "mosaic" | "rubber";
const FINISH: Record<RoomUse, Finish> = {
  core: "tile", parking: "concrete", ev: "concrete", ramp: "concrete", dropoff: "concrete", shop: "wood", dining: "wood", lounge: "carpet", reception: "tile",
  bar: "wood", banquet: "carpet", meeting: "carpet", theatre: "carpet", office: "carpet", kitchen: "tile", storage: "concrete", atrium: "tile", pool: "mosaic",
  jacuzzi: "deck", deck: "deck", garden: "grass", gym: "rubber", yoga: "wood", lockers: "tile", sauna: "deck", toilets: "tile", play: "rubber",
};

type Ctx = CanvasRenderingContext2D;
const N = 256;
function fill(c: Ctx, colour: string) {
  c.fillStyle = colour;
  c.fillRect(0, 0, N, N);
}
function joints(c: Ctx, k: number, colour: string) {
  c.fillStyle = colour;
  for (let i = 0; i < k; i++) {
    c.fillRect((i * N) / k, 0, 2, N);
    c.fillRect(0, (i * N) / k, N, 2);
  }
}
function speckle(c: Ctx, k: number, strength: number) {
  for (let i = 0; i < k; i++) {
    c.fillStyle = `rgba(${Math.random() < 0.5 ? "0,0,0" : "255,255,255"},${Math.random() * strength})`;
    c.fillRect(Math.random() * N, Math.random() * N, 2, 2);
  }
}
function planks(c: Ctx, k: number, colours: string[]) {
  for (let i = 0; i < k; i++) {
    const y = (i * N) / k;
    c.fillStyle = colours[(i * 7) % colours.length];
    c.fillRect(0, y, N, N / k);
    c.fillStyle = "rgba(60,35,15,.28)";
    c.fillRect(0, y, N, 1.5);
    c.fillRect(((i * 0.37) % 1) * N, y, 1.5, N / k);
  }
}

/** floor finishes, painted once on small canvases: metres one picture covers, painter */
const PAINT: Record<Finish, [number, (c: Ctx) => void]> = {
  tile: [2.4, (c) => (fill(c, "#e7e0d4"), joints(c, 2, "#cfc6b7"), speckle(c, 500, 0.035))],
  wood: [2.4, (c) => planks(c, 8, ["#c39a6b", "#b88d5e", "#cba477", "#bd9365"])],
  deck: [2.4, (c) => planks(c, 12, ["#a87a50", "#9d7048", "#b28459"])],
  carpet: [2, (c) => (fill(c, "#b7b0a6"), speckle(c, 5000, 0.09))],
  concrete: [5, (c) => (fill(c, "#b3b4b1"), speckle(c, 2500, 0.05))],
  grass: [3, (c) => (fill(c, "#93a96c"), speckle(c, 6000, 0.13))],
  mosaic: [1.2, (c) => (fill(c, "#7cc6d6"), joints(c, 8, "#a5dbe5"))],
  rubber: [2, (c) => (fill(c, "#7f8789"), speckle(c, 1800, 0.12))],
};

type PinLayer = React.RefObject<HTMLDivElement | null>;
type Props = { show: Show | null; onStage: (s: PlanStage) => void; plan: Plan; level: number; accent: string; selected: number | null; onSelect: (i: number | null) => void };

export default function FacilityPlan(props: Props) {
  const pins = useRef<HTMLDivElement>(null);
  return (
    <>
      <Canvas
        className="facility__canvas"
        frameloop="demand"
        dpr={[1, 2]}
        camera={{ fov: FOV, near: 1, far: 600 }}
        shadows="percentage"
        gl={{ antialias: true, alpha: true }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.NeutralToneMapping;
          gl.shadowMap.autoUpdate = false;
          gl.shadowMap.needsUpdate = true;
        }}
        onPointerMissed={() => props.onSelect(null)}
      >
        <hemisphereLight args={["#fff6ea", "#c9b79e", 1.9]} />
        <directionalLight
          position={[-34, 58, 30]}
          intensity={2.3}
          color="#fff0da"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-42}
          shadow-camera-right={42}
          shadow-camera-top={42}
          shadow-camera-bottom={-42}
          shadow-camera-far={160}
          shadow-bias={-0.0006}
          shadow-normalBias={0.05}
        />
        <Model {...props} pins={pins} />
      </Canvas>
      <div ref={pins} className="facility__pins">
        {props.plan.rooms.map((r, i) => (
          <button key={`${props.level}${r.name}`} className={`facility__pin${props.selected === i ? " is-on" : ""}`} onClick={() => props.onSelect(props.selected === i ? null : i)} aria-label={r.name}>
            {i + 1}
            <span>{r.name}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Model({ show, onStage, plan, level, accent, selected, onSelect, pins }: Props & { pins: PinLayer }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const body = useRef<THREE.Group>(null);

  // the middle of everything on the floor stands at the origin
  const box = useMemo(() => {
    const b = new THREE.Box2();
    for (const [x, y] of plan.outline) b.expandByPoint(new THREE.Vector2(x, y));
    for (const { at: [x, y, w, d] } of plan.rooms) b.expandByPoint(new THREE.Vector2(x, y)).expandByPoint(new THREE.Vector2(x + w, y + d));
    return b;
  }, [plan]);
  const centre = useMemo(() => box.getCenter(new THREE.Vector2()), [box]);

  const slab = useMemo(() => {
    const shape = new THREE.Shape(plan.outline.map(([x, y]) => new THREE.Vector2(x, -y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false });
    return g.rotateX(-Math.PI / 2).translate(0, -0.62, 0);
  }, [plan]);
  useEffect(() => () => slab.dispose(), [slab]);

  const parts = useMemo(() => [...walls(plan), ...furnish(plan.rooms, level)], [plan, level]);

  const textures = useMemo(() => {
    const made = new Map<Finish, THREE.Texture>();
    for (const r of plan.rooms) {
      const f = FINISH[r.use];
      if (made.has(f)) continue;
      const c = document.createElement("canvas");
      c.width = c.height = N;
      PAINT[f][1](c.getContext("2d")!);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      made.set(f, t);
    }
    return made;
  }, [plan]);
  useEffect(() => () => textures.forEach((t) => t.dispose()), [textures]);

  useLayoutEffect(() => {
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [gl, invalidate, parts, slab]);

  return (
    <>
      <Pins layer={pins} plan={plan} centre={centre} />
      <group ref={body} position={[-centre.x, 0, -centre.y]}>
        <mesh geometry={slab} receiveShadow castShadow>
          <meshStandardMaterial onBeforeCompile={swept} color="#ddd4c5" roughness={0.95} />
        </mesh>
        {plan.rooms.map((r, i) => (
          <Floor
            key={`${level}${r.name}`}
            room={r}
            map={textures.get(FINISH[r.use])!}
            accent={accent}
            active={selected === i}
            dim={selected !== null && selected !== i}
            onClick={() => onSelect(selected === i ? null : i)}
          />
        ))}
        {(["box", "cyl", "ball"] as Shape[]).flatMap((shape) =>
          [false, true].map((clear) => <Pieces key={`${shape}${clear}`} shape={shape} clear={clear} all={parts} />),
        )}
      </group>
      {/* after the model, which it moves as it arrives */}
      <View plan={plan} box={box} centre={centre} selected={selected} show={show} body={body} onStage={onStage} />
    </>
  );
}

/** keeps the numbers (plain buttons over the canvas) above their rooms */
function Pins({ layer, plan, centre }: { layer: PinLayer; plan: Plan; centre: THREE.Vector2 }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    plan.rooms.forEach(({ at: [x, y, w, d] }, i) => {
      const el = layer.current?.children[i] as HTMLElement | undefined;
      if (!el) return;
      v.set(x + w / 2 - centre.x, WALL + 0.9, y + d / 2 - centre.y).project(camera);
      el.style.transform = `translate(-50%, -50%) translate(${(((v.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - v.y) / 2) * size.height).toFixed(1)}px)`;
    });
  });
  return null;
}

/** one room's floor, its finish in true size; the chosen room glows in the zone's colour */
function Floor({ room, map, accent, active, dim, onClick }: { room: Room; map: THREE.Texture; accent: string; active: boolean; dim: boolean; onClick: () => void }) {
  const [x, y, w, d] = room.at;
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    const m = PAINT[FINISH[room.use]][0];
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / m, (uv.getY(i) * d) / m);
    return g;
  }, [w, d, room.use]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      geometry={geometry}
      position={[x + w / 2, 0.005, y + d / 2]}
      receiveShadow
      onClick={(e) => {
        // the end of a drag is not a click
        if (e.delta > 4) return;
        e.stopPropagation();
        onClick();
      }}
    >
      <meshStandardMaterial onBeforeCompile={swept} map={map} roughness={0.85} color={dim ? "#b9b2a8" : "#ffffff"} emissive={accent} emissiveIntensity={active ? 0.4 : 0} />
    </mesh>
  );
}

/** walls with their doorways, cut at WALL, the cut inked dark as on a drawing */
function walls({ rooms }: Plan): Part[] {
  const out: Part[] = [];
  const wall = (x0: number, z0: number, x1: number, z1: number, door: boolean) => {
    const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const len = along ? x1 - x0 : z1 - z0;
    const piece = (from: number, to: number) => {
      const l = to - from + THICK, c = (from + to) / 2;
      const p = (y: number): [number, number, number] => (along ? [x0 + c, y, z0] : [x0, y, z0 + c]);
      const s = (h: number): [number, number, number] => (along ? [l, h, THICK] : [THICK, h, l]);
      out.push({ shape: "box", p: p(0), s: s(WALL), r: 0, c: "#f4eee3" }, { shape: "box", p: p(WALL), s: s(0.05), r: 0, c: "#4a3f36" });
    };
    if (!door) return piece(0, len);
    piece(0, (len - DOOR) / 2);
    piece((len + DOOR) / 2, len);
  };
  for (const { at: [x, z, w, d], doors } of rooms) {
    if (!doors) continue;
    wall(x, z, x + w, z, doors.includes("n"));
    wall(x, z + d, x + w, z + d, doors.includes("s"));
    wall(x, z, x, z + d, doors.includes("w"));
    wall(x + w, z, x + w, z + d, doors.includes("e"));
  }
  return out;
}

function Pieces({ shape, clear, all }: { shape: Shape; clear: boolean; all: Part[] }) {
  const gl = useThree((s) => s.gl);
  // pieces are one metre big and stand on the ground
  const mesh = useMemo(() => {
    const parts = all.filter((p) => p.shape === shape && !!p.clear === clear);
    if (!parts.length) return null;
    const g = shape === "box" ? new THREE.BoxGeometry(1, 1, 1) : shape === "cyl" ? new THREE.CylinderGeometry(0.5, 0.5, 1, 24) : new THREE.SphereGeometry(0.5, 16, 12);
    g.translate(0, 0.5, 0);
    const material = new THREE.MeshStandardMaterial({ roughness: clear ? 0.15 : 0.8, transparent: clear, opacity: clear ? 0.55 : 1, depthWrite: !clear });
    material.onBeforeCompile = swept;
    const mesh = new THREE.InstancedMesh(g, material, parts.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    parts.forEach((p, i) => {
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(...p.p), q.setFromAxisAngle(up, p.r), new THREE.Vector3(...p.s)));
      mesh.setColorAt(i, c.set(p.c));
    });
    mesh.castShadow = !clear;
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    return mesh;
  }, [shape, clear, all]);
  useEffect(
    () => () => {
      mesh?.geometry.dispose();
      (mesh?.material as THREE.Material | undefined)?.dispose();
      mesh?.dispose();
    },
    [mesh, gl],
  );
  return mesh ? <primitive object={mesh} /> : null;
}

/** the tower's view of the floor, in the plan's own space (its middle at the origin) */
function fromTower(elevation: number, centre: THREE.Vector2) {
  const toPlan = (w: THREE.Vector3) => {
    const v = w.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -SITE_YAW);
    return new THREE.Vector3(PLAN_CX - v.x - centre.x, v.y - elevation - SLAB_TOP, PLAN_CY - v.z - centre.y);
  };
  return { pos: toPlan(TOWER_VIEW.pos), target: toPlan(TOWER_VIEW.target), fov: TOWER_VIEW.fov };
}

type Pose = { pos: THREE.Vector3; target: THREE.Vector3; fov: number };

/**
 * The camera, and how a floor arrives. From the tower: the floor rises in clay on its own slab,
 * on the very view the tower's camera has of it, flies out while the tower washes to beige
 * behind it (FacilityPlanView), and a sweep gives it its colours, as on the hotel floors
 * (UnitPlan). From another plan it rises on the spot. Then: the whole floor, or the chosen room.
 */
function View({ plan, box, centre, selected, show, body, onStage }: { plan: Plan; box: THREE.Box2; centre: THREE.Vector2; selected: number | null; show: Show | null; body: React.RefObject<THREE.Group | null>; onStage: (s: PlanStage) => void }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const get = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const reduced = useStore((s) => s.reducedMotion);
  const settled = useRef(false);
  const chosen = useRef(selected);
  chosen.current = selected;

  const poseOf = (i: number | null): Pose => {
    const { size } = get();
    const extent = box.getSize(new THREE.Vector2());
    const room = i === null ? null : plan.rooms[i];
    // what must fit, across and (foreshortened) down; the list covers the right of wide screens
    const aspect = (size.width / size.height) * (size.width > 900 ? 0.62 : 0.94);
    const [w, d] = room ? [Math.max(room.at[2], 12) * 1.7, Math.max(room.at[3], 10) * 1.7] : [extent.x * 1.04, extent.y * 1.12];
    const dist = Math.max(w / aspect, d * 0.92) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) + d * 0.3;
    const target = room ? new THREE.Vector3(room.at[0] + room.at[2] / 2 - centre.x, 0, room.at[1] + room.at[3] / 2 - centre.y) : new THREE.Vector3();
    // the floor from its usual side; a room from where the visitor already stands
    const dir = room ? camera.position.clone().sub(controls.current!.target) : new THREE.Vector3(-0.2, 1, 0.72);
    return { pos: target.clone().addScaledVector(dir.normalize(), dist), target, fov: FOV };
  };
  /** `aside`: how far the picture is moved over for the list and the title, 0..1 */
  const place = ({ pos, target, fov }: Pose, aside = 1) => {
    const { size, invalidate } = get();
    const wide = size.width > 900;
    camera.position.copy(pos);
    camera.fov = fov;
    camera.setViewOffset(size.width, size.height, wide ? size.width * 0.085 * aside : 0, size.height * (wide ? -0.06 : 0.1) * aside, size.width, size.height);
    camera.lookAt(target);
    const c = controls.current!;
    c.target.copy(target);
    if (settled.current) c.update();
    invalidate();
  };
  /** from one view to another, round the floor the short way, its size on screen changing evenly */
  const between = (a: Pose, b: Pose) => {
    const orbit = ({ pos, target, fov }: Pose) => {
      const s = new THREE.Spherical().setFromVector3(pos.clone().sub(target));
      return { s, zoom: Math.log(s.radius * Math.tan(THREE.MathUtils.degToRad(fov / 2))) };
    };
    const A = orbit(a), B = orbit(b);
    const turn = THREE.MathUtils.euclideanModulo(B.s.theta - A.s.theta + Math.PI, 2 * Math.PI) - Math.PI;
    const { lerp } = THREE.MathUtils;
    return (k: number): Pose => {
      const fov = lerp(a.fov, b.fov, k);
      const target = a.target.clone().lerp(b.target, k);
      const r = Math.exp(lerp(A.zoom, B.zoom, k)) / Math.tan(THREE.MathUtils.degToRad(fov / 2));
      return { target, fov, pos: new THREE.Vector3().setFromSphericalCoords(r, lerp(A.s.phi, B.s.phi, k), A.s.theta + turn * k).add(target) };
    };
  };
  const move = () => {
    const to = poseOf(chosen.current);
    if (reduced) return place(to);
    const path = between({ pos: camera.position.clone(), target: controls.current!.target.clone(), fov: camera.fov }, to);
    const p = { k: 0 };
    return gsap.to(p, { k: 1, duration: 0.9, ease: "power3.inOut", onUpdate: () => place(path(p.k)) });
  };

  // a floor arrives
  useLayoutEffect(() => {
    settled.current = false;
    const { gl, invalidate } = get();
    const canvas = gl.domElement;
    const rise = (k: number) => {
      body.current!.scale.y = Math.max(k, 0.002);
      gl.shadowMap.needsUpdate = true;
      invalidate();
    };
    const sweep = (s: number) => {
      sweepAt.value = s;
      invalidate();
    };
    const settle = () => {
      settled.current = true;
      if (chosen.current !== null) move();
    };
    if (reduced || !show) {
      canvas.style.opacity = "1";
      rise(1);
      sweep(SWEEP[1]);
      settled.current = true;
      place(poseOf(null));
      if (show) onStage("wash"), onStage("landed");
      return;
    }
    rise(0);
    sweep(SWEEP[0]);
    const r = { k: 0 }, s = { x: SWEEP[0] };
    const tl = gsap.timeline({ delay: show.tower ? Math.max(0, ARRIVE - (performance.now() - show.at) / 1000) : 0 });
    if (show.tower) {
      canvas.style.opacity = "0";
      const f = { k: 0 };
      let path: (k: number) => Pose;
      tl.call(() => {
        const a = fromTower(show.elevation, centre);
        path = between(a, poseOf(null));
        place(a, 0);
      });
      tl.to(canvas.style, { opacity: 1, duration: 0.35, ease: "none" });
      tl.to(r, { k: 1, duration: 1.2, ease: "power2.inOut", onUpdate: () => rise(r.k) }, "<0.1");
      tl.to(f, { k: 1, duration: 2, ease: "power2.inOut", onUpdate: () => place(path(f.k), f.k) }, ">-0.1");
      tl.call(() => onStage("wash"), undefined, "<0.3");
      tl.call(() => (settle(), onStage("landed")), undefined, "<1.7");
      tl.to(s, { x: SWEEP[1], duration: 2, ease: "power1.inOut", onUpdate: () => sweep(s.x) }, "<-0.2");
    } else {
      canvas.style.opacity = "1";
      place(poseOf(null));
      tl.to(r, { k: 1, duration: 1, ease: "power2.inOut", onUpdate: () => rise(r.k) });
      tl.call(settle);
      tl.to(s, { x: SWEEP[1], duration: 1.8, ease: "power1.inOut", onUpdate: () => sweep(s.x) }, "<-0.2");
    }
    return () => void tl.kill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, plan, reduced]);

  // a room is chosen, or the window changes
  useEffect(() => {
    if (!settled.current) return;
    const tw = move();
    if (!tw) return;
    const c = controls.current!;
    // the visitor takes over
    const stop = () => void tw.kill();
    c.addEventListener("start", stop);
    return () => {
      stop();
      c.removeEventListener("start", stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, size]);

  return (
    <OrbitControls ref={controls} makeDefault enablePan={false} enableDamping dampingFactor={0.12} rotateSpeed={0.55} minPolarAngle={0.02} maxPolarAngle={1.25} minDistance={20} maxDistance={260} />
  );
}
