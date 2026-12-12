// Textures for the Blender models (blender/textures/), drawn from scratch as SVG
// so they tile cleanly: floors, stone, joinery, fabrics, plus the horizontal
// Hyatt Place sign for the rooftop pool fascia. Called by build-models.mjs.

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const OUT = path.join(ROOT, "blender", "textures");
fs.mkdirSync(OUT, { recursive: true });

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);
const jpg = (name, w, h, body) => sharp(svg(w, h, body)).jpeg({ quality: 86 }).toFile(path.join(OUT, name));

/**
 * Herringbone oak, planks 0.6 × 0.1 m laid at 45°. Built from the plank
 * lattice (W, W) and (L, −L), which after the 45° turn repeats every L√2 across
 * and W√2 down, so 1024 px = 2·L√2 = 1.697 m tiles seamlessly.
 */
async function herringbone(name, tones, gap = "#5b4431") {
  const L = 512 / Math.SQRT2, W = L / 6, g = 1.6;
  let body = `<rect width="1024" height="1024" fill="${gap}"/><g transform="rotate(45 512 512)">`;
  for (let m = -6; m <= 6; m++)
    for (let k = -40; k <= 40; k++) {
      const ox = k * W + m * L, oy = k * W - m * L;
      const t1 = tones[Math.floor(rnd() * tones.length)], t2 = tones[Math.floor(rnd() * tones.length)];
      body += `<rect x="${ox + g}" y="${oy + g}" width="${L - 2 * g}" height="${W - 2 * g}" fill="${t1}"/>`;
      body += `<rect x="${ox + L + g}" y="${oy + W - L + g}" width="${W - 2 * g}" height="${L - 2 * g}" fill="${t2}"/>`;
    }
  body += `</g><filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.05 0.05" numOctaves="3" seed="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.25  0 0 0 0 0.16  0 0 0 0 0.08  0 0 0 0.18 0"/></filter><rect width="1024" height="1024" filter="url(#g)"/>`;
  await jpg(name, 1024, 1024, body);
}

/** Marble: thin veins along the iso-lines of a tiling noise. 1024 px = 1.2 m. */
async function marble(name, base, vein, opacity = 0.55, freq = 0.004) {
  const band = (n, at) => Array.from({ length: n }, (_, i) => (i === at ? 1 : 0)).join(" ");
  const body = `
    <rect width="1024" height="1024" fill="${base}"/>
    <filter id="m" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="5" seed="11" stitchTiles="stitch"/>
      <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0"/>
      <feComponentTransfer><feFuncA type="discrete" tableValues="${band(26, 13)}"/></feComponentTransfer>
      <feGaussianBlur stdDeviation="1.1" result="v"/><feFlood flood-color="${vein}"/><feComposite operator="in" in2="v"/>
    </filter>
    <filter id="f" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="${freq * 2.5}" numOctaves="4" seed="23" stitchTiles="stitch"/>
      <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 1 0 0 0"/>
      <feComponentTransfer><feFuncA type="discrete" tableValues="${band(40, 20)}"/></feComponentTransfer>
      <feGaussianBlur stdDeviation="0.8" result="v"/><feFlood flood-color="${vein}"/><feComposite operator="in" in2="v"/>
    </filter>
    <filter id="c"><feTurbulence type="fractalNoise" baseFrequency="0.01" numOctaves="3" seed="5" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.07 0"/></filter>
    <rect width="1024" height="1024" opacity="${opacity}" filter="url(#m)"/>
    <rect width="1024" height="1024" opacity="${opacity * 0.5}" filter="url(#f)"/>
    <rect width="1024" height="1024" filter="url(#c)"/>`;
  await jpg(name, 1024, 1024, body);
}

/** Vertical timber slats (joinery walls): 512 px = 0.6 m, 6 slats. */
async function slats(name, a, b, groove) {
  let body = `<rect width="512" height="512" fill="${groove}"/>`;
  for (let i = 0; i < 6; i++) body += `<rect x="${i * 85.3 + 6}" y="0" width="${73}" height="512" fill="${i % 2 ? a : b}"/>`;
  body += `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.25 0.006" numOctaves="3" seed="9" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.2  0 0 0 0 0.12  0 0 0 0 0.05  0 0 0 0.25 0"/></filter><rect width="512" height="512" filter="url(#g)"/>`;
  await jpg(name, 512, 512, body);
}

