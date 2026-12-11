"use client";

// Keeps the URL in step with the experience (?level=18&unit=1&step=2), so the
// browser Back button works and views can be deep-linked during the demo.

import { useEffect, useRef } from "react";
import { useStore } from "./store";
import { levelById } from "@/data/floors";
import { entryStep } from "@/data/units";
import type { WalkthroughId } from "@/data/plans";

const toQuery = () => {
  const s = useStore.getState();
  const q = new URLSearchParams();
  if ((s.phase === "floor" || s.phase === "unit") && s.levelId) q.set("level", s.levelId);
  if (s.phase === "unit" && s.unit) {
    q.set("unit", s.unit.label);
    q.set("tour", s.unit.walkthrough);
  }
  const str = q.toString();
  return str ? `?${str}` : location.pathname;
};

const apply = (search: string) => {
  const q = new URLSearchParams(search);
  const s = useStore.getState();
  const level = q.get("level");
  const unit = q.get("unit");
  const tour = q.get("tour") as WalkthroughId | null;
  if (level && levelById(level)) {
    if (s.phase === "splash" || s.phase === "descent") useStore.setState({ phase: "tower" });
    if (unit && tour) {
      useStore.setState({ phase: "unit", levelId: level, unit: { walkthrough: tour, label: unit }, step: entryStep(tour) });
    } else if (s.levelId !== level || s.phase !== "floor") {
      useStore.setState({ phase: "floor", levelId: level, unit: null });
    }
  } else if (s.phase === "floor" || s.phase === "unit") {
    s.goTower();
  }
};

export function useUrlSync() {
  const applying = useRef(false);
  useEffect(() => {
    // deep link on first load (skips the splash once the user presses Enter)
    if (location.search) {
      const initial = location.search;
      const unsub = useStore.subscribe((s, prev) => {
        if (prev.phase === "splash" && s.phase !== "splash") {
          unsub();
          applying.current = true;
          apply(initial);
          applying.current = false;
        }
      });
    }
    let last = location.search ? location.search : location.pathname;
    const unsub = useStore.subscribe(() => {
      if (applying.current) return;
      const s = useStore.getState();
      if (s.phase === "splash" || s.phase === "descent") return;
      const next = toQuery();
      if (next !== last) {
        history.pushState(null, "", next);
        last = next;
      }
    });
    const onPop = () => {
      applying.current = true;
      apply(location.search);
      last = location.search || location.pathname;
      applying.current = false;
    };
    window.addEventListener("popstate", onPop);
    return () => {
      unsub();
      window.removeEventListener("popstate", onPop);
    };
  }, []);
}
