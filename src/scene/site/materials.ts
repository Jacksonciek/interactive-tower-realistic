import * as THREE from "three";
import { SUN_DIR, SUNSET_GLSL } from "../sunset";

const sunUniform = () => ({ uSun: { value: SUN_DIR.clone() } });

/**
 * Facades at sunset with three building types picked from the seed: shophouses
 * (plaster, shopfronts), apartment blocks (balcony slabs) and office towers
 * (glass curtain wall). Walls facing west glow in the low sun, the rest take
 * the blue of the sky; glass reflects the sunset sky; a few rooms are already
 * lit. The window grid fades to its average once it gets smaller than a pixel
 * so distant blocks don't shimmer.
 */
export function createBuildingMaterial() {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uOpacity: { value: 1 } }, sunUniform()]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec2 aUv;
      attribute vec3 aInfo;
      varying vec2 vUv;
      varying vec3 vInfo;
      varying vec3 vN;
      varying vec3 vWorld;
      void main() {
        vUv = aUv;
        vInfo = aInfo;
        vN = normal;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uOpacity;
      uniform vec3 uSun;
      ${SUNSET_GLSL}
      varying vec2 vUv;
      varying vec3 vInfo;
      varying vec3 vN;
      varying vec3 vWorld;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
      }
      // box-filtered pulse: 1 inside [a, b] of a 0..1 cell, averaged over a pixel footprint w
      float band(float x, float a, float b, float w) {
        float lo = clamp((x - a) / w + 0.5, 0.0, 1.0);
        float hi = clamp((b - x) / w + 0.5, 0.0, 1.0);
        return min(lo, hi);
      }
      void main() {
        float seed = vInfo.x;
        float height = vInfo.y;
        bool roof = vInfo.z > 0.5;
        float tall = smoothstep(18.0, 45.0, height);
        // 0 = shophouse, 1 = apartments, 2 = office
        float kind = height < 16.0 ? 0.0 : (fract(seed * 13.7) < 0.55 ? 1.0 : 2.0);
        vec3 n = normalize(vN);
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 light = sunsetLight(n, uSun);
        // low streets sit in the shade of their neighbours
        light *= mix(0.55, 1.0, smoothstep(0.0, 25.0, vWorld.y));

        // body: plaster / painted concrete / dark glass, with weathering streaks
        float grime = vnoise(vec2(vUv.x * 0.35, vUv.y * 0.06) + seed * 50.0);
        vec3 plaster = mix(vec3(0.50, 0.45, 0.38), vec3(0.66, 0.60, 0.50), fract(seed * 5.3));
        vec3 concrete = mix(vec3(0.42, 0.43, 0.44), vec3(0.58, 0.58, 0.57), fract(seed * 7.1));
        vec3 base = kind < 0.5 ? plaster : kind < 1.5 ? concrete : vec3(0.10, 0.12, 0.14);
        base *= light * (0.8 + 0.35 * grime);
        // the first street lamps are on
        float wash = exp(-max(vWorld.y, 0.0) / 9.0);
        vec3 street = vec3(0.10, 0.05, 0.02) * wash;

        if (roof) {
          vec3 col = base * 0.85;
          gl_FragColor = vec4(col, uOpacity);
        } else {
          float floorH = kind < 0.5 ? 3.6 : kind < 1.5 ? 3.0 : 3.8;
          float bay = kind < 0.5 ? 4.5 : kind < 1.5 ? 3.2 : 1.6;
          vec2 g = vec2(vUv.x / bay, vUv.y / floorH);
          vec2 f = fract(g);
          vec2 cell = floor(g);
          float fl = cell.y;
          vec2 fw = max(fwidth(g), vec2(1e-4));
          // window opening, filtered
          float win = kind < 1.5
            ? band(f.x, 0.2, 0.8, fw.x) * band(f.y, 0.3, 0.85, fw.y)
            : band(f.x, 0.04, 0.96, fw.x) * band(f.y, 0.22, 0.94, fw.y);
          // fade the pattern to its mean when a cell is smaller than ~2 px
          float tiny = smoothstep(0.25, 0.6, max(fw.x, fw.y));
          float meanWin = kind < 1.5 ? 0.33 : 0.8;
          win = mix(win, meanWin, tiny);

          // which rooms are lit: offices light whole floors, homes scattered rooms
          float r = h21(cell + seed * 31.7);
          float floorOn = h21(vec2(fl, seed * 17.0));
          float lit;
          if (kind < 0.5) lit = step(0.8, r);
          else if (kind < 1.5) lit = step(0.72, r) * step(0.15, floorOn);
          else lit = step(0.72, floorOn) * step(0.25, r);
          // a few buildings are almost entirely dark
          lit *= step(0.12, fract(seed * 3.9));
          lit *= step(0.55, h21(cell + 4.1)); // at sunset only some of them are on yet
          float level = 0.05 + 0.15 * h21(cell + 7.3);         // dim lamp .. bright room
          float curtain = step(0.6, h21(cell + 2.1));
          level *= curtain > 0.5 ? 0.55 : 1.0;
          float warmK = h21(cell * 1.7 + seed);
          vec3 lamp = kind > 1.5
            ? mix(vec3(0.82, 0.88, 1.0), vec3(1.0, 0.9, 0.75), step(0.7, warmK))
            : mix(vec3(1.0, 0.70, 0.40), vec3(0.85, 0.9, 1.0), step(0.75, warmK));
          // rooms are brighter under the ceiling
          float inside = mix(0.7, 1.15, smoothstep(0.3, 0.9, f.y));
          vec3 rooms = lamp * level * inside * lit;
          rooms = mix(rooms, lamp * 0.2 * 0.06, tiny); // distant average

          // glass reflects the sunset sky
          vec3 refl = sunsetSky(reflect(-v, n), uSun);
          vec3 glass = vec3(0.02, 0.025, 0.03) + refl * mix(0.08, 0.6, fres) * (kind > 1.5 ? 1.0 : 0.7);
          vec3 col = base + street * (kind > 1.5 ? 0.25 : 0.6);
          col = mix(col, glass, win);
          col += rooms * win;

          // apartment balcony slabs and office floor lines catch a little light
          if (kind > 0.5) {
            float slab = 1.0 - band(f.y, 0.08, 1.0, fw.y);
            col = mix(col, base * 1.1 + street * 0.5, slab * (kind < 1.5 ? 0.9 : 0.5) * (1.0 - tiny * 0.7));
          }
          // ground floor shopfronts, warm and uneven
          float ground = 1.0 - step(floorH, vUv.y);
          float shopCell = h21(vec2(floor(vUv.x / 5.0), seed));
          float shop = ground * band(fract(vUv.x / 5.0), 0.08, 0.92, fw.x * bay / 5.0) * band(vUv.y / floorH, 0.06, 0.78, fw.y);
          col += vec3(1.0, 0.68, 0.38) * shop * step(0.4, shopCell) * (0.08 + 0.15 * shopCell) * (kind > 1.5 ? 0.5 : 1.0);
          gl_FragColor = vec4(col, uOpacity);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

/** Streets at sunset, the first sodium lamps on (the cars themselves are 3D, see Traffic.tsx). */
export function createRoadMaterial(opts: { rail?: boolean } = {}) {
  return new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    transparent: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uOpacity: { value: 1 } }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec4 aRoad;
      varying vec4 vRoad;
      void main() {
        vRoad = aRoad;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uOpacity;
      varying vec4 vRoad;
      void main() {
        float along = vRoad.x;
        float across = vRoad.y;
        float glow = vRoad.z;
        ${
          opts.rail
            ? /* glsl */ `
        vec3 col = vec3(0.16, 0.16, 0.16);
        `
            : /* glsl */ `
        vec3 asphalt = vec3(0.10, 0.10, 0.105);
        vec3 sodium = vec3(1.0, 0.5, 0.18);
        // asphalt in the dusk light, street lamps just on along both edges
        float edge = smoothstep(0.82, 0.96, abs(across));
        float lamps = 0.6 + 0.4 * step(0.5, fract(along / 30.0));
        vec3 col = asphalt + sodium * glow * edge * lamps * 0.12;
        // lane markings
        float lane = step(0.94, fract(along / 9.0)) * (1.0 - step(0.06, abs(across)));
        col += vec3(0.35) * lane * glow;
        `
        }
        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

/**
 * The Johor Strait at sunset: the sky reflected on the ripples, a path of
 * sun glitter towards the west.
 * `fade` = [x0, z0, x1, z1, width] fades the edges of that rectangle out.
 */
export function createWaterMaterial(fade?: [number, number, number, number, number]) {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: !!fade,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uTime: { value: 0 }, uFade: { value: new THREE.Vector4(...(fade ?? [0, 0, 0, 0]).slice(0, 4)) }, uFadeW: { value: fade?.[4] ?? 0 } },
      sunUniform(),
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime, uFadeW;
      uniform vec4 uFade;
      uniform vec3 uSun;
      ${SUNSET_GLSL}
      varying vec3 vWorld;
      float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wn(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y);
      }
      float wavesH(vec2 p, float t, float far) {
        float h = 0.0;
        h += wn(mat2(0.8, -0.6, 0.6, 0.8) * p / 38.0 + vec2(t * 0.05, t * 0.02)) * 1.6;
        h += wn(mat2(0.5, 0.87, -0.87, 0.5) * p / 15.0 - vec2(t * 0.09, 0.0)) * 0.7;
        h += wn(mat2(0.97, 0.26, -0.26, 0.97) * p / 6.0 + vec2(0.0, t * 0.2)) * 0.3 * (1.0 - far);
        h += wn(mat2(-0.6, 0.8, -0.8, -0.6) * p / 2.5 - vec2(t * 0.3, t * 0.1)) * 0.12 * (1.0 - far);
        return h;
      }
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorld);
        // ripples: drifting value noise in a few rotated octaves, so no regular
        // stripes; the fine octaves fade out with distance so they don't alias
        vec2 p = vWorld.xz;
        float t = uTime;
        float far = clamp(length(cameraPosition - vWorld) / 1800.0, 0.0, 1.0);
        float e = mix(0.6, 6.0, far);
        vec2 g = vec2(wavesH(p + vec2(e, 0.0), t, far) - wavesH(p - vec2(e, 0.0), t, far),
                      wavesH(p + vec2(0.0, e), t, far) - wavesH(p - vec2(0.0, e), t, far)) / (2.0 * e);
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        float cosv = max(dot(n, viewDir), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
        vec3 refl = sunsetSky(reflect(-viewDir, n), uSun);
        vec3 deep = vec3(0.03, 0.07, 0.085);
        vec3 col = mix(deep, refl * 0.85, fres);
        // the sun's glitter path
        col += vec3(1.0, 0.6, 0.3) * pow(max(dot(reflect(-viewDir, n), uSun), 0.0), 400.0) * 3.0;
        float a = 1.0;
        if (uFadeW > 0.0) {
          vec2 d = min(vWorld.xz - uFade.xy, uFade.zw - vWorld.xz);
          a = smoothstep(0.0, uFadeW, min(d.x, d.y));
        }
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

/**
 * The mapped ground (land, parks, streets) as rendered from above in Blender at
 * sunset (npm run backdrops → public/renders/site/ground-*.webp). The image is
 * already lit and graded, so it is shown as it is, under the fog.
 * `fade` = [x0, z0, x1, z1, width] fades the edges of that rectangle out.
 */
export function createGroundMaterial(opts: {
  rect: [number, number, number, number];
  fade?: [number, number, number, number, number];
}) {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    toneMapped: false,
    side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uMap: { value: null },
        uRect: { value: new THREE.Vector4(...opts.rect) },
        uFade: { value: new THREE.Vector4(...(opts.fade ?? [0, 0, 0, 0, 0]).slice(0, 4)) },
        uFadeW: { value: opts.fade?.[4] ?? 0 },
        uOpacity: { value: 1 },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec2 vXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D uMap;
      uniform vec4 uRect, uFade;
      uniform float uFadeW, uOpacity;
      varying vec2 vXZ;
      void main() {
        vec3 col = texture2D(uMap, (vXZ - uRect.xy) / uRect.zw).rgb;
        float a = uOpacity;
        if (uFadeW > 0.0) {
          vec2 d = min(vXZ - uFade.xy, uFade.zw - vXZ);
          a *= smoothstep(0.0, uFadeW, min(d.x, d.y));
        }
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}