/** Straight-plank timber (rooftop deck, wood veneer): 1024 px = 2 m. */
async function planks(name, tones, w = 0.14) {
  const s = 1024 / 2;
  let body = "";
  const n = Math.ceil(2 / w);
  for (let i = 0; i < n; i++) {
    let x = 0;
    while (x < 1024) {
      const len = (0.8 + rnd() * 1.2) * s;
      body += `<rect x="${x}" y="${i * w * s}" width="${len - 2}" height="${w * s - 3}" fill="${tones[Math.floor(rnd() * tones.length)]}"/>`;
      x += len;
    }
  }
  body = `<rect width="1024" height="1024" fill="#2a1d14"/>` + body;
  body += `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.005 0.12" numOctaves="3" seed="4" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.2  0 0 0 0 0.12  0 0 0 0 0.06  0 0 0 0.25 0"/></filter><rect width="1024" height="1024" filter="url(#g)"/>`;
  await jpg(name, 1024, 1024, body);
}

/** Stone paving (tower plaza): 1024 px = 2.4 m, 4 × 4 slabs of 0.6 m in a running bond. */
async function paving(name, tones, grout) {
  const s = 256;
  let body = `<rect width="1024" height="1024" fill="${grout}"/>`;
  for (let j = 0; j < 4; j++)
    for (let i = -1; i < 4; i++) {
      const x = i * s + (j % 2) * (s / 2);
      body += `<rect x="${x + 3}" y="${j * s + 3}" width="${s - 6}" height="${s - 6}" fill="${tones[Math.floor(rnd() * tones.length)]}"/>`;
    }
  body += `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="4" seed="17" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.3  0 0 0 0 0.3  0 0 0 0 0.3  0 0 0 0.22 0"/></filter><rect width="1024" height="1024" filter="url(#g)"/>`;
  await jpg(name, 1024, 1024, body);
}

/** Metal cladding (crown core, fascias, canopy): greyscale detail, 1024 px = 3 m, panels 1.5 × 0.75 m with shadow joints. */
async function panels(name) {
  let body = `<rect width="1024" height="1024" fill="#5a5a5a"/>`;
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 2; i++) body += `<rect x="${i * 512 + 4}" y="${j * 256 + 4}" width="504" height="248" fill="hsl(0,0%,${88 + rnd() * 10}%)"/>`;
  body += `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.004 0.05" numOctaves="3" seed="12" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.12 0"/></filter><rect width="1024" height="1024" filter="url(#g)"/>`;
  await jpg(name, 1024, 1024, body);
}

/** Lawn: 512 px = 2 m of mottled grass. */
async function grass(name) {
  const body = `<rect width="512" height="512" fill="#4c6b2e"/>
    <filter id="a"><feTurbulence type="fractalNoise" baseFrequency="0.015" numOctaves="3" seed="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.42  0 0 0 0 0.55  0 0 0 0 0.2  0 0 0 0.5 0"/></filter>
    <filter id="b"><feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="2" seed="8" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.15  0 0 0 0 0.25  0 0 0 0 0.08  0 0 0 0.55 0"/></filter>
    <rect width="512" height="512" filter="url(#a)"/><rect width="512" height="512" filter="url(#b)"/>`;
  await jpg(name, 512, 512, body);
}

/** Zebra-stripe rug (Premier Suite living room): 1024 px = 2.4 m. */
async function zebra(name) {
  let body = `<rect width="1024" height="1024" fill="#d9d2c6"/>`;
  for (let i = -10; i < 40; i++) {
    const y = i * 34;
    body += `<path d="M -20 ${y} C 250 ${y - 60}, 600 ${y + 80}, 1044 ${y - 20}" stroke="#2d2a27" stroke-width="${10 + (i % 3) * 4}" fill="none"/>`;
  }
  await jpg(name, 1024, 1024, body);
}

/** Lattice screen (Hyatt Place joinery), PNG with alpha: 512 px = 0.6 m. */
async function lattice(name, color) {
  let body = "";
  for (let y = 0; y < 512; y += 64)
    for (let x = 0; x < 512; x += 64) body += `<rect x="${x + 6}" y="${y + 6}" width="52" height="52" fill="none" stroke="${color}" stroke-width="7"/><circle cx="${x + 32}" cy="${y + 32}" r="14" fill="none" stroke="${color}" stroke-width="5"/>`;
  await sharp(svg(512, 512, body)).png().toFile(path.join(OUT, name));
}

