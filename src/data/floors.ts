// Floor sequence and functional zones of the tower.
// Source: gedung/building-details.png (confirmed sequence in the build plan).
// "A" floors replace unlucky numbers (3A = 4, 13A = 14, 23A = 24);
// 5A/5B/6A/12A/28A are additional floors.

export type ZoneId =
  | "basement"
  | "lobby"
  | "retail"
  | "carpark"
  | "mice"
  | "richmond"
  | "quayside"
  | "rooftop";

export type Zone = {
  id: ZoneId;
  name: string;
  short: string;
  levels: string; // human readable range
  description: string;
  operator?: string;
  color: string; // accent used in tower, legend and plans
  /** Is it featured in the legend "jump to" list */
  featured?: boolean;
};

export const COLORS = {
  navy: "#0b1f2a",
  teal: "#123943",
  copper: "#c8875a",
  gold: "#d9a877",
  quayside: "#d08a5c", // warm copper – Oakwood
  richmond: "#4fb3c4", // cool teal-blue – Hyatt Place
  offwhite: "#f3ede4",
};

export const ZONES: Record<ZoneId, Zone> = {
  rooftop: {
    id: "rooftop",
    name: "Rooftop & Sky Facilities",
    short: "Rooftop",
    levels: "Level 29 & open rooftop",
    description: "Public facilities with a cantilever infinity pool, Sky Bar and fine dining, 190 m above the Johor Strait.",
    color: "#e8c48f",
    featured: true,
  },
  quayside: {
    id: "quayside",
    name: "Quayside JBCC",
    short: "Quayside JBCC",
    levels: "Level 13 – 28A",
    description: "482 serviced suites, managed and operated by Oakwood Hotel & Apartments Johor Bahru (The Ascott Limited).",
    operator: "Oakwood Hotel & Apartments JBCC",
    color: COLORS.quayside,
    featured: true,
  },
  richmond: {
    id: "richmond",
    name: "Richmond JBCC",
    short: "Richmond JBCC",
    levels: "Level 7 – 12A",
    description: "200 hotel rooms operated by Hyatt Place.",
    operator: "Hyatt Place",
    color: COLORS.richmond,
    featured: true,
  },
  mice: {
    id: "mice",
    name: "Sky Lobby & MICE",
    short: "Facilities",
    levels: "Level 5A, 5B, 6, 6A",
    description: "Hotel sky lobby, MICE facilities and programmes: ballroom, pre-function hall, meeting rooms, gym and podium pool.",
    color: "#b59bd6",
    featured: true,
  },
  carpark: {
    id: "carpark",
    name: "Car Park",
    short: "Car park",
    levels: "Level 2 – 5",
    description: "Podium car park levels.",
    color: "#5d7480",
  },
  retail: {
    id: "retail",
    name: "Retail",
    short: "Retail",
    levels: "Level 1 – 2",
    description: "Street-facing retail podium on Jalan Tan Hiok Nee.",
    color: "#8fb39a",
  },
  lobby: {
    id: "lobby",
    name: "Retail & Oakwood Grand Lobby",
    short: "Ground",
    levels: "Ground",
    description: "Ground floor retail and the Oakwood Grand Lobby with drop-off.",
    color: "#e3d3b8",
  },
  basement: {
    id: "basement",
    name: "Basement Car Park",
    short: "Basement",
    levels: "B1 – B2",
    description: "Two basement car-park levels.",
    color: "#3d4f58",
  },
};

export type FootprintId = "podium" | "tower";

export type Level = {
  id: string; // "B2", "G", "3A", "Roof" …
  label: string; // "Level 3A"
  zone: ZoneId;
  height: number; // floor-to-floor, metres
  elevation: number; // bottom of slab, metres (computed)
  index: number;
  footprint: FootprintId;
};

const RAW: Array<[string, ZoneId, number, FootprintId]> = [
  ["B2", "basement", 4.2, "podium"],
  ["B1", "basement", 4.2, "podium"],
  ["G", "lobby", 8, "podium"],
  ["1", "retail", 6, "podium"],
  ["2", "retail", 6, "podium"],
  ["3", "carpark", 4.5, "podium"],
  ["3A", "carpark", 4.5, "podium"],
  ["5", "carpark", 4.5, "podium"],
  ["5A", "mice", 6.5, "podium"],
  ["5B", "mice", 6.5, "podium"],
  ["6", "mice", 6.5, "podium"],
  ["6A", "mice", 6.5, "podium"],
  ...["7", "8", "9", "10", "11", "12", "12A"].map((l) => [l, "richmond", 4.6, "tower"] as [string, ZoneId, number, FootprintId]),
  ...["13", "13A", "15", "16", "17", "18", "19", "20", "21", "22", "23", "23A", "25", "26", "27", "28", "28A"].map(
    (l) => [l, "quayside", 4.6, "tower"] as [string, ZoneId, number, FootprintId],
  ),
  ["29", "rooftop", 8, "tower"],
  ["Roof", "rooftop", 12, "tower"],
];

const BASEMENT_DEPTH = 8.4;

export const LEVELS: Level[] = (() => {
  let y = -BASEMENT_DEPTH;
  return RAW.map(([id, zone, height, footprint], index) => {
    const lv: Level = {
      id,
      label: id === "G" ? "Ground" : id === "Roof" ? "Open Rooftop" : /^B/.test(id) ? `Basement ${id}` : `Level ${id}`,
      zone,
      height,
      elevation: y,
      index,
      footprint,
    };
    y += height;
    return lv;
  });
})();

export const TOWER_HEIGHT = LEVELS[LEVELS.length - 1].elevation + LEVELS[LEVELS.length - 1].height;

export const levelById = (id: string | null | undefined) => LEVELS.find((l) => l.id === id) ?? null;

export const levelsInZone = (z: ZoneId) => LEVELS.filter((l) => l.zone === z);
