"use client";

import { useState } from "react";
import { useStore } from "@/lib/store";
import { ZONES, levelsInZone, type ZoneId } from "@/data/floors";
import { requestZoneFocus } from "@/scene/CameraRig";

const ORDER: ZoneId[] = ["rooftop", "quayside", "richmond", "mice", "carpark", "retail", "lobby", "basement"];

export default function Legend() {
  const phase = useStore((s) => s.phase);
  const mobile = useStore((s) => s.mobile);
  const legendOpen = useStore((s) => s.legendOpen);
  const setHoverZone = useStore((s) => s.setHoverZone);
  const selectLevel = useStore((s) => s.selectLevel);
  const [open, setOpen] = useState<ZoneId | null>(null);
  const hintVisible = phase === "tower";
  // on phones and tablets the menu button in the top bar shows and hides it
  const visible = hintVisible && (!mobile || legendOpen);

  return (
    <>
      <aside className={`legend glass ${visible ? "" : "legend--hidden"}`} aria-hidden={!visible} onMouseLeave={() => setHoverZone(null)}>
        <span className="eyebrow">Explore by floor</span>
        <h2>The Tower</h2>
        {ORDER.map((id) => {
          const z = ZONES[id];
          const levels = levelsInZone(id);
          const expanded = open === id;
          return (
            <div key={id} style={{ ["--c" as string]: z.color }}>
              <button
                className="legend__zone"
                aria-expanded={expanded}
                onMouseEnter={() => setHoverZone(id)}
                onFocus={() => setHoverZone(id)}
                onBlur={() => setHoverZone(null)}
                onClick={() => {
                  setOpen(expanded ? null : id);
                  requestZoneFocus(id);
                }}
              >
                <i className="legend__dot" />
                <span className="legend__name">
                  {z.name}
                  <span className="legend__levels">
                    {z.levels}
                    {z.operator ? ` · ${z.operator}` : ""}
                  </span>
                </span>
                <span aria-hidden style={{ color: "var(--faint)", fontSize: 12 }}>
                  {expanded ? "–" : "+"}
                </span>
              </button>
              {expanded && (
                <div className="legend__floors">
                  {levels.map((l) => (
                    <button key={l.id} onClick={() => selectLevel(l.id)} aria-label={`Open ${l.label}`}>
                      {l.id === "Roof" ? "Roof" : l.id}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <p className="legend__foot">Hover a floor to see its function. Click a floor to open its plan.</p>
      </aside>
      <div className="tower-hint" style={{ opacity: hintVisible ? 1 : 0, pointerEvents: hintVisible ? "auto" : "none" }}>
        <span className="eyebrow">Johor Bahru City Centre</span>
        <h1>
          A ±196 m tower
          <br />
          between two cities
        </h1>
        <p>
          Oakwood serviced suites on Levels 13 – 28A, a Hyatt Place hotel on Levels 7 – 12A, and an open rooftop with a cantilever
          infinity pool. Drag to orbit.
        </p>
      </div>
    </>
  );
}
