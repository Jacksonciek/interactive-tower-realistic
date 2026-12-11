"use client";

// The sample unit as a 3D plan ("dollhouse"): the Blender model of the unit,
// ceilings off and the two sides towards the viewer cut away, the other two
// walls left standing. It takes the unit over from its floor in the tower on
// the very view the tower's camera has of it (HANDOFF, same model, same cut),
// so the hand-over cannot be seen; the unit then flies out over the screen,
// the tower behind it washes to beige (UnitPlanView) and a
// sweep "renders" it into the real room (its own materials and baked light).
// Clay and rendered model are the same meshes clipped either side of the
// sweep plane, so the two never overlap. Clipping planes are kept in the
// unit's own (centred) space and moved with it every frame.

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import gsap from "gsap";
import type { Walkthrough } from "@/data/units";
import { BUILD } from "@/scene/tower/FloorBuild";
import { CLAY, DRACO_PATH, HANDOFF, leftOut, openPlanes, shapeOf, unitFrame } from "./unitShape";

const PLAN_FOV = 30;

export type PlanStage = "wash" | "rendered";

// the units' baked light, kept so a preload on the tower view is the texture the plan uses
const lightMaps = new Map<string, THREE.Texture>();
function lightMapFor(model: string) {
  let t = lightMaps.get(model);
  if (!t) {
    t = new THREE.TextureLoader().load(model.replace(/\.glb$/, "-lightmap.webp"));
    t.flipY = false;
    t.channel = 1;
    t.colorSpace = THREE.SRGBColorSpace;
    lightMaps.set(model, t);
  }
  return t;
}

/** fetch and decode the units' models and baked light ahead of a click (from the tower view) */
let warmModels: string[] = [];
export function preloadUnitPlans(models: string[]) {
  warmModels = models;
  for (const m of models) {
    useGLTF.preload(m, DRACO_PATH);
    lightMapFor(m);
  }
}
type Props = {
  tour: Walkthrough;
  elevation: number;
  reducedMotion: boolean;
  mobile: boolean;
  onStage?: (s: PlanStage) => void;
  /** Step inside: fly into the room, to the 360°'s first view, then onEntered */
  enter?: boolean;
  onEntered?: () => void;
};

/**
 * The plan's canvas. It is made once, while the visitor looks at the tower
 * (a WebGL context takes a moment to make, too long for a frame of the move),
 * and holds a unit only while one is shown (`play`, a new one each visit).
 */
export default function UnitPlan({ play, ...props }: Omit<Props, "tour"> & { tour: Walkthrough | null; play: string | null }) {
  // the canvas draws nothing until just before the unit lifts out (the tower has the GPU till then)
  const [live, setLive] = useState(false);
  useEffect(() => {
    setLive(false);
    if (!play) return;
    const t = setTimeout(() => setLive(true), props.reducedMotion ? 0 : Math.max(0, BUILD.overlay - 0.25) * 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play]);
  return (
    <Canvas
      className="unit-plan__canvas"
      frameloop={live ? "always" : "never"}
      dpr={[1, 2]}
      camera={{ fov: PLAN_FOV, near: 0.1, far: 400, position: [20, 20, 20] }}
      gl={{ antialias: true, alpha: true, localClippingEnabled: true }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NeutralToneMapping;
        gl.localClippingEnabled = true;
        // reading a shader's log waits for it to finish compiling, a stall on the first frame it is used
        gl.debug.checkShaderErrors = false;
      }}
    >
      <hemisphereLight args={["#fff8ee", "#d9cbb6", 1.6]} />
      <directionalLight position={[-6, 12, -4]} intensity={1.4} color="#fff1df" />
      <Clear play={play} />
      <Suspense fallback={null}>{!play && <Warm />}</Suspense>
      <Suspense fallback={null}>{play && props.tour && <Model key={play} {...(props as Props)} />}</Suspense>
    </Canvas>
  );
}

/**
 * While no unit is shown: upload the units' textures to this canvas, one a
 * frame, so none has to go up during the move into a hotel floor.
 */
