// Facade settings per level, shared by the procedural tower and the Blender
// .glb (whose "LED_Facade" meshes get the same animated material).

import { levelById, type Level } from "@/data/floors";
import type { MeshLayout } from "./materials";

const elev = (id: string) => levelById(id)!.elevation;
export const TOWER_HALF: [number, number] = [24.7, 16.05];
export const PODIUM_HALF: [number, number] = [27.5, 19.25];

function layout(half: [number, number]): MeshLayout {
  return {
    half,
    top: elev("29"),
    planetY: elev("7") + (elev("29") - elev("7")) * 0.55,
    swooshY: elev("7") + (elev("29") - elev("7")) * 0.3,
  };
}

export function facadeFor(lv: Level) {
  const half = lv.footprint === "tower" ? TOWER_HALF : PODIUM_HALF;
  const l = layout(half);
  switch (lv.zone) {
    case "basement":
      return { led: 0, base: "#0c1418", glassiness: 0.2, windows: 0, layout: l };
    case "lobby": // glazed drop-off lobby, warmly lit
      return { led: 0, base: "#3a2a1c", glassiness: 0.6, windows: 0.95, layout: l };
    case "retail":
    case "carpark":
      return { led: 1, base: "#0d1318", glassiness: 0.6, windows: 0.35, layout: l };
    case "mice": // glazed break between podium and shaft, a band of lit function rooms
      return { led: 0, base: "#0a1218", glassiness: 1.2, windows: 0.8, layout: l };
    case "rooftop":
      return { led: 0, base: "#1a2028", glassiness: 1, windows: 0.9, layout: l };
    default:
      return { led: 1, base: "#0b1117", glassiness: 1, windows: 0.5, layout: l };
  }
}

