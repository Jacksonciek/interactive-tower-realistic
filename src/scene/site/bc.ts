// Packs pictures into the graphics card's own compressed formats, BC1 (S3TC DXT1, no alpha) and
// BC3 (DXT5, alpha): a sixth and a third of the memory, so every picture of the city can stay on
// the card in full size (PhotoCity). Runs in a worker (bc.worker.ts).

export type Mip = { data: Uint8Array; width: number; height: number };

/** every mipmap of an RGBA picture, packed */
export function pack(rgba: Uint8ClampedArray, width: number, height: number, alpha: boolean): Mip[] {
  const out: Mip[] = [];
  for (let w = width, h = height, px = rgba; ; ) {
    out.push({ data: packLevel(px, w, h, alpha), width: w, height: h });
    if (w === 1 && h === 1) return out;
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
    px = halve(px, w, h, nw, nh);
    w = nw;
    h = nh;
  }
}

function halve(src: Uint8ClampedArray, w: number, h: number, nw: number, nh: number) {
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0, o = 0; y < nh; y++) {
    const a = y * 2 * w * 4, b = Math.min(y * 2 + 1, h - 1) * w * 4;
    for (let x = 0; x < nw; x++) {
      const l = x * 8, r = Math.min(x * 2 + 1, w - 1) * 4;
      for (let c = 0; c < 4; c++) out[o++] = (src[a + l + c] + src[a + r + c] + src[b + l + c] + src[b + r + c] + 2) >> 2;
    }
  }
  return out;
}

const R = new Float32Array(16), G = new Float32Array(16), B = new Float32Array(16), A = new Uint8Array(16);
const pick = new Uint8Array(16);
const to565 = (r: number, g: number, b: number) => {
  const q = (v: number, m: number) => Math.max(0, Math.min(m, Math.round((v * m) / 255)));
  return (q(r, 31) << 11) | (q(g, 63) << 5) | q(b, 31);
};

function packLevel(px: Uint8ClampedArray, w: number, h: number, alpha: boolean) {
  const bw = (w + 3) >> 2, bh = (h + 3) >> 2, size = alpha ? 16 : 8;
  const out = new Uint8Array(bw * bh * size);
  let at = 0;
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++, at += size) {
      let mr = 0, mg = 0, mb = 0;
      for (let i = 0; i < 16; i++) {
        const p = (Math.min(by * 4 + (i >> 2), h - 1) * w + Math.min(bx * 4 + (i & 3), w - 1)) * 4;
        mr += R[i] = px[p];
        mg += G[i] = px[p + 1];
        mb += B[i] = px[p + 2];
        A[i] = px[p + 3];
      }
      if (alpha) packAlpha(out, at);
      packColour(out, alpha ? at + 8 : at, mr / 16, mg / 16, mb / 16);
    }
  return out;
}

function packColour(out: Uint8Array, at: number, mr: number, mg: number, mb: number) {
  // the line through the block's colours that fits them best
  let rr = 0, rg = 0, rb = 0, gg = 0, gb = 0, bb = 0;
  for (let i = 0; i < 16; i++) {
    const r = R[i] - mr, g = G[i] - mg, b = B[i] - mb;
    rr += r * r; rg += r * g; rb += r * b; gg += g * g; gb += g * b; bb += b * b;
  }
  let x = rr + rg + rb, y = rg + gg + gb, z = rb + gb + bb;
  if (Math.abs(x) + Math.abs(y) + Math.abs(z) < 1e-3) x = y = z = 1;
  for (let k = 0; k < 3; k++) {
    const nx = rr * x + rg * y + rb * z, ny = rg * x + gg * y + gb * z, nz = rb * x + gb * y + bb * z;
    const m = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz));
    if (m < 1e-6) break;
    x = nx / m; y = ny / m; z = nz / m;
  }
  const l = 1 / Math.sqrt(x * x + y * y + z * z);
  x *= l; y *= l; z *= l;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 16; i++) {
    const t = (R[i] - mr) * x + (G[i] - mg) * y + (B[i] - mb) * z;
    if (t < lo) lo = t;
    if (t > hi) hi = t;
  }
  let c0 = to565(mr + x * hi, mg + y * hi, mb + z * hi), c1 = to565(mr + x * lo, mg + y * lo, mb + z * lo);
  if (c0 !== c1) {
    // pixels choose their places on the line, then the ends move to suit those best (least squares)
    const s = 3 / (hi - lo);
    let aa = 0, ab = 0, b2 = 0, ar = 0, ag = 0, ab_ = 0, br = 0, bg = 0, bb_ = 0;
    for (let i = 0; i < 16; i++) {
      const v = Math.round((hi - ((R[i] - mr) * x + (G[i] - mg) * y + (B[i] - mb) * z)) * s) / 3, u = 1 - v;
      aa += u * u; ab += u * v; b2 += v * v;
      ar += u * R[i]; ag += u * G[i]; ab_ += u * B[i];
      br += v * R[i]; bg += v * G[i]; bb_ += v * B[i];
    }
    const det = aa * b2 - ab * ab;
    if (Math.abs(det) > 1e-3) {
      const d = 1 / det;
      c0 = to565((ar * b2 - br * ab) * d, (ag * b2 - bg * ab) * d, (ab_ * b2 - bb_ * ab) * d);
      c1 = to565((br * aa - ar * ab) * d, (bg * aa - ag * ab) * d, (bb_ * aa - ab_ * ab) * d);
    }
  }
  if (c0 < c1) {
    const t = c0;
    c0 = c1;
    c1 = t;
  }
  let bits = 0;
  if (c0 !== c1) {
    const r0 = ((c0 >> 11) * 255) / 31, g0 = (((c0 >> 5) & 63) * 255) / 63, b0 = ((c0 & 31) * 255) / 31;
    const dr = ((c1 >> 11) * 255) / 31 - r0, dg = (((c1 >> 5) & 63) * 255) / 63 - g0, db = ((c1 & 31) * 255) / 31 - b0;
    const s = 3 / (dr * dr + dg * dg + db * db);
    for (let i = 0; i < 16; i++) {
      const t = ((R[i] - r0) * dr + (G[i] - g0) * dg + (B[i] - b0) * db) * s;
      bits |= (t < 0.5 ? 0 : t < 1.5 ? 2 : t < 2.5 ? 3 : 1) << (i * 2);
    }
  }
  out[at] = c0; out[at + 1] = c0 >> 8; out[at + 2] = c1; out[at + 3] = c1 >> 8;
  out[at + 4] = bits; out[at + 5] = bits >> 8; out[at + 6] = bits >> 16; out[at + 7] = bits >> 24;
}

function packAlpha(out: Uint8Array, at: number) {
  let lo = 255, hi = 0;
  for (let i = 0; i < 16; i++) {
    if (A[i] < lo) lo = A[i];
    if (A[i] > hi) hi = A[i];
  }
  out[at] = hi;
  out[at + 1] = lo;
  if (hi === lo) return; // all at the first end
  for (let i = 0; i < 16; i++) {
    const t = Math.round(((hi - A[i]) * 7) / (hi - lo));
    pick[i] = t === 0 ? 0 : t === 7 ? 1 : t + 1;
  }
  for (let half = 0; half < 2; half++) {
    let v = 0;
    for (let i = 0; i < 8; i++) v |= pick[half * 8 + i] << (i * 3);
    const o = at + 2 + half * 3;
    out[o] = v; out[o + 1] = v >> 8; out[o + 2] = v >> 16;
  }
}
