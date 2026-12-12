"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { LEVELS, ZONES, levelById, type Level } from "@/data/floors";
import { facilityPlan } from "@/data/facilityPlans";
import type { PlanStage, Show } from "@/scene/facility/FacilityPlan";

const FacilityPlan = dynamic(() => import("@/scene/facility/FacilityPlan"), { ssr: false });

/** drawn once out of sight, so its shaders are ready: the pool floor has a bit of everything */
const WARM_UP = levelById("29")!;
/** how long the sheet takes to fade away (.facility.is-leaving) */
const LEAVE_MS = 650;

/**
 * Floors that are not hotel floors: the floor rises in clay on its slab in the tower, flies out
 * over the screen while the tower washes to beige, and takes on its colours (FacilityPlan);
 * then a furnished plan to turn and look into, with a list of what is where.
 */
export default function FacilityPlanView() {
  const phase = useStore((s) => s.phase);
  const levelId = useStore((s) => s.levelId);
  const reduced = useStore((s) => s.reducedMotion);
  const selectLevel = useStore((s) => s.selectLevel);
  const back = useStore((s) => s.back);
  const setPlanCover = useStore((s) => s.setPlanCover);

  const at = phase === "floor" ? levelById(levelId) : null;
  const wanted = facilityPlan(at) ? at : null;

  // the canvas is made before the visitor sets off (or else while they look at the tower): it
  // takes a moment that would show in any move
  const sceneReady = useStore((s) => s.sceneReady);
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (phase !== "tower" && !(phase === "splash" && sceneReady)) return;
    const t = setTimeout(() => setWarm(true), phase === "splash" ? 50 : 2000);
    return () => clearTimeout(t);
  }, [phase, sceneReady]);

  // the floor on show stays a moment on the way out
  const [shown, setShown] = useState<(Show & { lv: Level }) | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [stage, setStage] = useState<PlanStage | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    if (wanted) {
      // from one plan to the next there is no tower in between: the sheet stays up
      const tower = !(shown && !leaving && stage === "landed");
      setShown({ lv: wanted, tower, at: performance.now(), elevation: wanted.elevation });
      setLeaving(false);
      setSelected(null);
      if (tower) setStage(null);
      return;
    }
    setLeaving(true);
    const t = setTimeout(() => {
      setShown(null);
      setStage(null);
      setSelected(null);
    }, LEAVE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  const onStage = useCallback((s: PlanStage) => setStage(s), []);

  // once the tower is mostly behind the beige it can stop drawing underneath
  const washing = stage !== null;
  useEffect(() => {
    if (!washing || leaving) return;
    const t = setTimeout(() => setPlanCover(true), reduced ? 0 : 1100);
    return () => {
      clearTimeout(t);
      setPlanCover(false);
    };
  }, [washing, leaving, reduced, setPlanCover]);

  if (!warm && !shown) return null;
  const lv = shown?.lv ?? WARM_UP;
  const plan = facilityPlan(lv)!;
  const zone = ZONES[lv.zone];
  const down = LEVELS[lv.index - 1], up = LEVELS[lv.index + 1];
  const state = `${shown ? " is-on" : ""}${washing ? " is-washing" : ""}${stage === "landed" ? " is-covered" : ""}${leaving ? " is-leaving" : ""}${reduced ? " is-reduced" : ""}`;

  return (
    <section className={`facility${state}`} style={{ ["--accent" as string]: zone.color }} aria-label={`${lv.label}, floor plan`} aria-hidden={!shown}>
      <div className="unit-plan__veil" />
      <div className="unit-plan__bg" />
      <FacilityPlan show={shown} onStage={onStage} plan={plan} level={lv.index} accent={zone.color} selected={selected} onSelect={setSelected} />

      <header className="unit-plan__top facility__top">
        <button className="unit-plan__back" onClick={back} aria-label="Back to the tower">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M10 3 5 8l5 5" />
          </svg>
          Tower
        </button>
        <span className="unit-plan__status">Drag to turn · scroll to zoom</span>
      </header>

      <div className="facility__title">
        <h1 className="serif">{lv.label}</h1>
        <p>{zone.name}</p>
        <div className="floor-nav">
          <button className="btn btn--sm" disabled={!down} onClick={() => down && selectLevel(down.id)} aria-label={down ? `Down to ${down.label}` : "No floor below"}>
            ↓ {down?.id ?? ""}
          </button>
          <button className="btn btn--sm" disabled={!up} onClick={() => up && selectLevel(up.id)} aria-label={up ? `Up to ${up.label}` : "No floor above"}>
            ↑ {up?.id ?? ""}
          </button>
        </div>
      </div>

      <aside className="facility__list" aria-label="On this floor">
        <h2>On this floor</h2>
        <ol>
          {plan.rooms.map((r, i) => (
            <li key={r.name}>
              <button aria-pressed={selected === i} onClick={() => setSelected(selected === i ? null : i)}>
                <b>{i + 1}</b>
                <span>
                  {r.name}
                  {selected === i && <small>{r.note}</small>}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p>Illustrative layout, not the architect&apos;s drawing.</p>
      </aside>
    </section>
  );
}
