// Furniture for the facility floor plans: every room is filled with simple pieces made of
// boxes, cylinders and balls. All the boxes of a floor are drawn in one go, and so are the
// cylinders and the balls (FacilityPlan), so a full floor is only a handful of draw calls.

import type { Room } from "@/data/facilityPlans";

export type Shape = "box" | "cyl" | "ball";
/** centre x, height of its foot, z; width, height, depth; turn about the vertical; colour; see-through */
export type Part = { shape: Shape; p: [number, number, number]; s: [number, number, number]; r: number; c: string; clear?: boolean };

const WOOD = "#a9794f", DARK = "#33302d", CREAM = "#efe6d8", STONE = "#d9d2c6", STEEL = "#aeb4b7", COPPER = "#c8875a", GLASS = "#b9d8dc";
const LEAF = ["#6f8f4e", "#7f9d58", "#5f8048"];
const CARS = ["#f2f0ec", "#2d3136", "#9aa0a5", "#8d2f2b", "#33506b", "#c9c4ba", "#54585c"];

/** the same "random" layout every time */
function dice(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function furnish(rooms: Room[], floor: number): Part[] {
  const out: Part[] = [];
  rooms.forEach((room, i) => furnishRoom(room, dice(floor * 977 + i * 131 + 7), out));
  return out;
}

function furnishRoom({ use, at: [x, z, w, d], doors }: Room, rnd: () => number, out: Part[]) {
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  /** places pieces in a frame of their own: centre, turn */
  const frame = (cx: number, cz: number, r = 0) => {
    const cos = Math.cos(r), sin = Math.sin(r);
    return (shape: Shape, px: number, y: number, pz: number, sx: number, sy: number, sz: number, c: string, clear?: boolean, turn = 0) =>
      out.push({ shape, p: [cx + px * cos + pz * sin, y, cz - px * sin + pz * cos], s: [sx, sy, sz], r: r + turn, c, clear });
  };
  type Put = ReturnType<typeof frame>;

  /** a chair whose back is on its own +z side */
  const chair = (cx: number, cz: number, r: number, c: string) => {
    const put = frame(cx, cz, r);
    put("box", 0, 0, 0, 0.46, 0.45, 0.46, c);
    put("box", 0, 0.45, 0.2, 0.46, 0.4, 0.07, c);
  };
  const roundTable = (cx: number, cz: number, radius: number, seats: number, top: string, seat: string) => {
    const put = frame(cx, cz);
    put("cyl", 0, 0, 0, 0.16, 0.7, 0.16, DARK);
    put("cyl", 0, 0.7, 0, radius * 2, 0.06, radius * 2, top);
    const a0 = rnd() * 3;
    for (let k = 0; k < seats; k++) {
      const a = a0 + (k / seats) * Math.PI * 2;
      chair(cx + Math.sin(a) * (radius + 0.4), cz + Math.cos(a) * (radius + 0.4), a, seat);
    }
  };
  const tree = (cx: number, cz: number, size: number, planter = true) => {
    const put = frame(cx, cz, rnd() * 6);
    if (planter) put("cyl", 0, 0, 0, 1.1 * size, 0.5, 1.1 * size, STONE);
    put("cyl", 0, 0.4, 0, 0.14, 1.5 * size, 0.14, "#6b4d35");
    put("ball", 0, 1.3 * size, 0, 1.9 * size, 1.6 * size, 1.9 * size, pick(LEAF));
    put("ball", 0.5 * size, 1.1 * size, 0.3 * size, 1.3 * size, 1.1 * size, 1.3 * size, pick(LEAF));
  };
  const sofa = (put: Put, px: number, pz: number, len: number, turn: number, c: string) => {
    put("box", px, 0, pz, len, 0.42, 0.85, c, false, turn);
    put("box", px + 0.34 * Math.sin(turn), 0.42, pz + 0.34 * Math.cos(turn), len, 0.36, 0.18, c, false, turn);
  };
  const seating = (cx: number, cz: number) => {
    const put = frame(cx, cz);
    const c = pick(["#e9dfce", "#7d8b8c", "#b5734c", "#51656b"]);
    put("box", 0, 0, 0, 3.6, 0.03, 3, "#d8c7ad");
    sofa(put, 0, 1.15, 2.3, 0, c);
    sofa(put, 0, -1.15, 2.3, Math.PI, c);
    put("cyl", 0, 0, 0, 0.95, 0.38, 0.95, pick([WOOD, DARK, STONE]));
    put("cyl", 1.55, 0, 0.2, 0.7, 0.5, 0.7, COPPER);
  };
  /** centres of a grid of cells at least cw × cd inside an area, less a margin m */
  const grid = (cw: number, cd: number, m: number, [gx, gz, gw, gd] = [x, z, w, d]) => {
    const nx = Math.floor((gw - 2 * m) / cw), nz = Math.floor((gd - 2 * m) / cd);
    const cells: [number, number, number, number][] = [];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) cells.push([gx + m + ((i + 0.5) * (gw - 2 * m)) / nx, gz + m + ((j + 0.5) * (gd - 2 * m)) / nz, i, j]);
    return cells;
  };
  const mid = frame(x + w / 2, z + d / 2);
  /** the wall away from the door, for counters and cubicles: +1 = the one at the larger z */
  const back = doors?.includes("s") ? -1 : 1;

  const car = (cx: number, cz: number, r: number) => {
    const put = frame(cx, cz, r);
    const c = pick(CARS);
    put("box", 0, 0.28, 0, 1.82, 0.5, 4.3, c);
    put("box", 0, 0.78, 0.15, 1.6, 0.46, 2.3, "#20262b");
    put("box", 0, 1.22, 0.2, 1.5, 0.05, 1.7, c);
    for (const sx of [-0.8, 0.8]) for (const sz of [-1.35, 1.35]) put("box", sx, 0, sz, 0.24, 0.6, 0.62, "#17191b");
  };

  switch (use) {
    case "parking":
    case "ev": {
      const along = w > d; // bays side by side along x, or along z
      const len = along ? w : d;
      const n = Math.floor(len / 2.5);
      const step = len / n;
      for (let k = 0; k <= n; k++) {
        if (along) frame(x + k * step, z + d / 2)("box", 0, 0.01, 0, 0.1, 0.02, d, "#f4f1ea");
        else frame(x + w / 2, z + k * step)("box", 0, 0.01, 0, w, 0.02, 0.1, "#f4f1ea");
      }
      for (let k = 0; k < n; k++) {
        const cx = along ? x + (k + 0.5) * step : x + w / 2, cz = along ? z + d / 2 : z + (k + 0.5) * step;
        if (use === "ev") {
          const put = frame(x + 0.25, cz);
          put("box", 0, 0, 0, 0.3, 1.4, 0.5, "#f4f6f4");
          put("box", 0.16, 0.9, 0, 0.03, 0.3, 0.34, "#3fae7a");
          frame(cx, cz)("box", 0, 0.005, 0, w * 0.96, 0.012, step * 0.86, "#5f9a80");
        }
        if (rnd() < (use === "ev" ? 0.55 : 0.68)) car(cx + (use === "ev" ? 0.3 : 0), cz, (along ? 0 : Math.PI / 2) + (rnd() < 0.5 ? Math.PI : 0));
      }
      break;
    }
    case "ramp": {
      const n = 14;
      for (let k = 0; k < n; k++) mid("box", -w / 2 + ((k + 0.5) * w) / n, 0, 0, w / n, 0.06 + (k * 1.5) / n, d - 0.5, k % 2 ? "#8b8f90" : "#a3a6a5");
      for (const s of [-1, 1]) mid("box", 0, 0, s * (d / 2 - 0.12), w, 1.7, 0.2, STONE);
      break;
    }
    case "dropoff":
      mid("box", 0, 0, 0, w, 0.04, 0.18, "#f4f1ea");
      for (let k = 0; k < 4; k++) car(x + 5 + k * ((w - 10) / 3), z + d * 0.72, Math.PI / 2);
      for (let k = 0; k < 7; k++) tree(x + 2 + (k * (w - 4)) / 6, z + 1.2, 0.8);
      break;
    case "core":
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) for (let k = 0; k < 10; k++) mid("box", sx * 7.2, 0, sz * 4 - 2.1 + k * 0.45, 2.6, 0.12 + k * 0.14, 0.45, k % 2 ? "#cfc7ba" : "#bfb6a7");
      for (const s of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const px = -3.6 + k * 2.4;
          mid("box", px, 0, s * 4.6, 2.2, 1.7, 2.6, "#57514b");
          mid("box", px, 0, s * 3.27, 1.1, 1.5, 0.06, "#c9a27c");
        }
        tree(x + w / 2 + s * 4.6, z + d / 2, 0.55);
      }
      break;
    case "shop": {
      const wallZ = back * (d / 2 - 0.5);
      mid("box", 0, 0, wallZ, w * 0.8, 1.5, 0.5, WOOD);
      for (let k = 0; k < 9; k++) mid("box", -w * 0.36 + (k * w * 0.72) / 8, 1.5, wallZ, 0.4, 0.2 + rnd() * 0.15, 0.3, pick([COPPER, CREAM, "#51656b", "#8fa38a"]));
      for (const [cx, cz] of grid(2.9, 2.4, 1.2, [x, z + (back < 0 ? 1 : 0), w, d - 1])) {
        const put = frame(cx, cz);
        if (rnd() < 0.5) {
          put("box", 0, 0, 0, 1.7, 0.75, 0.85, CREAM);
          for (let k = 0; k < 3; k++) put("box", -0.5 + k * 0.5, 0.75, 0, 0.32, 0.1 + rnd() * 0.2, 0.4, pick([COPPER, "#51656b", "#b59bd6", "#8fa38a"]));
        } else {
          put("box", 0, 1.25, 0, 1.7, 0.05, 0.05, STEEL);
          for (const s of [-0.8, 0.8]) put("box", s, 0, 0, 0.05, 1.25, 0.4, STEEL);
          for (let k = 0; k < 8; k++) put("box", -0.66 + k * 0.19, 0.45, 0, 0.08, 0.8, 0.42, pick([CREAM, "#51656b", COPPER, "#7a4a4a", "#8fa38a"]));
        }
      }
      break;
    }
    case "dining": {
      const seat = pick(["#7a3b3b", "#51656b", "#b5734c"]);
      for (const [cx, cz, i, j] of grid(3.1, 2.9, 0.7)) {
        if ((i + j) % 3 !== 2) {
          roundTable(cx, cz, 0.55, 4, CREAM, seat);
          continue;
        }
        const put = frame(cx, cz);
        put("box", 0, 0.7, 0, 1.7, 0.06, 0.85, WOOD);
        put("box", 0, 0, 0, 1.1, 0.7, 0.12, DARK);
        for (const s of [-0.42, 0.42]) {
          chair(cx + s, cz + 0.72, 0, seat);
          chair(cx + s, cz - 0.72, Math.PI, seat);
        }
      }
      break;
    }
    case "lounge":
      for (const [cx, cz] of grid(4.6, 3.9, 0.4)) seating(cx, cz);
      tree(x + 0.9, z + 0.9, 0.62);
      tree(x + w - 0.9, z + d - 0.9, 0.62);
      break;
    case "reception": {
      const n = Math.max(1, Math.min(3, Math.floor(w / 6)));
      for (let k = 0; k < n; k++) {
        const px = -w / 2 + ((k + 0.5) * w) / n;
        mid("box", px, 0, -d / 2 + 2.6, 3.4, 1.05, 0.8, "#f1ebe1");
        mid("box", px, 1.05, -d / 2 + 2.6, 3.6, 0.06, 0.95, COPPER);
      }
      for (const [cx, cz] of grid(4.8, 3.6, 0.5, [x, z + 3.6, w, d - 3.6])) seating(cx, cz);
      break;
    }
    case "bar": {
      const len = Math.min(w - 3, 9);
      mid("box", 0, 0, -d / 2 + 2.3, len, 1.1, 0.7, DARK);
      mid("box", 0, 1.1, -d / 2 + 2.3, len + 0.2, 0.07, 0.9, COPPER);
      mid("box", 0, 0, -d / 2 + 0.7, len, 1.5, 0.4, WOOD);
      for (let k = 0; k < len * 2; k++) mid("cyl", -len / 2 + 0.2 + k * 0.48, 1.5, -d / 2 + 0.7, 0.12, 0.3, 0.12, pick(["#6b8f5a", COPPER, GLASS, "#7a3b3b"]));
      for (let k = 0; k < len / 0.9; k++) mid("cyl", -len / 2 + 0.45 + k * 0.9, 0, -d / 2 + 3.2, 0.38, 0.75, 0.38, "#b5734c");
      for (const [cx, cz] of grid(3, 2.4, 0.4, [x, z + 3.7, w, d - 3.7])) roundTable(cx, cz, 0.45, 3, DARK, "#b5734c");
      break;
    }
    case "banquet":
      mid("box", -w / 2 + 1.9, 0, 0, 3, 0.5, d * 0.62, WOOD); // the stage
      mid("box", -w / 2 + 0.5, 0.5, 0, 0.1, 1.2, d * 0.5, "#3b4c63");
      for (const [cx, cz] of grid(3.7, 3.4, 0.5, [x + 4, z, w - 4, d])) roundTable(cx, cz, 0.9, 8, "#f7f2e9", "#c9a27c");
      break;
    case "meeting": {
      const along = w >= d;
      const long = along ? w : d;
      const len = long - 4.6;
      const put = frame(x + w / 2, z + d / 2, along ? 0 : Math.PI / 2);
      put("box", 0, 0.68, 0, len, 0.07, 1.5, WOOD);
      put("box", 0, 0, 0, len * 0.7, 0.68, 0.5, DARK);
      put("box", -long / 2 + 0.3, 0.5, 0, 0.08, 1.1, 2.2, "#20262b");
      for (let k = 0; k < Math.floor(len / 0.85); k++) {
        const o = -len / 2 + 0.5 + k * 0.85;
        for (const s of [-1, 1]) {
          const turn = s > 0 ? 0 : Math.PI;
          if (along) chair(x + w / 2 + o, z + d / 2 + s * 1.1, turn, "#51656b");
          else chair(x + w / 2 + s * 1.1, z + d / 2 + o, turn + Math.PI / 2, "#51656b");
        }
      }
      break;
    }
    case "theatre": {
      mid("box", -w / 2 + 0.35, 0.4, 0, 0.08, 1.2, d * 0.5, "#20262b");
      mid("box", -w / 2 + 2, 0, -d * 0.25, 0.6, 1.1, 0.6, WOOD);
      const aisle = Math.floor((d - 1.6) / 0.72 / 2);
      for (const [cx, cz, , j] of grid(1.1, 0.72, 0.8, [x + 3, z, w - 3, d])) if (j !== aisle) chair(cx, cz, Math.PI / 2, "#51656b");
      break;
    }
    case "office":
      for (const [cx, cz] of grid(3, 2.9, 0.8)) {
        const put = frame(cx, cz);
        put("box", 0, 0.68, 0, 1.7, 0.06, 0.8, WOOD);
        put("box", 0, 0, 0, 1.5, 0.68, 0.06, STONE);
        put("box", 0, 0.76, -0.15, 0.62, 0.38, 0.05, "#20262b");
        chair(cx, cz + 0.75, 0, "#51656b");
      }
      break;
    case "kitchen":
      mid("box", 0, 0, back * (d / 2 - 0.6), w - 1, 0.95, 0.75, STEEL);
      for (const [cx, cz] of grid(3.4, 2.4, 1.2, [x, z + (back < 0 ? 1 : 0), w, d - 1])) {
        const put = frame(cx, cz);
        put("box", 0, 0, 0, 2.5, 0.92, 0.95, STEEL);
        put("cyl", -0.6, 0.92, 0, 0.4, 0.22, 0.4, DARK);
        put("cyl", 0.5, 0.92, 0.1, 0.32, 0.14, 0.32, COPPER);
      }
      break;
    case "storage":
      for (const [cx, cz] of grid(2.4, 2.4, 0.8)) {
        const put = frame(cx, cz);
        const n = 1 + Math.floor(rnd() * 3);
        put("box", 0, 0, 0, 1.5, 0.14, 1.2, WOOD);
        for (let k = 0; k < n; k++) put("box", 0, 0.14 + k * 0.5, 0, 1.3 - k * 0.15, 0.48, 1.05 - k * 0.1, pick(["#c9a77c", "#bb9468", "#d4b78e"]));
      }
      break;
    case "atrium":
      // the opening to the floor below, its glass rail and two escalators across it
      mid("box", 0, 0.01, 0, w - 2, 0.02, d - 2, "#4a4a48");
      for (const s of [-1, 1]) {
        mid("box", 0, 0, s * (d / 2 - 1), w - 2, 1.1, 0.06, GLASS, true);
        mid("box", s * (w / 2 - 1), 0, 0, 0.06, 1.1, d - 2, GLASS, true);
        for (let k = 0; k < 22; k++) mid("box", -4.2 + k * 0.4, 0.03 + (s > 0 ? k : 21 - k) * 0.055, s * 1.6, 0.4, 0.14, 1.1, k % 2 ? "#7b8083" : "#a2a7aa");
        for (const e of [-0.65, 0.65]) mid("box", 0, 0.1, s * 1.6 + e, 9, 1.4, 0.07, GLASS, true);
      }
      break;
    case "pool":
      mid("box", 0, 0.2, 0, w - 0.9, 0.12, d - 0.9, "#45b4cf", true);
      for (const s of [-1, 1]) {
        mid("box", 0, 0, s * (d / 2 - 0.22), w, 0.36, 0.44, "#e6e1d6");
        mid("box", s * (w / 2 - 0.22), 0, 0, 0.44, 0.36, d - 0.88, "#e6e1d6");
      }
      if (w > 12) for (let k = 1; k < 4; k++) mid("box", 0, 0.03, -d / 2 + (k * d) / 4, w - 3, 0.02, 0.14, "#2e7f97");
      break;
    case "jacuzzi":
      mid("cyl", 0, 0, 0, w - 0.4, 0.5, d - 0.4, "#e6e1d6");
      mid("cyl", 0, 0.5, 0, w - 1.2, 0.03, d - 1.2, "#62cbe0");
      for (let k = 0; k < 14; k++) mid("ball", Math.sin(k * 2.4) * k * 0.1, 0.5, Math.cos(k * 2.4) * k * 0.1, 0.22, 0.08, 0.22, "#f2fbfc");
      break;
    case "deck":
      for (const [cx, cz, i] of grid(2.3, 2.4, 0.3)) {
        const put = frame(cx, cz);
        put("box", 0, 0, 0, 0.6, 0.2, 1.6, WOOD);
        put("box", 0, 0.2, 0.25, 0.75, 0.12, 1.4, "#f5efe4");
        put("box", 0, 0.2, -0.65, 0.75, 0.4, 0.4, "#f5efe4");
        if (i % 2 === 0) {
          put("cyl", 1.1, 0, -0.3, 0.07, 1.9, 0.07, STEEL);
          put("cyl", 1.1, 1.9, -0.3, 1.9, 0.08, 1.9, pick(["#f0e4d0", COPPER]));
        }
      }
      break;
    case "garden":
      for (const [cx, cz] of grid(3.4, 3.2, 0.5)) {
        if (rnd() < 0.72) tree(cx + (rnd() - 0.5), cz + (rnd() - 0.5), 0.85 + rnd() * 0.6, false);
        else {
          const put = frame(cx, cz, rnd() < 0.5 ? 0 : Math.PI / 2);
          put("box", 0, 0.32, 0, 1.7, 0.1, 0.5, WOOD);
          for (const s of [-0.6, 0.6]) put("box", s, 0, 0, 0.12, 0.32, 0.45, DARK);
        }
        for (let k = 0; k < 3; k++) frame(cx, cz)("ball", (rnd() - 0.5) * 3, 0, (rnd() - 0.5) * 3, 0.7, 0.5, 0.7, pick(LEAF));
      }
      break;
    case "gym":
      for (const [cx, cz, , j] of grid(2.1, 2.7, 0.7)) {
        const put = frame(cx, cz);
        if (j === 0) {
          put("box", 0, 0, 0, 0.85, 0.2, 1.9, DARK);
          put("box", 0, 0.2, 0.1, 0.55, 0.02, 1.5, "#5d6468");
          put("box", 0, 0.2, -0.85, 0.8, 1.1, 0.08, STEEL);
        } else if (j % 2) {
          put("box", 0, 0, 0, 0.2, 0.38, 0.9, DARK);
          put("box", 0, 0.38, 0, 0.36, 0.12, 1.25, COPPER);
          put("box", 0, 1, -0.5, 1.7, 0.05, 0.05, STEEL);
          for (const s of [-0.8, 0.8]) put("box", s, 0.8, -0.5, 0.1, 0.44, 0.44, DARK);
          for (const s of [-0.5, 0.5]) put("box", s, 0, -0.5, 0.07, 1.05, 0.07, STEEL);
        } else {
          put("box", -0.3, 0, 0, 0.7, 0.04, 1.7, "#51656b");
          put("ball", 0.5, 0, 0.2, 0.7, 0.7, 0.7, pick([COPPER, "#51656b", "#8fa38a"]));
        }
      }
      break;
    case "yoga":
      for (const [cx, cz] of grid(1.9, 2.5, 0.9)) frame(cx, cz)("box", 0, 0, 0, 0.75, 0.04, 1.9, pick([COPPER, "#51656b", "#8fa38a", "#b59bd6"]));
      break;
    case "lockers":
      for (const s of [-1, 1])
        for (let k = 0; k < Math.floor((w - 1) / 0.6); k++) {
          const px = -w / 2 + 0.8 + k * 0.6;
          if (s !== back && Math.abs(px) < 1.6) continue; // the doorway
          mid("box", px, 0, s * (d / 2 - 0.45), 0.56, 1.5, 0.5, k % 2 ? "#b98a5a" : "#a9794f");
        }
      for (const [cx, cz] of grid(3.2, 2.2, 1.4)) frame(cx, cz)("box", 0, 0, 0, 2.2, 0.42, 0.5, CREAM);
      break;
    case "sauna":
      for (const s of [-1, 1]) {
        mid("box", (s * w) / 4, 0, back * (d / 2 - 1), w / 2 - 0.8, 0.45, 1.4, "#c99a66");
        mid("box", (s * w) / 4, 0.45, back * (d / 2 - 0.65), w / 2 - 0.8, 0.45, 0.7, "#d6aa78");
        mid("box", (s * w) / 4, 0, back * (d / 2 - 2.9), 0.7, 0.7, 0.7, DARK);
      }
      mid("box", 0, 0, back * (d / 2 - 1.9), 0.12, 1.65, 3.4, CREAM);
      break;
    case "toilets": {
      const n = Math.floor((w - 0.6) / 1.1);
      const step = (w - 0.6) / n;
      for (let k = 0; k <= n; k++) mid("box", -w / 2 + 0.3 + k * step, 0, back * (d / 2 - 1), 0.06, 1.5, 1.6, "#cbd3d3");
      for (let k = 0; k < n; k++) mid("box", -w / 2 + 0.3 + (k + 0.5) * step, 0, back * (d / 2 - 0.6), 0.4, 0.42, 0.6, "#ffffff");
      mid("box", 0, 0, -back * 0.4, w * 0.6, 0.85, 0.5, STONE);
      break;
    }
    case "play":
      for (const [cx, cz] of grid(3.2, 3, 0.6)) {
        const put = frame(cx, cz, rnd() * 3);
        const c = pick(["#e0a458", "#6fa8a0", "#c96f5a", "#b59bd6"]);
        const kind = rnd();
        if (kind < 0.35) put("ball", 0, 0, 0, 1.5, 1.2, 1.5, c);
        else if (kind < 0.7) {
          put("box", 0, 0, 0, 1.2, 1.2, 1.2, c);
          for (let i = 0; i < 6; i++) put("box", 0, 0, 0.75 + i * 0.3, 0.8, 1 - i * 0.17, 0.3, "#f0dcb0");
        } else {
          put("cyl", 0, 0, 0, 1.8, 0.3, 1.8, c);
          put("cyl", 0, 0.3, 0, 1.1, 0.3, 1.1, "#f0dcb0");
        }
      }
      break;
  }
}
