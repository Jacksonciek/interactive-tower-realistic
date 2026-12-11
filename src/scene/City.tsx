"use client";

// Site context built from real map data (OpenStreetMap, via scripts/build-site.mjs):
// the JB and Woodlands shorelines and the Johor Strait, the Causeway and the
// RTS Link, the viaducts and streets around JB Sentral / CIQ, R&F Princess Cove,
// the reclaimed plot in front of the tower and every building footprint.
// The ground is the same map rendered from above in Blender at sunset
// (npm run backdrops): a 20 km tile under the OSM land shapes, on top of a
// 164 km tile of southern Johor and Singapore for the view from high up.

import { use, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import Label from "./Label";
import { useStore } from "@/lib/store";
import { levelById } from "@/data/floors";
import { loadSite } from "./site/data";
import { buildingGeometry, flatPolygons, lineList, lineToPolygon, ribbonGeometry, treePoints } from "./site/geometry";
import { createBuildingMaterial, createGroundMaterial, createRoadMaterial, createWaterMaterial } from "./site/materials";
import Traffic from "./site/Traffic";

const noRaycast = () => null;

// ground render rectangles [x0, z0, width, depth] in world metres (blender/city_osm.py)
const LOCAL_RECT: [number, number, number, number] = [-10240, -7680, 20480, 15360];
const REGION_RECT: [number, number, number, number] = [-81920, -61440, 163840, 122880];
// the OSM coastline is clipped to this rectangle; its edges blend into the regional tile
const COAST: [number, number, number, number, number] = [-10000, -7000, 10000, 7000, 1500];

export default function City() {
  const site = use(loadSite());
  const mobile = useStore((s) => s.mobile);
  const reach = mobile ? 1900 : 3400;

  const [groundLocal, groundRegion] = useTexture(["/renders/site/ground-local.webp", "/renders/site/ground-region.webp"]);

  const scene = useMemo(() => {
    const land = flatPolygons(site.land);
    const water = flatPolygons(site.water.map((w) => (w.line ? lineToPolygon(w.p, w.w ?? 10) : w.p)));
    const buildings = buildingGeometry(site, reach);
    const lines = lineList(site, reach);
    const roads = ribbonGeometry(lines.roads);
    const rail = ribbonGeometry(lines.rail);
    const trees = treePoints(site, reach, mobile ? 2500 : 9000);
    return { land, water, buildings, roads, rail, roadLines: lines.roads, pillars: [...roads.pillars, ...rail.pillars], trees };
  }, [site, reach, mobile]);

  const mats = useMemo(
    () => ({
      land: withMap(createGroundMaterial({ rect: LOCAL_RECT, fade: COAST }), groundLocal),
      region: withMap(createGroundMaterial({ rect: REGION_RECT }), groundRegion),
      sea: createWaterMaterial(COAST),
      building: createBuildingMaterial(),
      road: createRoadMaterial(),
      rail: createRoadMaterial({ rail: true }),
      inland: (() => {
        const m = createWaterMaterial();
        m.polygonOffset = true;
        m.polygonOffsetFactor = -2;
        m.polygonOffsetUnits = -2;
        return m;
      })(),
      pillar: new THREE.MeshStandardMaterial({ color: "#8a8780", roughness: 0.9 }),
      tree: new THREE.MeshStandardMaterial({ color: "#3a5a2c", roughness: 1, flatShading: true }),
    }),
    [groundLocal, groundRegion],
  );

  // Seeing the basements: the ground around the tower turns see-through.
  const sel = useStore((s) => s.levelId);
  const phase = useStore((s) => s.phase);
  const lv = levelById(sel);
  const seeBelow = (phase === "floor" || phase === "unit") && !!lv && lv.elevation < 0;
  const opacity = useRef(1);
  useFrame((state, dt) => {
    opacity.current = THREE.MathUtils.damp(opacity.current, seeBelow ? 0.12 : 1, 4, dt);
    const o = opacity.current;
    mats.land.uniforms.uOpacity.value = o;
    mats.land.depthWrite = o > 0.95;
    mats.road.uniforms.uOpacity.value = o;
    mats.rail.uniforms.uOpacity.value = o;
    if (!useStore.getState().reducedMotion) {
      const t = state.clock.elapsedTime;
      mats.sea.uniforms.uTime.value = t;
      mats.inland.uniforms.uTime.value = t;
    }
  });

  return (
    <group>
      {/* southern Johor and Singapore, seen from high up */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -4, 0]} material={mats.region} renderOrder={-2} raycast={noRaycast}>
        <planeGeometry args={[REGION_RECT[2], REGION_RECT[3]]} />
      </mesh>
      {/* the strait; land polygons cut it to the real shoreline */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.5, 0]} material={mats.sea} renderOrder={-1} raycast={noRaycast}>
        <planeGeometry args={[20000, 14000]} />
      </mesh>
      <mesh geometry={scene.land} material={mats.land} renderOrder={1} raycast={noRaycast} />
      <mesh geometry={scene.water} material={mats.inland} renderOrder={3} raycast={noRaycast} />
      <mesh geometry={scene.roads.geometry} material={mats.road} renderOrder={4} raycast={noRaycast} />
      <mesh geometry={scene.rail.geometry} material={mats.rail} renderOrder={5} raycast={noRaycast} />
      <mesh geometry={scene.buildings} material={mats.building} raycast={noRaycast} />
      <Pillars items={scene.pillars} material={mats.pillar} />
      <Trees items={scene.trees} material={mats.tree} />
      <Traffic lines={scene.roadLines} />
      <GeoLabels />
    </group>
  );
}

/** Shader uniforms are cloned when merged, so textures are set afterwards. The renders have north at the top row. */
function withMap(m: THREE.ShaderMaterial, map: THREE.Texture) {
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.flipY = false;
  map.needsUpdate = true;
  m.uniforms.uMap.value = map;
  return m;
}

function Pillars({ items, material }: { items: [number, number, number, number][]; material: THREE.Material }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    items.forEach(([x, z, h, w], i) => {
      m.makeScale(Math.min(w * 0.35, 4), h, 2.2).setPosition(x, 0, z);
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geo, material, items.length]} raycast={noRaycast} />;
}

function Trees({ items, material }: { items: [number, number, number][]; material: THREE.Material }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 0).translate(0, 1, 0), []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    items.forEach(([x, z, s], i) => {
      m.makeScale(4 * s, 3.5 * s, 4 * s).setPosition(x, 0, z);
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geo, material, items.length]} raycast={noRaycast} />;
}

function GeoLabels() {
  const phase = useStore((s) => s.phase);
  if (phase !== "tower") return null;
  return (
    <group>
      <Label position={[650, 60, 1700]} text="Singapore" sub="Woodlands" height={80} weight={700} />
      <Label position={[-1100, 25, 800]} text="Johor Strait" height={41} weight={700} />
      <Label position={[480, 50, 560]} text="Causeway" sub="& RTS Link" height={60} weight={700} />
    </group>
  );
}
