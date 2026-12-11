"use client";

import { useEffect, useMemo } from "react";
import { useStore } from "@/lib/store";
import { LEVELS, ZONES, levelById } from "@/data/floors";
import { WALKTHROUGHS, entryStep, walkthroughForZone } from "@/data/units";
import { panoUrl, preloadPano } from "@/scene/unit/PanoScene";

/**
 * A floor seen from the tower, with what it is for. On hotel floors (Quayside
 * JBCC, Richmond JBCC) the sample unit's 3D plan then builds up over it (UnitPlanView).
 */
export default function FloorView() {
  const phase = useStore((s) => s.phase);
  const levelId = useStore((s) => s.levelId);
  const selectLevel = useStore((s) => s.selectLevel);

  const lv = levelById(levelId);
  const neighbours = useMemo(() => {
    if (!lv) return { up: null, down: null };
    return { up: LEVELS[lv.index + 1] ?? null, down: LEVELS[lv.index - 1] ?? null };
  }, [lv]);

  const tour = lv ? walkthroughForZone(lv.zone) : null;
  // fetch the room the visitor lands in while the camera pushes in
  const mobile = useStore((s) => s.mobile);
  useEffect(() => {
    if (!tour) return;
    const t = WALKTHROUGHS[tour];
    preloadPano(panoUrl(t, t.steps[entryStep(tour)].id, mobile));
    void import("@/scene/unit/PanoScene");
  }, [tour, mobile]);

  if (phase !== "floor" || !lv) return null;
  const zone = ZONES[lv.zone];

  return (
    <section className="floor-view" aria-label={lv.label}>
      <aside className="floor-info glass">
        <span className="eyebrow" style={{ color: zone.color }}>
          {zone.levels}
        </span>
        <h1 className="serif">{lv.label}</h1>
        <h2>{zone.name}</h2>
        <p>{zone.description}</p>
        <div className="floor-nav">
          <button className="btn btn--sm" disabled={!neighbours.down} onClick={() => neighbours.down && selectLevel(neighbours.down.id)}>
            ↓ {neighbours.down?.id ?? ""}
          </button>
          <button className="btn btn--sm" disabled={!neighbours.up} onClick={() => neighbours.up && selectLevel(neighbours.up.id)}>
            ↑ {neighbours.up?.id ?? ""}
          </button>
        </div>
      </aside>
    </section>
  );
}
