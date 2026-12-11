"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { isMuted, onMutedChange, setMuted } from "@/lib/audio";
import Wordmark from "./Wordmark";

export default function TopBar() {
  const phase = useStore((s) => s.phase);
  const mobile = useStore((s) => s.mobile);
  const legendOpen = useStore((s) => s.legendOpen);
  const setLegendOpen = useStore((s) => s.setLegendOpen);
  const goTower = useStore((s) => s.goTower);
  const hidden = phase === "splash" || phase === "descent";

  return (
    <header className={`topbar ${hidden ? "topbar--hidden" : ""}`}>
      <button onClick={goTower} aria-label="Back to tower">
        <Wordmark />
      </button>
      <div className="topbar__right">
      <SoundToggle />
      {mobile ? (
        // phones and tablets: the menu button shows and hides Explore by floor
        phase === "tower" && (
          <button
            className="icon-btn nav-toggle"
            aria-label={legendOpen ? "Close floor menu" : "Explore by floor"}
            aria-expanded={legendOpen}
            onClick={() => setLegendOpen(!legendOpen)}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.4">
              {legendOpen ? <path d="M4 4l10 10M14 4L4 14" /> : <path d="M2 5h14M2 9h14M2 13h14" />}
            </svg>
          </button>
        )
      ) : (
        <nav className="nav">
          <button aria-current={phase === "tower"} onClick={goTower}>
            Tower
          </button>
        </nav>
      )}
      </div>
    </header>
  );
}

function SoundToggle() {
  const [off, setOff] = useState(false);
  useEffect(() => {
    setOff(isMuted());
    return onMutedChange(setOff);
  }, []);
  return (
    <button className="icon-btn" aria-label={off ? "Turn sound on" : "Turn sound off"} aria-pressed={!off} onClick={() => setMuted(!off)}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4">
        <path d="M3 7h3l4-3v10l-4-3H3z" />
        {off ? <path d="M12.5 7l4 4M16.5 7l-4 4" /> : <path d="M12.5 6.5a3.5 3.5 0 010 5M14.5 4.5a6.5 6.5 0 010 9" />}
      </svg>
    </button>
  );
}
