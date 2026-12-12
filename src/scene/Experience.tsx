"use client";

import { Suspense, useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer, PerformanceMonitor, Preload } from "@react-three/drei";
import * as THREE from "three";
import { useStore } from "@/lib/store";
import { SITE_YAW } from "@/config";
import { SkyDome } from "./Sky";
import Clouds from "./Clouds";
import { HAZE, SUN_COLOR, SUN_DIR } from "./sunset";
import City from "./City";
import Tower from "./tower/Tower";
import FloorBuild from "./tower/FloorBuild";

// React Three Fiber 9.8 (the latest) still creates a THREE.Clock for its frame
// state, and three r183+ warns that Clock is deprecated on every page load.
// Drop only that message until R3F moves to THREE.Timer; every other three.js
// message goes to the console as usual.
THREE.setConsoleFunction((level: string, message: string, ...params: unknown[]) => {
  if (message.startsWith("THREE.Clock: This module has been deprecated")) return;
  const log = console[level as "log" | "warn" | "error"] ?? console.log;
  log(message, ...params);
});
import CameraRig from "./CameraRig";

// Pixels drawn per CSS pixel. It starts at the screen's own (at most 2, phones 1.5) and steps
// down on computers that cannot keep up, but never below one: that shows as a blur.
const MAX_DPR = 2;
const MAX_DPR_MOBILE = 1.5;
const MIN_DPR = 1;

export default function Experience() {
  const mobile = useStore((s) => s.mobile);
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio, mobile ? MAX_DPR_MOBILE : MAX_DPR));
  const phase = useStore((s) => s.phase);
  const film = useStore((s) => s.film);
  const planCover = useStore((s) => s.planCover);
  // Pause the 3D render loop while the full-screen unit view, a unit's 3D plan or a fly-in film is up.
  const frameloop = phase === "unit" || film || planCover ? "never" : "always";

  return (
    <Canvas
      className="experience-canvas"
      frameloop={frameloop}
      dpr={dpr}
      camera={{ fov: mobile ? 50 : 38, near: 1, far: 12000, position: [0, 1900, -2600] }}
      gl={{ antialias: true, powerPreference: "high-performance", alpha: false }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        // the sample unit on a hotel floor is cut open with clipping planes (FloorBuild)
        gl.localClippingEnabled = true;
        // reading a shader's log waits for it to finish compiling, a stall on the first frame it is used
        gl.debug.checkShaderErrors = false;
        scene.background = HAZE.clone();
        if (process.env.NODE_ENV !== "production") Object.assign(window, { __scene: scene, __gl: gl });
      }}
    >
      {/* sunset, as in the Blender renders: low warm sun from the west-south-west, blue sky light */}
      <fogExp2 attach="fog" args={[HAZE, 0.00022]} />
      <hemisphereLight args={["#9fb4d6", "#4a3e34", 0.9]} />
      <directionalLight position={SUN_DIR.clone().multiplyScalar(2000).toArray()} intensity={2.4} color={SUN_COLOR} />
      <Suspense fallback={null}>
        <SkyDome />
        <City />
        <group rotation={[0, SITE_YAW, 0]}>
          <Tower />
          <FloorBuild />
        </group>
        <Clouds />
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={3} color="#ffb070" position={SUN_DIR.clone().multiplyScalar(10).toArray()} scale={[24, 4, 1]} />
          <Lightformer form="rect" intensity={1} color="#8fa6cc" position={[0, 10, 0]} rotation-x={Math.PI / 2} scale={[20, 20, 1]} />
        </Environment>
        <Preload all />
        <ReadySignal />
      </Suspense>
      <CameraRig />
      {/* not during the splash, when loading makes every computer look slow */}
      {(phase === "tower" || phase === "floor") && frameloop === "always" && (
        <PerformanceMonitor onDecline={() => setDpr((d) => Math.max(Math.min(MIN_DPR, d), d * 0.8))} />
      )}
    </Canvas>
  );
}

function ReadySignal() {
  const setSceneReady = useStore((s) => s.setSceneReady);
  useEffect(() => setSceneReady(), [setSceneReady]);
  return null;
}
