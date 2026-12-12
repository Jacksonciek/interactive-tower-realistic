// Floor plans of the floors that are not hotel floors: what is where, in plan metres
// (x right, y down, top = Singapore view, as in plans.ts).
//
// ILLUSTRATIVE. The uses of each zone and the facilities of Level 29 come from the project
// (floors.ts, PROMPT.md) and the infinity pool sits where the tower model has it; how the
// rooms are laid out is a free design, to be replaced when the real drawings are at hand.

import { PODIUM_FOOTPRINT, TOWER_FOOTPRINT, type Pt } from "./plans";
import type { Level } from "./floors";

/** what stands in a room (scene/facility/furnish.ts) */
export type RoomUse =
  | "core" | "parking" | "ev" | "ramp" | "dropoff" | "shop" | "dining" | "lounge" | "reception" | "bar" | "banquet" | "meeting" | "theatre"
  | "office" | "kitchen" | "storage" | "atrium" | "pool" | "jacuzzi" | "deck" | "garden" | "gym" | "yoga" | "lockers" | "sauna" | "toilets" | "play";

export type Room = {
  name: string;
  note: string;
  use: RoomUse;
  /** x, y, width, depth */
  at: [number, number, number, number];
  /** the sides its doors are on, of "nsew" (n = top of the plan); none given = open, without walls */
  doors?: string;
};
export type FacilityPlan = { outline: Pt[]; rooms: Room[] };

const room = (name: string, use: RoomUse, at: Room["at"], note: string, doors?: string): Room => ({ name, use, at, note, doors });

/** the tower's core runs through every floor */
const CORE = room("Lift lobby", "core", [17.2, 10, 18, 13], "Passenger lifts and escape stairs.", "ew");

/** rooms of the same width side by side */
const row = (names: string[], use: RoomUse, [x, y, w, d]: Room["at"], note: string, doors: string) =>
  names.map((name, i) => room(name, use, [x + (i * w) / names.length, y, w / names.length, d], note, doors));

const parking = (): FacilityPlan => ({
  outline: PODIUM_FOOTPRINT,
  rooms: [
    CORE,
    room("Strait-side bays", "parking", [-2, -2.5, 52.5, 5], "Along the Singapore side."),
    room("West bays", "parking", [-2.5, 8.5, 5, 15], "Along the outer wall."),
    room("Lobby bays", "parking", [11.7, 9, 5, 15], "Right beside the lift lobby."),
    room("EV charging", "ev", [35.7, 9, 5, 15], "Bays with a charger each."),
    room("East bays", "parking", [46.5, 8.5, 5, 15], "Along the outer wall."),
    room("City-side bays", "parking", [-2, 30, 37.5, 5], "Along the city side."),
    room("Ramp", "ramp", [37, 29.5, 14, 5.5], "To the other parking levels."),
  ],
});

