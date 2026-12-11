import * as THREE from "three";
import { SITE_YAW } from "@/config";

// The site is lit at sunset, the same light as the Blender renders
// (blender/render.py: SUN_TOWER, SUNSET_*): the sun 4° over the western horizon,
// a little south of west, warm orange; a blue sky with a gold-pink horizon.

/** The sun in tower space (three.js axes), as in blender/render.py SUN_TOWER. */
const SUN_TOWER = new THREE.Vector3(-1.0, 0.07, 0.28).normalize();
/** The sun in world space: the tower group is turned by SITE_YAW. */
export const SUN_DIR = SUN_TOWER.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), SITE_YAW);
export const SUN_COLOR = new THREE.Color(1.0, 0.62, 0.36);
/** Haze at the horizon, for the fog and the far clouds. */
export const HAZE = new THREE.Color("#c9b7aa");

/** The equirectangular sunset sky rendered in Blender (npm run backdrops). */
export const SKY_URL = "/renders/site/sky.webp";

/**
 * GLSL: an approximation of the Blender sky, for reflections in glass and water
 * and for lighting the city's own shaders. `sun` is the world sun direction.
 */
export const SUNSET_GLSL = /* glsl */ `
  vec3 sunsetSky(vec3 d, vec3 sun) {
    d = normalize(d);
    float h = d.y;
    vec2 a = normalize(d.xz + 1e-5), b = normalize(sun.xz);
    float toward = 0.5 + 0.5 * dot(a, b);
    vec3 zenith = vec3(0.17, 0.27, 0.48);
    vec3 horizon = mix(vec3(0.62, 0.62, 0.66), vec3(1.25, 0.66, 0.34), pow(toward, 3.0));
    vec3 col = mix(horizon, zenith, smoothstep(0.0, 0.5, h));
    col += vec3(1.6, 0.8, 0.35) * pow(max(dot(d, sun), 0.0), 64.0);
    // below the horizon: the city at dusk
    col = mix(col, vec3(0.08, 0.075, 0.07), smoothstep(0.0, -0.08, h));
    return col;
  }
  // light falling on a surface with normal n: sun, sky and a bounce from the ground
  vec3 sunsetLight(vec3 n, vec3 sun) {
    float up = n.y * 0.5 + 0.5;
    vec3 sky = mix(vec3(0.16, 0.13, 0.12), vec3(0.32, 0.38, 0.5), up);
    float toward = max(dot(normalize(n.xz + 1e-5), normalize(sun.xz)), 0.0) * (1.0 - abs(n.y));
    sky += vec3(0.25, 0.14, 0.08) * toward; // the glowing horizon behind the sun
    return sky + vec3(1.0, 0.62, 0.36) * 2.2 * max(dot(n, sun), 0.0);
  }
`;
