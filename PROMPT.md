# Build Prompt — Quayside JBCC Interactive 3D Tower Website

> Paste everything below this line into a new Claude Code session opened in `D:\GitHub\quayside-jbcc-3d-tower`.

---

Build an immersive, interactive 3D property website for **Quayside JBCC**, a single ±196 m mixed-use tower in Johor Bahru City Centre, Malaysia. The tower contains two hospitality projects:

- **Quayside JBCC** — serviced suites operated by **Oakwood Hotel & Apartments Johor Bahru (The Ascott Limited)**
- **Richmond JBCC** — a hotel operated by **Hyatt Place**

The goal is a smooth, cinematic, award-style experience (Awwwards / FWA quality): sky → tower → floor → floor plan → unit interior, all in one continuous flow.

## How to work

1. **Plan first, then ask me to approve the plan** before writing code. Show the stack, folder structure, scene flow, and the list of images you plan to open.
2. Ask me to approve anything you are unsure about (data you cannot read, missing assets, design choices with real trade-offs). Do not guess building data.
3. **Save tokens on images:** only open the few images you actually need to understand (`gedung/building-details.png`, `gedung/floor-plan.png`, one tower photo, `richmond-jbcc/Pemandangan/Layout Plan Lantai 8.png`). Use all other images by file name only, without opening them.
4. The asset folder is ~1.2 GB (some `.tif`). Never ship originals: write a script that converts every image used to optimized **WebP/AVIF** (max ~2560 px wide, plus a small blur placeholder) into `public/assets/`. Skip `.tif` and duplicates unless a better version doesn't exist.
5. Build incrementally and show me each milestone running in the browser preview.

## Tech stack (default — propose changes if needed)

- Next.js (App Router) + TypeScript + Tailwind CSS
- Three.js via React Three Fiber + Drei for the 3D scenes
- GSAP (+ ScrollTrigger if useful) for camera moves and UI transitions
- Language: **English only**
- Must run smoothly on desktop and be usable on mobile (lighter effects on mobile, respect `prefers-reduced-motion`).

## Experience flow

### 1. Splash — sky full of clouds
- Full-screen 3D sky with volumetric-looking clouds (drifting slowly), QUAYSIDE JBCC logo/wordmark and a tagline: *"Elevating the City, Levitating You"*.
- A single CTA ("Enter" / "Explore the Tower").
- Preload the 3D assets while the splash is showing.

