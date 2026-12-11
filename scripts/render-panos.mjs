// Renders the 360° room views the unit tour shows, in Blender Cycles (sunset, with
// the Blender city outside the glazing), and writes them to public/renders/:
//
//   npm run panos                      # every stop of both units
//   npm run panos -- unit-a1           # one unit
//   npm run panos -- unit-a1 living    # one unit, some stops (comma-separated)
//   SAMPLES=32 SCALE=25 npm run panos  # quick preview
//
// Needs the models first (npm run models). The Blender city outside the windows
// makes each stop slow: about 5 minutes at the defaults (3072 × 1536, 40 samples).

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const BLENDER = process.env.BLENDER ?? "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe";
const [onlyUnit, onlyStops] = process.argv.slice(2);
const SAMPLES = process.env.SAMPLES ?? "40"; // denoised; ~5 min a stop at 3072 px on an RTX 4060
const SCALE = process.env.SCALE ?? "75";

// stops: transpile the data modules and read the tours
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jbcc-stops-"));
for (const f of ["floors", "units"]) {
  const src = fs.readFileSync(path.join(ROOT, "src", "data", `${f}.ts`), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  fs.writeFileSync(path.join(tmp, `${f}.mjs`), js.replace(/from "\.\/floors"/g, 'from "./floors.mjs"').replace(/^import .* from "\.\/plans";?$/m, ""));
}
const units = await import(pathToFileURL(path.join(tmp, "units.mjs")).href);
fs.rmSync(tmp, { recursive: true, force: true });
const tours = { "unit-a1": units.A1, "unit-premier": units.PREMIER };
const stops = Object.fromEntries(Object.entries(tours).map(([k, t]) => [k, t.steps.map(({ id, eye, look }) => ({ id, eye, look }))]));
fs.writeFileSync(path.join(ROOT, "blender", "stops.json"), JSON.stringify(stops, null, 1));

const raw = path.join(ROOT, "renders", "pano");
for (const unit of Object.keys(tours).filter((u) => !onlyUnit || u === onlyUnit)) {
  const args = ["-b", "--factory-startup", "-P", path.join(ROOT, "blender", "render.py"), "--", `pano-${unit}`, raw, SAMPLES, SCALE];
  if (onlyStops) args.push(onlyStops);
  const r = spawnSync(BLENDER, args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", maxBuffer: 1 << 28 });
  process.stdout.write(r.stdout.split("\n").filter((l) => l.startsWith("rendered") || l.includes("Error")).join("\n") + "\n");
  if (r.status !== 0) process.exit(r.status ?? 1);
  // web copies: full and half size
  const out = path.join(ROOT, "public", "renders", unit);
  fs.mkdirSync(out, { recursive: true });
  for (const s of stops[unit]) {
    const src = path.join(raw, `${unit}-${s.id}.jpg`);
    if (!fs.existsSync(src) || (onlyStops && !onlyStops.split(",").includes(s.id))) continue;
    await sharp(src).webp({ quality: 84 }).toFile(path.join(out, `${s.id}.webp`));
    await sharp(src).resize(2048, 1024).webp({ quality: 80 }).toFile(path.join(out, `${s.id}-2k.webp`));
    console.log("web", path.relative(ROOT, path.join(out, `${s.id}.webp`)));
  }
}
