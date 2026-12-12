"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "@/lib/store";
import { levelById } from "@/data/floors";
import { WALKTHROUGHS, walkthroughForZone } from "@/data/units";
import type { WalkthroughId } from "@/data/plans";
import type { PlanStage } from "@/scene/unit/UnitPlan";

const UnitPlan = dynamic(() => import("@/scene/unit/UnitPlan"), { ssr: false });

/**
 * Hotel floors: once the sample unit (one per floor) has risen in clay on its
 * floor in the tower (FloorBuild), its 3D plan takes it over and flies it out
 * over the screen; the tower behind recedes and washes to beige, and the plan
 * is rendered into the real room. Step inside flies the camera into the room,
 * where the 360° tour fades in over it.
 */
/** how long the tower takes to recede and wash to beige (.unit-plan__veil / __bg transitions) */
const WASH_MS = 1700;

type Shown = { key: string; tour: WalkthroughId; level: string; elevation: number };

export default function UnitPlanView() {
  const phase = useStore((s) => s.phase);
  const levelId = useStore((s) => s.levelId);
  const reduced = useStore((s) => s.reducedMotion);
  const mobile = useStore((s) => s.mobile);
  const planHold = useStore((s) => s.planHold);
  const setPlanHold = useStore((s) => s.setPlanHold);
  const openUnit = useStore((s) => s.openUnit);
  const lv = phase === "floor" ? levelById(levelId) : null;
  const tour = lv ? walkthroughForZone(lv.zone) : null;
  const key = lv && tour ? lv.id : null;

  // before the visitor sets off, or else while they look at the tower: the units' models and baked light are
  // fetched, and the plan's canvas is made (parked out of sight till a hotel floor)
  const sceneReady = useStore((s) => s.sceneReady);
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (phase !== "tower" && !(phase === "splash" && sceneReady)) return;
    void import("@/scene/unit/UnitPlan").then((m) => m.preloadUnitPlans(Object.values(WALKTHROUGHS).map((t) => t.model)));
    const t = setTimeout(() => setWarm(true), phase === "splash" ? 50 : 1200);
    return () => clearTimeout(t);
  }, [phase, sceneReady]);
  const park = useRef<HTMLDivElement>(null);
  const [host] = useState(() => (typeof document === "undefined" ? null : Object.assign(document.createElement("div"), { className: "unit-plan__host" })));
  useLayoutEffect(() => {
    if (host && park.current && !host.parentElement) park.current.appendChild(host);
  });

  // on the way out the plan stays a moment: back to the tower it fades away; into
  // the unit it stays under the 360° till that has faded in over it (planHold)
  const [shown, setShown] = useState<Shown | null>(null);
  const [leaving, setLeaving] = useState(false);
  const held = useRef(false);
  // left the unit before its 360° was up: nothing to hold the plan for any more
  useEffect(() => {
    if (planHold && phase !== "unit" && !key) setPlanHold(false);
  }, [planHold, phase, key, setPlanHold]);
  useEffect(() => {
    if (key && lv && tour) {
      setShown({ key, tour, level: lv.label, elevation: lv.elevation });
      setLeaving(false);
      return;
    }
    if (planHold) {
      held.current = true;
      return;
    }
    if (held.current) {
      held.current = false;
      setShown(null);
      return;
    }
    setLeaving(true);
    const t = setTimeout(() => setShown(null), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, planHold]);

  const [stage, setStage] = useState<PlanStage | null>(null);
  const onStage = useCallback((s: PlanStage) => setStage((cur) => (cur === "rendered" ? cur : s)), []);
  // Step inside: the camera flies into the room, then the 360° takes over
  const [entering, setEntering] = useState(false);
  useEffect(() => {
    setStage(null);
    setEntering(false);
  }, [shown?.key]);
  const stepInside = useCallback(() => {
    if (!shown) return;
    setEntering(true);
    const t = WALKTHROUGHS[shown.tour];
    // the first room's 360° loads during the flight
    void import("@/scene/unit/PanoScene").then((m) => m.preloadPano(m.panoUrl(t, t.entry, mobile)));
  }, [shown, mobile]);
  const onEntered = useCallback(() => {
    if (!shown) return;
    setPlanHold(true);
    openUnit({ walkthrough: shown.tour, label: shown.level });
  }, [shown, setPlanHold, openUnit]);

  return (
    <>
      <div ref={park} className="unit-plan__park" aria-hidden />
      {host &&
        (warm || shown) &&
        createPortal(
          <UnitPlan
            tour={shown ? WALKTHROUGHS[shown.tour] : null}
            play={shown?.key ?? null}
            elevation={shown?.elevation ?? 0}
            reducedMotion={reduced}
            mobile={mobile}
            onStage={onStage}
            enter={entering}
            onEntered={onEntered}
          />,
          host,
        )}
      {shown && host && park.current && (
        <Inner
          key={shown.key}
          tour={shown.tour}
          level={shown.level}
          leaving={leaving}
          entering={entering}
          stage={stage}
          host={host}
          park={park.current}
          onStepInside={stepInside}
        />
      )}
    </>
  );
}

