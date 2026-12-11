// Generates the soft cloud sprite used by the sky scene (no external downloads).
import sharp from "sharp";
const S = 256;
const buf = Buffer.alloc(S * S * 4);
const rand = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
// value noise
const G = 16, grid = Array.from({ length: (G + 1) * (G + 1) }, rand);
const lerp = (a, b, t) => a + (b - a) * t;
const sm = (t) => t * t * (3 - 2 * t);
const noise = (x, y) => {
  const xi = Math.floor(x) % G, yi = Math.floor(y) % G, xf = x - Math.floor(x), yf = y - Math.floor(y);
  const g = (i, j) => grid[((yi + j) % G) * (G + 1) + ((xi + i) % G)];
  return lerp(lerp(g(0, 0), g(1, 0), sm(xf)), lerp(g(0, 1), g(1, 1), sm(xf)), sm(yf));
};
const fbm = (x, y) => { let v = 0, a = 0.5, f = 1; for (let o = 0; o < 5; o++) { v += a * noise(x * f, y * f); f *= 2; a *= 0.5; } return v; };
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const dx = (x / S - 0.5) * 2, dy = (y / S - 0.5) * 2;
  const r = Math.sqrt(dx * dx + dy * dy);
  const fall = Math.max(0, 1 - r);
  const n = fbm((x / S) * 4, (y / S) * 4);
  const a = Math.max(0, Math.min(1, Math.pow(fall, 1.6) * (0.55 + n * 0.9) - 0.08));
  const i = (y * S + x) * 4;
  buf[i] = buf[i + 1] = buf[i + 2] = 255;
  buf[i + 3] = Math.round(a * 255);
}
await sharp(buf, { raw: { width: S, height: S, channels: 4 } }).png().toFile("public/assets/textures/cloud.png");
console.log("cloud.png written");
