// Renders the fly-in films (from out in front of the tower, through a unit's
// glazing, to its entry 360°) in Blender Cycles and encodes them for the site:
//
//   npm run flyin                       # both units, desktop and phone
//   npm run flyin -- unit-a1            # one unit
//   npm run flyin -- unit-a1 mobile     # one unit, one variant
//   SAMPLES=16 npm run flyin            # quicker, noisier
//
// A stopped run carries on where it left off: films already encoded are kept,
// and the frames already rendered are not rendered again (FRESH=1 starts over).
//
// Writes public/renders/flyin/<unit>-<variant>.mp4 (H.264) and .json (the camera's
// start, which the site flies to before the film takes over). Needs the models
// (npm run models) and the stops (npm run panos writes blender/stops.json), and
// ffmpeg on the PATH. About 20 s a frame on an RTX 4060: ~30 min a film.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const BLENDER = process.env.BLENDER ?? "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe";
const SAMPLES = process.env.SAMPLES ?? "32";
const [onlyUnit, onlyVariant] = process.argv.slice(2);

const raw = path.join(ROOT, "renders", "flyin");
const out = path.join(ROOT, "public", "renders", "flyin");
fs.mkdirSync(out, { recursive: true });

for (const unit of ["unit-a1", "unit-premier"].filter((u) => !onlyUnit || u === onlyUnit)) {
  for (const variant of ["desktop", "mobile"].filter((v) => !onlyVariant || v === onlyVariant)) {
    const frames = path.join(raw, `flyin-${unit}-${variant}`);
    const name = `${unit}-${variant}`;
    if (process.env.FRESH) fs.rmSync(frames, { recursive: true, force: true });
    else if (fs.existsSync(path.join(out, `${name}.mp4`))) {
      console.log(`${name}: done already`);
      continue;
    }
    console.log(`\n${unit} ${variant}`);
    const r = spawnSync(BLENDER, ["-b", "--factory-startup", "-P", path.join(ROOT, "blender", "render.py"), "--", `flyin-${unit}`, raw, SAMPLES, "100"], {
      stdio: ["ignore", "pipe", "inherit"],
      encoding: "utf8",
      maxBuffer: 1 << 28,
      env: { ...process.env, VARIANT: variant, RESUME: process.env.FRESH ? "" : "1" },
    });
    for (const line of (r.stdout ?? "").split("\n")) if (/^frame |Error|Traceback/.test(line)) console.log(line);
    if (r.status !== 0) throw new Error(`blender failed for ${unit} ${variant}`);
    const meta = JSON.parse(fs.readFileSync(path.join(frames, "meta.json"), "utf8"));
    const e = spawnSync(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-framerate", String(meta.fps), "-i", path.join(frames, "%04d.jpg"), "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", path.join(out, `${name}.mp4`)],
      { stdio: "inherit" },
    );
    if (e.status !== 0) throw new Error(`ffmpeg failed for ${name}`);
    fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(meta));
    console.log("wrote", path.join(out, `${name}.mp4`), (fs.statSync(path.join(out, `${name}.mp4`)).size / 1e6).toFixed(1), "MB");
  }
}
