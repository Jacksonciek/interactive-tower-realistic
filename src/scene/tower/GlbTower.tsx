"use client";

// Blender tower (public/models/tower.glb, built by blender/tower.py). Every
// floor is an object named Floor_<level>; inside it, materials follow a small
// contract so the site keeps its own look and interaction:
//   "LED_Facade" → the animated LED media shader (same as the procedural tower)
//   "Slab"       → slab edge in the zone colour
//   anything else → kept as authored and faded with its floor

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { DRACO_PATH, TOWER_GLB_URL } from "@/config";
import { ZONES, levelById, type Level } from "@/data/floors";
import { createEdgeMaterial, createFacadeMaterial } from "./materials";
import { facadeFor } from "./facade";
import { levelIdFromName, type FloorRegistry, type FloorVisual } from "./registry";

type Props = { url: string; registry: FloorRegistry; onReady?: () => void };

export default function GlbTower({ url, registry, onReady }: Props) {
  const gltf = useGLTF(url, DRACO_PATH);
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);

  useLayoutEffect(() => {
    const found: string[] = [];
    // floors are direct children of the scene root
    for (const o of [...scene.children]) {
      const id = levelIdFromName(o.name);
      const lv = id ? levelById(id) : null;
      if (!id || !lv || registry.has(id)) continue;
      o.userData.levelId = id;
      registry.set(id, { levelId: id, object: o, baseY: o.position.y, apply: floorApplier(o, lv) });
      found.push(id);
    }
    if (process.env.NODE_ENV !== "production") {
      // eslint-disable-next-line no-console
      console.info(`[GlbTower] ${found.length} floors found in ${url}`);
    }
    onReady?.();
    return () => found.forEach((id) => registry.delete(id));
  }, [scene, registry, url, onReady]);

  return <primitive object={scene} />;
}

if (TOWER_GLB_URL) useGLTF.preload(TOWER_GLB_URL, DRACO_PATH);

type Faded = THREE.MeshStandardMaterial & { userData: { base: number; emissive: THREE.Color; ei: number } };

function floorApplier(root: THREE.Object3D, lv: Level) {
  const isRoof = lv.id === "Roof";
  const facade = createFacadeMaterial(facadeFor(lv));
  const facadeBase = isRoof ? 0.35 : 1;
  const edge = createEdgeMaterial(ZONES[lv.zone].color);
  const extras: Faded[] = [];
  const cloned = new Map<THREE.Material, Faded>();

  root.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    // keep the authored material: effects can run twice (React Strict Mode)
    const src = (m.userData.authored ??= m.material) as THREE.MeshStandardMaterial;
    if (src.name === "LED_Facade") m.material = facade;
    else if (src.name === "Slab") m.material = edge;
    else {
      let f = cloned.get(src);
      if (!f) {
        f = src.clone() as Faded;
        f.transparent = true;
        f.userData = { base: src.opacity, emissive: src.emissive.clone(), ei: src.emissiveIntensity };
        cloned.set(src, f);
        extras.push(f);
      }
      m.material = f;
    }
  });

  return (v: FloorVisual, zone: THREE.Color) => {
    const u = facade.uniforms;
    u.uHighlight.value = v.highlight;
    u.uOpacity.value = facadeBase * v.opacity * (1 - v.cutaway * 0.92);
    u.uDim.value = v.dim;
    u.uZone.value.copy(zone);
    facade.depthWrite = u.uOpacity.value > 0.97;
    facade.visible = u.uOpacity.value > 0.01;
    // zone lines stay subtle until a zone is hovered or selected
    edge.opacity = v.opacity * (0.12 + 0.88 * v.highlight) * (1 - v.dim * 0.5);
    edge.visible = edge.opacity > 0.01;
    for (const m of extras) {
      m.opacity = m.userData.base * v.opacity * (1 - v.cutaway * 0.85);
      m.depthWrite = m.opacity > 0.98;
      m.emissive.copy(m.userData.emissive).lerp(zone, v.highlight * 0.5);
      m.emissiveIntensity = m.userData.ei * (1 - v.dim * 0.5) + v.highlight * 0.4;
      m.visible = m.opacity > 0.01;
    }
  };
}
