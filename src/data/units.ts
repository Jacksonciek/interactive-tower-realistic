// Unit interiors: 3D models built in Blender (blender/unit_a1.py,
// blender/unit_premier.py → public/models/) and the stops of the tour. Each stop
// is rendered in Blender Cycles as a 360° image from its eye point
// (npm run panos → public/renders/); `look` is the way the visitor faces on
// arrival. Positions are in the model's own metres (three.js space: x, y up, z).

import type { WalkthroughId } from "./plans";
import { COLORS } from "./floors";

export type Vec3 = [number, number, number];

export type Stop = {
  id: string;
  name: string;
  caption: string;
  /** headline on the room card */
  title: string;
  /** three short facts under the caption (finishes and fittings seen in the model) */
  facts: [string, string][];
  eye: Vec3;
  look: Vec3;
};

export type Walkthrough = {
  id: WalkthroughId;
  project: "quayside" | "richmond";
  title: string;
  subtitle: string;
  specs: { label: string; value: string }[];
  accent: string;
  model: string;
  /** unit footprint (x, z) in metres, for the plan */
  size: [number, number];
  /** where the unit's (0, 0) corner sits in the tower, (x, z) in tower space, the unit turned half round
   *  (as blender/render.py PLACE, from the typical floor plans in floorPlans.ts) */
  place: [number, number];
  /** the stop by the glazing the visitor flies in through, facing into the room */
  entry: string;
  /** the room round the entry stop as a box (x0, y0, z0, x1, y1, z1, unit space, ray-cast in the
   *  model) and its glazed faces: from outside the tower the entry 360° is projected onto it and
   *  seen through that glass, so the flight goes into the very image the room opens on */
  room: [number, number, number, number, number, number];
  glass: ("-x" | "+x" | "-z" | "+z")[];
  height: number;
  steps: Stop[];
  note: string;
};

export const A1: Walkthrough = {
  id: "a1",
  project: "quayside",
  title: "Type A1",
  subtitle: "Quayside JBCC · Corner loft suite",
  accent: COLORS.quayside,
  specs: [
    { label: "Project", value: "Quayside JBCC" },
    { label: "Operator", value: "Oakwood Hotel & Apartments" },
    { label: "Layout", value: "Corner loft, double-height living, mezzanine" },
    { label: "Levels", value: "13 – 28A" },
  ],
  model: "/models/unit-a1.glb",
  size: [4.4, 11],
  place: [24.7, 16.05], // unit 1: the corner on the Singapore-view side, glazed on both facades
  entry: "living-2", // in the glazed corner, looking into the loft
  room: [0, 0, 0, 4.55, 6.1, 11.1],
  glass: ["-x", "-z"],
  height: 6.1,
  steps: [
    { id: "entrance", name: "Entrance", title: "Arrival along the glass", facts: [["Joinery", "Walnut"], ["Niches", "Lit"], ["Floor", "Oak herringbone"]], eye: [1.0, 1.6, 10.6], look: [0.6, 1.4, 6.5], caption: "Arrival along the glass, with walnut joinery and lit niches." },
    { id: "living", name: "Living room", title: "A room two storeys tall", facts: [["Ceiling", "Double height"], ["Glazing", "Corner, full height"], ["Floor", "Oak herringbone"]], eye: [3.2, 2.3, 5.0], look: [1.0, 0.6, 1.6], caption: "Double-height living room framed by the corner glazing." },
    { id: "living-2", name: "Living room", title: "Bouclé, brass and an arc of light", facts: [["Chair", "Bouclé"], ["Lamp", "Arc floor lamp"], ["Stair", "Black steel"]], eye: [0.7, 1.6, 0.7], look: [3.4, 1.7, 4.0], caption: "Arc lamp, boucle lounge chair and the steel stair over display shelving." },
    { id: "dining", name: "Dining & kitchen", title: "A marble table by the glass", facts: [["Table", "White marble"], ["Kitchen", "Charcoal"], ["Aspect", "City & strait"]], eye: [2.9, 1.65, 4.3], look: [1.0, 1.1, 8.0], caption: "A long marble table along the glass, beside the charcoal kitchen." },
    { id: "bathroom", name: "Bathroom", title: "Stone, brass and a round mirror", facts: [["Walls", "Stone"], ["Mirror", "Round, brass"], ["Shower", "Walk-in"]], eye: [2.75, 1.6, 8.95], look: [3.8, 1.3, 10.9], caption: "Stone-clad bathroom with a round brass mirror and walk-in shower." },
    { id: "mezzanine", name: "Mezzanine", title: "Above it all, the mezzanine", facts: [["Level", "Upper"], ["Glazing", "Full height"], ["Rail", "Glass"]], eye: [2.2, 4.8, 6.1], look: [0.6, 4.0, 0.4], caption: "The mezzanine looks out through the full-height glazing." },
    { id: "mezzanine-2", name: "Over the living room", title: "Looking down into the living room", facts: [["Void", "Double height"], ["Rail", "Glass"], ["Light", "Pendant globe"]], eye: [2.0, 4.9, 5.7], look: [1.8, 0.4, 2.4], caption: "Looking down into the double-height living room." },
    { id: "mezzanine-3", name: "Upper lounge", title: "Oak slats and marble over the void", facts: [["Wall", "Oak slats"], ["Panel", "Marble"], ["Level", "Upper"]], eye: [1.5, 4.75, 8.8], look: [4.3, 4.3, 6.6], caption: "Oak-slat and marble TV wall above the void." },
    { id: "bedroom", name: "Bedroom", title: "A quiet room at the top", facts: [["Level", "Mezzanine"], ["Bed", "Linen"], ["Drapes", "Full height"]], eye: [0.9, 4.8, 6.0], look: [2.4, 3.6, 10.6], caption: "A quiet sleeping area at the back of the mezzanine." },
    { id: "view", name: "The view", title: "Sunset on two sides", facts: [["Glazing", "Corner"], ["Aspect", "JB City Centre"], ["Beyond", "The strait"]], eye: [1.4, 1.6, 2.2], look: [-2.0, 1.6, -1.2], caption: "Corner window over JB City Centre and the strait." },
  ],
  note: "Rendered in Blender at sunset; indicative, not to scale.",
};