/** Hyatt Place sign laid out on one line (dot grid, then the two words), as on the pool fascia. */
async function hyattSign() {
  const src = path.join(ROOT, "public/assets/img/logo-hyatt-place.png");
  const meta = await sharp(src).metadata();
  // the source stacks the 3×3 dot grid above the wordmark
  const split = Math.round(meta.height * 0.5);
  const dots = await sharp(src).extract({ left: 0, top: 0, width: meta.width, height: split }).trim().toBuffer({ resolveWithObject: true });
  const words = await sharp(src).extract({ left: 0, top: split, width: meta.width, height: meta.height - split }).trim().toBuffer({ resolveWithObject: true });
  const H = 256;
  const d = await sharp(dots.data).resize({ height: H }).toBuffer({ resolveWithObject: true });
  const w = await sharp(words.data).resize({ height: Math.round(H * 0.82) }).toBuffer({ resolveWithObject: true });
  const gap = 60;
  const W = d.info.width + gap + w.info.width;
  await sharp({ create: { width: W + 40, height: H + 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: d.data, left: 20, top: 20 },
      { input: w.data, left: 20 + d.info.width + gap, top: 20 + Math.round((H - w.info.height) / 2) },
    ])
    .png()
    .toFile(path.join(OUT, "sign-hyatt-place.png"));
}

// ------------------------------------------------------------ surface detail
// Greyscale detail maps (multiplied with each material's colour in Blender, so
// one weave serves every fabric) and the matching tangent-space normal maps.
// Generated from tiling height fields, so they repeat without seams.

/** Tileable value noise: `cx` × `cy` cells across the tile, smooth-stepped. */
function tnoise(W, H, cx, cy, seedN) {
  const g = new Float32Array(cx * cy);
  let sd = seedN * 7919 + 13;
  for (let i = 0; i < g.length; i++) g[i] = (sd = (sd * 16807) % 2147483647) / 2147483647;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const fy = (y / H) * cy, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < W; x++) {
      const fx = (x / W) * cx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
      const a = g[(y0 % cy) * cx + (x0 % cx)], b = g[(y0 % cy) * cx + ((x0 + 1) % cx)];
      const c = g[((y0 + 1) % cy) * cx + (x0 % cx)], d = g[((y0 + 1) % cy) * cx + ((x0 + 1) % cx)];
      out[y * W + x] = (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
    }
  }
  return out;
}
const mix = (W, H, parts) => {
  const out = new Float32Array(W * H);
  for (const [arr, w] of parts) for (let i = 0; i < out.length; i++) out[i] += arr[i] * w;
  return out;
};
const normalise = (a) => {
  let lo = Infinity, hi = -Infinity;
  for (const v of a) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
  for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) / (hi - lo || 1);
  return a;
};
async function writeDetail(name, W, H, h, lo, hi) {
  const buf = Buffer.alloc(W * H);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.round(255 * (lo + (hi - lo) * h[i]));
  await sharp(buf, { raw: { width: W, height: H, channels: 1 } }).jpeg({ quality: 88 }).toFile(path.join(OUT, name));
}
/** Height -> OpenGL-style normal map (+Y up, as Blender and glTF expect). */
async function writeNormal(name, W, H, h, strength) {
  const buf = Buffer.alloc(W * H * 3);
  const at = (x, y) => h[((y + H) % H) * W + ((x + W) % W)];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const l = Math.hypot(dx, dy, 1), i = (y * W + x) * 3;
      buf[i] = Math.round(127.5 * (1 - dx / l));
      buf[i + 1] = Math.round(127.5 * (1 - dy / l));
      buf[i + 2] = Math.round(127.5 * (1 + 1 / l));
    }
  await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).png().toFile(path.join(OUT, name));
}
async function surface(name, h, W, H, lo, hi, strength) {
  await writeDetail(`${name}.jpg`, W, H, h, lo, hi);
  await writeNormal(`${name}-n.png`, W, H, h, strength);
}

