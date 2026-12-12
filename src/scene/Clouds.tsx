"use client";

// Volumetric cloud layer: a full-screen ray march through a slab of cumulus
// (CLOUD_BASE … CLOUD_TOP metres) shaped by tileable Perlin–Worley noise, lit by
// the moon from above and by the city glow from below. It writes the depth of
// the first cloud it meets, so the tower and the city sort correctly in front of
// or behind it. `cloudState.cover` thins the layer from the splash's solid
// cloud sea to scattered cumulus over the map.

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useStore } from "@/lib/store";
import { SUN_DIR } from "./sunset";

export const CLOUD_BASE = 700;
export const CLOUD_TOP = 1650;
export const COVER_SPLASH = 0.74;
export const COVER_MAP = 0.19;

/** Set by the camera rig: 1 = overcast cloud sea, ~0.4 = scattered cumulus. */
export const cloudState = { cover: COVER_SPLASH };

// lit by the low sun (see sunset.ts)
export const MOON_DIR = SUN_DIR;

// ---------- tileable 3D noise, built once on the CPU ----------

function makeNoise(size: number) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const wrap = (i: number, p: number) => ((i % p) + p) % p;

  // gradient noise with period p
  const grads = Array.from({ length: 256 }, () => {
    const t = rnd() * Math.PI * 2, z = rnd() * 2 - 1, r = Math.sqrt(1 - z * z);
    return [r * Math.cos(t), r * Math.sin(t), z];
  });
  const perm = Array.from({ length: 256 }, (_, i) => i).sort(() => rnd() - 0.5);
  const g = (x: number, y: number, z: number) => grads[perm[(perm[(perm[x & 255] + y) & 255] + z) & 255]];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const perlin = (x: number, y: number, z: number, p: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    let v = 0;
    for (let c = 0; c < 8; c++) {
      const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
      const gr = g(wrap(xi + dx, p), wrap(yi + dy, p), wrap(zi + dz, p));
      const d = gr[0] * (xf - dx) + gr[1] * (yf - dy) + gr[2] * (zf - dz);
      v += d * (dx ? fade(xf) : 1 - fade(xf)) * (dy ? fade(yf) : 1 - fade(yf)) * (dz ? fade(zf) : 1 - fade(zf));
    }
    return v; // ≈ −1…1
  };

  // Worley (cellular) noise with n cells per side, wrapped
  const cells = new Map<number, Float32Array>();
  const points = (n: number) => {
    if (!cells.has(n)) {
      const a = new Float32Array(n * n * n * 3);
      for (let i = 0; i < a.length; i++) a[i] = rnd();
      cells.set(n, a);
    }
    return cells.get(n)!;
  };
  const worley = (x: number, y: number, z: number, n: number) => {
    const pts = points(n);
    const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
    let best = 9;
    for (let k = -1; k <= 1; k++)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const ix = cx + i, iy = cy + j, iz = cz + k;
          const o = (wrap(ix, n) + wrap(iy, n) * n + wrap(iz, n) * n * n) * 3;
          const dx = ix + pts[o] - x, dy = iy + pts[o + 1] - y, dz = iz + pts[o + 2] - z;
          best = Math.min(best, dx * dx + dy * dy + dz * dz);
        }
    return 1 - Math.min(1, Math.sqrt(best)); // 1 at the feature points
  };

  const data = new Uint8Array(size * size * size * 4);
  const remap = (v: number, a: number, b: number, c: number, d: number) => c + ((v - a) / (b - a)) * (d - c);
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = x / size, v = y / size, w = z / size;
        let pf = 0, amp = 0.5, freq = 4;
        for (let o = 0; o < 3; o++) {
          pf += amp * perlin(u * freq, v * freq, w * freq, freq);
          amp *= 0.5;
          freq *= 2;
        }
        pf = pf * 0.5 + 0.5;
        const w1 = worley(u * 4, v * 4, w * 4, 4), w2 = worley(u * 8, v * 8, w * 8, 8), w3 = worley(u * 16, v * 16, w * 16, 16);
        const wf = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
        const pw = THREE.MathUtils.clamp(remap(pf, wf - 1, 1, 0, 1), 0, 1); // Perlin–Worley
        const detail = w2 * 0.625 + w3 * 0.25 + worley(u * 32, v * 32, w * 32, 32) * 0.125;
        const o = (x + y * size + z * size * size) * 4;
        data[o] = pw * 255;
        data[o + 1] = detail * 255;
        data[o + 2] = wf * 255;
        data[o + 3] = 255;
      }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** Ray-march resolution relative to CSS pixels: clouds are soft, so a coarse pass is enough. */
