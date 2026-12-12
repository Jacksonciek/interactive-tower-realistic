"use client";

// Background music and UI sound effects (generated with ElevenLabs, in public/audio).
// Browsers only allow sound after a user gesture, so nothing plays before "Click to continue".

type Sfx = "click" | "whoosh" | "chime";

const SFX_VOLUME: Record<Sfx, number> = { click: 0.35, whoosh: 0.45, chime: 0.5 };
const MUSIC_VOLUME = 0.28;
const KEY = "jbcc-muted";

let music: HTMLAudioElement | null = null;
const sfx = new Map<Sfx, HTMLAudioElement>();
let muted = typeof window !== "undefined" && localStorage.getItem(KEY) === "1";
let unlocked = false;
const listeners = new Set<(m: boolean) => void>();

function getMusic() {
  if (!music) {
    music = new Audio("/audio/music.mp3");
    music.loop = true;
    music.preload = "auto";
    music.volume = 0;
  }
  return music;
}

let fadeFrame = 0;

function fade(el: HTMLAudioElement, to: number, ms = 1200, then?: () => void) {
  cancelAnimationFrame(fadeFrame);
  const from = el.volume;
  const start = performance.now();
  const step = (t: number) => {
    // rAF passes the frame start time, which can be a few ms before `start`
    const k = Math.min(1, Math.max(0, (t - start) / ms));
    el.volume = from + (to - from) * k;
    if (k < 1) fadeFrame = requestAnimationFrame(step);
    else then?.();
  };
  fadeFrame = requestAnimationFrame(step);
}

function playMusic(ms: number) {
  // drop a running mute fade now, so it can't pause the music while play() is pending
  cancelAnimationFrame(fadeFrame);
  const m = getMusic();
  m.play().then(() => {
    if (!muted) fade(m, MUSIC_VOLUME, ms);
  }).catch(() => {});
}

export function playSfx(name: Sfx) {
  if (muted || !unlocked) return;
  let base = sfx.get(name);
  if (!base) {
    base = new Audio(`/audio/${name}.mp3`);
    sfx.set(name, base);
  }
  const a = base.cloneNode() as HTMLAudioElement;
  a.volume = SFX_VOLUME[name];
  a.play().catch(() => {});
}

/** Call from a user gesture (the splash click). */
export function startAudio() {
  unlocked = true;
  if (muted) return;
  playMusic(2500);
}

export function isMuted() {
  return muted;
}

export function setMuted(v: boolean) {
  muted = v;
  localStorage.setItem(KEY, v ? "1" : "0");
  listeners.forEach((l) => l(v));
  if (!unlocked) return;
  if (v) {
    const m = getMusic();
    fade(m, 0, 500, () => m.pause());
  } else playMusic(1200);
}

export function onMutedChange(l: (m: boolean) => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

// warm the sfx cache so the first click isn't late
export function preloadSfx() {
  (["click", "whoosh", "chime"] as Sfx[]).forEach((n) => {
    if (!sfx.has(n)) {
      const a = new Audio(`/audio/${n}.mp3`);
      a.preload = "auto";
      sfx.set(n, a);
    }
  });
}
