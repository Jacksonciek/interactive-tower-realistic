"use client";

import { useEffect, useState } from "react";
import { useProgress } from "@react-three/drei";
import { useStore } from "@/lib/store";

export default function Splash() {
  const phase = useStore((s) => s.phase);
  const ready = useStore((s) => s.sceneReady);
  const enter = useStore((s) => s.enter);
  const { progress, active } = useProgress();
  const [gone, setGone] = useState(false);

  const done = ready && !active;
  const pct = done ? 100 : Math.min(96, Math.max(8, progress));

  useEffect(() => {
    if (phase !== "splash") {
      const t = setTimeout(() => setGone(true), 950);
      return () => clearTimeout(t);
    }
  }, [phase]);

  if (gone) return null;
  return (
    // Only the clouds and one line of text; a click anywhere starts the journey.
    <section
      className={`splash ${phase !== "splash" ? "splash--out" : ""}`}
      aria-label="Welcome"
      onClick={() => done && enter()}
      style={{ cursor: done ? "pointer" : "progress" }}
    >
      <div className="splash__inner">
        <button className="splash__cta" disabled={!done} onClick={enter} autoFocus>
          {done ? "Click to continue" : "Loading"}
        </button>
        {!done && (
          <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ transform: `scaleX(${pct / 100})` }} />
          </div>
        )}
      </div>
    </section>
  );
}
