// Floor registry: maps a level id ("18", "3A", "Roof") to the 3D object that
// represents it, regardless of where it came from (procedural or Blender .glb).
// The TowerController only talks to this registry, so swapping the model never
// changes the interaction logic.

import * as THREE from "three";

export type FloorVisual = {
  /** 0..1 zone-colour highlight (hover / focus) */
  highlight: number;
  /** 0..1 overall opacity (floors above a selected one fade out) */
  opacity: number;
  /** 0..1 darken (floors below a selected one) */
  dim: number;
  /** 0..1 how much the facade is cut away to show the plan on the slab */
  cutaway: number;
};

export type FloorEntry = {
  levelId: string;
  object: THREE.Object3D;
  baseY: number;
  apply: (v: FloorVisual, zoneColor: THREE.Color) => void;
};

export type FloorRegistry = Map<string, FloorEntry>;

/** Object naming convention for Blender exports: Floor_<level>, e.g. Floor_3A, Floor_G, Floor_B2, Floor_Roof */
export const floorObjectName = (levelId: string) => `Floor_${levelId}`;
export const levelIdFromName = (name: string) => {
  const m = /^Floor_([A-Za-z0-9]+)(?:[._].*)?$/.exec(name);
  return m ? m[1] : null;
};

/** Walk up from a hit object to the level it belongs to. */
export const levelIdFromObject = (o: THREE.Object3D | null): string | null => {
  let cur: THREE.Object3D | null = o;
  while (cur) {
    if (cur.userData?.levelId) return cur.userData.levelId as string;
    cur = cur.parent;
  }
  return null;
};
