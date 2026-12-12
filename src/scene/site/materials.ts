import * as THREE from "three";
import { SITE_YAW } from "@/config";
import { SUN_DIR, SUNSET_GLSL } from "../sunset";

const sunUniform = () => ({ uSun: { value: SUN_DIR.clone() } });

/**
 * Facades at sunset with three building types picked from the seed: shophouses
 * (plaster, shutters, five-foot way), apartment blocks (grilles, balconies, AC
 * units) and office towers (glass curtain wall), textured from 3D modules
 * rendered in Blender (blender/city_tex.py), with textured roofs. Walls facing west glow in the low sun, the rest take
 * the blue of the sky; glass reflects the sunset sky; a few rooms are already
 * lit. The window grid fades to its average once it gets smaller than a pixel
 * so distant blocks don't shimmer.
 */
export function createBuildingMaterial(tex: { facades: [THREE.Texture, THREE.Texture, THREE.Texture]; roof: THREE.Texture }) {
  const m = new THREE.ShaderMaterial({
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
      uniform sampler2D uFacade0, uFacade1, uFacade2, uRoof;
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
          // flat concrete roofs with plant and water tanks (blender/city_tex.py), laid in world space
          // so roofs of overlapping building parts agree where they meet
          // stains and repainting at a larger scale than the tile, so the roofs don't look alike
          vec3 roofCol = texture2D(uRoof, vWorld.xz / 48.0).rgb;
          roofCol *= 0.62 + 0.5 * vnoise(vWorld.xz / 17.0) + 0.22 * vnoise(vWorld.xz / 3.1 + 40.0);
          roofCol *= mix(vec3(1.06, 0.97, 0.88), vec3(0.92, 0.98, 1.03), vnoise(vWorld.xz / 29.0 + 9.0));
          // flat: light it as facing straight up (the shared vertex normals bend at the parapet)
          vec3 col = roofCol * sunsetLight(vec3(0.0, 1.0, 0.0), uSun) * 0.85 + street * 0.3;
          gl_FragColor = vec4(col, uOpacity);
        } else {
          // facade texture (blender/city_tex.py): one horizontal repeat of nb bays; the ground floor
          // takes the bottom third, two typical floors the rest and repeat up the building
          float floorH = kind < 0.5 ? 3.6 : kind < 1.5 ? 3.0 : 3.8;
          float bay = kind < 0.5 ? 4.5 : kind < 1.5 ? 3.2 : 1.6;
          float nb = kind < 0.5 ? 2.0 : kind < 1.5 ? 3.0 : 6.0;
          float W = bay * nb;
          float shift = floor(fract(seed * 17.3) * nb) * bay; // neighbours don't line up
          vec2 tuv = vec2((vUv.x + shift) / W, vUv.y < floorH ? vUv.y / floorH / 3.0 : 1.0 / 3.0 + fract((vUv.y - floorH) / (2.0 * floorH)) * 2.0 / 3.0);
          vec2 dx = vec2(dFdx(vUv.x) / W, dFdx(vUv.y) / (3.0 * floorH));
          vec2 dy = vec2(dFdy(vUv.x) / W, dFdy(vUv.y) / (3.0 * floorH));
          vec4 t0 = textureGrad(uFacade0, tuv, dx, dy);
          vec4 t1 = textureGrad(uFacade1, tuv, dx, dy);
          vec4 t2 = textureGrad(uFacade2, tuv, dx, dy);
          vec4 tex = kind < 0.5 ? t0 : kind < 1.5 ? t1 : t2;
          float win = tex.a;
          // paint colour varies from building to building (plaster and painted concrete)
          vec3 tint = kind < 1.5 ? mix(vec3(1.0), mix(vec3(1.0, 0.86, 0.7), vec3(0.82, 0.9, 1.0), fract(seed * 5.3)), 0.45 * fract(seed * 2.7)) : vec3(1.0);
          vec3 body = tex.rgb * tint * light * (0.85 + 0.3 * grime) * 1.25;

          vec2 g = vec2(vUv.x / bay, vUv.y / floorH);
          vec2 f = fract(g);
          vec2 cell = floor(g);
          float fl = cell.y;
          vec2 fw = max(fwidth(g), vec2(1e-4));
          float tiny = smoothstep(0.25, 0.6, max(fw.x, fw.y));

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
          lit *= step(floorH, vUv.y) + (1.0 - step(floorH, vUv.y)) * step(0.4, h21(cell + 9.0)); // shops below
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
          vec3 glass = tex.rgb * 0.5 * light + refl * mix(0.08, 0.6, fres) * (kind > 1.5 ? 1.0 : 0.7);
          vec3 col = body + street * (kind > 1.5 ? 0.25 : 0.6);
          col = mix(col, glass + rooms, win);
          gl_FragColor = vec4(col, uOpacity);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  // merge() clones uniform values, so the textures go in afterwards
  m.uniforms.uFacade0 = { value: tex.facades[0] };
  m.uniforms.uFacade1 = { value: tex.facades[1] };
  m.uniforms.uFacade2 = { value: tex.facades[2] };
  m.uniforms.uRoof = { value: tex.roof };
  return m;
}

/**
 * Streets at sunset, the first sodium lamps on (the cars themselves are 3D, see
 * Traffic.tsx): asphalt rendered in Blender (blender/city_tex.py), worn in the
 * wheel paths, with markings at their real size: edge lines (yellow on the main
 * roads), a dashed centre line on two-way roads and dashed lane dividers.
 */
export function createRoadMaterial(opts: { rail?: boolean; asphalt?: THREE.Texture } = {}) {
  const m = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    transparent: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uOpacity: { value: 1 } }, sunUniform()]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec4 aRoad;
      attribute vec3 aLane;
      varying vec4 vRoad;
      varying vec3 vLane;
      void main() {
        vRoad = aRoad;
        vLane = aLane;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uOpacity;
      uniform vec3 uSun;
      uniform sampler2D uAsphalt;
      ${SUNSET_GLSL}
      varying vec4 vRoad;
      varying vec3 vLane;
      float stripe(float d, float w, float fw) { return 1.0 - smoothstep(w * 0.5, w * 0.5 + fw, abs(d)); }
      void main() {
        float along = vRoad.x;
        float across = vRoad.y;
        float glow = vRoad.z;
        vec3 light = sunsetLight(vec3(0.0, 1.0, 0.0), uSun);
        ${
          opts.rail
            ? /* glsl */ `
        vec3 col = vec3(0.16, 0.16, 0.16);
        `
            : /* glsl */ `
        float hw = vLane.x * 0.5;
        float xm = across * hw; // metres from the centre line
        float lanes = max(1.0, vLane.y);
        bool oneway = vLane.z > 0.5;
        vec3 asph = texture2D(uAsphalt, vec2(xm, along) / 6.0).rgb;
        // wheel paths, darker and smoother in each lane
        float laneW = 2.0 * hw / lanes;
        float inLane = fract((xm + hw) / laneW);
        float wheel = exp(-pow((inLane - 0.28) * 9.0, 2.0)) + exp(-pow((inLane - 0.72) * 9.0, 2.0));
        asph *= 1.0 - 0.14 * wheel;
        vec3 col = asph * light * 1.35;
        // markings, anti-aliased, fading out where they get thinner than a pixel
        float fw = fwidth(xm) + 1e-3;
        float vis = 1.0 - smoothstep(0.05, 0.25, fw);
        float dash = step(fract(along / 9.0), 0.33);
        float edgeLine = stripe(abs(xm) - (hw - 0.35), 0.12, fw) * step(5.5, vLane.x);
        float centre = oneway ? 0.0 : stripe(xm, 0.12, fw) * (glow > 0.5 ? 1.0 : dash) * step(5.5, vLane.x);
        float k = (xm + hw) / laneW;
        float nk = floor(k + 0.5);
        float isCentre = oneway ? 0.0 : step(abs(nk - lanes * 0.5), 0.01);
        float divider = stripe((k - nk) * laneW, 0.1, fw) * dash * step(0.5, nk) * step(nk, lanes - 0.5) * (1.0 - isCentre);
        vec3 paint = vec3(0.62, 0.62, 0.6) * light * 1.4;
        vec3 yellow = vec3(0.75, 0.55, 0.1) * light * 1.4;
        col = mix(col, glow > 0.5 ? yellow : paint, edgeLine * 0.85 * vis);
        col = mix(col, paint, max(centre, divider) * 0.85 * vis);
        // street lamps just on along both edges
        vec3 sodium = vec3(1.0, 0.5, 0.18);
        float edge = smoothstep(0.82, 0.96, abs(across));
        float lamps = 0.6 + 0.4 * step(0.5, fract(along / 30.0));
        col += sodium * glow * edge * lamps * 0.08;
        `
        }
        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  m.uniforms.uAsphalt = { value: opts.asphalt ?? null };
  return m;
}

/** Pavements either side of the streets: concrete pavers (blender/city_tex.py) and a granite kerb at the road edge. */
export function createPavementMaterial(pavers: THREE.Texture) {
  const m = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    transparent: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uOpacity: { value: 1 } }, sunUniform()]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec4 aRoad;
      attribute vec3 aLane;
      varying vec4 vRoad;
      varying vec3 vLane;
      varying vec2 vTower;
      void main() {
        vRoad = aRoad;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float c = ${Math.cos(SITE_YAW).toFixed(6)}, s = ${Math.sin(SITE_YAW).toFixed(6)};
        vTower = vec2(wp.x * c - wp.z * s, wp.x * s + wp.z * c);
        vLane = aLane;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uOpacity;
      uniform vec3 uSun;
      uniform sampler2D uPavers;
      ${SUNSET_GLSL}
      varying vec4 vRoad;
      varying vec3 vLane;
      varying vec2 vTower;
      // the tower's plot (PLOT in blender/tower.py) and its drop-off have their own paving
      float edge(vec2 a, vec2 b) { vec2 e = b - a, p = vTower - a; return e.x * p.y - e.y * p.x; }
      void main() {
        bool plot = edge(vec2(-28.2, -22.9), vec2(-27.9, 24.7)) < 0.0 && edge(vec2(-27.9, 24.7), vec2(50.2, 24.5)) < 0.0
          && edge(vec2(50.2, 24.5), vec2(39.4, -5.8)) < 0.0 && edge(vec2(39.4, -5.8), vec2(29.8, -23.2)) < 0.0
          && edge(vec2(29.8, -23.2), vec2(-28.2, -22.9)) < 0.0;
        if (plot || (abs(vTower.x) < 18.0 && vTower.y < 0.0 && vTower.y > -30.6)) discard;
        float hw = vLane.x * 0.5;
        float xm = vRoad.y * hw;
        vec3 light = sunsetLight(vec3(0.0, 1.0, 0.0), uSun);
        vec3 col = texture2D(uPavers, vec2(xm, vRoad.x) / 6.0).rgb * light * 1.2;
        // kerb stones at the road edge (the pavement is 2.5 m wider than the road each side)
        float fw = fwidth(xm) + 1e-3;
        float kerb = 1.0 - smoothstep(0.12, 0.12 + fw, abs(abs(xm) - (hw - 2.5)));
        col = mix(col, vec3(0.55, 0.54, 0.52) * light * 1.3, kerb * 0.9);
        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  m.uniforms.uPavers = { value: pavers };
  return m;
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
  /** ground cover rendered in Blender (blender/city_tex.py), 12 m a tile, mid grey on average */
  detail?: THREE.Texture;
}) {
  const m = new THREE.ShaderMaterial({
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
      varying float vDist;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vec4 mvPosition = viewMatrix * wp;
        vDist = -mvPosition.z;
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
      uniform sampler2D uDetail;
      uniform float uHasDetail;
      varying vec2 vXZ;
      varying float vDist;
      float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float gnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec3 col = texture2D(uMap, (vXZ - uRect.xy) / uRect.zw).rgb;
        // close up, grass, soil and gravel over the map's colour; two scales so it doesn't tile visibly
        if (uHasDetail > 0.5) {
          float k = 1.0 - smoothstep(250.0, 1400.0, vDist);
          vec3 d = texture2D(uDetail, vXZ / 12.0).rgb * texture2D(uDetail, vXZ / 53.0 + 0.37).rgb * 4.0;
          col *= mix(vec3(1.0), d, k * 0.85);
          // patches of greener grass and drier soil, 20-60 m across
          float m = gnoise(vXZ / 46.0) * 0.6 + gnoise(vXZ / 17.0 + 7.0) * 0.4;
          col *= mix(vec3(1.0), mix(vec3(0.95, 1.4, 0.62), vec3(1.6, 1.3, 0.95), smoothstep(0.35, 0.68, m)), k);
        }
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
  m.uniforms.uDetail = { value: opts.detail ?? null };
  m.uniforms.uHasDetail = { value: opts.detail ? 1 : 0 };
  return m;
}
