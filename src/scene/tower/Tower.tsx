"use client";

import { useCallback, useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { LEVELS, ZONES, levelById } from "@/data/floors";
import { useStore } from "@/lib/store";
import { TOWER_GLB_URL } from "@/config";
import ProceduralTower from "./ProceduralTower";
import GlbTower from "./GlbTower";
import { facadeTime } from "./materials";
import { levelIdFromObject, type FloorRegistry, type FloorVisual } from "./registry";

type Anim = FloorVisual & { lift: number };

export default function Tower() {
  const registry = useMemo<FloorRegistry>(() => new Map(), []);
  const anim = useRef<Record<string, Anim>>({});
  const zoneColors = useMemo(() => {
    const m: Record<string, THREE.Color> = {};
    for (const lv of LEVELS) m[lv.id] = new THREE.Color(ZONES[lv.zone].color);
    return m;
  }, []);
  const setSceneReady = useStore((s) => s.setSceneReady);
  const onReady = useCallback(() => setSceneReady(), [setSceneReady]);

  useFrame((state, dt) => {
    const s = useStore.getState();
    facadeTime.value = s.reducedMotion ? 0 : state.clock.elapsedTime;
    const sel = levelById(s.levelId);
    const inFloor = (s.phase === "floor" || s.phase === "unit") && sel;
    const k = Math.min(dt, 0.25);
    for (const lv of LEVELS) {
      const e = registry.get(lv.id);
      if (!e || !e.object) continue;
      const a = (anim.current[lv.id] ??= { highlight: 0, opacity: 1, dim: 0, cutaway: 0, lift: 0 });
      let t: Anim = { highlight: 0, opacity: 1, dim: 0, cutaway: 0, lift: 0 };
      if (inFloor) {
        // floors above lift away, the chosen floor opens (on hotel floors its plan then builds up, FloorBuild)
        if (lv.index > sel.index) t = { highlight: 0, opacity: 0, dim: 0, cutaway: 0, lift: 26 + (lv.index - sel.index) * 1.6 };
        // the chosen floor lights up and opens
        else if (lv.index === sel.index) t = { highlight: 0.35, opacity: 1, dim: 0, cutaway: 1, lift: 0 };
        else t = { highlight: 0, opacity: 1, dim: 0.55, cutaway: 0, lift: 0 };
      } else if (s.phase === "tower") {
        const hl = s.hoverLevel === lv.id ? 1 : s.hoverZone === lv.zone ? 0.75 : 0;
        t.highlight = hl;
        if (s.hoverZone && s.hoverZone !== lv.zone) t.dim = 0.35;
      }
      const lam = 7;
      a.highlight = THREE.MathUtils.damp(a.highlight, t.highlight, lam * 1.4, k);
      a.opacity = THREE.MathUtils.damp(a.opacity, t.opacity, lam * 0.8, k);
      a.dim = THREE.MathUtils.damp(a.dim, t.dim, lam, k);
      a.cutaway = THREE.MathUtils.damp(a.cutaway, t.cutaway, lam * 0.7, k);
      a.lift = THREE.MathUtils.damp(a.lift, t.lift, 3.2, k);
      e.apply(a, zoneColors[lv.id]);
      e.object.position.y = e.baseY + a.lift;
      e.object.visible = a.opacity > 0.01;
    }
  });

  const pointerEnabled = () => useStore.getState().phase === "tower";

  return (
    <group
      onPointerMove={(e: ThreeEvent<PointerEvent>) => {
        if (!pointerEnabled()) return;
        e.stopPropagation();
        const id = levelIdFromObject(e.object);
        useStore.getState().setHoverLevel(id);
        document.body.style.cursor = id ? "pointer" : "";
      }}
      onPointerOut={() => {
        useStore.getState().setHoverLevel(null);
        document.body.style.cursor = "";
      }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (!pointerEnabled()) return;
        e.stopPropagation();
        const id = levelIdFromObject(e.object);
        if (id) {
          document.body.style.cursor = "";
          useStore.getState().setHoverLevel(null);
          useStore.getState().selectLevel(id);
        }
      }}
    >
      {TOWER_GLB_URL ? (
        <GlbTower url={TOWER_GLB_URL} registry={registry} onReady={onReady} />
      ) : (
        <ProceduralTower registry={registry} onReady={onReady} />
      )}
    </group>
  );
}

