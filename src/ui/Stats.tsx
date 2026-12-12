"use client";

// Open the site with ?fps to see how fast this browser really draws it, and what with:
// the first thing to look at when somebody finds it slow.

import { useEffect, useState } from "react";

// read before the URL is rewritten (useUrlSync)
const wanted = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("fps");

function gpuName() {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "no WebGL 2";
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return name;
}

export default function Stats() {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!wanted) return;
    const gpu = gpuName();
    let raf = 0, frames = 0, worst = 0, busy = 0;
    let since = performance.now(), last = since;
    // long tasks: time this page itself held the browser up
    const watch = new PerformanceObserver((l) => l.getEntries().forEach((e) => (busy += e.duration)));
    if (PerformanceObserver.supportedEntryTypes.includes("longtask")) watch.observe({ type: "longtask" });
    const tick = (t: number) => {
      frames++;
      worst = Math.max(worst, t - last);
      last = t;
      if (t - since > 1000) {
        const s = (t - since) / 1000;
        setText(
          `${Math.round(frames / s)} fps · slowest frame ${Math.round(worst)} ms · page busy ${Math.round(busy / s)} ms/s\n` +
            `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio.toFixed(2)}\n${gpu}`,
        );
        frames = worst = busy = 0;
        since = t;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
    };
  }, []);
  return text ? <pre className="stats">{text}</pre> : null;
}