/** Plain weave (upholstery, drapes): 512 px tile, 32 threads each way. */
function weave(W = 512, p = 16) {
  const n = tnoise(W, W, 64, 64, 3), slub = tnoise(W, W, 4, 128, 5);
  const h = new Float32Array(W * W);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const i = Math.floor(x / p), j = Math.floor(y / p), u = (x % p) / p, v = (y % p) / p;
      const over = (i + j) % 2 === 0;
      const t = over ? Math.sin(Math.PI * u) * (0.75 + 0.25 * Math.sin(Math.PI * v)) : Math.sin(Math.PI * v) * (0.75 + 0.25 * Math.sin(Math.PI * u));
      h[y * W + x] = 0.75 * t + 0.15 * n[y * W + x] + 0.1 * slub[y * W + x];
    }
  return normalise(h);
}
/** Boucle: a carpet of small yarn loops. */
function boucle(W = 512) {
  const h = new Float32Array(W * W);
  // mulberry32: the shared LCG correlates consecutive (x, y) pairs into clumps
  let t = 99;
  const rnd = () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  for (let k = 0; k < 5200; k++) {
    const cx = rnd() * W, cy = rnd() * W, r = 2.5 + rnd() * 4, wdt = 1.1 + rnd() * 0.8, R = Math.ceil(r + 3 * wdt);
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const d = Math.hypot(x, y), e = Math.exp(-((d - r) ** 2) / (2 * wdt * wdt));
        const px = (Math.floor(cx + x) + W) % W, py = (Math.floor(cy + y) + W) % W;
        h[py * W + px] = Math.max(h[py * W + px], e * (0.7 + 0.3 * rnd()));
      }
  }
  return normalise(mix(W, W, [[h, 0.85], [tnoise(W, W, 16, 16, 9), 0.15]]));
}
/** Linen wallcovering: fine crossing threads with slubs. */
function linen(W = 512) {
  return normalise(mix(W, W, [[tnoise(W, W, 256, 6, 11), 0.42], [tnoise(W, W, 6, 256, 12), 0.42], [tnoise(W, W, 24, 24, 13), 0.16]]));
}
/** Painted plaster: soft trowel marks. */
function plaster(W = 512) {
  return normalise(mix(W, W, [[tnoise(W, W, 4, 4, 21), 0.4], [tnoise(W, W, 12, 12, 22), 0.3], [tnoise(W, W, 48, 48, 23), 0.2], [tnoise(W, W, 160, 160, 24), 0.1]]));
}
/** Loop-pile rug. */
function pile(W = 512) {
  return normalise(mix(W, W, [[tnoise(W, W, 170, 170, 31), 0.55], [tnoise(W, W, 64, 64, 32), 0.25], [tnoise(W, W, 8, 8, 33), 0.2]]));
}
/** Velvet: a faint crushed sheen. */
function velvet(W = 512) {
  return normalise(mix(W, W, [[tnoise(W, W, 6, 10, 41), 0.6], [tnoise(W, W, 40, 40, 42), 0.4]]));
}
/** Normal map from an existing colour texture's luminance (timber grooves and grain). */
async function normalFrom(src, name, strength) {
  const { data, info } = await sharp(path.join(OUT, src)).greyscale().raw().toBuffer({ resolveWithObject: true });
  const h = new Float32Array(info.width * info.height);
  for (let i = 0; i < h.length; i++) h[i] = data[i] / 255;
  await writeNormal(name, info.width, info.height, h, strength);
}

await Promise.all([
  herringbone("oak-herringbone.jpg", ["#c49a6c", "#b98d5f", "#caa377", "#b2865a", "#c7a074"]),
  herringbone("oak-herringbone-dark.jpg", ["#a77c55", "#9a6f4a", "#ad845c", "#93694a"], "#4a3524"),
  marble("marble-white.jpg", "#ecebe8", "#7d8085", 0.42),
  marble("marble-dark.jpg", "#2e2b2a", "#d8d2c8", 0.6, 0.0035),
  marble("marble-calacatta.jpg", "#f3f1ec", "#5f5a56", 0.65, 0.003),
  marble("stone-grey.jpg", "#6d6a66", "#a9a49c", 0.4, 0.006),
  slats("oak-slats.jpg", "#b88f63", "#c39b6f", "#3b2a1c"),
  slats("walnut-slats.jpg", "#4a3426", "#55392a", "#1c130d"),
  planks("deck-teak.jpg", ["#7a5636", "#6e4c2f", "#855e3c", "#5f4129"]),
  planks("veneer-dark.jpg", ["#3a2a20", "#33251c", "#3f2e23"], 0.3),
  zebra("rug-zebra.jpg"),
  paving("paving-granite.jpg", ["#a9a59d", "#b3afa7", "#9e9a92", "#aca79e", "#b8b3aa"], "#6f6b65"),
  paving("paving-dark.jpg", ["#4a4a48", "#545351", "#434341", "#4f4e4b"], "#2c2c2b"),
  grass("grass.jpg"),
  panels("metal-panels.jpg"),
  lattice("lattice-bronze.png", "#9a7148"),
  hyattSign(),
  surface("fabric-weave", weave(), 512, 512, 0.8, 1.0, 2.2),
  surface("fabric-boucle", boucle(), 512, 512, 0.72, 1.0, 3.0),
  surface("wall-linen", linen(), 512, 512, 0.88, 1.0, 1.6),
  surface("plaster", plaster(), 512, 512, 0.94, 1.0, 1.2),
  surface("rug-pile", pile(), 512, 512, 0.7, 1.0, 2.6),
  surface("velvet", velvet(), 512, 512, 0.82, 1.0, 0.8),
]);
await Promise.all([
  normalFrom("oak-herringbone.jpg", "oak-herringbone-n.png", 3.0),
  normalFrom("oak-slats.jpg", "oak-slats-n.png", 4.0),
  normalFrom("walnut-slats.jpg", "walnut-slats-n.png", 4.0),
  normalFrom("veneer-dark.jpg", "veneer-dark-n.png", 2.0),
]);
console.log("textures →", path.relative(ROOT, OUT));
