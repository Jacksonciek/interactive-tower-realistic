"use client";

// Blender tower (public/models/tower.glb, built by blender/tower.py). Every
// floor is an object named Floor_<level>; inside it, materials follow a small
// contract so the site keeps its own look and interaction:
//   "LED_Facade" → the animated LED media shader (same as the procedural tower)
//   "Slab"       → slab edge in the zone colour
//   anything else → kept as authored and faded with its floor
// Meshes with a second UV set ("lightmap", baked by blender/tower.py) are drawn
// unlit with the sunset light baked in Cycles (tower-lightmap.webp). The plot
// round the tower ("Site") fades with the city when the basements are shown.

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { DRACO_PATH, TOWER_GLB_URL } from "@/config";
import { ZONES, levelById, type Level } from "@/data/floors";
import { useStore } from "@/lib/store";
import { createEdgeMaterial, createFacadeMaterial } from "./materials";
import { facadeFor } from "./facade";
import { levelIdFromName, type FloorRegistry, type FloorVisual } from "./registry";
import type { Tree } from "../site/Trees";
import { photo, photoTower } from "../site/PhotoCity";
import { SITE_YAW } from "@/config";

type Props = { url: string; registry: FloorRegistry; onReady?: () => void };

export default function GlbTower({ url, registry, onReady }: Props) {
  const gltf = useGLTF(url, DRACO_PATH);
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  const baked = useMemo(() => bakedLight(scene, url), [scene, url]);
  const site = useMemo(() => siteMaterials(scene, baked), [scene, baked]);
  const trees = useMemo(() => plazaTrees(scene), [scene]);
  // drawn with the city's trees (City.tsx), in world space
  useLayoutEffect(() => {
    useStore.setState({ plazaTrees: trees });
    return () => useStore.setState({ plazaTrees: [] });
  }, [trees]);

  // the plaza turns see-through with the city ground when a basement is shown (City.tsx)
  const siteOpacity = useRef(1);
  useFrame((_, dt) => {
    const s = useStore.getState();
    const lv = levelById(s.levelId);
    const seeBelow = (s.phase === "floor" || s.phase === "unit") && !!lv && lv.elevation < 0;
    const o = (siteOpacity.current = THREE.MathUtils.damp(siteOpacity.current, seeBelow ? 0.12 : 1, 4, dt));
    // the plaza is in the pictures of the city too (site/PhotoCity.tsx)
    const plaza = scene.getObjectByName("Site");
    if (plaza) plaza.visible = photo.value < 1;
    for (const m of site) {
      m.opacity = m.userData.base * o;
      m.depthWrite = o > 0.95;
    }
  });

  useLayoutEffect(() => {
    const found: string[] = [];
    // floors are direct children of the scene root
    for (const o of [...scene.children]) {
      const id = levelIdFromName(o.name);
      const lv = id ? levelById(id) : null;
      if (!id || !lv || registry.has(id)) continue;
      o.userData.levelId = id;
      registry.set(id, { levelId: id, object: o, baseY: o.position.y, apply: floorApplier(o, lv, baked) });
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

/**
 * The plaza's trees are drawn with the same leaf-card trees as the city
 * (site/Trees.tsx), at the empties blender/tower.py leaves where they stand
 * (extras: tree = rain | palm, tree_h = height in metres); their shade is baked
 * into the plaza. Returned in world space: the tower stands turned by SITE_YAW.
 */
const UP = new THREE.Vector3(0, 1, 0);
const TREE_KIND = { rain: [0, 10], palm: [2, 11] } as const; // kind, metres per unit of scale (site/Trees.tsx)
function plazaTrees(scene: THREE.Object3D): Tree[] {
  const out: Tree[] = [];
  scene.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  scene.traverse((o) => {
    const k = TREE_KIND[o.userData.tree as keyof typeof TREE_KIND];
    if (!k) return;
    const p = o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv).applyAxisAngle(UP, SITE_YAW);
    out.push([p.x, p.z, o.userData.tree_h / k[1], k[0], p.y]);
  });
  return out;
}

if (TOWER_GLB_URL) useGLTF.preload(TOWER_GLB_URL, DRACO_PATH);

type Faded = THREE.MeshStandardMaterial & { userData: { base: number; emissive: THREE.Color; ei: number } };
type BakedMat = THREE.MeshBasicMaterial & { userData: { base: number; color: THREE.Color; baked?: true } };
const isBaked = (m: THREE.Material | THREE.Material[]) => !Array.isArray(m) && !!m.userData.baked;
type Baked = { map: THREE.Texture; intensity: number } | null;

/** Cycles' sunset is brighter than the live lights the rest of the scene is tuned to. */
const BAKED_EXPOSURE = 0.45;

function bakedLight(scene: THREE.Object3D, url: string): Baked {
  let intensity = 0;
  scene.traverse((o) => {
    if (typeof o.userData.lightMapIntensity === "number") intensity = o.userData.lightMapIntensity;
  });
  if (!intensity) return null;
  const map = new THREE.TextureLoader().load(url.replace(/\.glb$/, "-lightmap.webp"));
  map.flipY = false;
  map.channel = 1;
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, intensity: intensity * BAKED_EXPOSURE };
}

// singlePass: three.js draws a two-sided transparent mesh twice and rebuilds its material
// both times, every frame. With some 150 of them in the tower that alone took most of a
// frame's time, so every material here sets forceSinglePass.

/** Unlit material carrying the baked light; the authored colour and texture stay. */
function toBaked(src: THREE.MeshStandardMaterial, baked: NonNullable<Baked>): BakedMat {
  const m = new THREE.MeshBasicMaterial({
    name: src.name,
    map: src.map,
    color: src.color,
    lightMap: baked.map,
    lightMapIntensity: baked.intensity,
    side: src.side,
    transparent: true,
    forceSinglePass: true, // see singlePass
    opacity: src.opacity,
  }) as BakedMat;
  m.userData = { base: src.opacity, color: src.color.clone(), baked: true };
  return m;
}

/** Swaps the baked meshes under `root` to unlit materials (once per source material). */
function swapBaked(root: THREE.Object3D, baked: Baked, skip: (name: string) => boolean) {
  const out: BakedMat[] = [];
  if (!baked) return out;
  const made = new Map<THREE.Material, BakedMat>();
  root.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || !m.geometry.attributes.uv1) return;
    const src = (m.userData.authored ??= m.material) as THREE.MeshStandardMaterial;
    if (Array.isArray(src) || skip(src.name)) return;
    let b = made.get(src);
    if (!b) {
      b = toBaked(src, baked);
      made.set(src, b);
      out.push(b);
    }
    m.material = b;
  });
  return out;
}

