// Renders the photoreal views of the city round the tower in Blender (Cycles) and
// makes the web files the site projects on its 3D city (src/scene/site/PhotoCity.tsx):
//
//   npm run city-views                 # everything that is missing
//   npm run city-views -- still        # one full-HD picture of the opening view, to judge the look
//   npm run city-views -- stand-ins    # only the shapes the pictures are projected on
//   SAMPLES=24 npm run city-views      # quicker, noisier
//
// The cameras stand on rings round the tower, where the site's orbit goes. Views that are
// in renders/city already are kept; delete them to render them again after a change to the
// city, the light or the rings. Needs public/models/tower.glb and a graphics card.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const BLENDER = process.env.BLENDER ?? "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe";
const SAMPLES = process.env.SAMPLES ?? "64";
const raw = path.join(ROOT, "renders", "city");
const out = path.join(ROOT, "public", "renders", "city");
fs.mkdirSync(raw, { recursive: true });
fs.mkdirSync(out, { recursive: true });

// --- the cameras: world metres, three.js axes, all looking at the point the site orbits (CameraRig TOWER_TARGET)
const levels = JSON.parse(fs.readFileSync(path.join(ROOT, "blender", "spec.json"), "utf8")).levels;
const top = levels[levels.length - 1];
const target = [0, (top.elevation + top.height) * 0.42, 0];
const opening = Math.atan2(-230, -340); // the site's first view is one of them exactly
const RINGS = [
  { pitch: 9.6, dist: 416, count: 60 },
  { pitch: 32, dist: 400, count: 24 },
  { pitch: 58, dist: 400, count: 12 },
];
const r1 = (v) => Math.round(v * 10) / 10;
const views = RINGS.flatMap(({ pitch, dist, count }) =>
  Array.from({ length: count }, (_, i) => {
    const a = opening + (i / count) * Math.PI * 2;
    const p = (pitch * Math.PI) / 180;
    return [r1(Math.sin(a) * Math.cos(p) * dist), r1(target[1] + Math.sin(p) * dist), r1(Math.cos(a) * Math.cos(p) * dist)];
  }),
);
// and a ring close by, for the lower floors and zooming in; these have no picture of the tower
const close = { from: views.length, target: [0, 45, 0], fov: 75 };
for (let i = 0; i < 24; i++) {
  const a = opening + (i / 24) * Math.PI * 2;
  views.push([r1(Math.sin(a) * 95), 85, r1(Math.cos(a) * 95)]);
}
// and along the last stretch of the intro flight, so the city is right all the way down from the
// clouds. The same path as CameraRig's flightAt: render these again if that changes.
const end = { dist: Math.hypot(230, 150 - target[1], 340), yaw: Math.atan2(-230, 340), pitch: 0 };
end.pitch = Math.asin((150 - target[1]) / end.dist);
const start = { target: [-600, 0, 1200], dist: 30000, yaw: -0.34, pitch: 1.02 };
const flight = { from: views.length, fov: 50, targets: [] };
for (const dist of [3700, 2600, 1850, 1330, 960, 690]) {
  const k = Math.log(dist / start.dist) / Math.log(end.dist / start.dist), kt = Math.min(1, k * 1.6);
  const at = start.target.map((v, i) => v + (target[i] - v) * kt);
  const yaw = start.yaw + (end.yaw - start.yaw) * k, p = start.pitch + (end.pitch - start.pitch) * k;
  flight.targets.push(at.map(r1));
  views.push([r1(at[0] + Math.cos(p) * Math.sin(yaw) * dist), r1(at[1] + Math.sin(p) * dist), r1(at[2] - Math.cos(p) * Math.cos(yaw) * dist)]);
}
const spec = { target, fov: 50, size: [2880, 1620], tower: { fov: 32, size: [1200, 2000] }, close, flight, views };
fs.writeFileSync(path.join(ROOT, "blender", "city-views.json"), JSON.stringify(spec));
fs.writeFileSync(path.join(out, "views.json"), JSON.stringify(spec));

// --- render, and convert each picture as it arrives
const jobs = process.argv.slice(2);
const web = async (name, size, quality) => {
  const from = path.join(raw, `${name}.${name.startsWith("tower") ? "png" : "jpg"}`);
  const to = path.join(out, `${name}${size && `-${size}`}.webp`);
  if (!fs.existsSync(from) || (fs.existsSync(to) && fs.statSync(to).mtimeMs > fs.statSync(from).mtimeMs)) return;
  const img = sharp(from);
  if (size === "m") img.resize(1600);
  if (size === "s") img.resize(name.startsWith("tower") ? 480 : 960);
  await img.webp({ quality }).toFile(to);
};
const convert = async () => {
  for (let i = 0; i < views.length; i++) {
    const n = `view-${String(i).padStart(3, "0")}`;
    await web(n, "", 80);
    await web(n, "m", 76);
    await web(n, "s", 76); // small copies, all held at once (PhotoCity)
    await web(n.replace("view", "tower"), "", 84);
    await web(n.replace("view", "tower"), "s", 80);
  }
  await web("sky", "", 88);
  for (const f of ["city-near.glb", "city-far.glb", "trees.json"]) if (fs.existsSync(path.join(raw, f))) fs.copyFileSync(path.join(raw, f), path.join(out, f));
};

const child = spawn(BLENDER, ["-b", "--factory-startup", "-P", path.join(ROOT, "blender", "photo_city.py"), "--", raw, SAMPLES, ...(jobs.length ? jobs : ["stand-ins", "sky", "views", "tower"])], {
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
const show = (d) => {
  log += d;
  const lines = log.split("\n");
  log = lines.pop();
  for (const l of lines) if (/^(rendered|stand-in|Facades|Trees|Props)|Error|Traceback|^  File|line \d+/.test(l)) console.log(new Date().toLocaleTimeString(), l.trim());
};
child.stdout.on("data", show);
child.stderr.on("data", show);
const code = await new Promise((r) => child.on("close", r));
await convert();
process.exit(code ?? 1);
