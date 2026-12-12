# Quayside JBCC: Interactive 3D Tower

An interactive 3D site for Quayside JBCC, a ±196 m mixed-use tower in Johor Bahru City Centre. The flow is: sky, then tower, then floor, then a room of the sample unit. Everything is shown at sunset, and every image on the site is rendered in Blender: there are no photos. The tower holds Quayside JBCC (Oakwood serviced suites, L13–28A) and Richmond JBCC (Hyatt Place hotel, L7–12A).

> **Portfolio / demo only.** The design belongs to a previous employer. Do not deploy publicly or add analytics without agreement. The page is set to `noindex`.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

The rendered images are already in `public/renders/`. To render them again in Blender (see [3D models](#3d-models-blender)):

```bash
npm run backdrops   # the sunset sky and the ground maps (a few minutes)
npm run panos       # the 360° rooms of both units (about 5 min per room on an RTX 4060)
npm run flyin       # the fly-in films, both units, desktop and phone (about 30 min a film)
```

Other scripts: `npm run build`, `npm run typecheck`, `npm run draco` (copies the Draco decoder to `public/draco/`), `npm run site` (rebuilds the map data, see below), `npm run models` (the Blender models).

### The surroundings (site context)

The city around the tower is built from real map data: the Johor Strait and both shorelines, the Causeway and RTS Link, the viaducts around JB Sentral / CIQ, R&F Princess Cove, the reclaimed plot in front of the tower, Woodlands across the water, parks and about 11,000 building footprints.

- `scripts/build-site.mjs` downloads an OpenStreetMap extract (Overpass API) for a 7 × 6 km box around the tower, caches it in `scripts/.cache/` (git-ignored), and writes `public/assets/site/jbcc-site.json` in local metres (+x east, +z south, tower at the origin).
  - `npm run site` reuses the cache; `npm run site -- --fetch` downloads again.
  - Heights come from OSM `height` / `building:levels` where mapped (about 60 % of buildings); the rest are estimated from building type and footprint.
  - The reclaimed plot is untagged in OSM, so its outline is added by hand in the script.
- `blender/city_osm.py` builds the same map in Blender (land, parks, water, roads, rail and extruded buildings). `npm run backdrops` renders it from straight above at sunset into `public/renders/site/ground-local.webp` (20 × 15 km round the tower) and `ground-region.webp` (164 × 123 km of southern Johor and Singapore, for the view from high up), and renders the Nishita sunset sky into `sky.webp`. The unit panoramas and the tower stills use the same city outside.
- `src/scene/City.tsx` and `src/scene/site/` turn the data into geometry at load time (≈150 ms): the rendered ground, water reflecting the sunset sky, buildings (shophouses, apartment blocks and office towers, each with its own window pattern; west walls lit by the low sun, glass reflecting the sky, a few rooms already lit; the window grid filtered at a distance so it does not shimmer), roads, elevated decks on pillars, and trees. `src/scene/sunset.ts` holds the sun direction and colour shared by the shaders, the lights and the Blender scripts.
- `src/scene/site/Traffic.tsx` drives about 6,600 instanced saloons, hatchbacks, SUVs/MPVs and buses (about 1,400 on phones), with rounded bodies, clear-coat paint that catches the street lamps and alloy rims, on every road down to residential streets: they keep left as in Malaysia, run one way on one-way carriageways (OSM `oneway`) with as many lanes as OSM `lanes` gives, steer smoothly through bends, follow the viaducts up and down, and carry lit head and tail lamps that read as streams of white and red from far away.
- Credits, shown in the tower view: map data © OpenStreetMap contributors (ODbL).

### Intro flight

The splash screen shows only a sea of cloud and **Click to continue**. After the click the camera climbs out of the clouds while they break up, hangs about 40 km above southern Johor and Singapore at sunset, then zooms straight down through the scattered clouds onto the tower (about 11 s, skippable).

- `src/scene/Clouds.tsx` ray-marches a volumetric cumulus layer (700 – 1,650 m) through tileable Perlin–Worley noise built at load time, lit by the low sun and the sky. It is marched at reduced resolution into an off-screen target and composited at full resolution with the depth of the cloud layer, so the tower and the city sort correctly against it. `cloudState.cover` takes it from overcast (splash) to scattered (map and tower).
- `src/scene/CameraRig.tsx` holds the flight keys as orbits (target, distance, yaw, pitch); distance is interpolated in log space so the zoom from 40 km to 400 m feels even. The camera's near/far planes and the fog follow its altitude.

### Deep links

The URL follows the experience, so the browser Back button works:

| URL | Opens |
| --- | --- |
| `?level=5A` | Level 5A info card (any non-hotel floor) |
| `?level=29` | Rooftop facilities |
| `?level=18&unit=Level+18&tour=a1` | Type A1, in its living room (Quayside, Levels 13 – 28A) |
| `?level=8&unit=Level+8&tour=premier` | Premier Suite, in its living room (Richmond, Levels 7 – 12A) |

A deep link applies once the visitor clicks **Click to continue** on the splash screen.

## Stack

Next.js (App Router), TypeScript and Tailwind CSS v4. The 3D uses React Three Fiber and Drei, camera moves use GSAP, and state lives in Zustand. The whole experience is one page with **one persistent WebGL canvas**, so the sky, the tower and the floors are a single continuous camera move.

```
src/
  app/                layout, global styles
  data/               floors.ts (sequence & zones), plans.ts (footprints),
                      units.ts (unit tours: rooms, camera eyes, captions)
  scene/              Experience (canvas), sunset (sun, sky GLSL), Sky (rendered sky dome),
                      Clouds (volumetric layer), City (ground, strait, buildings), CameraRig, Label
  scene/tower/        Tower (interaction), GlbTower (Blender model), ProceduralTower (fallback),
                      facade, registry, materials, geometry
  scene/unit/         PanoScene (the rendered 360° rooms: look around, hotspots, crossfades)
  scene/site/         site context from OSM: data loader, geometry builders, shaders, Traffic
  ui/                 Splash, TopBar, Breadcrumb, Legend, FloorView, UnitView, …
scripts/              build-site.mjs, build-models.mjs, make-model-textures.mjs, make-textures.mjs,
                      render-panos.mjs, render-backdrops.mjs
blender/              Blender scripts: the tower and the two units (npm run models), the city
                      (city_osm.py) and the renders (render.py)
```

### How the pieces fit

- **Floors.** `src/data/floors.ts` lists every level in order (`B2 … 3A … 12A, 13, 13A … 28A, 29, Roof`) with its zone, height and footprint.
- **Hotel floors open the sample unit.** Clicking a Quayside floor (13 – 28A) flies to the facade and opens Type A1; a Richmond floor (7 – 12A) opens the Premier Suite. Every other floor opens its floor plan.
- **Floor plans.** `src/data/facilityPlans.ts` lists the rooms of each non-hotel floor in plan metres. `src/scene/facility/` draws them as a furnished 3D model that can be turned, zoomed and clicked room by room; it rises in clay on its slab in the tower, flies out while the tower washes to beige, and a sweep gives it its colours (as on the hotel floors); behind it the tower stops drawing. The layouts are illustrative, not the architect's drawings.
- **Speed.** The flight down from the clouds has pictures of its own along its path (render them again with `npm run city-views` if the path in `CameraRig.tsx` changes). All the city pictures stay on the graphics card in full size, so nothing loads while the camera moves and the city stays sharp: workers pack them into the card's compressed formats (`src/scene/site/bc.ts`), and small copies (`*-s.webp`) stand in until each is ready. Phones, and cards without those formats, hold the small copies and swap in the nearest full pictures when the camera slows down (`src/scene/site/PhotoCity.tsx`). Open the site with `?fps` to see the frame rate and the graphics card in use.
- **Units.** `src/data/units.ts` holds each tour: one stop per room (camera eye in metres, a caption, a card headline and three facts). Each stop is a 360° image rendered in Cycles at sunset from that eye (`npm run panos`, `public/renders/unit-*/<stop>.webp`, with a 2048 px copy for phones). Clicking a hotel floor plays a fly-in film path-traced in Blender (`npm run flyin`, `public/renders/flyin/<unit>-<desktop|mobile>.mp4`): the 3D camera glides to the film's first frame (its start, lens included, is in the `.json` beside it), the film flies in through the unit's glazing, opened in the tower's facade, and ends on the view the entry 360° (`entry` in `units.ts`) opens on, so the unit view takes over under its last frame with no loading screen (`src/scene/film.ts`, `src/ui/FilmView.tsx`). Each film is rendered at one floor (A1 at level 20, Premier at 10) and shifted to the floor clicked. Without the films the camera flies in on its own, the room behind the glass being the entry 360° projected onto a box the size of the room (`room`/`glass` in `units.ts`, `src/scene/unit/RoomPortal.tsx`). Drag to look around; the hotspots on the floor, the timeline, the arrows, the keyboard or the scroll wheel move to another room, turning towards it and crossfading. A small plan shows where you stand.
- **Orientation.** The tower stands on its plot at `SITE_YAW` (25.4°, `src/config.ts`), taken from the OpenStreetMap outline of the site.
- **Motion.** All motion can be skipped. The descent can be skipped with Space, Enter or the Skip button. Esc goes back one step. `prefers-reduced-motion` cuts out the intro flight and the idle drift, and freezes the clouds and the traffic. Phones get a coarser cloud pass, fewer cars, a smaller city and a lower pixel ratio.

## 3D models (Blender)

The tower and the two sample units are built in Blender from Python scripts in `blender/`, so they can be rebuilt and adjusted:

```powershell
npm run models                 # all three
npm run models -- tower        # or one: tower | unit-a1 | unit-premier
```

`blender/render.py` renders the same models in Cycles (path traced on the GPU), all at sunset (sun 4° over the western horizon, Nishita sky), with the OpenStreetMap city from `blender/city_osm.py` round them:

```
"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup -P blender/render.py -- <target> <out_dir> [samples] [size%] [shots]
```

| Target | Output |
| --- | --- |
| `tower` | stills of the tower with its LED facade, aerial, street and hotel views |
| `pano-unit-a1`, `pano-unit-premier` | one equirectangular image per tour stop (eyes from `blender/stops.json`, written by `npm run panos`) |
| `flyin-unit-a1`, `flyin-unit-premier` | the fly-in film's frames (`VARIANT=desktop|mobile`, `FRAMES=1,40` for a few), the tower opened where the unit sits |
| `sky`, `ground` | the site backdrops (`npm run backdrops`) |
| `unit-a1`, `unit-premier` | ordinary stills of a unit |

The script needs Blender 5.x (default path `C:/Program Files/Blender Foundation/Blender 5.3/blender.exe`; set `BLENDER` to override). It writes the floor list and footprints from `src/data` to `blender/spec.json`, generates the material textures (`scripts/make-model-textures.mjs` → `blender/textures/`), runs each script headless and exports Draco GLBs to `public/models/`. `blender/preview.py` renders a GLB to a PNG for a quick check.

| Script | Output | Built from |
| --- | --- | --- |
| `blender/tower.py` | `tower.glb` | `gedung/` renders: LED media mesh on all four faces, Quayside sign on the podium, Oakwood sign at the crown (north), sky lobby, drop-off canopy; rooftop and cantilever pool with the Hyatt Place fascia after `rooftop.jpg` and `pool-rooftop.jpg` |
| `blender/unit_a1.py` | `unit-a1.glb` | `quayside-jbcc/` Type A1 photos: corner loft, double-height living room, stair, mezzanine |
| `blender/unit_premier.py` | `unit-premier.glb` | `richmond-jbcc/` Premier Suite photos |

Naming contract with the site:

- **Tower.** One empty per level, `Floor_<id>` (ids from `src/data/floors.ts`). The material `LED_Facade` is swapped at runtime for the animated LED shader, and `Slab` for the zone-coloured edge; every other material is kept. Authored in three.js axes (Y up, +Z south), centred on the footprint.
- **Units.** Origin at one corner, glazing on the x = 0 / z = 0 sides; `render.py` places them at their floor in the tower so the windows look out on the right part of the city.

The models are close interpretations of the developer's design, not survey-accurate: proportions, furniture and materials are matched by eye. The OSM building heights are partly estimated, so the city outside the windows is approximate.

## Content notes and assumptions

- **Floor sequence.** Taken from `building-details.png`, with 3A, 13A and 23A replacing 4, 14 and 24. 5A, 5B, 6A, 12A and 28A are treated as extra floors. Level 2 is coloured as retail (the sheet lists it under both retail and car park).
- **Type A1 is unit 1**, the corner unit, read from the plan colours. Its walkthrough shows a double-height loft with a mezzanine (from the renders). The sheet gives **no size for A1**, so none is shown.
- **The Premier Suite** is the 57 m² FA room (23A, 25, 26) on the Richmond plan. FA 27 (49 m²) shows size only.
- **Unit models** are indicative and not to scale.
- **The 3D site context** comes from OpenStreetMap, fetched once at build time and served from `public/`. The 360° rooms are fixed viewpoints, not free walking. The site makes no requests to outside services at runtime.
- **Navigation.** The top bar holds the logo and Tower. On phones and tablets the menu button shows and hides Explore by floor instead: it is open on arrival and tucks away as soon as the tower is touched or dragged.
