"use client";

// A unit seen from inside: one 360° image per tour stop, path-traced in Blender
// Cycles at sunset with the Blender city outside the glazing (npm run panos →
// public/renders/<unit>/<stop>.webp). The images are equirectangular with their
// centre on +x and +z to the right, three.js's own convention, so a direction in
// the unit model is the same direction in the image: the other stops show as
// hotspots where they really are.
//
// Drag (or swipe) to look round. Changing stop turns towards the next room,
// then crossfades into it while the view pushes forward a little.

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { Walkthrough } from "@/data/units";

type Props = {
  tour: Walkthrough;
  stop: number;
  mobile: boolean;
  reducedMotion: boolean;
  onPick: (i: number) => void;
  /** called once the first room is on screen */
  onReady?: () => void;
};

export const panoUrl = (tour: Walkthrough, stopId: string, small: boolean) =>
  `/renders/unit-${tour.id === "a1" ? "a1" : "premier"}/${stopId}${small ? "-2k" : ""}.webp`;

const loader = new THREE.TextureLoader();
const cache = new Map<string, Promise<THREE.Texture>>();
export function loadPano(url: string) {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      // no mipmaps: they would draw a seam where the image wraps round
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      return t;
    });
    cache.set(url, p);
  }
  return p;
}
export const preloadPano = (url: string) => void loadPano(url).catch(() => cache.delete(url));

export default function PanoScene(props: Props) {
  return (
    <Canvas
      className="unit3d__canvas"
      dpr={props.mobile ? [1, 1.5] : [1, 2]}
      camera={{ fov: props.mobile ? 80 : 70, near: 0.1, far: 200, position: [0, 0, 0] }}
      gl={{ antialias: false, alpha: true, premultipliedAlpha: true }}
      flat
    >
      <Pano {...props} />
    </Canvas>
  );
}

const vert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const frag = /* glsl */ `
  uniform sampler2D tA, tB;
  uniform float uMix;
  varying vec3 vDir;
  vec2 equirect(vec3 d) {
    d = normalize(d);
    return vec2(atan(d.z, d.x) / 6.28318530718 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265359 + 0.5);
  }
  void main() {
    vec2 uv = equirect(vDir);
    // the first room fades in over the frozen flight (tA is then transparent black)
    vec4 a = texture2D(tA, uv), b = texture2D(tB, uv);
    gl_FragColor = mix(a, b, uMix);
    #include <colorspace_fragment>
  }
`;

