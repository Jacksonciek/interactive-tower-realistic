// What the tower (FloorBuild) and the 3D plan (UnitPlan) share about a sample
// unit's model, so the unit that rises on its floor in the tower and the one
// that lifts out of it over the screen are the same object, seen the same way:
// how it is cut open, where it sits in the tower, and the hand-over between the
// two canvases.

import * as THREE from "three";
import type { Walkthrough } from "@/data/units";
import { SITE_YAW } from "@/config";

export const DRACO_PATH = "/draco/";
export const CLAY = "#ecdfcb";
/** top of a floor's slab above its level's elevation (m) */
export const SLAB_TOP = 0.46;

type Side = "-x" | "+x" | "-z" | "+z";
/** per unit: wall height, the two sides cut open (towards the viewer), the way the plan's camera
 *  looks from, furniture standing in the cut (left out, or it shows as a slab of its back), and
 *  the plan's exposure as its camera arrives inside, so its last view is as bright as the 360°
 *  that fades in over it (the Cycles renders are lit differently from the baked plan) */
export const SHAPE: Record<string, { height: number; open: Side[]; view: [number, number, number]; cut?: RegExp; inside?: number }> = {
  a1: { height: 6.15, open: ["-x", "-z"], view: [-1, 1.45, -0.62], inside: 0.58 },
  premier: { height: 2.95, open: ["+x", "+z"], view: [0.42, 1.5, 1], cut: /^Wardrobe/, inside: 1.9 },
};
/** how deep the open sides are cut away (m): the wall and its finish */
const OPEN_DEPTH = 0.3;
/** parts left out: ceilings, facade glazing and lamps hung from the ceilings */
export const HIDE = /^(Ceiling|Glass_|Sheer_|WindowGlass|BedPendant)/;
/** the units are turned half round in the tower, glazing out (blender/render.py PLACE) */
const TURN = Math.PI;

export const shapeOf = (tour: Walkthrough) =>
  SHAPE[tour.id] ?? { height: 3, open: [] as Side[], view: [1, 1.5, 1] as [number, number, number], cut: undefined, inside: 1 };

/** is this part of the model left out of the plan? */
export const leftOut = (tour: Walkthrough, name: string) => HIDE.test(name) || !!shapeOf(tour).cut?.test(name);

/** clipping planes that cut the open sides away, in the unit's centred space */
export function openPlanes(tour: Walkthrough) {
  const [w, d] = tour.size;
  return shapeOf(tour).open.map((s) => {
    const sign = s[0] === "-" ? 1 : -1;
    const half = (s[1] === "x" ? w : d) / 2;
    const n = s[1] === "x" ? new THREE.Vector3(sign, 0, 0) : new THREE.Vector3(0, 0, sign);
    return new THREE.Plane(n, half - OPEN_DEPTH);
  });
}

/** the unit's centred space (its footprint's middle, on its floor) in tower space, and in the world */
export function unitFrame(tour: Walkthrough, elevation: number) {
  const [w, d] = tour.size;
  const local = new THREE.Matrix4()
    .makeTranslation(tour.place[0], elevation + SLAB_TOP, tour.place[1])
    .multiply(new THREE.Matrix4().makeRotationY(TURN))
    .multiply(new THREE.Matrix4().makeTranslation(w / 2, 0, d / 2));
  const world = new THREE.Matrix4().makeRotationY(SITE_YAW).multiply(local);
  return { local, world };
}

/** the way the plan looks at the unit (from its open sides), as a direction in the world */
export function unitView(tour: Walkthrough, elevation: number) {
  return new THREE.Vector3(...shapeOf(tour).view).transformDirection(unitFrame(tour, elevation).world);
}

/** the tower camera as the unit is handed over (written by the tower, read by the plan) */
export const HANDOFF = {
  pos: new THREE.Vector3(),
  target: new THREE.Vector3(),
  fov: 38,
  /** set by the plan once its unit is on screen over the tower's: the tower's then goes */
  taken: false,
};