const PLANS: Record<string, FacilityPlan> = {
  B2: parking(),
  B1: parking(),
  "3": parking(),
  "3A": parking(),
  "5": parking(),

  G: {
    outline: PODIUM_FOOTPRINT,
    rooms: [
      room("Oakwood Grand Lobby", "reception", [12, 25, 28, 10.5], "Arrival hall of the serviced suites, with reception and lounge seating.", "sn"),
      room("Drop-off", "dropoff", [4, 37, 44, 7], "Covered arrival under the entrance canopy."),
      CORE,
      ...row(["Shop 1", "Shop 2", "Shop 3", "Shop 4", "Shop 5"], "shop", [-3, -3, 55, 10], "Street-level retail.", "s"),
      room("Café", "dining", [40, 25, 12, 10.5], "Coffee and light meals beside the lobby.", "n"),
      room("Corner shop", "shop", [-3, 25, 15, 10.5], "Retail on the street corner.", "n"),
      room("Deliveries", "storage", [-3, 10, 12, 12], "Loading and stores.", "e"),
      room("Building office", "office", [41, 10, 11, 12], "Management and security.", "w"),
    ],
  },
  "1": {
    outline: PODIUM_FOOTPRINT,
    rooms: [
      CORE,
      room("Atrium", "atrium", [38, 10, 14, 13], "Escalators between the retail floors."),
      room("Anchor store", "shop", [-3, 10, 15, 13], "The largest shop of the floor.", "e"),
      ...row(["Shop 6", "Shop 7", "Shop 8", "Shop 9", "Shop 10"], "shop", [-3, -3, 55, 10], "Retail on the strait side.", "s"),
      ...row(["Shop 11", "Shop 12", "Shop 13", "Shop 14"], "shop", [-3, 25.5, 55, 10], "Retail on the city side.", "n"),
    ],
  },
  "2": {
    outline: PODIUM_FOOTPRINT,
    rooms: [
      CORE,
      room("Atrium", "atrium", [38, 10, 14, 13], "Escalators between the retail floors."),
      room("Food hall", "dining", [-3, 10, 17, 13], "Shared tables in the open."),
      ...row(["Restaurant 1", "Restaurant 2", "Restaurant 3"], "dining", [-3, -3, 55, 10], "Dining on the strait side.", "s"),
      ...row(["Shop 15", "Shop 16", "Shop 17"], "shop", [-3, 25.5, 36, 10], "Retail on the city side.", "n"),
      room("Kitchens", "kitchen", [33, 25.5, 19, 10], "Serving the restaurants.", "n"),
    ],
  },
  "5A": {
    outline: PODIUM_FOOTPRINT,
    rooms: [
      CORE,
      room("Sky lobby", "reception", [-3, 10, 18, 13], "Hotel check-in, above the podium."),
      room("Lounge", "lounge", [-3, -3, 26, 11], "Seating with a view over the Johor Strait."),
      room("All-day dining", "dining", [23, -3, 29, 11], "Breakfast to dinner.", "s"),
      room("Lobby bar", "bar", [37.2, 10, 14.8, 13], "Drinks beside the lifts."),
      room("Guest services", "office", [-3, 25, 16, 10.5], "Luggage, concierge and offices.", "n"),
      room("Garden terrace", "garden", [13, 25, 22, 10.5], "Planted outdoor terrace."),
      room("Kitchen", "kitchen", [35, 25, 17, 10.5], "Serving the dining room and bar.", "n"),
    ],
  },
  "5B": {
    outline: PODIUM_FOOTPRINT,
    rooms: [
      CORE,
      room("Ballroom", "banquet", [-3, -3, 37, 11.5], "Banquets and conferences, with a stage.", "se"),
      room("Pre-function hall", "lounge", [34, -3, 18, 11.5], "Receptions before the event."),
      room("VIP room", "lounge", [-3, 10.5, 11, 12.5], "For hosts and speakers.", "e"),
      room("Registration", "reception", [37.2, 10.5, 14.8, 12.5], "Welcome desk of the events floor."),
      room("Function room", "banquet", [-3, 25, 28, 10.5], "For smaller celebrations.", "n"),
      room("Banquet kitchen", "kitchen", [25, 25, 14, 10.5], "Between the two halls.", "n"),
      room("Stores", "storage", [39, 25, 13, 10.5], "Furniture and staging.", "n"),
    ],
  },
  "6": {
    outline: PODIUM_FOOTPRINT,
    rooms: [
      CORE,
      ...row(["Meeting room 1", "Meeting room 2", "Meeting room 3", "Meeting room 4"], "meeting", [-3, -3, 55, 10], "Daylight and a strait view.", "s"),
      room("Boardroom", "meeting", [-3, 10, 16, 13], "One long table, for private meetings.", "e"),
      room("Business centre", "office", [39, 10, 13, 13], "Desks for a working hour.", "w"),
      room("Seminar room", "theatre", [-3, 25, 22, 10.5], "Theatre seating with a screen.", "n"),
      room("Break-out lounge", "lounge", [19, 25, 16, 10.5], "Coffee between sessions."),
      room("Training room", "theatre", [35, 25, 17, 10.5], "Classes and workshops.", "n"),
    ],
  },
  "6A": {
    outline: PODIUM_FOOTPRINT,
    rooms: [
      CORE,
      room("Podium pool", "pool", [-1.5, -1.5, 32, 7], "The lower of the tower's two pools."),
      room("Sun deck", "deck", [-2.5, 7, 18.5, 16], "Loungers and parasols."),
      room("Gym", "gym", [33, -3, 19, 11], "Cardio and weights, facing the strait.", "s"),
      room("Yoga studio", "yoga", [39, 10, 13, 13], "Classes on a timber floor.", "w"),
      room("Changing rooms", "lockers", [-3, 25, 16, 10.5], "Lockers and showers.", "n"),
      room("Garden", "garden", [13, 25, 22, 10.5], "Shade trees and benches."),
      room("Kids' play", "play", [35, 25, 17, 10.5], "Soft play area."),
    ],
  },
  "29": {
    outline: TOWER_FOOTPRINT,
    rooms: [
      room("Infinity pool", "pool", [4.7, -5.5, 24, 8.5], "Cantilevered out over the facade, towards Singapore."),
      room("Pool deck", "deck", [0.6, 3.4, 29, 5.8], "Loungers along the water."),
      room("Jacuzzi", "jacuzzi", [31.5, 1.6, 5, 5], "Warm water with the same view."),
      room("Wading pool", "pool", [39, 1.6, 8.5, 5], "Shallow, for children."),
      CORE,
      room("Landscape", "garden", [6.4, 10.5, 9.8, 12], "Planted corner, out of the wind."),
      room("Fitness centre", "gym", [36.6, 10.4, 9, 12.4], "Training above the city.", "w"),
      room("Lockers", "lockers", [11.2, 24.6, 9.3, 7.2], "Beside the lifts.", "n"),
      room("Saunas", "sauna", [20.5, 24.6, 8, 7.2], "Timber-lined.", "n"),
      room("Toilets", "toilets", [28.5, 24.6, 8, 7.2], "For the whole level.", "n"),
      room("Outdoor terrace", "lounge", [37.5, 24.6, 11, 7.2], "Facing the city."),
    ],
  },
  Roof: {
    outline: TOWER_FOOTPRINT,
    rooms: [
      room("Sky Bar", "bar", [0.6, 0.6, 24, 8.6], "Open-air bar high above the strait."),
      room("Fine dining", "dining", [26, 0.6, 22.2, 8.6], "Tables along the edge, facing Singapore."),
      CORE,
      room("Roof garden", "garden", [6.4, 10.5, 9.8, 12], "Trees under the open sky."),
      room("Sky lounge", "lounge", [36.6, 10.4, 9, 12.4], "Sofas for the sunset."),
      room("Kitchen", "kitchen", [11.2, 24.6, 14, 7.2], "Serving the bar and the dining terrace.", "n"),
      room("Private dining", "meeting", [25.2, 24.6, 12, 7.2], "One table, one party.", "n"),
      room("City deck", "deck", [38, 24.6, 10.4, 7.2], "Looking over Johor Bahru."),
    ],
  },
};

/** null on hotel floors: those open their sample unit (UnitPlanView) */
export const facilityPlan = (lv: Level | null): FacilityPlan | null => (lv && PLANS[lv.id]) || null;
