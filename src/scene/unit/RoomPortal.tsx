"use client";

// The sample unit seen from outside, through its glazing, while the camera flies
// in. The entry stop's 360° render is projected onto a box the size of the room
// (box projection: each point of the box takes the colour the panorama has in
// the direction of that point from the panorama's eye), and the box is drawn
// only where the view enters it through a glazed face. From afar that is a lit
// room behind the glass; as the camera reaches the eye it becomes exactly the
// panorama, so the unit view (PanoScene) takes over without a visible change.
// Lives in tower space (inside the group turned by SITE_YAW).

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useStore } from "@/lib/store";
import { levelById } from "@/data/floors";
import { WALKTHROUGHS, entryStep, walkthroughForZone } from "@/data/units";
import { loadPano, panoUrl } from "./PanoScene";

const FACES = { "-x": 0, "+x": 1, "-z": 4, "+z": 5 } as const;

// both units' entry 360°s, fetched as soon as the tower is up, so the room is
// behind the glass from the first frame of the flight
const textures = new Map<string, THREE.Texture>();

const vert = /* glsl */ `
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const frag = /* glsl */ `
  uniform sampler2D uPano;
  uniform vec3 uEye, uCam, uMin, uMax;
  uniform float uOpacity, uGlass[6];
  uniform vec2 uSill; // glazed band (y) on those faces
  uniform mat4 uMVP;
  varying vec3 vLocal;
  vec2 equirect(vec3 d) {
    d = normalize(d);
    return vec2(atan(d.z, d.x) / 6.28318530718 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265359 + 0.5);
  }
  void main() {
    bool inside = all(greaterThan(uCam, uMin)) && all(lessThan(uCam, uMax));
    float depth = 0.0;
    if (!inside) {
      // where the view ray enters the box, and through which face
      vec3 rd = normalize(vLocal - uCam);
      vec3 inv = 1.0 / rd;
      vec3 ta = (uMin - uCam) * inv, tb = (uMax - uCam) * inv;
      vec3 tn = min(ta, tb);
      float t = max(max(tn.x, tn.y), tn.z);
      int face;
      if (t == tn.x) face = rd.x > 0.0 ? 0 : 1;
      else if (t == tn.y) face = rd.y > 0.0 ? 2 : 3;
      else face = rd.z > 0.0 ? 4 : 5;
      vec3 p = uCam + rd * t;
      if (uGlass[face] < 0.5 || p.y < uSill.x || p.y > uSill.y) discard;
      // sort with the tower as if the room sat just in front of the glass
      vec4 c = uMVP * vec4(uCam + rd * max(t - 0.6, 0.0), 1.0);
      depth = clamp(c.z / c.w * 0.5 + 0.5, 0.0, 1.0);
    }
    gl_FragDepth = depth;
    gl_FragColor = vec4(texture2D(uPano, equirect(vLocal - uEye)).rgb, uOpacity);
    #include <colorspace_fragment>
  }
`;

export default function RoomPortal() {
  const phase = useStore((s) => s.phase);
  const levelId = useStore((s) => s.levelId);
  const mobile = useStore((s) => s.mobile);
  const lv = phase === "floor" || phase === "unit" ? levelById(levelId) : undefined;
  const tourId = lv ? walkthroughForZone(lv.zone) : null;

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uPano: { value: null },
          uEye: { value: new THREE.Vector3() },
          uCam: { value: new THREE.Vector3() },
          uMin: { value: new THREE.Vector3() },
          uMax: { value: new THREE.Vector3() },
          uOpacity: { value: 0 },
          uGlass: { value: [0, 0, 0, 0, 0, 0] },
          uSill: { value: new THREE.Vector2(0.05, 2.95) },
          uMVP: { value: new THREE.Matrix4() },
        },
        vertexShader: vert,
        fragmentShader: frag,
        side: THREE.BackSide,
        transparent: true,
        // written, so the tower's own glass drawn after it cannot show through the room
        depthWrite: true,
      }),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);

  const tour = tourId ? WALKTHROUGHS[tourId] : null;
  const stop = tour ? tour.steps[entryStep(tour.id)] : null;
  const url = tour && stop ? panoUrl(tour, stop.id, mobile) : null;
  useEffect(() => {
    for (const w of Object.values(WALKTHROUGHS)) {
      const u = panoUrl(w, w.steps[entryStep(w.id)].id, mobile);
      if (!textures.has(u)) loadPano(u).then((t) => textures.set(u, t), () => {});
    }
  }, [mobile]);

  const geo = useMemo(() => {
    if (!tour) return null;
    const [x0, y0, z0, x1, y1, z1] = tour.room;
    return new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }, [tour]);
  useEffect(() => () => geo?.dispose(), [geo]);

  const mesh = useMemo(() => new THREE.Mesh(), []);
  const camLocal = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    const tex = url ? textures.get(url) : undefined;
    if (!tour || !stop || !lv || !tex) {
      mat.uniforms.uOpacity.value = 0;
      return;
    }
    const u = mat.uniforms;
    u.uPano.value = tex;
    u.uEye.value.set(...stop.eye);
    u.uMin.value.set(tour.room[0], tour.room[1], tour.room[2]);
    u.uMax.value.set(tour.room[3], tour.room[4], tour.room[5]);
    u.uGlass.value = [0, 0, 0, 0, 0, 0];
    for (const g of tour.glass) u.uGlass.value[FACES[g]] = 1;
    mesh.updateWorldMatrix(true, false);
    camLocal.copy(camera.position);
    mesh.worldToLocal(camLocal);
    u.uCam.value.copy(camLocal);
    u.uMVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    // the room lights up as the camera comes in
    const d = camLocal.distanceTo(u.uEye.value);
    u.uOpacity.value = 1 - THREE.MathUtils.smoothstep(d, 120, 420);
  });

  if (!tour || !lv || !geo) return null;
  return (
    <primitive
      object={mesh}
      geometry={geo}
      material={mat}
      position={[tour.place[0], lv.elevation, tour.place[1]]}
      frustumCulled={false}
      renderOrder={50}
    />
  );
}
