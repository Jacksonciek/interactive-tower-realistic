"use client";

import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { DRACO_PATH } from "@/config";

const noRaycast = () => null;

// Blender trees (public/models/trees.glb, blender/trees.py): alpha-cut leaf cards
// over one texture atlas, ~1 m tall at scale 1. [x, z, scale, kind, y?]
export type Tree = [number, number, number, number, number?];
const TREES_URL = "/models/trees.glb";
const TREE_KINDS = ["RainTree", "RoundTree", "Palm"] as const;
/** metres of tree per unit of scale, per kind */
const TREE_SIZE = [10, 8, 11];
/** height the leaves' normals point away from, per kind */
const CROWN_Y = [0.66, 0.6, 0.7];

/** The leaf cards' normals follow the crown, so it is shaded as one round mass and not card by card. */
function crownNormals(src: THREE.BufferGeometry, y: number) {
  const g = src.clone();
  const p = g.getAttribute("position"), uv = g.getAttribute("uv");
  const n = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    // the bark is the atlas' bottom right corner (glTF's v runs down)
    const bark = uv.getX(i) > 0.49 && uv.getY(i) > 0.74;
    if (bark) v.set(p.getX(i), 0, p.getZ(i));
    else v.set(p.getX(i), (p.getY(i) - y) * 1.6 + 0.12, p.getZ(i));
    v.normalize().toArray(n, i * 3);
  }
  g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
  return g;
}

/** opacity: the ground's, which turns see-through while a basement is shown */
export default function Trees({ items, opacity }: { items: Tree[]; opacity: RefObject<number> }) {
  const gltf = useGLTF(TREES_URL, DRACO_PATH);
  const kinds = useMemo(() => {
    let material: THREE.MeshStandardMaterial | null = null;
    return TREE_KINDS.map((name, k) => {
      const mesh = gltf.scene.getObjectByName(name) as THREE.Mesh;
      if (!material) {
        material = (mesh.material as THREE.MeshStandardMaterial).clone();
        // the city's ground, streets and buildings are all drawn in the transparent pass
        // (they fade), ordered by renderOrder: the trees go with them, after the streets,
        // or the ground would be drawn over them
        material.transparent = true;
        material.alphaTest = 0.45;
        material.side = THREE.DoubleSide;
        // see-through double-sided meshes are drawn twice by default, with the normals turned round
        material.forceSinglePass = true;
        material.metalness = 0;
        material.roughness = 0.85;
        // thin leaves and palm leaflets average away in the smaller mipmaps and the
        // alpha test then drops them: raise alpha with the mip level
        material.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace(
            "#include <alphatest_fragment>",
            /* glsl */ `
            // cards seen edge-on are only slivers
            vec3 cardN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
            if (vMapUv.x < 0.5 && abs(dot(cardN, normalize(vViewPosition))) < 0.15) discard;
            vec2 leafD = fwidth(vMapUv) * 1024.0;
            float leafA = texture2D(map, vMapUv).a * (1.0 + 0.4 * max(0.0, log2(max(max(leafD.x, leafD.y), 1e-4))));
            if (leafA < alphaTest) discard;
            diffuseColor.a = opacity;
            `,
          );
          // crown normals (crownNormals) are the same from both sides of a card
          sh.fragmentShader = sh.fragmentShader.replace(
            "#include <normal_fragment_begin>",
            "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;",
          );
        };
      }
      return { geometry: crownNormals(mesh.geometry, CROWN_Y[k]), material, items: items.filter((t) => t[3] === k), size: TREE_SIZE[k] };
    });
  }, [gltf, items]);
  useFrame(() => {
    const m = kinds[0].material;
    m.opacity = opacity.current;
    m.depthWrite = opacity.current > 0.95;
  });
  return (
    <>
      {kinds.map((k, i) => (
        <TreeKind key={TREE_KINDS[i]} {...k} />
      ))}
    </>
  );
}

function TreeKind({ geometry, material, items, size }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: Tree[]; size: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!ref.current) return; // no trees of this kind
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    items.forEach(([x, z, s, , y = 0], i) => {
      const h = Math.abs(Math.sin(x * 3.1 + z * 7.7)) % 1;
      q.setFromAxisAngle(up, h * Math.PI * 2);
      const k = size * s;
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(k * (0.9 + h * 0.2), k, k * (0.9 + h * 0.2)));
      ref.current!.setMatrixAt(i, m);
      // a little variety in the green from tree to tree
      ref.current!.setColorAt(i, c.setScalar(1.2 + h * 0.4));
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [items, size]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} renderOrder={6} raycast={noRaycast} />;
}

useGLTF.preload(TREES_URL, DRACO_PATH);
