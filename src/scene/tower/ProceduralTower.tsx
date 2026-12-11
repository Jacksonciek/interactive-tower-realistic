"use client";

// Placeholder tower built in code: one named group per floor (Floor_<level>),
// extruded from the real typical-floor footprint and dressed to match the
// renders in gedung/: LED media mesh over the podium and the shaft, a dark
// glazed sky-lobby break with a landscaped ledge, a glazed drop-off lobby with
// canopy, and a white-slab rooftop with the cantilever pool and an LED fin.
// Replace with a Blender .glb by setting TOWER_GLB_URL in src/config.ts (see README).

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useTexture } from "@react-three/drei";
import { LEVELS, ZONES } from "@/data/floors";
import { PODIUM_FOOTPRINT, TOWER_FOOTPRINT } from "@/data/plans";
import { createEdgeMaterial, createFacadeMaterial } from "./materials";
import { PODIUM_HALF, TOWER_HALF, facadeFor } from "./facade";
import { floorObjectName, type FloorRegistry, type FloorVisual } from "./registry";
import { planToShape } from "./geometry";

const SLAB = 0.45;

type Props = { registry: FloorRegistry; onReady?: () => void };

export default function ProceduralTower({ registry, onReady }: Props) {
  const geos = useMemo(() => {
    const towerShape = planToShape(TOWER_FOOTPRINT);
    const podiumShape = planToShape(PODIUM_FOOTPRINT);
    const cache = new Map<string, THREE.ExtrudeGeometry>();
    const get = (shape: "tower" | "podium", depth: number) => {
      const key = `${shape}-${depth.toFixed(2)}`;
      if (!cache.has(key)) {
        const g = new THREE.ExtrudeGeometry(shape === "tower" ? towerShape : podiumShape, { depth, bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        cache.set(key, g);
      }
      return cache.get(key)!;
    };
    return { get };
  }, []);

  const floors = useMemo(
    () =>
      LEVELS.map((lv) => {
        const isRoof = lv.id === "Roof";
        const facadeH = isRoof ? 1.4 : lv.height - SLAB;
        const facade = createFacadeMaterial(facadeFor(lv));
        if (isRoof) facade.uniforms.uOpacity.value = 0.35;
        const edge = createEdgeMaterial(ZONES[lv.zone].color);
        // the lobby and the sky-lobby break sit back from the facade line
        const inset = lv.zone === "lobby" ? 0.93 : lv.zone === "mice" ? 0.96 : 1;
        // extra parts of this floor (signs, canopy, rooftop) fade with it
        const extras: { mat: THREE.Material & { opacity: number }; base: number }[] = [];
        const fade: Fade = (m) => {
          extras.push({ mat: m, base: m.opacity });
          m.transparent = true;
          return m;
        };
        return { lv, isRoof, facadeH, facade, edge, inset, extras, fade };
      }),
    [],
  );

  const refs = useRef<Record<string, THREE.Object3D>>({});

  useLayoutEffect(() => {
    for (const f of floors) {
      const baseOpacityFacade = f.isRoof ? 0.35 : 1;
      const apply = (v: FloorVisual, zone: THREE.Color) => {
        const u = f.facade.uniforms;
        u.uHighlight.value = v.highlight;
        u.uOpacity.value = baseOpacityFacade * v.opacity * (1 - v.cutaway * 0.92);
        u.uDim.value = v.dim;
        u.uZone.value.copy(zone);
        f.facade.depthWrite = u.uOpacity.value > 0.97;
        f.facade.visible = u.uOpacity.value > 0.01;
        // zone lines stay subtle until a zone is hovered or selected
        f.edge.opacity = v.opacity * (0.12 + 0.88 * v.highlight) * (1 - v.dim * 0.5);
        f.edge.visible = f.edge.opacity > 0.01;
        for (const e of f.extras) {
          e.mat.opacity = e.base * v.opacity * (1 - v.cutaway * 0.85);
          e.mat.visible = e.mat.opacity > 0.01;
        }
      };
      registry.set(f.lv.id, {
        levelId: f.lv.id,
        object: refs.current[f.lv.id],
        baseY: f.lv.elevation,
        apply,
      });
    }
    onReady?.();
    return () => {
      for (const f of floors) registry.delete(f.lv.id);
    };
  }, [floors, registry, onReady]);

  return (
    <group name="ProceduralTower">
      {floors.map(({ lv, isRoof, facadeH, facade, edge, inset, fade }) => {
        const shape = lv.footprint;
        return (
          <group
            key={lv.id}
            name={floorObjectName(lv.id)}
            position={[0, lv.elevation, 0]}
            userData={{ levelId: lv.id }}
            ref={(o) => {
              if (o) refs.current[lv.id] = o;
            }}
          >
            {/* slab / floor line in zone colour */}
            <mesh geometry={geos.get(shape, SLAB)} material={edge} />
            {/* curtain wall + LED mesh */}
            <mesh geometry={geos.get(shape, facadeH)} material={facade} position={[0, SLAB, 0]} scale={[inset, 1, inset]} />
            {lv.id === "G" && <DropOff fade={fade} />}
            {lv.id === "6A" && <SkyGarden height={lv.height} />}
            {/* operators' signs at the crown, each on the right of its face: Oakwood on the north (city) face, Hyatt Place opposite on the south face */}
            {lv.id === "28" && <LogoSign url="/assets/img/logo-oakwood.png" y={lv.height * 0.2} width={24} x={10} fade={fade} />}
            {lv.id === "27" && <LogoSign url="/assets/img/logo-hyatt-place.png" y={lv.height * 0.4} width={12} x={14} side="south" fade={fade} />}
            {isRoof && <RoofTop fade={fade} />}
          </group>
        );
      })}
    </group>
  );
}

type Fade = <M extends THREE.Material & { opacity: number }>(m: M) => M;

/**
 * Arrival on the north side, as in the drop-off render: a deep canopy with a
 * grid of downlights on two round columns, a pool of warm light on the paving,
 * and steel V-braces across the glazed Level 1 band above.
 */
function DropOff({ fade }: { fade: Fade }) {
  const mats = useMemo(
    () => ({
      canopy: fade(new THREE.MeshStandardMaterial({ color: "#14191e", roughness: 0.45, metalness: 0.6 })),
      soffit: fade(new THREE.MeshStandardMaterial({ color: "#2a2018", roughness: 0.8 })),
      light: fade(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 1.0), toneMapped: false })),
      column: fade(new THREE.MeshStandardMaterial({ color: "#1b2228", roughness: 0.3, metalness: 0.7 })),
      brace: fade(new THREE.MeshStandardMaterial({ color: "#101418", roughness: 0.4, metalness: 0.8 })),
      pool: fade(
        new THREE.MeshBasicMaterial({
          map: (() => {
            const c = document.createElement("canvas");
            c.width = c.height = 128;
            const g = c.getContext("2d")!;
            const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
            gr.addColorStop(0, "rgba(255,190,120,0.55)");
            gr.addColorStop(1, "rgba(255,190,120,0)");
            g.fillStyle = gr;
            g.fillRect(0, 0, 128, 128);
            const t = new THREE.CanvasTexture(c);
            t.colorSpace = THREE.SRGBColorSpace;
            return t;
          })(),
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      ),
    }),
    [fade],
  );
  const lights = useMemo(() => {
    const list: [number, number][] = [];
    for (let x = -15; x <= 15; x += 3.75) for (const z of [-1.5, -5, -8.5]) list.push([x, z]);
    return list;
  }, []);
  const braces = useMemo(() => {
    // V pairs across the Level 1 band (8 – 14 m), 8 m bays
    const list: { x: number; y: number; len: number; rot: number }[] = [];
    const y0 = 8.3, y1 = 13.7;
    for (let x = -24; x < 24; x += 8) {
      const dx = 4, dy = y1 - y0, len = Math.hypot(dx, dy), rot = Math.atan2(dx, dy);
      list.push({ x: x + 2, y: (y0 + y1) / 2, len, rot: -rot });
      list.push({ x: x + 6, y: (y0 + y1) / 2, len, rot });
    }
    return list;
  }, []);
  return (
    <group position={[0, 0, -PODIUM_HALF[1]]}>
      <mesh position={[0, 7.6, -5]} material={mats.canopy}>
        <boxGeometry args={[36, 0.8, 12]} />
      </mesh>
      <mesh position={[0, 7.19, -5]} rotation={[Math.PI / 2, 0, 0]} material={mats.soffit}>
        <planeGeometry args={[35, 11.5]} />
      </mesh>
      {lights.map(([x, z], i) => (
        <mesh key={i} position={[x, 7.17, z]} rotation={[Math.PI / 2, 0, 0]} material={mats.light}>
          <circleGeometry args={[0.28, 12]} />
        </mesh>
      ))}
      {[-9, 9].map((x) => (
        <mesh key={x} position={[x, 3.6, -9]} material={mats.column}>
          <cylinderGeometry args={[0.65, 0.65, 7.2, 20]} />
        </mesh>
      ))}
      <mesh position={[0, 0.06, -5]} rotation={[-Math.PI / 2, 0, 0]} material={mats.pool}>
        <planeGeometry args={[44, 22]} />
      </mesh>
      {braces.map((b, i) => (
        <mesh key={i} position={[b.x, b.y, -0.6]} rotation={[0, 0, b.rot]} material={mats.brace}>
          <boxGeometry args={[0.45, b.len, 0.45]} />
        </mesh>
      ))}
    </group>
  );
}

/** Landscaped ledge on the podium roof where the shaft steps in (top of L6A). */
function SkyGarden({ height }: { height: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const pts = useMemo(() => {
    const list: [number, number, number][] = [];
    let s = 5;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let x = -25; x <= 25; x += 3.2) {
      list.push([x + r(), height + 0.2, -17.6 - r() * 0.8]);
      list.push([x + r(), height + 0.2, 17.6 + r() * 0.8]);
    }
    for (let z = -15; z <= 15; z += 3.2) list.push([26 + r(), height + 0.2, z + r()]);
    return list;
  }, [height]);
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 0).translate(0, 1, 0), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#2f5a2c", emissive: "#1d3a12", emissiveIntensity: 0.6, flatShading: true }), []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    pts.forEach(([x, y, z], i) => {
      const k = 0.8 + ((i * 37) % 10) / 20;
      m.makeScale(1.3 * k, 1.6 * k, 1.3 * k).setPosition(x, y, z);
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [pts]);
  return <instancedMesh ref={ref} args={[geo, mat, pts.length]} />;
}

