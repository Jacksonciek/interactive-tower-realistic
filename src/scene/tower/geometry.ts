import * as THREE from "three";
import { FOOTPRINT_BOUNDS, type Pt } from "@/data/plans";

// Plan space (metres, x right, y down, top = Singapore view / south) → world.
// World: +y up, +z south (towards the strait), tower centred on the origin.
export const PLAN_CX = (FOOTPRINT_BOUNDS[0] + FOOTPRINT_BOUNDS[2]) / 2;
export const PLAN_CY = (FOOTPRINT_BOUNDS[1] + FOOTPRINT_BOUNDS[3]) / 2;

/** the tower's camera, for the plan that takes a floor over from it (written by CameraRig, read by FacilityPlan) */
export const TOWER_VIEW = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 38 };

export const planToWorld = (px: number, py: number): [number, number] => [-(px - PLAN_CX), -(py - PLAN_CY)];

/** Shape for ExtrudeGeometry; after geometry.rotateX(-π/2): world = (sx, h, -sy). */
export function planToShape(points: Pt[]) {
  const shape = new THREE.Shape();
  points.forEach(([px, py], i) => {
    const sx = -(px - PLAN_CX);
    const sy = py - PLAN_CY;
    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
  });
  shape.closePath();
  return shape;
}
