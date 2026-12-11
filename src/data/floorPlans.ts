// Typical hotel floor plans as wall outlines, in plan metres (x right, y down,
// top = Singapore view, same space as TOWER_FOOTPRINT; to the tower with
// planToWorld). Used to draw the floor on its slab and raise its walls before
// the sample unit opens as a 3D plan.
//
// Quayside JBCC (L13 – 28A): redrawn from gedung/floor-plan.png.
// Richmond JBCC (L7 – 12A): traced over the Level 8 layout plan (image pixels,
// converted to metres over the footprint).

import { FOOTPRINT_BOUNDS, type Pt, type WalkthroughId } from "./plans";

export type FloorPlan = {
  /** every room, suite and core outline: their edges become the walls */
  rooms: Pt[][];
  /** the room whose sample unit opens (its walkthrough) */
  focus: Pt[];
};

const rect = (x: number, y: number, w: number, h: number): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

function quayside(): FloorPlan {
  const rooms: Pt[][] = [];
  // top row: 1 (Type A1, the corner loft, as big as its model: 4.4 × 11 m) … 13
  rooms.push(rect(0, 0, 4.4, 11));
  const W = (48.75 - 4.4) / 12;
  for (let i = 0; i < 12; i++) rooms.push(rect(4.4 + i * W, 0, W, 7.6));
  // west: Type B 27 – 29
  for (let i = 0; i < 3; i++) rooms.push(rect(5.9, 10 + (i * 13) / 3, 10, 13 / 3));
  // east: Type C 23A – 26, on the stepped facade
  for (let i = 0; i < 3; i++) {
    const y0 = 10 + (i * 13) / 3;
    const y1 = y0 + 13 / 3;
    rooms.push([
      [36.5, y0],
      [45.9, y0],
      [49.4, y1],
      [36.5, y1],
    ]);
  }
  // bottom row: 13A … 23
  const BW = (48.75 - 10.9) / 10;
  for (let i = 0; i < 10; i++) rooms.push(rect(10.9 + i * BW, 24.6, BW, 7.5));
  // core: lifts, stairs, shafts
  rooms.push(rect(17.2, 10, 18, 13));
  rooms.push(rect(17.8, 10.6, 2.8, 5.4), rect(17.8, 17, 2.8, 5.4), rect(21.6, 13.4, 2.6, 6.6), rect(30.4, 10.6, 2.8, 5.4));
  return { rooms, focus: rooms[0] };
}

function richmond(): FloorPlan {
  // image pixels → plan metres: the plan's [283, 15]–[1390, 793] is the footprint's bounds
  const [bx0, by0, bx1, by1] = FOOTPRINT_BOUNDS;
  const m = ([x, y]: Pt): Pt => [bx0 + ((x - 283) / (1390 - 283)) * (bx1 - bx0), by0 + ((y - 15) / (793 - 15)) * (by1 - by0)];
  const px: Pt[][] = [];
  const top = [283, 373, 463, 553, 643, 735, 823, 913, 1005, 1095, 1185, 1275, 1368];
  for (let i = 0; i < top.length - 1; i++) px.push(rect(top[i], 15, top[i + 1] - top[i], 198));
  const bottom = [463, 555, 650, 737, 822, 915, 1005, 1095, 1185, 1275, 1368];
  for (let i = 0; i < bottom.length - 1; i++) px.push(rect(bottom[i], 603, bottom[i + 1] - bottom[i], 190));
  px.push(rect(303, 255, 272, 105)); // suite 27
  px.push([
    [345, 362],
    [500, 362],
    [500, 455],
    [458, 455],
    [458, 558],
    [380, 558],
    [380, 465],
    [345, 465],
  ]); // suite 28 + 29
  px.push([
    [575, 252],
    [1027, 252],
    [1027, 567],
    [575, 567],
  ]); // core, to where the Premier Suites begin
  const rooms = px.map((r) => r.map(m));
  // Premier Suites 23A, 25, 26 in metres, as big as the suite's model (12.6 × 4.5 m) and where it sits
  // (window in the facade at x = 45.9); 25, the middle one, is the sample
  for (let i = 0; i < 3; i++) rooms.push(rect(33.3, 9.46 + i * 4.5, 12.6, 4.5));
  return { rooms, focus: rooms[rooms.length - 2] };
}

export const FLOOR_PLANS: Record<WalkthroughId, FloorPlan> = { a1: quayside(), premier: richmond() };
