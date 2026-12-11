"use client";

import { useStore } from "@/lib/store";
import { levelById } from "@/data/floors";
import { WALKTHROUGHS } from "@/data/units";

export default function Breadcrumb() {
  const s = useStore();
  if (s.phase === "splash" || s.phase === "descent") return null;
  const lv = levelById(s.levelId);
  const tour = s.unit ? WALKTHROUGHS[s.unit.walkthrough] : null;
  const step = tour && s.step >= 0 ? tour.steps[s.step] : null;

  const items: { label: string; onClick?: () => void }[] = [{ label: "Tower", onClick: s.phase !== "tower" ? s.goTower : undefined }];
  if (lv) items.push({ label: lv.label });
  if (tour) items.push({ label: tour.title });
  if (step) items.push({ label: step.name });

  return (
    <nav className="crumbs" aria-label="Breadcrumb" style={s.phase === "unit" ? { zIndex: 55 } : undefined}>
      {s.phase !== "tower" && (
        <button className="icon-btn" onClick={s.back} aria-label="Back">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M10 3 5 8l5 5" />
          </svg>
        </button>
      )}
      <ol>
        {items.map((it, i) => (
          <li key={i}>{it.onClick ? <button onClick={it.onClick}>{it.label}</button> : it.label}</li>
        ))}
      </ol>
    </nav>
  );
}
