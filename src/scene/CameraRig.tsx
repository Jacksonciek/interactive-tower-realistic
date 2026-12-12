"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import gsap from "gsap";
import { useStore } from "@/lib/store";
import { TOWER_HEIGHT, levelById, levelsInZone, type ZoneId } from "@/data/floors";
import { COVER_MAP, COVER_SPLASH, cloudState } from "./Clouds";
import { walkthroughForZone } from "@/data/units";
import { BUILD, unitFocus, unitLook } from "./tower/FloorBuild";
import { TOWER_VIEW } from "./tower/geometry";

// Splash: above a solid sea of cloud, looking out across it.
const SPLASH_POS = new THREE.Vector3(0, 1900, -2600);
const SPLASH_TARGET = new THREE.Vector3(0, 1700, 1400);
export const TOWER_TARGET = new THREE.Vector3(0, TOWER_HEIGHT * 0.42, 0);
const TOWER_POS = new THREE.Vector3(-230, 150, -340);

// Intro flight: climb out of the cloud sea while it breaks up, hang high above
// southern Johor and Singapore, then zoom straight down onto the tower.
// Keys are orbits round a target (distance, yaw, pitch); the distance is
// interpolated in log space so the zoom feels even from 40 km to 400 m.
type Orbit = { target: THREE.Vector3; dist: number; yaw: number; pitch: number };
const orbitOf = (pos: THREE.Vector3, target: THREE.Vector3): Orbit => {
  const d = pos.clone().sub(target);
  const dist = d.length();
  return { target: target.clone(), dist, yaw: Math.atan2(d.x, -d.z), pitch: Math.asin(d.y / dist) };
};
const FLIGHT: { key: Orbit; at: number }[] = [
  { key: orbitOf(SPLASH_POS, SPLASH_TARGET), at: 0 },
  { key: { target: new THREE.Vector3(-1500, 0, 3500), dist: 46000, yaw: -0.22, pitch: 1.0 }, at: 0.36 }, // southern Johor + Singapore
  { key: { target: new THREE.Vector3(-600, 0, 1200), dist: 30000, yaw: -0.34, pitch: 1.02 }, at: 0.5 },
  { key: orbitOf(TOWER_POS, TOWER_TARGET), at: 1 },
];
const easeInOut = gsap.parseEase("power2.inOut");

function flightAt(t: number, pos: THREE.Vector3, look: THREE.Vector3) {
  let i = 0;
  while (i < FLIGHT.length - 2 && t > FLIGHT[i + 1].at) i++;
  const a = FLIGHT[i].key, b = FLIGHT[i + 1].key;
  const k = easeInOut(THREE.MathUtils.clamp((t - FLIGHT[i].at) / (FLIGHT[i + 1].at - FLIGHT[i].at), 0, 1));
  const lerp = THREE.MathUtils.lerp;
  // the target settles faster than the zoom, so the tower stays centred on the way down
  const kt = i === FLIGHT.length - 2 ? Math.min(1, k * 1.6) : k;
  look.copy(a.target).lerp(b.target, kt);
  const dist = Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), k));
  const yaw = lerp(a.yaw, b.yaw, k), pitch = lerp(a.pitch, b.pitch, k);
  pos.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw)).multiplyScalar(dist).add(look);
  // the cloud sea breaks up as we climb out of it
  cloudState.cover = lerp(COVER_SPLASH, COVER_MAP, THREE.MathUtils.smoothstep(t, 0.04, 0.3));
}

/** Depth range and haze that work from the street to 40 km up. */
/** set while the camera flies into a unit: how close the near plane may come */
const nearCap = { value: Infinity };

function fitToAltitude(camera: THREE.PerspectiveCamera, fog: THREE.FogExp2 | null) {
  const y = Math.max(camera.position.y, 1);
  const near = Math.min(THREE.MathUtils.clamp(y * 0.004, 1, 150), nearCap.value);
  const far = Math.max(12000, y * 8);
  if (Math.abs(camera.near - near) > 0.01 || camera.far !== far) {
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }
  if (fog) fog.density = 0.00032 / Math.max(1, y / 900);
}

// Keep camera moves time-accurate: after a frame hitch the move finishes on
// schedule instead of being stretched out (no transition blocks for long).
gsap.ticker.lagSmoothing(0);

