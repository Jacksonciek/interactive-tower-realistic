// Fetches a picture, unpacks it and packs it for the graphics card, off the page's own thread.

import { pack } from "./bc";

export type Ask = { id: number; url: string; alpha: boolean };

self.onmessage = async ({ data: { id, url, alpha } }: MessageEvent<Ask>) => {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const bitmap = await createImageBitmap(await r.blob(), { imageOrientation: "flipY" });
    const { width, height } = bitmap;
    const c = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
    c.drawImage(bitmap, 0, 0);
    bitmap.close();
    const px = c.getImageData(0, 0, width, height).data;
    // cut-outs: colour times alpha, or their edges would pick up what is behind the cut
    if (alpha)
      for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3];
        if (a === 255) continue;
        px[i] = (px[i] * a) / 255;
        px[i + 1] = (px[i + 1] * a) / 255;
        px[i + 2] = (px[i + 2] * a) / 255;
      }
    const mips = pack(px, width, height, alpha);
    self.postMessage({ id, mips }, { transfer: mips.map((m) => m.data.buffer as ArrayBuffer) });
  } catch {
    self.postMessage({ id, mips: null });
  }
};
