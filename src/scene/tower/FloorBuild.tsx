"use client";

// Hotel floors, once the floor has opened like any other: its plan is drawn on
// the slab, the camera comes to the sample unit, and the unit itself (its
// Blender model, in beige clay, cut open as in its 3D plan) rises on its place
// in the plan. Its 3D plan (UnitPlan) then takes it over on the very same view
// (HANDOFF) and lifts it out over the screen.
// Lives in tower space (inside the group turned by SITE_YAW).

import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import gsap from "gsap";
import { useStore } from "@/lib/store";
import { levelById, type Level } from "@/data/floors";
import { WALKTHROUGHS, walkthroughForZone } from "@/data/units";
import { FLOOR_PLANS } from "@/data/floorPlans";
import type { Pt, WalkthroughId } from "@/data/plans";
import { CLAY, DRACO_PATH, HANDOFF, SLAB_TOP, leftOut, openPlanes, shapeOf, unitFrame, unitView } from "@/scene/unit/unitShape";
import { planToWorld } from "./geometry";

/** seconds from the click: plan drawn, unit rising, camera's move to the unit, hand-over to the 3D plan */
export const BUILD = { plan: 1.3, walls: 1.9, camera: 3.5, overlay: 3.6 };

/** the sample unit's middle on its floor, in world space (the camera's focus) */
export function unitFocus(tour: WalkthroughId, lv: Level) {
  return new THREE.Vector3().applyMatrix4(unitFrame(WALKTHROUGHS[tour], lv.elevation).world);
}

/** the way the camera looks at the sample unit on its floor: from its open sides, as its 3D plan does */
export function unitLook(tour: WalkthroughId, lv: Level) {
  return unitView(WALKTHROUGHS[tour], lv.elevation);
}

function outline(rooms: Pt[][]) {
  const v: number[] = [];
  for (const room of rooms)
    room.forEach((p, i) => {
      const [ax, az] = planToWorld(...p);
      const [bx, bz] = planToWorld(...room[(i + 1) % room.length]);
      v.push(ax, 0.02, az, bx, 0.02, bz);
    });
  return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
}

export default function FloorBuild() {
  const phase = useStore((s) => s.phase);
  const levelId = useStore((s) => s.levelId);
  const lv = phase === "floor" ? levelById(levelId) : null;
  const tour = lv ? walkthroughForZone(lv.zone) : null;
  if (!lv || !tour) return null;
  return <Build key={lv.id} tour={tour} lv={lv} />;
}

function Build({ tour, lv }: { tour: WalkthroughId; lv: Level }) {
  const reduced = useStore((s) => s.reducedMotion);
  const plan = FLOOR_PLANS[tour];

  const geo = useMemo(() => {
    const shape = new THREE.Shape(plan.focus.map(([x, y]) => new THREE.Vector2(...planToWorld(x, y))));
    return { lines: outline(plan.rooms), fill: new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2) };
  }, [plan]);

  const mats = useMemo(
    () => ({
      lines: new THREE.LineBasicMaterial({ color: "#f6ead8", transparent: true, opacity: 0 }),
      fill: new THREE.MeshBasicMaterial({ color: CLAY, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
    }),
    [],
  );

  useEffect(() => {
    if (reduced) {
      mats.lines.opacity = 0.9;
      mats.fill.opacity = 0.9;
      return;
    }
    // the plan on the slab, the sample unit's place filled in
    const tl = gsap.timeline({ delay: BUILD.plan });
    tl.to(mats.lines, { opacity: 0.9, duration: 0.6 }, 0);
    tl.to(mats.fill, { opacity: 0.9, duration: 0.6 }, 0.3);
    return () => {
      tl.kill();
    };
  }, [mats, reduced]);

  useEffect(
    () => () => {
      Object.values(geo).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    },
    [geo, mats],
  );

  return (
    <>
      <group position={[0, lv.elevation + SLAB_TOP, 0]}>
        <lineSegments geometry={geo.lines} material={mats.lines} />
        <mesh geometry={geo.fill} material={mats.fill} position-y={0.03} />
      </group>
      <Suspense fallback={null}>
        <TowerUnit tour={tour} lv={lv} reduced={reduced} />
      </Suspense>
    </>
  );
}

/** the sample unit's model in clay on its floor, its walls rising */
function TowerUnit({ tour: id, lv, reduced }: { tour: WalkthroughId; lv: Level; reduced: boolean }) {
  const tour = WALKTHROUGHS[id];
  const gltf = useGLTF(tour.model, DRACO_PATH);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const group = useRef<THREE.Group>(null);
  // drawn only once its shader is compiled (off the main thread), so its first frame cannot stall
  const ready = useRef(false);
  const [w, d] = tour.size;
  const H = shapeOf(tour).height;
  const frame = useMemo(() => unitFrame(tour, lv.elevation), [tour, lv.elevation]);

  // clipping planes in the unit's centred space (`local`) and as the material uses them (`world`)
  const planes = useMemo(() => {
    const local = { section: new THREE.Plane(new THREE.Vector3(0, -1, 0), 0.01), open: openPlanes(tour) };
    return { local, world: { section: local.section.clone(), open: local.open.map((p) => p.clone()) } };
  }, [tour]);

  const model = useMemo(() => {
    const clay = new THREE.MeshStandardMaterial({
      color: CLAY,
      roughness: 0.9,
      emissive: new THREE.Color(CLAY),
      emissiveIntensity: 0.25,
      side: THREE.DoubleSide,
      clippingPlanes: [planes.world.section, ...planes.world.open],
    });
    const root = gltf.scene.clone(true);
    root.traverse((o) => {
      if (leftOut(tour, o.name)) o.visible = false;
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const src = Array.isArray(m.material) ? m.material[0] : m.material;
      if (src.transparent) m.visible = false;
      else m.material = clay;
    });
    return root;
  }, [gltf, planes, tour]);

  useEffect(() => {
    let live = true;
    ready.current = false;
    void gl.compileAsync(model, camera, scene).then(() => {
      if (live) ready.current = true;
    });
    return () => {
      live = false;
    };
  }, [gl, model, camera, scene]);

  useEffect(() => {
    HANDOFF.taken = false;
    const g = group.current!;
    g.matrixAutoUpdate = false;
    g.matrix.copy(frame.local);
    const s = planes.local.section;
    if (reduced) {
      s.constant = H + 0.1;
      return;
    }
    s.constant = 0.01;
    const tw = gsap.to(s, { constant: H + 0.1, duration: 1.4, ease: "power2.inOut", delay: BUILD.walls });
    return () => {
      tw.kill();
    };
  }, [frame, planes, H, reduced]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    g.updateWorldMatrix(true, false);
    planes.world.section.copy(planes.local.section).applyMatrix4(g.matrixWorld);
    planes.local.open.forEach((p, i) => planes.world.open[i].copy(p).applyMatrix4(g.matrixWorld));
    // the view the 3D plan takes the unit over on; once it has, the unit leaves the floor
    HANDOFF.pos.copy(camera.position);
    HANDOFF.target.set(0, 0, 0).applyMatrix4(frame.world);
    HANDOFF.fov = camera.fov;
    g.visible = ready.current && !HANDOFF.taken;
  });

  return (
    <group ref={group}>
      <group position={[-w / 2, 0, -d / 2]}>
        <primitive object={model} />
      </group>
    </group>
  );
}