/** Jump requests from the legend ("focus this zone"). */
export const focusZoneEvent = new EventTarget();
export const requestZoneFocus = (z: ZoneId) => focusZoneEvent.dispatchEvent(new CustomEvent("focus", { detail: z }));

export default function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const controls = useRef<OrbitControlsImpl>(null);
  const tween = useRef<gsap.core.Timeline | gsap.core.Tween | null>(null);
  const target = useRef(SPLASH_TARGET.clone());
  const lastInteraction = useRef(0);
  const towerView = useRef({ pos: TOWER_POS.clone(), target: TOWER_TARGET.clone() });

  const phase = useStore((s) => s.phase);
  const levelId = useStore((s) => s.levelId);
  const skipToken = useStore((s) => s.skipToken);

  // initial placement
  useEffect(() => {
    camera.position.copy(SPLASH_POS);
    camera.lookAt(SPLASH_TARGET);
    controls.current?.target.copy(TOWER_TARGET);
  }, [camera]);

  const kill = () => {
    tween.current?.kill();
    tween.current = null;
  };

  const flyTo = (pos: THREE.Vector3, tgt: THREE.Vector3, duration: number, onDone?: () => void, onStep?: (t: number) => void) => {
    kill();
    const reduced = useStore.getState().reducedMotion;
    const fromPos = camera.position.clone();
    const fromTgt = target.current.clone();
    const p = { t: 0 };
    if (controls.current) controls.current.enabled = false;
    // arc slightly outward so moves feel like a glide, not a zoom
    const mid = fromPos.clone().lerp(pos, 0.5);
    const lift = Math.min(60, fromPos.distanceTo(pos) * 0.12);
    mid.y += lift;
    const curve = new THREE.QuadraticBezierCurve3(fromPos, mid, pos.clone());
    tween.current = gsap.to(p, {
      t: 1,
      duration: reduced ? 0.01 : duration,
      ease: "power3.inOut",
      onUpdate: () => {
        camera.position.copy(curve.getPoint(p.t));
        target.current.copy(fromTgt).lerp(tgt, p.t);
        camera.lookAt(target.current);
        onStep?.(p.t);
      },
      onComplete: () => {
        tween.current = null;
        if (controls.current) {
          controls.current.target.copy(tgt);
          controls.current.update();
        }
        onDone?.();
      },
    });
  };

  // phase transitions
  useEffect(() => {
    const st = useStore.getState();
    const cleanupTimers: number[] = [];
    if (phase !== "unit") nearCap.value = Infinity;
    // the tower's own lens (a fly-in may have changed it to the film's)
    const lens = st.mobile ? 50 : 38;
    if ((phase === "tower" || phase === "floor") && Math.abs(camera.fov - lens) > 0.01) {
      gsap.to(camera, { fov: lens, duration: 0.8, ease: "power2.out", onUpdate: () => camera.updateProjectionMatrix() });
    }
    if (phase === "descent") {
      kill();
      const p = { t: 0 };
      tween.current = gsap.to(p, {
        t: 1,
        duration: st.mobile ? 9 : 11,
        ease: "none",
        onUpdate: () => {
          flightAt(p.t, camera.position, target.current);
          camera.lookAt(target.current);
        },
        onComplete: () => {
          tween.current = null;
          useStore.getState().finishDescent();
        },
      });
    } else if (phase === "tower") {
      cloudState.cover = COVER_MAP;
      if (camera.position.y > 600) {
        // arriving straight from the splash (reduced motion / deep link)
        camera.position.copy(towerView.current.pos);
        target.current.copy(towerView.current.target);
        camera.lookAt(target.current);
        if (controls.current) {
          controls.current.target.copy(target.current);
          controls.current.update();
        }
      } else {
        flyTo(towerView.current.pos, towerView.current.target, 1.4);
      }
    } else if (phase === "floor") {
      cloudState.cover = COVER_MAP;
      const lv = levelById(levelId);
      if (!lv) return;
      if (camera.position.y > 600) {
        // deep link straight into a floor: start from the tower view
        kill();
        camera.position.copy(towerView.current.pos);
        target.current.copy(towerView.current.target);
        camera.lookAt(target.current);
      }
      const y = lv.elevation + 0.5;
      const tgt = new THREE.Vector3(0, y, 0);
      // remember the tower view to come back to
      if (controls.current && !tween.current && camera.position.y < 600) {
        towerView.current = { pos: camera.position.clone(), target: controls.current.target.clone() };
      }
      const tour = walkthroughForZone(lv.zone);
      // hotel floors are seen from the sample unit's open sides, the others from where the camera is
      const look = tour ? unitLook(tour, lv) : null;
      const dir = look ? look.clone().setY(0).normalize() : camera.position.clone().sub(target.current).setY(0).normalize();
      if (dir.lengthSq() < 0.01) dir.set(-0.5, 0, -0.85).normalize();
      const k = camera.aspect < 1 ? 1.7 : 1;
      // every floor comes into view the same way
      const pos = tgt.clone().add(dir.clone().multiplyScalar(78 * k)).add(new THREE.Vector3(0, 62 * k, 0));
      if (!tour) flyTo(pos, tgt, 1.5);
      else {
        // hotel floors: one unbroken move past that view of the floor and on to
        // the sample unit, where the plan's walls rise (FloorBuild)
        const focus = unitFocus(tour, lv);
        // ends on the unit as its 3D plan will show it, a little further out
        const fpos = focus.clone().addScaledVector(look!, 30 * k);
        const from = camera.position.clone();
        const fromTgt = target.current.clone();
        const path = new THREE.CubicBezierCurve3(from, pos, pos.clone().lerp(fpos, 0.5), fpos);
        const aim = new THREE.QuadraticBezierCurve3(fromTgt, tgt, focus);
        const p = { t: 0 };
        kill();
        if (controls.current) controls.current.enabled = false;
        tween.current = gsap.to(p, {
          t: 1,
          duration: st.reducedMotion ? 0.01 : BUILD.camera,
          ease: "power2.inOut",
          onUpdate: () => {
            camera.position.copy(path.getPoint(p.t));
            target.current.copy(aim.getPoint(p.t));
            camera.lookAt(target.current);
          },
          onComplete: () => {
            tween.current = null;
            controls.current?.target.copy(focus);
          },
        });
      }
    }
    return () => cleanupTimers.forEach((id) => clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, levelId]);

  // skip running animation
  useEffect(() => {
    if (skipToken && tween.current) tween.current.progress(1);
  }, [skipToken]);

  // legend → focus a zone
  useEffect(() => {
    const onFocus = (e: Event) => {
      const z = (e as CustomEvent<ZoneId>).detail;
      const lvls = levelsInZone(z);
      if (!lvls.length) return;
      const y0 = lvls[0].elevation;
      const last = lvls[lvls.length - 1];
      const y1 = last.elevation + last.height;
      const cy = (y0 + y1) / 2;
      const span = y1 - y0;
      const dir = camera.position.clone().sub(target.current).setY(0).normalize();
      const dist = THREE.MathUtils.clamp(span * 2.2 + 90, 150, 340);
      const tgt = new THREE.Vector3(0, Math.max(cy, 10), 0);
      const pos = tgt.clone().add(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, dist * 0.22, 0));
      flyTo(pos, tgt, 1.2, () => {
        towerView.current = { pos: pos.clone(), target: tgt.clone() };
      });
    };
    focusZoneEvent.addEventListener("focus", onFocus);
    return () => focusZoneEvent.removeEventListener("focus", onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scene = useThree((s) => s.scene);

  // idle drift in the tower view
  useFrame(() => {
    fitToAltitude(camera, scene.fog instanceof THREE.FogExp2 ? scene.fog : null);
    const s = useStore.getState();
    TOWER_VIEW.pos.copy(camera.position);
    TOWER_VIEW.target.copy(target.current);
    TOWER_VIEW.fov = camera.fov;
    const c = controls.current;
    if (!c) return;
    const orbiting = s.phase === "tower" && !tween.current;
    c.enabled = orbiting;
    if (orbiting) {
      const idle = performance.now() - lastInteraction.current > 5000;
      c.autoRotate = idle && !s.reducedMotion;
      target.current.copy(c.target);
    }
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={false}
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.5}
      zoomSpeed={0.7}
      minDistance={90}
      maxDistance={560}
      minPolarAngle={0.35}
      maxPolarAngle={1.5}
      autoRotateSpeed={-0.35}
      onStart={() => (lastInteraction.current = performance.now())}
      onEnd={() => (lastInteraction.current = performance.now())}
    />
  );
}