/** yaw / pitch (radians) of a direction; yaw 0 looks along +x, positive towards +z */
const yawPitch = (v: THREE.Vector3) => ({ yaw: Math.atan2(v.z, v.x), pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)) });
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function Pano({ tour, stop, mobile, reducedMotion, onPick, onReady }: Props) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const baseFov = mobile ? 80 : 70;
  const small = mobile;
  const blank = useMemo(() => {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }, []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { tA: { value: blank }, tB: { value: blank }, uMix: { value: 0 } },
        vertexShader: vert,
        fragmentShader: frag,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    [blank],
  );

  // view direction: set by the stop, turned by dragging, eased every frame
  const view = useRef({ yaw: 0, pitch: 0, tYaw: 0, tPitch: 0, fov: baseFov + 25, tFov: baseFov });
  // the room on screen (tB) and the fade towards a new one
  const shown = useRef(-1);
  const openTimer = useRef(0);
  useEffect(() => () => clearTimeout(openTimer.current), []);
  const fade = useRef<{ t: number; dur: number } | null>(null);
  const [current, setCurrent] = useState(-1);

  // load the stop, turn towards it, then crossfade in
  useEffect(() => {
    let live = true;
    const s = tour.steps[stop];
    const first = shown.current < 0;
    const look = yawPitch(new THREE.Vector3(...s.look).sub(new THREE.Vector3(...s.eye)));
    if (!first) {
      // turn towards the room we are walking to while it loads
      const prev = tour.steps[shown.current];
      const to = yawPitch(new THREE.Vector3(...s.eye).sub(new THREE.Vector3(...prev.eye)));
      const v = view.current;
      v.tYaw = v.yaw + wrap(to.yaw - v.yaw);
      v.tPitch = Math.max(-0.35, Math.min(0.35, to.pitch));
    }
    loadPano(panoUrl(tour, s.id, small)).then((tex) => {
      if (!live) return;
      const u = mat.uniforms;
      u.tA.value = first ? blank : u.tB.value;
      u.tB.value = tex;
      u.uMix.value = 0;
      // the first room is the image the flight ended on (RoomPortal): it only has to replace it
      fade.current = { t: 0, dur: reducedMotion ? 0.01 : first ? 0.12 : 1.1 };
      const v = view.current;
      // land looking the way the stop looks
      v.yaw = v.yaw + wrap(look.yaw - v.yaw) * (first ? 1 : 0);
      v.tYaw = v.yaw + wrap(look.yaw - v.yaw);
      v.tPitch = look.pitch;
      if (first) v.pitch = look.pitch;
      // first room: opens out from the tower camera's narrower lens; later rooms push in from the last one
      v.fov = first ? (mobile ? 50 : 38) : baseFov - 14;
      // the first room holds the lens it came in on while it fades in (over the 3D
      // plan's last view, .unit3d__canvas), then opens out
      v.tFov = first ? v.fov : baseFov;
      if (first) openTimer.current = window.setTimeout(() => (view.current.tFov = baseFov), reducedMotion ? 0 : 1300);
      shown.current = stop;
      setCurrent(stop);
      if (first) onReady?.();
    });
    // fetch the neighbours while this room is up
    const n = tour.steps.length;
    preloadPano(panoUrl(tour, tour.steps[(stop + 1) % n].id, small));
    preloadPano(panoUrl(tour, tour.steps[(stop - 1 + n) % n].id, small));
    return () => {
      live = false;
    };
  }, [tour, stop, small, mat, blank, baseFov, mobile, reducedMotion, onReady]);

  // drag to look round
  useEffect(() => {
    const el = gl.domElement;
    let drag: { x: number; y: number; yaw: number; pitch: number; id: number } | null = null;
    const down = (e: PointerEvent) => {
      const v = view.current;
      drag = { x: e.clientX, y: e.clientY, yaw: v.tYaw, pitch: v.tPitch, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
      el.style.cursor = "grabbing";
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const k = (THREE.MathUtils.degToRad(camera.fov) / el.clientHeight) * 1.1;
      const v = view.current;
      v.tYaw = drag.yaw - (e.clientX - drag.x) * k;
      v.tPitch = Math.max(-1.3, Math.min(1.3, drag.pitch + (e.clientY - drag.y) * k));
    };
    const up = (e: PointerEvent) => {
      if (drag && e.pointerId === drag.id) drag = null;
      el.style.cursor = "grab";
    };
    el.style.cursor = "grab";
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [gl, camera]);

  useFrame((_, dt) => {
    const v = view.current;
    const k = 1 - Math.exp(-dt * (reducedMotion ? 30 : 6));
    v.yaw += (v.tYaw - v.yaw) * k;
    v.pitch += (v.tPitch - v.pitch) * k;
    v.fov += (v.tFov - v.fov) * (1 - Math.exp(-dt * 2.2));
    const f = fade.current;
    if (f) {
      f.t = Math.min(1, f.t + dt / f.dur);
      const e = f.t * f.t * (3 - 2 * f.t);
      mat.uniforms.uMix.value = e;
      if (f.t >= 1) fade.current = null;
    }
    const dir = new THREE.Vector3(Math.cos(v.pitch) * Math.cos(v.yaw), Math.sin(v.pitch), Math.cos(v.pitch) * Math.sin(v.yaw));
    camera.lookAt(dir);
    if (Math.abs(camera.fov - v.fov) > 0.01) {
      camera.fov = v.fov;
      camera.updateProjectionMatrix();
    }
  });

  const here = current >= 0 ? tour.steps[current] : null;
  return (
    <>
      <mesh material={mat} frustumCulled={false} renderOrder={-1}>
        <sphereGeometry args={[50, 64, 32]} />
      </mesh>
      {here &&
        tour.steps.map((t, i) => {
          if (i === current) return null;
          const d = new THREE.Vector3(...t.eye).sub(new THREE.Vector3(...here.eye));
          // only the other stops on this level
          if (Math.abs(d.y) > 1.5 || d.length() < 0.6) return null;
          // a marker on the floor where that stop stands
          const p = d.clone().setY(-here.eye[1] + 0.05);
          return (
            <Html key={t.id} position={p.toArray()} center zIndexRange={[20, 0]}>
              <button className="pano-spot" onClick={() => onPick(i)} aria-label={`Go to ${t.name}`}>
                <i />
                <span>{t.name}</span>
              </button>
            </Html>
          );
        })}
    </>
  );
}