/** Illuminated logo on the north or south facade, from the operator's artwork in public/assets/img. */
function LogoSign({
  url,
  y,
  width,
  x = 0,
  side = "north",
  fade,
}: {
  url: string;
  y: number;
  width: number;
  /** offset from the centre of the face, positive to the right as seen from outside */
  x?: number;
  side?: "north" | "south";
  fade: Fade;
}) {
  const tex = useTexture(url);
  const { mat, aspect } = useMemo(() => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const img = tex.image as { width: number; height: number };
    // signage glows a little brighter than the LED mesh behind it
    const m = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.6, 1.6, 1.6), transparent: true, toneMapped: false, depthWrite: false });
    return { mat: fade(m), aspect: img.height / img.width };
  }, [tex, fade]);
  const north = side === "north";
  const z = (TOWER_HALF[1] + 0.35) * (north ? -1 : 1);
  return (
    <mesh position={[north ? -x : x, y + (width * aspect) / 2, z]} rotation={[0, north ? Math.PI : 0, 0]} material={mat} renderOrder={3}>
      <planeGeometry args={[width, width * aspect]} />
    </mesh>
  );
}

/**
 * Open rooftop (L29 and above): white roof slabs, the glazed sky bar and
 * fine-dining pavilions, the cantilever infinity pool over the Singapore side,
 * and the LED fin rising at the north-west corner.
 */
