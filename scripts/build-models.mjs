// Builds the Blender models in public/models/ from the scripts in blender/:
//
//   npm run models              # tower + both unit interiors
//   npm run models -- tower     # only one of: tower, unit-a1, unit-premier, trees
//
// The tower script reads the same floor sequence and footprint the site uses
// (src/data/floors.ts, src/data/plans.ts), exported here to blender/spec.json,
// so the .glb floors always line up with the interaction logic.
// Blender runs headless; set BLENDER to its executable if it is not on the
// default Windows install path.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const BLENDER = process.env.BLENDER ?? "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe";
const OUT = path.join(ROOT, "public", "models");
const only = process.argv[2];

// --- spec: transpile the two data modules to a temp folder and import them
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jbcc-spec-"));
for (const f of ["floors", "plans"]) {
  const src = fs.readFileSync(path.join(ROOT, "src", "data", `${f}.ts`), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  fs.writeFileSync(path.join(tmp, `${f}.mjs`), js.replace(/from "\.\/floors"/g, 'from "./floors.mjs"'));
}
const floors = await import(pathToFileURL(path.join(tmp, "floors.mjs")).href);
const plans = await import(pathToFileURL(path.join(tmp, "plans.mjs")).href);
fs.rmSync(tmp, { recursive: true, force: true });

const [bx0, by0, bx1, by1] = plans.FOOTPRINT_BOUNDS;
const cx = (bx0 + bx1) / 2;
const cy = (by0 + by1) / 2;
// plan (x right, y down, top = south) → three.js world x/z, as in src/scene/tower/geometry.ts
const toWorld = ([px, py]) => [-(px - cx), -(py - cy)];
const spec = {
  levels: floors.LEVELS.map(({ id, zone, height, elevation, footprint }) => ({ id, zone, height, elevation, footprint })),
  footprints: { tower: plans.TOWER_FOOTPRINT.map(toWorld), podium: plans.PODIUM_FOOTPRINT.map(toWorld) },
  zoneColors: Object.fromEntries(Object.entries(floors.ZONES).map(([k, z]) => [k, z.color])),
  logos: {
    quayside: path.join(ROOT, "public/assets/img/logo-quayside.png"),
    oakwood: path.join(ROOT, "public/assets/img/logo-oakwood.png"),
    hyatt: path.join(ROOT, "public/assets/img/logo-hyatt-place.png"),
  },
};
fs.writeFileSync(path.join(ROOT, "blender", "spec.json"), JSON.stringify(spec, null, 1));

// --- textures, then Blender for each model
spawnSync(process.execPath, [path.join(ROOT, "scripts", "make-model-textures.mjs")], { stdio: "inherit" });
fs.mkdirSync(OUT, { recursive: true });
const jobs = [
  ["tower", "tower.py"],
  ["unit-a1", "unit_a1.py"],
  ["unit-premier", "unit_premier.py"],
  ["trees", "trees.py"],
].filter(([name]) => !only || only === name);

for (const [name, script] of jobs) {
  const out = path.join(OUT, `${name}.glb`);
  console.log(`▸ ${name}`);
  const r = spawnSync(BLENDER, ["-b", "--factory-startup", "-P", path.join(ROOT, "blender", script), "--", out, path.join(ROOT, "blender", "spec.json")], {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  });
  const log = (r.stdout ?? "") + (r.stderr ?? "");
  // (Blender always warns "HIPEW ... Error opening HIP" on machines without AMD drivers)
  const errors = log.split("\n").filter((l) => /Error|Traceback|^\s+File "/.test(l) && !/HIPEW/.test(l));
  if (r.status !== 0 || errors.length || !fs.existsSync(out)) {
    console.error(log.slice(-4000));
    process.exit(1);
  }
  console.log(`  ${path.relative(ROOT, out)}  ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
  // baked light (unit interiors): PNG from Blender -> WebP next to the model
  const png = out.replace(/\.glb$/, "-lightmap.png");
  if (fs.existsSync(png)) {
    const webp = png.replace(/\.png$/, ".webp");
    await sharp(png).webp({ quality: 90, smartSubsample: true }).toFile(webp);
    fs.rmSync(png);
    console.log(`  ${path.relative(ROOT, webp)}  ${(fs.statSync(webp).size / 1024).toFixed(0)} KB`);
  }
}
