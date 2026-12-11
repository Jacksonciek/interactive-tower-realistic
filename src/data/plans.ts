// Tower geometry in plan space (metres, x right, y down, top = Singapore view),
// shared by the 3D tower and the Blender build (scripts/build-models.mjs).

export type Pt = [number, number];

export type WalkthroughId = "a1" | "premier";

/* ------------------------------------------------------------------ */
/* Tower footprint (metres, plan orientation: top = Singapore view)    */
/* ------------------------------------------------------------------ */

export const TOWER_FOOTPRINT: Pt[] = [
  [0, 0],
  [48.75, 0],
  [48.75, 10],
  [45.9, 10],
  [49.4, 14.33],
  [45.9, 14.33],
  [49.4, 18.67],
  [45.9, 18.67],
  [49.4, 23],
  [48.75, 23],
  [48.75, 32.1],
  [10.9, 32.1],
  [10.9, 23],
  [5.9, 23],
  [5.9, 10],
  [0, 10],
];
export const FOOTPRINT_BOUNDS: [number, number, number, number] = [0, 0, 49.4, 32.1];

export const PODIUM_FOOTPRINT: Pt[] = [
  [-3, -3],
  [52, -3],
  [52, 35.5],
  [-3, 35.5],
];