function RoofTop({ fade }: { fade: Fade }) {
  const mats = useMemo(
    () => ({
      slab: fade(new THREE.MeshStandardMaterial({ color: "#dfe6ee", emissive: "#9fb0c0", emissiveIntensity: 0.25, roughness: 0.6, envMapIntensity: 0.15 })),
      glass: fade(new THREE.MeshStandardMaterial({ color: "#3b2a1e", emissive: "#ffb46e", emissiveIntensity: 0.55, roughness: 0.2, metalness: 0.2 })),
      water: fade(new THREE.MeshStandardMaterial({ color: "#3fb6d8", emissive: "#1d86a8", emissiveIntensity: 0.9, roughness: 0.1, metalness: 0.1 })),
      fin: fade(new THREE.MeshBasicMaterial({ color: "#5a2f78", toneMapped: false })),
    }),
    [fade],
  );
  // plan → world: x = -(px - 24.7), z = -(py - 16.05)
  return (
    <group>
      {/* roof slab of L29, slightly oversailing */}
      <mesh position={[0, 0.3, 0]} material={mats.slab}>
        <boxGeometry args={[51, 0.6, 34]} />
      </mesh>
      {/* sky bar pavilion (north-east) with its white roof */}
      <mesh position={[8, 2.9, -5]} material={mats.glass}>
        <boxGeometry args={[26, 4.6, 16]} />
      </mesh>
      <mesh position={[8, 5.5, -5]} material={mats.slab}>
        <boxGeometry args={[29, 0.6, 19]} />
      </mesh>
      {/* fine-dining box above, stepped back */}
      <mesh position={[11, 7.9, -6]} material={mats.glass}>
        <boxGeometry args={[14, 4.2, 10]} />
      </mesh>
      <mesh position={[11, 10.3, -6]} material={mats.slab}>
        <boxGeometry args={[16, 0.6, 12]} />
      </mesh>
      {/* cantilever infinity pool, overhanging the Singapore side */}
      <mesh position={[24.7 - 11, 1.1, -(-1.6 - 16.05)]} material={mats.water}>
        <boxGeometry args={[22, 1.2, 6.4]} />
      </mesh>
      <mesh position={[24.7 - 11, 0.2, -(-1.6 - 16.05)]} material={mats.slab}>
        <boxGeometry args={[23, 0.6, 7.4]} />
      </mesh>
      {/* LED fin at the north-west corner */}
      <mesh position={[-24.2, 6, -15.6]} material={mats.fin}>
        <boxGeometry args={[0.8, 16, 4]} />
      </mesh>
    </group>
  );
}