function siteMaterials(scene: THREE.Object3D, baked: Baked) {
  const site = scene.getObjectByName("Site");
  if (!site) return [];
  // once per scene: React Strict Mode runs memos twice and keeps the first result
  if (site.userData.mats) return site.userData.mats as BakedMat[];
  const mats = (site.userData.mats = swapBaked(site, baked, () => false));
  site.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || isBaked(m.material)) return;
    const f = (m.material as THREE.Material).clone() as BakedMat;
    f.transparent = true;
    f.forceSinglePass = true; // see singlePass
    f.userData = { base: f.opacity, color: new THREE.Color() };
    m.material = f;
    mats.push(f);
  });
  return mats;
}

/**
 * Other parts of a floor (slab edges, crown, terraces) show the path-traced pictures of the tower too.
 * `mine` = how much of it this floor shows: none once it lifts away or opens.
 */
function withPictures<T extends THREE.Material>(m: T, mine: { value: number }, glow: { value: THREE.Vector4 }): T {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, photoTower.uniforms, { uPhoto: mine, uGlow: glow });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPicWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvPicWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vPicWorld;\nuniform float uPhoto;\nuniform vec4 uGlow;\n${photoTower.glsl}`)
      .replace(
        "#include <colorspace_fragment>",
        /* glsl */ `
        vec3 picN = normalize(cross(dFdx(vPicWorld), dFdy(vPicWorld)));
        if (dot(picN, cameraPosition - vPicWorld) < 0.0) picN = -picN;
        vec4 pic = towerSlides(vPicWorld, picN);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(pic.rgb, uGlow.rgb, uGlow.a), pic.a * uPhoto);
        #include <colorspace_fragment>`,
      );
  };
  m.customProgramCacheKey = () => "pictures";
  return m;
}

function floorApplier(root: THREE.Object3D, lv: Level, baked: Baked) {
  const isRoof = lv.id === "Roof";
  const facade = createFacadeMaterial(facadeFor(lv));
  const facadeBase = isRoof ? 0.35 : 1;
  const mine = facade.uniforms.uPhoto as { value: number };
  const glow = { value: new THREE.Vector4() }; // zone colour and how much of it
  const edge = withPictures(createEdgeMaterial(ZONES[lv.zone].color), mine, glow);
  const extras: Faded[] = [];
  const cloned = new Map<THREE.Material, Faded>();
  // no sunset reaches the basements: they keep the live lights
  const bakedMats = swapBaked(root, lv.elevation < 0 ? null : baked, (n) => n === "LED_Facade" || n === "Slab");
  for (const m of bakedMats) withPictures(m, mine, glow);

  root.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || isBaked(m.material)) return;
    // keep the authored material: effects can run twice (React Strict Mode)
    const src = (m.userData.authored ??= m.material) as THREE.MeshStandardMaterial;
    if (src.name === "LED_Facade") m.material = facade;
    else if (src.name === "Slab") m.material = edge;
    else {
      let f = cloned.get(src);
      if (!f) {
        f = withPictures(src.clone() as Faded, mine, glow);
        f.transparent = true;
        f.forceSinglePass = true;
        f.userData = { base: src.opacity, emissive: src.emissive.clone(), ei: src.emissiveIntensity };
        cloned.set(src, f);
        extras.push(f);
      }
      m.material = f;
    }
  });

  return (v: FloorVisual, zone: THREE.Color) => {
    const u = facade.uniforms;
    mine.value = v.opacity * (1 - v.cutaway);
    // floors under the chosen one darken instead
    if (v.dim > v.highlight) glow.value.set(0, 0, 0, v.dim * 0.6);
    else glow.value.set(zone.r, zone.g, zone.b, v.highlight * 0.35);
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
    for (const m of bakedMats) {
      m.opacity = m.userData.base * v.opacity * (1 - v.cutaway * 0.85);
      m.depthWrite = m.opacity > 0.98;
      m.color.copy(m.userData.color).lerp(zone, v.highlight * 0.35).multiplyScalar(1 - v.dim * 0.5);
      m.visible = m.opacity > 0.01;
    }
  };
}
