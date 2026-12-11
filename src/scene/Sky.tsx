"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { SITE_YAW } from "@/config";
import { HAZE, SKY_URL } from "./sunset";

/**
 * The sunset sky rendered in Blender (Nishita sky, npm run backdrops), on a dome
 * that travels with the camera. The render is in tower space, so the dome is
 * turned with the tower. Below the horizon it fades to the haze of the fog.
 */
export function SkyDome() {
  const map = useTexture(SKY_URL);
  const mat = useMemo(() => {
    map.colorSpace = THREE.SRGBColorSpace;
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: { uMap: { value: map }, uHaze: { value: HAZE.clone() } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uHaze;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          // equirectangular, as rendered by blender/render.py (centre = +x, right = +z)
          vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5);
          vec3 col = texture2D(uMap, uv).rgb;
          // into the horizon and under it: the same haze as the fog over the land
          col = mix(col, uHaze, smoothstep(0.03, -0.02, d.y) * 0.85);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
  }, [map]);
  const camera = useThree((s) => s.camera);
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    ref.current?.position.copy(camera.position);
  });
  return (
    <mesh ref={ref} material={mat} rotation={[0, SITE_YAW, 0]} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[7000, 64, 32]} />
    </mesh>
  );
}
