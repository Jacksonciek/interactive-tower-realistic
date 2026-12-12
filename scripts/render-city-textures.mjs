// Facade and roof textures for the city's buildings (blender/city_tex.py):
//
//   npm run city-tex
//
// Blender renders each building type's facade (colour with ambient occlusion,
// plus a glass mask) and a flat roof; this script packs them into WebP in
// public/renders/site/ (facade RGB + glass in alpha, 1024 × 1024 each), with
// the asphalt and paving the streets are drawn with.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const BLENDER = process.env.BLENDER ?? "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe";
const OUT = path.join(ROOT, "public", "renders", "site");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jbcc-city-tex-"));

const r = spawnSync(BLENDER, ["-b", "--factory-startup", "-P", path.join(ROOT, "blender", "city_tex.py"), "--", tmp], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
const log = (r.stdout ?? "") + (r.stderr ?? "");
if (r.status !== 0 || /Traceback/.test(log)) {
  console.error(log.slice(-4000));
  process.exit(1);
}

const size = { width: 1024, height: 1024, fit: "fill" };
for (const kind of ["shophouse", "apartment", "office"]) {
  const rgb = await sharp(path.join(tmp, `facade-${kind}.png`)).resize(size).removeAlpha().raw().toBuffer();
  const mask = await sharp(path.join(tmp, `facade-${kind}-mask.png`)).resize(size).greyscale().raw().toBuffer();
  const rgba = Buffer.alloc(1024 * 1024 * 4);
  for (let i = 0; i < 1024 * 1024; i++) {
    rgba[i * 4] = rgb[i * 3];
    rgba[i * 4 + 1] = rgb[i * 3 + 1];
    rgba[i * 4 + 2] = rgb[i * 3 + 2];
    rgba[i * 4 + 3] = mask[i];
  }
  const out = path.join(OUT, `facade-${kind}.webp`);
  await sharp(rgba, { raw: { width: 1024, height: 1024, channels: 4 } }).webp({ quality: 88, alphaQuality: 90 }).toFile(out);
  console.log(path.relative(ROOT, out), `${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
}
/** Seamless: blend the image with itself shifted half a tile, the shifted copy taking over at the edges. */
async function seamless(file) {
  const N = 1024;
  const a = await sharp(file).resize(size).removeAlpha().raw().toBuffer();
  const out = Buffer.alloc(a.length);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const w = Math.min(1, (Math.min(x, N - 1 - x, y, N - 1 - y) / (N * 0.25)) ** 1.5);
      const i = (y * N + x) * 3, j = (((y + N / 2) % N) * N + ((x + N / 2) % N)) * 3;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(a[i + c] * w + a[j + c] * (1 - w));
    }
  return sharp(out, { raw: { width: N, height: N, channels: 3 } });
}
// ground cover: only its variation is used (the map gives the colour), so the
// average of each channel is moved to mid grey
{
  const img = await seamless(path.join(tmp, "ground-cover.png"));
  const raw = await img.raw().toBuffer();
  const mean = [0, 0, 0];
  for (let i = 0; i < raw.length; i++) mean[i % 3] += raw[i] / (raw.length / 3);
  for (let i = 0; i < raw.length; i++) raw[i] = Math.max(0, Math.min(255, Math.round((raw[i] * 128) / mean[i % 3])));
  const out = path.join(OUT, "ground-cover.webp");
  await sharp(raw, { raw: { width: 1024, height: 1024, channels: 3 } }).webp({ quality: 86 }).toFile(out);
  console.log(path.relative(ROOT, out), `${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
}
for (const name of ["roof", "asphalt", "pavers"]) {
  const out = path.join(OUT, `${name}.webp`);
  // the roof is modelled to tile; blending it would ghost its tanks and housings
  const img = name === "roof" ? sharp(path.join(tmp, "roof.png")).resize({ width: 2048, height: 2048 }).removeAlpha() : await seamless(path.join(tmp, `${name}.png`));
  await img.webp({ quality: 86 }).toFile(out);
  console.log(path.relative(ROOT, out), `${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
}
fs.rmSync(tmp, { recursive: true, force: true });
