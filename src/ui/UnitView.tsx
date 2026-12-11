"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { WALKTHROUGHS, type Walkthrough } from "@/data/units";
import { levelById } from "@/data/floors";

const PanoScene = dynamic(() => import("@/scene/unit/PanoScene"), { ssr: false });

export default function UnitView() {
  const phase = useStore((s) => s.phase);
  const unit = useStore((s) => s.unit);
  if (phase !== "unit" || !unit) return null;
  return <UnitViewInner key={`${unit.walkthrough}-${unit.label}`} />;
}

/**
 * Sample unit as rendered in Blender: the visitor lands in the living room
 * (one 360° path-traced image per room, at sunset) and walks from room to room
 * with the hotspots, the timeline, the arrows, the keyboard or the scroll
 * wheel; each room has a card with its story and a plan showing where you stand.
 */
function UnitViewInner() {
  const unit = useStore((s) => s.unit)!;
  const step = useStore((s) => s.step);
  const setStep = useStore((s) => s.setStep);
  const levelId = useStore((s) => s.levelId);
  const mobile = useStore((s) => s.mobile);
  const reduced = useStore((s) => s.reducedMotion);
  const tour = WALKTHROUGHS[unit.walkthrough];
  const lv = levelById(levelId);
  const levelName = lv ? lv.label : unit.label;
  const n = tour.steps.length;
  const cur = tour.steps[Math.max(0, Math.min(n - 1, step))];

  const go = useCallback((i: number) => setStep(((i % n) + n) % n), [n, setStep]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(step + 1);
      if (e.key === "ArrowLeft") go(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, step]);

  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  // come in from the 3D plan (Step inside): this fades in over the room the plan's
  // camera flew into, then the plan goes
  const [overPlan] = useState(() => useStore.getState().planHold);
  const setPlanHold = useStore((s) => s.setPlanHold);
  useEffect(() => {
    if (!overPlan || !ready) return;
    const t = setTimeout(() => setPlanHold(false), 1400);
    return () => clearTimeout(t);
  }, [overPlan, ready, setPlanHold]);

  // the scroll wheel walks the tour, one room per gesture
  const wheelAt = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 12) return;
    const now = performance.now();
    if (now - wheelAt.current < 900) return;
    wheelAt.current = now;
    go(e.deltaY > 0 ? step + 1 : step - 1);
  };

  return (
    <section className={`unit3d${ready ? " is-ready" : ""}${overPlan ? " is-over-plan" : ""}`} style={{ ["--accent" as string]: tour.accent }} aria-label={`${tour.title}, ${cur.name}`} onWheel={onWheel}>
      <PanoScene tour={tour} stop={step} mobile={mobile} reducedMotion={reduced} onPick={go} onReady={onReady} />

      <aside className="unit3d__card" key={step} aria-live="polite">
        <span className="unit3d__kicker">
          {String(step + 1).padStart(2, "0")} · {tour.title} · {levelName}
        </span>
        <span className="unit3d__room">{cur.name}</span>
        <h2>{cur.title}</h2>
        <p>{cur.caption}</p>
        <dl className="unit3d__facts">
          {cur.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="unit3d__nav">
          <button className="icon-btn" aria-label="Previous room" onClick={() => go(step - 1)}>
            ‹
          </button>
          <button className="icon-btn" aria-label="Next room" onClick={() => go(step + 1)}>
            ›
          </button>
          <span className="unit3d__hint">Drag to look around</span>
        </div>
      </aside>

      <MiniPlan tour={tour} step={step} onPick={go} />

      <nav className="unit3d__timeline" aria-label="Rooms">
        {tour.steps.map((s, i) => (
          <button key={s.id} aria-current={i === step ? "step" : undefined} className={i < step ? "past" : ""} onClick={() => go(i)}>
            <i />
            <span>{s.name}</span>
          </button>
        ))}
      </nav>

      <p className="unit3d__note">{tour.note}</p>
    </section>
  );
}

/** Plan of the unit with where you stand and which way you look; tap a dot to go there. */
function MiniPlan({ tour, step, onPick }: { tour: Walkthrough; step: number; onPick: (i: number) => void }) {
  const [w, d] = tour.size;
  // the long side runs across
  const rot = d > w;
  const W = rot ? d : w;
  const D = rot ? w : d;
  const pt = (v: number[]) => (rot ? [v[2], w - v[0]] : [v[0], v[2]]);
  const s = tour.steps[step];
  const upper = s.eye[1] > 3;
  const [ex, ez] = pt(s.eye);
  const [lx, lz] = pt(s.look);
  const a = Math.atan2(lz - ez, lx - ex);
  const r = Math.min(W, D) * 0.42;
  const cone = `M${ex},${ez} L${ex + r * Math.cos(a - 0.45)},${ez + r * Math.sin(a - 0.45)} A${r},${r} 0 0 1 ${ex + r * Math.cos(a + 0.45)},${ez + r * Math.sin(a + 0.45)} Z`;
  return (
    <figure className="unit3d__plan" aria-label="Where you are in the unit">
      <svg viewBox={`-0.3 -0.3 ${W + 0.6} ${D + 0.6}`}>
        <rect x="0" y="0" width={W} height={D} rx="0.08" />
        <path d={cone} className="cone" />
        {tour.steps.map((t, i) => {
          if (i === step || t.eye[1] > 3 !== upper) return null;
          const [x, z] = pt(t.eye);
          return <circle key={t.id} cx={x} cy={z} r={Math.min(W, D) * 0.045} className="dot" onClick={() => onPick(i)} />;
        })}
        <circle cx={ex} cy={ez} r={Math.min(W, D) * 0.07} className="me" />
      </svg>
      <figcaption>{upper ? "Mezzanine" : tour.height > 4 ? "Lower level" : tour.title}</figcaption>
    </figure>
  );
}
