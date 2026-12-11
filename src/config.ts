// Set to a .glb path in /public (e.g. "/models/quayside-tower.glb") to replace
// the procedural placeholder tower with a Blender model. See README.
export const TOWER_GLB_URL: string | null = "/models/tower.glb";

// Draco decoder path for compressed .glb files (copied by `npm run draco`).
export const DRACO_PATH = "/draco/";

// The tower's plot ("Quayside JBCC", OSM way 1251958398) and the street grid
// around it run 25.4° anticlockwise from east, so the tower is turned to match.
export const SITE_YAW = (25.4 * Math.PI) / 180;