function Warm() {
  const gl = useThree((s) => s.gl);
  const models = useGLTF(warmModels, DRACO_PATH);
  useEffect(() => {
    const queue = new Set<THREE.Texture>();
    for (const [i, g] of models.entries()) {
      queue.add(lightMapFor(warmModels[i]));
      g.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!m) return;
        for (const mat of Array.isArray(m) ? m : [m]) for (const v of Object.values(mat)) if (v instanceof THREE.Texture) queue.add(v);
      });
    }
    const list = [...queue];
    let tries = 0;
    const id = setInterval(() => {
      const t = list.shift();
      if (!t) return clearInterval(id);
      if (t.image) gl.initTexture(t);
      else if (++tries < 300) list.push(t);
    }, 120);
    return () => clearInterval(id);
  }, [gl, models]);
  return null;
}

/** a canvas that stops drawing keeps its last picture: wipe it as a unit goes */
function Clear({ play }: { play: string | null }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    if (!play) {
      gl.setRenderTarget(null);
      gl.setClearColor(0x000000, 0); // see-through: the tower shows through until the unit comes
      gl.clear();
    }
  }, [gl, play]);
  return null;
}

function Model({ tour, elevation, reducedMotion, mobile, onStage, enter, onEntered }: Props) {
  const gltf = useGLTF(tour.model, DRACO_PATH);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const size = useThree((s) => s.size);
  const group = useRef<THREE.Group>(null);
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const shape = shapeOf(tour);
  const H = shape.height;
  const [w, d] = tour.size;
  // the sweep runs past the walls standing just outside the footprint (their thickness)
  const L = Math.max(w, d) / 2 + 0.4;
  const settled = useRef(false);
  const timeline = useRef<gsap.core.Timeline | null>(null);

  // clipping planes: `local` in the unit's centred space, `world` what the materials use
  const planes = useMemo(() => {
    const along = w >= d ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const local = {
      real: new THREE.Plane(along.clone().negate(), -L), // the rendered part, behind the sweep
      clay: new THREE.Plane(along.clone(), L), // the clay part, ahead of it
      open: openPlanes(tour),
    };
    const world = {
      real: local.real.clone(),
      clay: local.clay.clone(),
      open: local.open.map((p) => p.clone()),
    };
    return { local, world };
  }, [tour, w, d, L]);

  const { model, clay, ceilings } = useMemo(() => {
    const root = gltf.scene.clone(true);
    let intensity = 1;
    root.traverse((o) => {
      if (typeof o.userData.lightMapIntensity === "number") intensity = o.userData.lightMapIntensity;
    });
    const lightMap = lightMapFor(tour.model);

    const W = planes.world;
    // stays transparent throughout (its opacity is faded), so its shader never has to change
    const clay = new THREE.MeshStandardMaterial({
      color: CLAY,
      roughness: 0.92,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      clippingPlanes: [W.clay, ...W.open],
    });
    const meshes: THREE.Mesh[] = [];
    // the ceilings are left off the plan, and come back as the camera goes in under them
    const ceilings: THREE.Object3D[] = [];
    root.traverse((o) => {
      if (leftOut(tour, o.name)) o.visible = false;
      if (/^Ceiling/.test(o.name)) ceilings.push(o);
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      const baked = !!m.geometry.attributes.uv1;
      const fix = (src: THREE.Material) => {
        const mat = src.clone() as THREE.MeshStandardMaterial;
        mat.clippingPlanes = [W.real, ...W.open];
        mat.side = THREE.DoubleSide;
        if (baked && "lightMap" in mat) {
          mat.lightMap = lightMap;
          mat.lightMapIntensity = intensity;
        }
        return mat;
      };
      m.material = Array.isArray(m.material) ? m.material.map(fix) : fix(m.material);
      // its clay twin: same geometry, on the other side of the sweep
      const transparent = (Array.isArray(m.material) ? m.material[0] : m.material).transparent;
      if (!transparent) m.add(new THREE.Mesh(m.geometry, clay));
    }
    return { model: root, clay, ceilings };
  }, [gltf, tour, planes]);

  // keep the clipping planes on the unit as it moves
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    g.updateWorldMatrix(true, false);
    const { local, world } = planes;
    world.real.copy(local.real).applyMatrix4(g.matrixWorld);
    world.clay.copy(local.clay).applyMatrix4(g.matrixWorld);
    local.open.forEach((p, i) => world.open[i].copy(p).applyMatrix4(g.matrixWorld));
  });

  // the plan's view: the unit filling most of the screen from a high three-quarter view
  const planPose = useMemo(() => {
    const box = new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, H, d / 2));
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const vfov = THREE.MathUtils.degToRad(PLAN_FOV);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (size.width / size.height));
    const dist = sphere.radius / Math.sin(Math.min(vfov, hfov) / 2);
    // aim a little below the middle of the unit, so it sits above the title
    const target = new THREE.Vector3(0, H * 0.2 - 0.6, 0);
    const pos = target.clone().addScaledVector(new THREE.Vector3(...shape.view).normalize(), dist);
    return { pos, target };
  }, [size, w, d, H, shape.view]);

  const place = (pos: THREE.Vector3, target: THREE.Vector3, fov: number) => {
    camera.position.copy(pos);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    const c = controls.current;
    if (c) {
      c.target.copy(target);
      c.update();
    }
  };
  const settle = () => {
    settled.current = true;
    const c = controls.current;
    if (!c) return;
    c.enabled = true;
    c.minDistance = Math.max(w, d) * 0.6;
    c.maxDistance = Math.max(w, d) * 2.4;
  };

  // a resize once settled reframes the plan
  useEffect(() => {
    if (settled.current) place(planPose.pos, planPose.target, PLAN_FOV);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planPose]);

  // compile every shader and upload every texture now, while the camera is still
  // on its way in the tower, so nothing stalls once the unit is on screen
  useEffect(() => {
    const textures = new Set<THREE.Texture>();
    model.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m])
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) textures.add(v);
    });
    // one texture a frame, so no single frame of the tower's move has to wait for them all
    const queue = [...textures];
    let raf = 0;
    let tries = 0;
    const next = () => {
      const t = queue.shift();
      if (!t) return void gl.compileAsync(scene, camera);
      if (t.image) gl.initTexture(t);
      else if (++tries < 600) queue.push(t); // still loading: try again later
      raf = requestAnimationFrame(next);
    };
    raf = requestAnimationFrame(next);
    return () => cancelAnimationFrame(raf);
  }, [gl, scene, camera, model]);

  // hand-over, flight out, the wash to beige and the render sweep
  useEffect(() => {
    const { local } = planes;
    const sweep = (s: number) => {
      local.real.constant = s;
      local.clay.constant = -s;
    };
    sweep(-L);
    if (controls.current) controls.current.enabled = false;
    if (reducedMotion) {
      clay.opacity = 1;
      sweep(L);
      place(planPose.pos, planPose.target, PLAN_FOV);
      settle();
      HANDOFF.taken = true;
      onStage?.("wash");
      onStage?.("rendered");
      return;
    }
    const tl = gsap.timeline({ delay: BUILD.overlay });
    timeline.current = tl;
    // the very view the tower's camera has of the unit, in the unit's own space
    const from = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 38 };
    tl.call(() => {
      const inv = unitFrame(tour, elevation).world.invert();
      from.pos.copy(HANDOFF.pos).applyMatrix4(inv);
      from.target.copy(HANDOFF.target).applyMatrix4(inv);
      from.fov = HANDOFF.fov;
      place(from.pos, from.target, from.fov);
    });
    // on top of the tower's own, the clay unit comes up; then the tower's goes
    tl.to(clay, { opacity: 1, duration: 0.3, ease: "none" });
    tl.call(() => void (HANDOFF.taken = true));
    // it flies out of the floor to the middle of the screen, turning to the plan's view
    const f = { t: 0 };
    const pos = new THREE.Vector3();
    const tgt = new THREE.Vector3();
    const lift = new THREE.Vector3();
    tl.to(
      f,
      {
        t: 1,
        duration: 2.1,
        ease: "power2.inOut",
        onUpdate: () => {
          // straight up out of the floor first, then round to the plan's view
          const k = f.t;
          lift.set(0, Math.sin(Math.PI * Math.min(1, k * 1.4)) * H * 0.35, 0);
          pos.copy(from.pos).lerp(planPose.pos, k).sub(lift);
          tgt.copy(from.target).lerp(planPose.target, k).sub(lift);
          place(pos, tgt, THREE.MathUtils.lerp(from.fov, PLAN_FOV, k));
        },
      },
      ">",
    );
    // the tower behind it goes out of focus and turns beige (UnitPlanView) while it is in flight
    tl.call(() => onStage?.("wash"), undefined, "<0.5");
    tl.call(settle, undefined, ">");
    // the render
    const p = { s: -L };
    tl.to(p, { s: L, duration: 2.4, ease: "power2.inOut", onUpdate: () => sweep(p.s) }, ">0.15");
    tl.call(() => onStage?.("rendered"));
    return () => {
      tl.kill();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planes, clay, L, reducedMotion, onStage]);

  // Step inside: down past the open side and in through the glass to where the
  // 360° tour starts, looking its way with its lens; it then fades in over this
  useEffect(() => {
    if (!enter) return;
    // the plan's own moves end where they are
    timeline.current?.progress(1);
    const c = controls.current;
    if (c) c.enabled = false;
    const s = tour.steps.find((x) => x.id === tour.entry) ?? tour.steps[0];
    const corner = new THREE.Vector3(w / 2, 0, d / 2);
    const eye = new THREE.Vector3(...s.eye).sub(corner);
    const look = new THREE.Vector3(...s.look).sub(corner);
    const ahead = look.clone().sub(eye).setY(0).normalize();
    // just outside the room, at eye height, already facing in
    const outside = eye.clone().addScaledVector(ahead, -Math.max(w, d) * 0.45);
    const from = camera.position.clone();
    const path = new THREE.CubicBezierCurve3(from, outside.clone().setY(from.y * 0.75 + eye.y * 0.25), outside, eye);
    const fromTarget = (c?.target ?? new THREE.Vector3()).clone();
    const fromFov = camera.fov;
    const toFov = mobile ? 50 : 38; // the 360°'s first lens (PanoScene)
    const toExposure = shape.inside ?? 1;
    const f = { t: 0 };
    const aim = new THREE.Vector3();
    const tw = gsap.to(f, {
      t: 1,
      duration: reducedMotion ? 0.01 : 2.6,
      ease: "power2.inOut",
      onUpdate: () => {
        const k = f.t;
        camera.position.copy(path.getPoint(k));
        // turn to the room's view early, so the last stretch is a straight push in
        aim.copy(fromTarget).lerp(look, Math.min(1, k * 1.6));
        camera.fov = THREE.MathUtils.lerp(fromFov, toFov, k);
        // as it goes in, the light comes to the 360°'s
        gl.toneMappingExposure = THREE.MathUtils.lerp(1, toExposure, THREE.MathUtils.smoothstep(k, 0.45, 1));
        camera.updateProjectionMatrix();
        camera.lookAt(aim);
        // under the ceiling height the ceilings close over the room
        const under = camera.position.y < H - 0.1;
        for (const o of ceilings) o.visible = under;
      },
      onComplete: () => onEntered?.(),
    });
    return () => {
      tw.kill();
      gl.toneMappingExposure = 1; // the canvas stays for the next unit
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enter]);

  return (
    <>
      <group ref={group}>
        <group position={[-w / 2, 0, -d / 2]}>
          <primitive object={model} />
        </group>
      </group>
      <OrbitControls ref={controls} makeDefault enablePan={false} enableDamping minPolarAngle={0.35} maxPolarAngle={1.2} rotateSpeed={0.5} />
    </>
  );
}
