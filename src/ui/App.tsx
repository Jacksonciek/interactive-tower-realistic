"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { playSfx, preloadSfx, startAudio } from "@/lib/audio";
import { useStore } from "@/lib/store";
import { useUrlSync } from "@/lib/useUrlSync";
import Splash from "./Splash";
import TopBar from "./TopBar";
import Breadcrumb from "./Breadcrumb";
import Legend from "./Legend";
import HoverTip from "./HoverTip";
import FloorView from "./FloorView";
import UnitPlanView from "./UnitPlanView";
import UnitView from "./UnitView";
import FacilityPlanView from "./FacilityPlanView";
import Stats from "./Stats";

const Experience = dynamic(() => import("@/scene/Experience"), { ssr: false });

export default function App() {
  const setEnv = useStore((s) => s.setEnv);
  const phase = useStore((s) => s.phase);
  // Let the splash typography settle before the GPU work of the 3D scene starts.
  const [mount3d, setMount3d] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMount3d(true), 1300);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setEnv(window.innerWidth < 900 || matchMedia("(pointer: coarse)").matches, mq.matches);
    update();
    mq.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      mq.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, [setEnv]);

  // keyboard: Esc = back, Space/Enter/→ during an animation = skip
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      const t = e.target as HTMLElement;
      if (t && /input|textarea|select/i.test(t.tagName)) return;
      if (e.key === "Escape") s.back();
      if (s.phase === "descent" && (e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        s.skip();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // phones and tablets: Explore by floor shows on arrival and tucks away as
  // soon as someone touches or drags the tower (the 3D canvas)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const s = useStore.getState();
      if (s.mobile && s.legendOpen && s.phase === "tower" && (e.target as HTMLElement)?.tagName === "CANVAS") s.setLegendOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, []);

  // sound: music + chime when the journey starts, a whoosh on every scene change,
  // a soft click on any button
  const prevPhase = useRef(phase);
  useEffect(() => {
    const prev = prevPhase.current;
    prevPhase.current = phase;
    if (prev === phase) return;
    if (prev === "splash") {
      startAudio();
      playSfx("chime");
    } else {
      playSfx("whoosh");
    }
  }, [phase]);
  useEffect(() => {
    preloadSfx();
    const onClick = (e: MouseEvent) => {
      if ((e.target as HTMLElement)?.closest("button, a")) playSfx("click");
    };
    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, []);

  useUrlSync();

  return (
    <main>
      {mount3d && <Experience />}
      {phase === "descent" && (
        <button className="skip-hint" onClick={() => useStore.getState().skip()}>
          Skip ›
        </button>
      )}
      {phase !== "splash" && phase !== "descent" && (
        <p className="map-credit">
          {phase === "tower" && (
            <>
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                Map data © OpenStreetMap contributors
              </a>
              {" · rendered in Blender"}
              <br />
            </>
          )}
          © 2026 Jackson Lawrence. All rights reserved. Licensed for viewing only. No use without written permission.
        </p>
      )}
      <TopBar />
      <Breadcrumb />
      <Legend />
      <HoverTip />
      <FloorView />
      <FacilityPlanView />
      <UnitPlanView />
      <UnitView />
      <Stats />
      <Splash />
    </main>
  );
}
