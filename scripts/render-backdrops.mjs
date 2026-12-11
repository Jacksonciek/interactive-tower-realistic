// Renders the site's backdrops in Blender Cycles at sunset and writes them to
// public/renders/site/:
//   sky.webp            the sky, equirectangular, in tower space (Experience turns it by SITE_YAW)
//   ground-local.webp   the mapped ground round the tower seen from above (City.tsx LOCAL_RECT)
//   ground-region.webp  the same over southern Johor and Singapore (REGION_RECT)
//
//   npm run backdrops

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const BLENDER = process.env.BLENDER ?? "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe";
const raw = path.join(ROOT, "renders", "site");
const out = path.join(ROOT, "public", "renders", "site");
fs.mkdirSync(out, { recursive: true });

for (const target of ["sky", "ground"]) {
  const r = spawnSync(BLENDER, ["-b", "--factory-startup", "-P", path.join(ROOT, "blender", "render.py"), "--", target, raw, "16", "100"], {
    stdio: ["ignore", "pipe", "inherit"],
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  process.stdout.write(r.stdout.split("\n").filter((l) => l.startsWith("rendered")).join("\n") + "\n");
  if (r.status !== 0) process.exit(r.status ?? 1);
}
for (const name of ["sky", "ground-local", "ground-region"]) {
  await sharp(path.join(raw, `${name}.jpg`)).webp({ quality: name === "sky" ? 85 : 80 }).toFile(path.join(out, `${name}.webp`));
  console.log("web", `public/renders/site/${name}.webp`);
}
