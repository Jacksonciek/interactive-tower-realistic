// Site context data built from OpenStreetMap by scripts/build-site.mjs.
// Coordinates are world metres around the tower: [x, z, x, z, …], +x east, +z south.

export type Flat = number[];

export type SiteData = {
  attribution: string;
  rect: [number, number, number, number];
  land: Flat[];
  green: { p: Flat; t?: 1 }[];
  bare: { p: Flat }[];
  water: { p: Flat; line?: 1; w?: number }[];
  /** h = height, m = min height, k = height known from OSM tags */
  buildings: { p: Flat; h: number; m?: number; k?: 1; n?: string }[];
  /** c = class, l = link, b = bridge, y = layer, w = lanes, o = one-way (points run in the direction of travel) */
  roads: { c: string; p: Flat; l?: 1; b?: 1; y?: number; w?: number; o?: 1; n?: string }[];
  rail: { c: string; p: Flat; b?: 1; y?: number; n?: string }[];
  piers: { p: Flat; closed?: boolean }[];
};

export const SITE_URL = "/assets/site/jbcc-site.json";

let promise: Promise<SiteData> | null = null;

/** Cached fetch, suitable for React's `use()` inside the scene's Suspense boundary. */
export function loadSite() {
  promise ??= fetch(SITE_URL).then((r) => {
    if (!r.ok) throw new Error(`site data: ${r.status}`);
    return r.json() as Promise<SiteData>;
  });
  return promise;
}