### 2. Descent — zoom from the sky to the tower (3D)
- On click, the camera dives down through the clouds in one continuous 3D move and lands on a view of the tower in its site context (Johor Bahru, with the Singapore side across the strait).
- Location: Quayside JBCC, Jalan Tan Hiok Nee area, JB City Centre — coordinates **1.4571652, 103.7645984** (Google Maps: https://maps.app.goo.gl/ZwW51AU6WMkRnD5T6). Use this for a location section / map marker and, if it helps, for a stylized ground/map plane under the tower. Propose how to do the ground (stylized map texture vs. photo backdrop) and ask me.

### 3. Tower view — interactive building
- 3D tower that can be orbited (limited angles) with a soft camera idle drift.
- **Placeholder tower first:** build the tower procedurally in code with each floor as a separate, named mesh, so everything works now. Structure the code so I can later swap in a Blender `.glb` where each floor is an object named `Floor_<level>` without changing the logic.
- Hovering a floor highlights it and shows a label. Floors/zones are grouped and color-coded by function (from `gedung/building-details.png`):

| Levels | Function |
|---|---|
| Level 29 & open rooftop | Public facilities: cantilever infinity pool, Sky Bar, fine dining |
| Level 13 – 28A | **Quayside JBCC** serviced suites — 482 units, Oakwood Hotel & Apartments JBCC |
| Level 7 – 12A | **Richmond JBCC** — 200 hotel rooms, Hyatt Place |
| Level 5A, 5B, 6, 6A | Hotel sky lobby, MICE facilities & programs |
| Level 2 – 5 | Car park |
| Level 1 – 2 | Retail |
| Ground | Retail & Oakwood Grand Lobby |
| B1 – B2 | Basement car park |

- Note the "A" floors (e.g. 3A, 12A, 13A, 23A, 28A — replacing 4/13/14-style numbers). Read the images and list the exact floor sequence, then **ask me to confirm** before building.
- A side panel / legend lets the user jump to a zone (Quayside JBCC, Richmond JBCC, Rooftop, Facilities).

### 4. Enter a floor — smooth floor plan reveal
- Clicking a floor: camera glides to it, the floors above lift/fade away (or the floor slides out), and the **floor plan appears on the floor slab inside the 3D scene**, then transitions to a clean top-down view.
- Floor plans:
  - Quayside JBCC typical floor (L13–28A): `gedung/floor-plan.png` — Type A (330 sf / 30.66 m²), A1, B (500 sf / 46.45 m², terrace), C (600 sf / 55.75 m², outdoor terrace). Units are numbered 1, 2, 3, 3A, 5–13, 13A, 15–23, 23A, 25–29. "Singapore View" side and "City View" side.
  - Richmond JBCC (L7–12A): `richmond-jbcc/Pemandangan/Layout Plan Lantai 8.png`, `layout plan.png`, `floor plan.png`
  - Level 29 rooftop: in `gedung/floor-plan.png` — numbered facilities list (infinity pool, wading pool, jacuzzi, pool deck, fitness centre, landscape, skybar, outdoor terrace, fine dining, lockers, toilets, saunas, lift lobby).
- Recreate the plans as **interactive SVG overlays** traced over the images so each unit/room is hoverable and clickable (color by unit type, matching the legend). Ask me if a plan is too unclear to trace.
- Units without a unit view show type + size info only.

### 5. Unit view — one per project
Only these two units get a full interior view:

| Project | Unit | Images folder |
|---|---|---|
| Quayside JBCC | **Type A1** | `quayside-jbcc/unit-tipe-a1/` (entrance, living room, living room 2, dining room, bedroom, bathroom, view atas, view atas 2, view atas 3) |
| Richmond JBCC | **Premier Suite 57 SQM** | `richmond-jbcc/Unit View/Premier Suite 57 SQM/` (main entrance, living room, kitchen, working space, bedroom, bathroom) |

- Clicking the unit on the floor plan opens the unit view: a smooth room-to-room walkthrough (entrance → living → … → view), with subtle parallax / Ken Burns motion and crossfade or "camera push" transitions, a mini floor plan showing which room you're in, and unit specs (type, size).
- `quayside-jbcc/unit-tipe-a1/Screenshot 2025-01-10 174503.png` — check what it is; ask me before using it.
- Ignore `quayside-jbcc/unit-tipe-c/` and `richmond-jbcc/Unit View/Deluxe Room 27 SQM/` for now.

### 6. Facilities & gallery
- Facilities gallery reachable from the tower view and rooftop:
  - Tower / exterior / views: `gedung/gedung (1|2).*`, `gedung/pemandangan (1–4).*`
  - Shared: `gedung/ballroom.jpg`, `gedung/hotel-lobby.jpg`, `gedung/pool-bawah.jpg`, `gedung/pool-rooftop.jpg`, `gedung/PreFunction Hall FA.jpg`, `gedung/rooftop.jpg`, `gedung/sky-dining.jpg`
  - Richmond / Hyatt Place moodboard: `richmond-jbcc/Interior Design Moodboard by Hyatt/*`, `richmond-jbcc/hyatt-hotel-lobby.jpg`, `richmond-jbcc/Pemandangan/Picture4.png`, `Picture5.png`, `wardrobe.png`
- Persistent "Back to tower" button and breadcrumb (Tower › Level 18 › Type A1 › Living room). Every transition is reversible and smooth.

### 7. Location & project info
- Location section with the map marker and key distances (from the official site): 10 min walk to RTS Link Bukit Chagar Station, 10 min walk to the Johor–Singapore Causeway and CIQ JB, walking distance to City Square Mall, JB Financial District, Tan Hiok Nee Heritage Street, 5 major highways. Nearby points: Senai Airport, Causeway Link, R&F Mall JB.
- Short developer/operator section: **Bangsar Heights Pavilion** (developer, 30+ years, Bangsar Heights Group), **The Ascott Limited / Oakwood**, **Hyatt Place**. Contact info and a simple "Register interest" form (front-end only, no backend for now — ask me before adding one).

## References

- Official site (copy, facts, visual tone — dark teal/navy with copper-gold accents and serif wordmark): https://quaysidejbcc.com
- Existing e-kit: https://e-kit.quaysidejbcc.com — a Pano2VR 360° panorama tour. Menu: LOCATION, VIEW (360° panoramas at Level 13, 20, 29), PROJECT (Concept, Facilities, Layout Plan, Gallery), DEVELOPER. Explore it with the browser for content and structure, but **do not copy its interaction model** — ours is a true 3D tower → floor → unit flow. You may borrow the menu sections and the "view from Level 13 / 20 / 29" idea (show the views from `gedung/pemandangan*` when a floor in that range is selected).
- Interaction inspiration: Vide Infra's ERA and Springs apartment selectors (https://videinfra.com/work/era, https://videinfra.com/work/springs).

## Design direction

- Luxury, calm, cinematic. Palette from the brand: deep teal/navy backgrounds, copper/gold accents (#c8875a-ish — sample from `building-details.png`), off-white text. Elegant serif for headings, clean sans for UI.
- Quayside JBCC (Oakwood) and Richmond JBCC (Hyatt Place) each get a distinct accent color so the two projects are always distinguishable in the tower, legend and floor plans.
- Generous motion, but nothing that blocks the user for more than ~1.5 s; every animation skippable.

## Definition of done (first version)

- Splash → cloud descent → tower → click floor → floor plan → click unit → unit walkthrough → back, all working in the browser with no console errors.
- Both unit views (Quayside A1, Richmond Premier Suite) complete.
- Images optimized; first load fast (show a progress loader).
- Short `README.md` explaining how to run it and how to replace the placeholder tower with a Blender `.glb` (naming rules for floor objects, export settings, Draco compression).

## Note on assets

These images come from my previous employer. Treat the site as a portfolio/demo for now; don't deploy it publicly or add analytics without asking me.
