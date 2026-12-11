"use client";

import { useEffect, useRef } from "react";
import { useStore } from "@/lib/store";
import { ZONES, levelById } from "@/data/floors";

/** Tooltip that follows the pointer while hovering a floor of the tower. */
export default function HoverTip() {
  const hover = useStore((s) => s.hoverLevel);
  const phase = useStore((s) => s.phase);
  const ref = useRef<HTMLDivElement>(null);
  const pos = useRef({ x: -999, y: -999 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pos.current = { x: e.clientX, y: e.clientY };
      if (ref.current) ref.current.style.transform = `translate(${e.clientX + 18}px, ${e.clientY}px) translateY(-50%)`;
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const lv = levelById(hover);
  if (!lv || phase !== "tower") return null;
  const z = ZONES[lv.zone];
  return (
    <div
      ref={ref}
      className="hover-tip"
      style={{
        ["--accent" as string]: z.color,
        left: 0,
        top: 0,
        transform: `translate(${pos.current.x + 18}px, ${pos.current.y}px) translateY(-50%)`,
      }}
    >
      <strong>{lv.label}</strong>
      <span>{z.name}</span>
    </div>
  );
}
