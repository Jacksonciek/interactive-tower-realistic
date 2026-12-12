import { create } from "zustand";
import type { WalkthroughId } from "@/data/plans";
import type { ZoneId } from "@/data/floors";
import { entryStep } from "@/data/units";

export type Phase = "splash" | "descent" | "tower" | "floor" | "unit";

export type UnitRef = { walkthrough: WalkthroughId; label: string };

type State = {
  phase: Phase;
  levelId: string | null;
  hoverLevel: string | null;
  hoverZone: ZoneId | null;
  unit: UnitRef | null;
  /** the fly-in film playing over the tower on its way into this unit */
  film: UnitRef | null;
  step: number;
  /** Increments whenever the user asks to skip the running animation */
  skipToken: number;
  sceneReady: boolean;
  mobile: boolean;
  reducedMotion: boolean;
  /** phones and tablets: whether the Explore by floor sheet is showing (open on arrival) */
  legendOpen: boolean;
  /** trees on the tower's plaza, world [x, z, scale, kind, y] (GlbTower → City's trees) */
  plazaTrees: [number, number, number, number, number?][];
  /** a hotel floor's 3D plan covers the whole screen (the tower can stop drawing) */
  planCover: boolean;
  /** the 3D plan is kept under the 360° view, which fades in over it (Step inside) */
  planHold: boolean;

  enter: () => void;
  finishDescent: () => void;
  selectLevel: (id: string) => void;
  openUnit: (u: UnitRef) => void;
  playFilm: (u: UnitRef) => void;
  endFilm: () => void;
  setStep: (i: number) => void;
  goTower: () => void;
  back: () => void;
  setHoverLevel: (id: string | null) => void;
  setHoverZone: (z: ZoneId | null) => void;
  skip: () => void;
  setSceneReady: () => void;
  setEnv: (mobile: boolean, reducedMotion: boolean) => void;
  setLegendOpen: (open: boolean) => void;
  setPlanCover: (cover: boolean) => void;
  setPlanHold: (hold: boolean) => void;
};

export const useStore = create<State>((set, get) => ({
  phase: "splash",
  levelId: null,
  hoverLevel: null,
  hoverZone: null,
  unit: null,
  film: null,
  step: 0,
  skipToken: 0,
  sceneReady: false,
  mobile: false,
  reducedMotion: false,
  legendOpen: true,
  plazaTrees: [],
  planCover: false,
  planHold: false,

  enter: () => get().phase === "splash" && set({ phase: get().reducedMotion ? "tower" : "descent" }),
  // a deep link may already have moved past the descent: never pull it back
  finishDescent: () => get().phase === "descent" && set({ phase: "tower" }),
  selectLevel: (id) => set({ phase: "floor", levelId: id, unit: null, film: null, step: 0 }),
  // units open straight into their living room
  openUnit: (unit) => set({ phase: "unit", unit, step: entryStep(unit.walkthrough) }),
  playFilm: (film) => set({ film }),
  endFilm: () => set({ film: null }),
  setStep: (step) => set({ step }),
  goTower: () => set({ phase: "tower", levelId: null, unit: null, film: null, step: 0 }),
  back: () => {
    const s = get();
    // hotel floors open their unit straight away, so both go back to the tower
    if (s.phase === "unit" || s.phase === "floor") return s.goTower();
  },
  setHoverLevel: (hoverLevel) => {
    if (get().hoverLevel !== hoverLevel) set({ hoverLevel });
  },
  setHoverZone: (hoverZone) => set({ hoverZone }),
  skip: () => set({ skipToken: get().skipToken + 1 }),
  setSceneReady: () => set({ sceneReady: true }),
  setEnv: (mobile, reducedMotion) => set({ mobile, reducedMotion }),
  setLegendOpen: (legendOpen) => set({ legendOpen }),
  setPlanCover: (planCover) => set({ planCover }),
  setPlanHold: (planHold) => set({ planHold }),
}));

// dev helper for inspecting state from the browser console
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  (window as unknown as { __store: typeof useStore }).__store = useStore;
}