const SCALE_DESKTOP = 0.42;
const SCALE_MOBILE = 0.3;
/** Down by the tower the clouds are far off and hardly change: march them every few frames only. */
const LOW = 600;
const EVERY = 3;

const triangle = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
};

const FULLSCREEN_VS = /* glsl */ `
  varying vec2 vNdc;
  void main() {
    vNdc = position.xy;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

/**
 * Two passes: the clouds are ray-marched into a small off-screen target, then
 * composited over the scene at full resolution. The composite writes the depth
 * where the view ray enters the cloud slab, so the tower and the city (always
 * below the cloud base) hide the clouds behind them, and the clouds hide the
 * ground when seen from above.
 */
export default function Clouds() {
  const mobile = useStore((s) => s.mobile);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);

  const pass = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    const march = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uNoise: { value: makeNoise(64) },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uCover: { value: COVER_SPLASH },
        uFar: { value: 0 },
        uMoon: { value: MOON_DIR.clone() },
        uSteps: { value: 64 },
        uBase: { value: CLOUD_BASE },
        uTop: { value: CLOUD_TOP },
      },
      vertexShader: FULLSCREEN_VS,
      fragmentShader: /* glsl */ `
          precision highp sampler3D;
          uniform sampler3D uNoise;
          uniform mat4 uInvProj, uCamWorld;
          uniform vec3 uCamPos;
          uniform float uTime, uCover, uSteps, uBase, uTop, uFar;
          uniform vec3 uMoon;
          varying vec2 vNdc;

          float h12(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          float remap(float v, float a, float b, float c, float d) { return c + (v - a) / (b - a) * (d - c); }

          const float SHAPE = 1.0 / 5200.0;  // one noise tile ≈ 5 km
          const float DETAIL = 1.0 / 900.0;

          float density(vec3 p, bool cheap) {
            float h = clamp((p.y - uBase) / (uTop - uBase), 0.0, 1.0);
            vec3 wind = vec3(uTime * 6.0, 0.0, uTime * 2.0);
            // large-scale weather: where the cumulus clusters gather
            vec2 wq = (p.xz + wind.xz) / 31000.0;
            float weather = texture(uNoise, vec3(wq, 0.37).xzy).b * 0.65 + texture(uNoise, vec3(wq * 2.7 + 0.31, 0.71).xzy).r * 0.35;
            float cover = clamp(uCover * (0.25 + 1.45 * weather), 0.0, 1.0);
            // seen from high up, the land beyond the mapped area stays under an
            // unbroken deck, so the edges of the ground tiles never show
            // (the hole over the map is ragged, not a circle)
            float farK = uFar * smoothstep(3500.0, 6500.0, length(p.xz) + (weather - 0.5) * 2400.0);
            cover = mix(cover, 0.97, farK);
            // two scales of the noise, rotated against each other, hide the tiling
            vec3 q = (p + wind) * SHAPE;
            vec4 n = texture(uNoise, q);
            vec4 n2 = texture(uNoise, vec3(q.x * 0.8 - q.z * 0.6, q.y, q.x * 0.6 + q.z * 0.8) * 0.43 + 0.5);
            n.rb = mix(n.rb, n2.rb, 0.45);
            float base = remap(n.r, n.b - 1.0, 1.0, 0.0, 1.0);
            // each cell's top height follows its own strength: towers and flat puffs
            float topH = clamp(0.25 + 0.95 * n.b * (0.6 + 0.6 * weather), 0.0, 1.0);
            topH = mix(topH, 0.35 + 0.65 * n.b, farK); // heaped cumulus in the far deck
            float profile = smoothstep(0.0, 0.08, h) * smoothstep(topH, topH * 0.45, h);
            float d = remap(base * profile, 1.0 - cover, 1.0, 0.0, 1.0);
            // the far deck: solid underneath, its top heaped into domes of
            // several sizes, so the low sun models it into lumps
            if (farK > 0.0) {
              float dome = texture(uNoise, q * 0.45 + 0.13).b * 0.5 + n.b * 0.35 + texture(uNoise, q * 2.3 + 0.2).b * 0.15;
              float top = 0.12 + 0.88 * smoothstep(0.2, 0.8, dome);
              d = max(d, farK * smoothstep(top, top - 0.1, h));
            }
            if (d <= 0.0) return 0.0;
            if (!cheap) {
              float det = texture(uNoise, (p + wind * 1.6) * DETAIL).g;
              d = remap(d, det * 0.4 * mix(1.0, 0.6, h), 1.0, 0.0, 1.0);
            }
            // the far deck is thick: no ground shows through it
            return clamp(d, 0.0, 1.0) * 0.06 * (1.0 + 5.0 * farK);
          }

          float hg(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) / 12.566; }

          void main() {
            vec4 vp = uInvProj * vec4(vNdc, 1.0, 1.0);
            vec3 rd = normalize(mat3(uCamWorld) * normalize(vp.xyz / vp.w));
            vec3 ro = uCamPos;

            // where the ray is inside the slab
            float t0, t1;
            if (abs(rd.y) < 1e-5) {
              if (ro.y < uBase || ro.y > uTop) { gl_FragColor = vec4(0.0); return; }
              t0 = 0.0; t1 = 60000.0;
            } else {
              float a = (uBase - ro.y) / rd.y, b = (uTop - ro.y) / rd.y;
              t0 = max(min(a, b), 0.0);
              t1 = max(a, b);
            }
            if (t1 <= 0.0 || t0 > 90000.0) { gl_FragColor = vec4(0.0); return; }
            t1 = min(t1, t0 + 24000.0);

            float steps = uSteps;
            float dt = (t1 - t0) / steps;
            float t = t0 + dt * h12(gl_FragCoord.xy);
            float T = 1.0;
            vec3 col = vec3(0.0);
            float tHit = -1.0;
            float cosA = dot(rd, uMoon);
            float phase = mix(hg(cosA, 0.6), hg(cosA, -0.25), 0.35);
            vec3 moonCol = vec3(1.0, 0.55, 0.3) * 1.6;
            vec3 skyAmb = vec3(0.32, 0.36, 0.48);
            vec3 cityGlow = vec3(0.30, 0.24, 0.22);

            for (int i = 0; i < 96; i++) {
              if (float(i) >= steps || T < 0.02) break;
              vec3 p = ro + rd * t;
              float d = density(p, false);
              if (d > 0.0) {
                if (tHit < 0.0) tHit = t;
                // light march towards the moon
                float od = 0.0;
                float ls = 70.0;
                vec3 lp = p;
                for (int j = 0; j < 3; j++) {
                  lp += uMoon * ls;
                  od += density(lp, true) * ls;
                  ls *= 2.4;
                }
                float beer = exp(-od * 0.9);
                float powder = mix(0.55, 1.0, 1.0 - exp(-d * 60.0));
                float h = clamp((p.y - uBase) / (uTop - uBase), 0.0, 1.0);
                vec3 amb = mix(cityGlow, skyAmb, smoothstep(0.0, 0.6, h));
                vec3 lum = moonCol * beer * powder * phase * 6.0 + amb;
                float a = 1.0 - exp(-d * dt);
                col += T * a * lum;
                T *= 1.0 - a;
              }
              t += dt;
            }
            float alpha = 1.0 - T;
            if (alpha < 0.002) { gl_FragColor = vec4(0.0); return; }

            // far clouds sink into the horizon haze
            vec3 haze = vec3(0.79, 0.72, 0.67);
            // haze lives low in the atmosphere: strong at grazing angles, faint looking straight down
            // (seen from high above, the deck stays solid and crisp: no ground through it)
            float k = (1.0 - exp(-tHit / 16000.0 * (1.0 - abs(rd.y) * 0.92))) * (1.0 - 0.75 * uFar);
            col = mix(col, haze * alpha, k);
            float thin = k * 0.6 * (1.0 - uFar);
            alpha *= 1.0 - thin;

            gl_FragColor = vec4(col * (1.0 - thin), alpha); // premultiplied
          }
        `,
    });
    const scene = new THREE.Scene();
    const quad = new THREE.Mesh(triangle(), march);
    quad.frustumCulled = false;
    scene.add(quad);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const composite = new THREE.ShaderMaterial({
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      depthTest: true,
      uniforms: {
        uClouds: { value: target.texture },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uViewProj: { value: new THREE.Matrix4() },
        uMarchProj: { value: new THREE.Matrix4() },
        uBase: { value: CLOUD_BASE },
        uTop: { value: CLOUD_TOP },
      },
      vertexShader: FULLSCREEN_VS,
      fragmentShader: /* glsl */ `
        uniform sampler2D uClouds;
        uniform mat4 uInvProj, uCamWorld, uViewProj, uMarchProj;
        uniform float uBase, uTop;
        varying vec2 vNdc;
        void main() {
          vec4 vp = uInvProj * vec4(vNdc, 1.0, 1.0);
          vec3 rd = normalize(mat3(uCamWorld) * normalize(vp.xyz / vp.w));
          // the march may be a few frames old: look the ray up where it was then
          vec4 was = uMarchProj * vec4(rd, 0.0);
          vec4 c = texture2D(uClouds, was.xy / was.w * 0.5 + 0.5);
          if (c.a < 0.004) discard;
          vec3 ro = cameraPosition;
          float t0 = 0.0;
          if (ro.y < uBase) t0 = (uBase - ro.y) / max(rd.y, 1e-5);
          else if (ro.y > uTop) t0 = (uTop - ro.y) / min(rd.y, -1e-5);
          vec4 clip = uViewProj * vec4(ro + rd * max(t0, 0.5), 1.0);
          gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
          // tone-map the un-premultiplied colour
          vec3 col = c.rgb / c.a;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * c.a, c.a);
        }
      `,
    });
    return { target, march, scene, ortho, composite, quadGeo: triangle() };
  }, []);

  /** frames since the last march, and which way the camera looked then */
  const march = useRef({ age: Infinity, dir: new THREE.Vector3(), fov: 0 });
  const dir = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    march.current.age = Infinity; // resizing empties the target
    const k = mobile ? SCALE_MOBILE : SCALE_DESKTOP;
    pass.target.setSize(Math.max(2, Math.round(size.width * k)), Math.max(2, Math.round(size.height * k)));
  }, [size.width, size.height, mobile, pass]);

  useEffect(
    () => () => {
      pass.target.dispose();
      pass.march.dispose();
      pass.composite.dispose();
    },
    [pass],
  );

  useFrame((_, dt) => {
    const m = pass.march.uniforms, c = pass.composite.uniforms;
    camera.updateMatrixWorld();
    m.uSteps.value = mobile ? 36 : 56;
    m.uInvProj.value.copy(camera.projectionMatrixInverse);
    m.uCamWorld.value.copy(camera.matrixWorld);
    m.uCamPos.value.copy(camera.position);
    m.uCover.value = cloudState.cover;
    // the far deck closes in as the camera climbs (none at tower height)
    m.uFar.value = THREE.MathUtils.smoothstep(camera.position.y, 1500, 6000);
    if (!useStore.getState().reducedMotion) m.uTime.value += dt;
    c.uInvProj.value.copy(camera.projectionMatrixInverse);
    c.uCamWorld.value.copy(camera.matrixWorld);
    c.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // low down the last march does for a few frames, unless the view swings away from it
    const last = march.current;
    const fov = (camera as THREE.PerspectiveCamera).fov;
    camera.getWorldDirection(dir);
    if (camera.position.y < LOW && ++last.age < EVERY && last.fov === fov && last.dir.dot(dir) > 0.9995) return;
    last.age = 0;
    last.fov = fov;
    last.dir.copy(dir);
    c.uMarchProj.value.copy(c.uViewProj.value);
    // ray-march into the small target before the main render
    const prev = gl.getRenderTarget();
    const clear = gl.getClearColor(new THREE.Color());
    const alpha = gl.getClearAlpha();
    gl.setRenderTarget(pass.target);
    gl.setClearColor(0x000000, 0);
    gl.clear(true, false, false);
    gl.render(pass.scene, pass.ortho);
    gl.setRenderTarget(prev);
    gl.setClearColor(clear, alpha);
  });

  return <mesh geometry={pass.quadGeo} material={pass.composite} frustumCulled={false} renderOrder={50} raycast={() => null} />;
}
