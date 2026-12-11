"use client";

// Text label drawn into a canvas texture and shown as a sprite. Used instead of
// DOM overlays inside the 3D scenes (cheaper, and no extra React roots).

import { useEffect, useMemo } from "react";
import * as THREE from "three";

type Props = {
  text: string;
  sub?: string;
  position: [number, number, number];
  /** world height of the label */
  height: number;
  color?: string;
  background?: string;
  border?: string;
  opacity?: number;
  depthTest?: boolean;
  fixedSize?: boolean;
  /** font weight of the main line; the sub line is one step lighter */
  weight?: number;
};

export default function Label({
  text,
  sub,
  position,
  height,
  color = "rgba(243,237,228,0.85)",
  background,
  border,
  opacity = 1,
  depthTest = false,
  fixedSize = false,
  weight = 600,
}: Props) {
  const { tex, aspect } = useMemo(() => {
    const scale = 2;
    const font = `${weight} ${22 * scale}px Manrope, system-ui, sans-serif`;
    const subFont = `${weight - 100} ${15 * scale}px Manrope, system-ui, sans-serif`;
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d")!;
    const spaced = text.toUpperCase().split("").join(String.fromCharCode(8202));
    ctx.font = font;
    const w1 = ctx.measureText(spaced).width;
    ctx.font = subFont;
    const subSpaced = sub ? sub.toUpperCase().split("").join(String.fromCharCode(8202)) : "";
    const w2 = sub ? ctx.measureText(subSpaced).width : 0;
    const padX = 18 * scale;
    const w = Math.ceil(Math.max(w1, w2) + padX * 2);
    const h = Math.ceil((sub ? 66 : 42) * scale);
    c.width = w;
    c.height = h;
    if (background) {
      ctx.fillStyle = background;
      const r = 8 * scale;
      ctx.beginPath();
      ctx.roundRect(1, 1, w - 2, h - 2, r);
      ctx.fill();
      if (border) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 2 * scale;
        ctx.stroke();
      }
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = background ? "transparent" : "rgba(0,0,0,0.9)";
    ctx.shadowBlur = background ? 0 : 10;
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.fillText(spaced, w / 2, sub ? 24 * scale : h / 2);
    if (sub) {
      ctx.font = subFont;
      ctx.fillStyle = "rgba(243,237,228,0.5)";
      ctx.fillText(subSpaced, w / 2, 48 * scale);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return { tex: t, aspect: w / h };
  }, [text, sub, color, background, border, weight]);

  useEffect(() => () => tex.dispose(), [tex]);

  return (
    <sprite position={position} scale={[height * aspect, height, 1]} renderOrder={20} raycast={() => null}>
      <spriteMaterial map={tex} transparent opacity={opacity} depthTest={depthTest} depthWrite={false} sizeAttenuation={!fixedSize} toneMapped={false} />
    </sprite>
  );
}