function Inner({
  tour: id,
  level,
  leaving,
  entering,
  stage,
  host,
  park,
  onStepInside,
}: {
  tour: WalkthroughId;
  level: string;
  leaving: boolean;
  entering: boolean;
  stage: PlanStage | null;
  host: HTMLDivElement;
  park: HTMLDivElement;
  onStepInside: () => void;
}) {
  const tour = WALKTHROUGHS[id];
  const reduced = useStore((s) => s.reducedMotion);
  const setPlanCover = useStore((s) => s.setPlanCover);
  const back = useStore((s) => s.back);
  // the plan's canvas comes over from where it is parked, between the beige and the words
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    slot.current?.appendChild(host);
    return () => void park.appendChild(host);
  }, [host, park]);
  // as the unit flies out the tower behind it recedes and washes to beige
  const washing = stage !== null;
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!washing) return;
    const t = setTimeout(() => setCovered(true), reduced ? 0 : WASH_MS);
    return () => clearTimeout(t);
  }, [washing, reduced]);

  // once the tower is mostly behind the beige it can stop drawing underneath
  // (and starts again as soon as the plan begins to fade away)
  useEffect(() => {
    if (!washing || leaving) return;
    const t = setTimeout(() => setPlanCover(true), reduced ? 0 : 1100);
    return () => {
      clearTimeout(t);
      setPlanCover(false);
    };
  }, [washing, leaving, reduced, setPlanCover]);

  return (
    <section
      className={`unit-plan${washing ? " is-washing" : ""}${covered ? " is-covered" : ""}${entering ? " is-entering" : ""}${leaving ? " is-leaving" : ""}${reduced ? " is-reduced" : ""}`} style={{ ["--accent" as string]: tour.accent }} aria-label={`${level}, ${tour.title}`}>
      <div className="unit-plan__veil" />
      <div className="unit-plan__bg" />
      <div ref={slot} className="unit-plan__slot" />

      <header className="unit-plan__top">
        <button className="unit-plan__back" onClick={back} aria-label="Back to the tower">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M10 3 5 8l5 5" />
          </svg>
          Tower
        </button>
        <span className="unit-plan__crumbs">
          {tour.subtitle.split(" · ")[0]} — {level} — <b>{tour.title}</b>
        </span>
        <span className="unit-plan__status">{stage === "rendered" ? "Drag to turn the plan" : "Rendering the suite…"}</span>
      </header>

      <footer className="unit-plan__title">
        <h1 className="serif">{level}</h1>
        <p>{tour.subtitle}</p>
        <button className="btn btn--solid" onClick={onStepInside} disabled={entering}>
          Step inside →
        </button>
      </footer>
    </section>
  );
}