export const PREMIER: Walkthrough = {
  id: "premier",
  project: "richmond",
  title: "Premier Suite",
  subtitle: "Richmond JBCC · Hyatt Place",
  accent: COLORS.richmond,
  specs: [
    { label: "Project", value: "Richmond JBCC" },
    { label: "Operator", value: "Hyatt Place" },
    { label: "Size", value: "57 m²" },
    { label: "Levels", value: "7 – 12A" },
  ],
  model: "/models/unit-premier.glb",
  size: [12.6, 4.5],
  place: [-8.6, 2.09], // Premier Suite 25, its window in the west face at x = -21.2
  entry: "window",
  room: [0, 0, 0, 12.6, 2.9, 4.5],
  glass: ["+x"],
  height: 2.9,
  steps: [
    { id: "entrance", name: "Main entrance", title: "The suite opens out ahead", facts: [["Size", "57 m²"], ["Wardrobe", "Walnut"], ["Floor", "Oak herringbone"]], eye: [0.5, 1.6, 3.6], look: [6.0, 1.3, 3.0], caption: "Arrival past the wardrobe, with the suite opening out ahead." },
    { id: "living", name: "Living room", title: "Terracotta, zebra and the window", facts: [["Sofa", "Terracotta"], ["Rug", "Striped"], ["Wall", "Walnut slats"]], eye: [7.0, 1.6, 3.0], look: [12.2, 1.2, 1.4], caption: "Terracotta sofa and zebra rug, with the bedroom window beyond." },
    { id: "kitchen", name: "Kitchen & dining", title: "A round table for longer stays", facts: [["Table", "Marble, round"], ["Kitchen", "Pantry"], ["Seats", "Two"]], eye: [7.4, 1.6, 1.4], look: [3.6, 1.1, 3.2], caption: "Pantry kitchen and a round marble table for longer stays." },
    { id: "working", name: "Work space", title: "A desk under the terracotta panel", facts: [["Desk", "Dark stone"], ["Panel", "Terracotta"], ["Mirror", "Brass"]], eye: [7.0, 1.6, 3.4], look: [9.2, 1.4, 0.0], caption: "A dark-stone desk under the terracotta panel and brass mirror." },
    { id: "window", name: "By the window", title: "The whole suite from the glass", facts: [["Window", "Full height"], ["Drapes", "Taupe, sheers"], ["Length", "12.6 m"]], eye: [12.0, 1.6, 3.2], look: [2.0, 1.4, 2.6], caption: "From the full-height window the suite runs back past the bed and the walnut fins to the living room." },
    { id: "bedroom", name: "Bedroom", title: "A king bed facing the glass", facts: [["Bed", "King"], ["Headwall", "Terracotta"], ["Window", "Full height"]], eye: [9.95, 1.6, 4.1], look: [12.4, 1.2, 0.8], caption: "King bed against the terracotta wall, facing the full-height window." },
    { id: "bathroom", name: "Bathroom", title: "Walnut, stone and a lit mirror", facts: [["Vanity", "Walnut"], ["Mirror", "Back-lit"], ["Shower", "Walk-in"]], eye: [2.7, 1.6, 2.25], look: [0.9, 1.3, 0.5], caption: "Walnut vanity with a back-lit mirror and walk-in shower." },
  ],
  note: "Rendered in Blender at sunset; indicative, not to scale.",
};

export const WALKTHROUGHS: Record<WalkthroughId, Walkthrough> = { a1: A1, premier: PREMIER };

/** The stop a visitor lands on when they fly in through the glazing. */
export const entryStep = (id: WalkthroughId) => Math.max(0, WALKTHROUGHS[id].steps.findIndex((s) => s.id === WALKTHROUGHS[id].entry));

/** The interior shown when a floor of each hotel is clicked. */
export const walkthroughForZone = (zone: string): WalkthroughId | null =>
  zone === "quayside" ? "a1" : zone === "richmond" ? "premier" : null;
