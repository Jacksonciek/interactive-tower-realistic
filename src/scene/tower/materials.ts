import * as THREE from "three";
import { SITE_YAW } from "@/config";
import { SUN_DIR, SUNSET_GLSL } from "../sunset";
import { photoTower } from "../site/PhotoCity";

// Shared uniform so every floor's LED facade animates in sync.
export const facadeTime = { value: 0 };

/** Where the LED media mesh sits on the tower (world metres), from the renders in gedung/. */
export type MeshLayout = {
  /** half width (x) and half depth (z) of the shaft the facade wraps */
  half: [number, number];
  /** top of the mesh, level all round the crown */
  top: number;
  /** centre height of the "planet" on the west face, and of the teal swoosh */
  planetY: number;
  swooshY: number;
};

/**
 * Curtain wall wrapped in the tower's LED media mesh, which covers all four
 * faces: a grid of light dots playing the animation from the renders in
 * gedung/ as soft gradients (violet haze, drifting clouds of magenta, pink,
 * coral and blue, cyan glints, teal swoosh, pale planet, rippling rings), over
 * dark glazing with lit rooms. uLed = how much mesh covers this
 * floor (0 = plain glazing). Zone-colour highlight for hover / selection.
 */
export function createFacadeMaterial(opts: { led: number; base: string; glassiness?: number; windows?: number; layout: MeshLayout }) {
  const L = opts.layout;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uZone: { value: new THREE.Color("#ffffff") },
        uHighlight: { value: 0 },
        uOpacity: { value: 1 },
        uDim: { value: 0 },
        uLed: { value: opts.led },
        uBase: { value: new THREE.Color(opts.base) },
        uGlass: { value: opts.glassiness ?? 1 },
        uWindows: { value: opts.windows ?? 0.5 },
        uHalf: { value: new THREE.Vector2(...L.half) },
        uTop: { value: L.top },
        uPlanetY: { value: L.planetY },
        uSwooshY: { value: L.swooshY },
        // the tower group is turned by SITE_YAW; the LED layout is in tower space
        uYaw: { value: SITE_YAW },
        uSun: { value: SUN_DIR.clone() },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      varying vec3 vNormalW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime, uHighlight, uOpacity, uDim, uLed, uGlass, uWindows, uTop, uPlanetY, uSwooshY, uYaw;
      uniform vec3 uZone, uBase, uSun;
      uniform vec2 uHalf;
      ${SUNSET_GLSL}
      ${photoTower.glsl}
      uniform float uPhoto;
      varying vec3 vWorld;
      varying vec3 vNormalW;

      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.1; a *= 0.5; } return v; }

      // The media mesh as rendered in gedung/, drawn as soft gradients: a violet
      // haze with drifting clouds of magenta, pink, coral and blue light, cyan
      // glints, a teal swoosh sweeping round the tower, a pale planet on the
      // west face and thin rings that ripple out now and then.
      vec3 ledImage(vec2 q, float T, float hz) {
        float t = T * 0.05;
        float per = 4.0 * (uHalf.x + uHalf.y);
        // violet to lavender haze
        float bg = fbm(vec2(q.x * 0.02, q.y * 0.015) + vec2(t * 0.5, -t * 0.3));
        vec3 c = mix(vec3(0.10, 0.04, 0.24), vec3(0.32, 0.20, 0.56), smoothstep(0.3, 0.8, bg));
        // colour clouds drifting slowly upwards, each on its own noise field
        vec2 up = vec2(0.0, T * 0.35);
        float f1 = fbm(vec2(q.x * 0.03, (q.y - up.y) * 0.024) + vec2(-t * 0.4, 0.0) + 7.0);
        float f2 = fbm(vec2(q.x * 0.05, (q.y - up.y * 1.4) * 0.04) + vec2(t * 0.6, 0.0) + 19.0);
        float f3 = fbm(vec2(q.x * 0.045, (q.y - up.y * 0.8) * 0.035) + vec2(-t * 0.3, 0.0) + 31.0);
        float f4 = fbm(vec2(q.x * 0.04, (q.y - up.y * 1.2) * 0.03) + vec2(t * 0.5, 0.0) + 43.0);
        c = mix(c, vec3(0.85, 0.22, 0.62), smoothstep(0.45, 0.75, f1) * 0.9);
        c = mix(c, vec3(0.98, 0.55, 0.80), smoothstep(0.58, 0.82, f2) * 0.8);
        c = mix(c, vec3(1.00, 0.45, 0.45), smoothstep(0.62, 0.86, f3) * 0.65);
        c = mix(c, vec3(0.30, 0.45, 1.00), smoothstep(0.62, 0.86, f4) * 0.6);
        // soft cyan glints that swell and fade
        float g = noise(vec2(q.x * 0.18, (q.y - T * 0.8) * 0.18) + 61.0);
        float glint = smoothstep(0.78, 0.95, g) * (0.5 + 0.5 * sin(T * 1.7 + g * 30.0));
        c = mix(c, vec3(0.35, 0.95, 1.0), glint * 0.7);
        // teal swoosh sweeping round the tower
        float sw = q.y - (uSwooshY + 14.0 * sin(q.x * 0.035 + t * 1.5));
        c = mix(c, vec3(0.20, 0.92, 1.0), exp(-sw * sw / 26.0) * 0.8);
        // pale planet on the west face, its surface slowly turning
        vec2 pc = vec2(2.0 * uHalf.x + hz * 0.9, uPlanetY);
        vec2 d = q - pc;
        float r = length(d) / 15.0;
        if (r < 1.0) {
          float shade = 0.55 + 0.45 * sqrt(1.0 - r * r);
          vec3 planet = mix(vec3(0.55, 0.38, 0.62), vec3(0.95, 0.82, 0.92), fbm(d * 0.15 + vec2(t * 2.0, 0.0)) * shade);
          c = mix(c, planet * shade, smoothstep(1.0, 0.95, r));
        }
        // a thin ring ripples out from a random spot every 7 s
        float cyc = floor(T / 7.0), age = fract(T / 7.0);
        vec2 rc = vec2(h21(vec2(cyc, 1.0)) * per, mix(25.0, uTop - 20.0, h21(vec2(cyc, 2.0))));
        vec2 rd = q - rc;
        rd.x = mod(rd.x + per * 0.5, per) - per * 0.5;
        float rr = length(rd) - age * 30.0;
        c += vec3(0.75, 0.62, 1.0) * exp(-rr * rr / 0.5) * (1.0 - age) * 0.9;
        return c;
      }

      void main() {
        vec3 n = normalize(vNormalW);
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 2.5);
        float roof = step(0.6, abs(n.y));
        float hx = uHalf.x, hz = uHalf.y;
        // world → tower space (undo the plot rotation about +y)
        float cy = cos(uYaw), sy = sin(uYaw);
        float x = vWorld.x * cy - vWorld.z * sy, z = vWorld.x * sy + vWorld.z * cy, y = vWorld.y;
        vec3 nt = vec3(n.x * cy - n.z * sy, n.y, n.x * sy + n.z * cy);

        // perimeter coordinate, continuous round the tower (N, W, S, E faces)
        float u; float face;
        if (abs(nt.z) > abs(nt.x)) {
          if (nt.z < 0.0) { u = hx - x; face = 0.0; } else { u = 2.0 * hx + 2.0 * hz + (x + hx); face = 2.0; }
        } else {
          if (nt.x < 0.0) { u = 2.0 * hx + (z + hz); face = 1.0; } else { u = 4.0 * hx + 2.0 * hz + (hz - z); face = 3.0; }
        }

        // glazing behind the mesh: tinted glass reflecting the sunset sky,
        // aluminium mullions, slab bands, a few rooms already lit
        // 1.5 m module, 4.6 m floor-to-floor
        vec2 grid = vec2(u / 1.5, y / 4.6);
        vec2 f = fract(grid);
        vec2 paneId = floor(grid);
        // curtain-wall panes are never quite flat: each mirrors the sky at a slightly different angle
        vec3 tilt = (vec3(h21(paneId), h21(paneId + 7.0), h21(paneId + 13.0)) - 0.5) * 0.07;
        vec3 r = reflect(-viewDir, normalize(n + tilt * (1.0 - roof)));
        vec3 light = sunsetLight(n, uSun);
        vec3 skyRefl = sunsetSky(r, uSun) * (0.42 + 0.16 * h21(paneId + 21.0));
        vec3 col = mix(uBase * light * 1.6, skyRefl, clamp(0.25 + fres * 0.75, 0.0, 1.0) * min(uGlass, 1.0));
        vec2 cell = floor(vec2(u / 3.0, y / 4.6)); // rooms span two modules
        vec2 aa = fwidth(grid) * 1.5;
        float mullion = 1.0 - smoothstep(0.0, 0.035 + aa.x, f.x) * smoothstep(1.0, 0.965 - aa.x, f.x);
        float slab = 1.0 - smoothstep(0.0, 0.11 + aa.y, f.y) * smoothstep(1.0, 0.985 - aa.y, f.y);
        float pane = (1.0 - mullion) * (1.0 - slab);
        // rooms: warm or cool light, some curtains drawn, brighter under the ceiling
        float lit = step(1.0 - uWindows * 0.6, h21(cell)); // sunset: not every room is lit yet
        float warm = h21(cell + 11.0);
        vec3 lamp = mix(vec3(1.0, 0.72, 0.45), vec3(0.95, 0.9, 0.82), step(0.7, warm));
        float curtain = step(0.65, h21(cell + 5.0));
        float ceiling = smoothstep(0.55, 0.88, f.y);
        // the lamps sit mid-room: light falls off towards the party walls and the floor
        float spread = 0.5 + 0.5 * sin(fract(u / 3.0) * PI);
        float floorShade = 1.0 - 0.45 * smoothstep(0.45, 0.12, f.y);
        float room = (0.12 + 0.3 * h21(cell + 3.0)) * (curtain > 0.5 ? 0.5 + 0.1 * spread : (0.45 + 0.55 * spread) * (0.6 + 0.6 * ceiling) * floorShade);
        // unlit rooms are not black: a faint glow from the corridor and the dusk outside
        vec3 dusk = vec3(0.05, 0.045, 0.05) * (0.6 + 0.8 * h21(cell + 17.0));
        vec3 rooms = (lamp * lit * room + dusk * (1.0 - lit)) * pane * (1.0 - fres * 0.6);
        // the slab above shades the top of each pane
        col *= 1.0 - 0.18 * smoothstep(0.78, 0.89, f.y) * (1.0 - slab);
        // aluminium frames catch a little light; slab edges are dark spandrel
        vec3 frame = vec3(0.35, 0.36, 0.37) * light * 0.5 + skyRefl * 0.4;
        col = mix(col, frame, mullion * 0.8 * (1.0 - slab));
        col = mix(col, vec3(0.06, 0.065, 0.07) * light + skyRefl * 0.15, slab);

        // LED mesh covers all four faces up to the crown
        float cover = uLed * step(y, uTop) * (1.0 - roof);

        // rooms show through the glazing, but barely through the LED mesh
        col += rooms * (1.0 - cover * 0.9);

        vec3 ledLight = vec3(0.0); // what the LEDs add over the picture of the tower
        float meshDark = 0.0;
        if (cover > 0.0) {
          vec3 img = ledImage(vec2(u, y), uTime, hz);
          // dot grid, filtered when the dots get smaller than a pixel
          vec2 g = vec2(u, y) / 0.7;
          vec2 gd = fract(g) - 0.5;
          float px = max(fwidth(g.x), fwidth(g.y));
          float dotMask = 1.0 - smoothstep(0.26 - px, 0.26 + px, length(gd));
          dotMask = mix(dotMask, 0.22, smoothstep(0.25, 0.9, px));
          vec3 led = img * dotMask * 1.7;
          // up close: the dots sit on thin dark bars, each with a soft halo
          float near = 1.0 - smoothstep(0.25, 0.9, px);
          float bar = (1.0 - smoothstep(0.05, 0.05 + px, abs(gd.y))) * (1.0 - dotMask) * near;
          vec3 halo = img * exp(-dot(gd, gd) / 0.09) * 0.35 * near;
          col = mix(col, col * 0.18 + led + halo, cover);
          ledLight = (led + halo) * cover;
          meshDark = cover * mix(0.45, 0.6, bar);
          col = mix(col, vec3(0.03, 0.032, 0.035), bar * cover * 0.6);
          // the glazing behind the mesh still mirrors the sky at grazing angles
          col += skyRefl * fres * 0.25 * cover;
        }

        // zone highlight
        col = mix(col, uZone * 0.9 + col * 0.25, uHighlight * 0.75);
        col += uZone * uHighlight * fres * 0.6;

        col *= 1.0 - uDim * 0.6;
        float alpha = uOpacity * mix(0.95, 0.99, fres);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        // the path-traced picture of this spot, LEDs off, with the live LEDs shining over it
        vec4 pic = towerSlides(vWorld, n);
        pic.a *= uPhoto;
        if (pic.a > 0.0) {
          vec3 shine = ledLight;
          #ifdef TONE_MAPPING
            shine = toneMapping(shine);
          #endif
          vec3 lit = pic.rgb * (1.0 - meshDark);
          lit = 1.0 - (1.0 - clamp(lit, 0.0, 1.0)) * (1.0 - clamp(shine, 0.0, 1.0));
          lit = mix(lit, uZone * 0.8 + lit * 0.35, uHighlight * 0.65);
          lit *= 1.0 - uDim * 0.6;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, lit, pic.a);
        }
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  Object.assign(mat.uniforms, photoTower.uniforms, { uPhoto: { value: 1 } });
  // UniformsUtils.merge clones every uniform, so share the clock afterwards
  mat.uniforms.uTime = facadeTime;
  return mat;
}

/** Slab edge: a thin band that always shows the floor's zone colour. */
export function createEdgeMaterial(color: string) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false });
}
