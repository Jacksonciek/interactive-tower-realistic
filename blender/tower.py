"""Quayside JBCC tower, built from blender/spec.json (the site's own floor data).

Naming contract with the site (src/scene/tower/GlbTower.tsx):
  Floor_<level>        empty at the level's elevation; everything of that floor is a child
  material "Slab"      floor slab edge, recoloured at runtime in the zone colour
  material "LED_Facade" curtain wall, replaced at runtime by the animated LED media shader
  any other material   kept as authored, faded with its floor

References: gedung/gedung (1).jpg, gedung (2).jpg (LED media mesh on all four
faces, Oakwood sign at the crown and Quayside sign over the drop-off, both on
the north / city face), gedung/rooftop.jpg (cantilever infinity pool over the
south / Singapore face with the Hyatt Place sign on its fascia, white-framed
pavilions, LED fins) and gedung/pool-rooftop.jpg (sky bar deck: teak, marble
bar island with light underneath, lounge seating along glass balustrades,
stepped dining terrace, trees in planters).
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import B, _finish, box, cli, cyl, empty, export, image_size, mat, plane, prism, reset, sphere  # noqa: E402

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

OUT, SPEC = cli()
reset()
TEX = os.path.join(os.path.dirname(__file__), "textures")

SLAB = 0.45
TH = (24.7, 16.05)  # tower half width (x), half depth (z)
PH = (27.5, 19.25)  # podium
LV = {l["id"]: l for l in SPEC["levels"]}
FP = SPEC["footprints"]

# ------------------------------------------------------------------ materials
M = {
    "slab": mat("Slab", "#c8875a", rough=0.6),
    "facade": mat("LED_Facade", "#0b1117", rough=0.2),
    "canopy": mat("Canopy", "#262c32", rough=0.45, metal=0.6, detail=os.path.join(TEX, "metal-panels.jpg"), tile=3.0),
    "soffit": mat("Soffit", "#2a2018", rough=0.8),
    "downlight": mat("Downlight", "#ffd9a8", emit="#ffcf99", strength=6),
    "steel": mat("Steel", "#101418", rough=0.4, metal=0.8),
    "column": mat("Column", "#1b2228", rough=0.3, metal=0.7),
    "white": mat("WhiteFrame", "#e9edf1", rough=0.55, emit="#9fb0c0", strength=0.25),
    "warmglass": mat("WarmGlass", "#3b2a1e", rough=0.15, metal=0.2, emit="#ffb46e", strength=1.2),
    "glass": mat("Balustrade", "#bfe3ee", rough=0.05, alpha=0.28),
    "water": mat("PoolWater", "#3fc3e6", rough=0.05, emit="#1d9cc4", strength=1.6, alpha=0.92),
    "pooltile": mat("PoolTile", "#dfeef2", rough=0.4),
    "fascia": mat("Fascia", "#2a2f36", rough=0.35, metal=0.5, detail=os.path.join(TEX, "metal-panels.jpg"), tile=3.0),
    "deck": mat("TeakDeck", "#8a6440", rough=0.75, image=os.path.join(TEX, "deck-teak.jpg"), tile=2.0),
    "marble": mat("BarMarble", "#2e2b2a", rough=0.2, image=os.path.join(TEX, "marble-dark.jpg"), tile=1.2),
    "ledstrip": mat("LedStrip", "#ffd29a", emit="#ffc27a", strength=5),
    "cushion": mat("Upholstery", "#e7e2d8", rough=0.9),
    "cushion_dark": mat("UpholsteryDark", "#3a3f46", rough=0.9),
    "table": mat("TableTop", "#f1efea", rough=0.35),
    "chair": mat("ChairDark", "#2b2e33", rough=0.6),
    "planter": mat("Planter", "#4a4744", rough=0.8),
    "trunk": mat("Trunk", "#4b3726", rough=0.9),
    "leaves": mat("Leaves", "#2f5a2c", rough=0.9, emit="#1d3a12", strength=0.6),
    "core": mat("CrownCore", "#3a3f46", rough=0.5, metal=0.3, detail=os.path.join(TEX, "metal-panels.jpg"), tile=3.0),
    "corelight": mat("CrownLight", "#fff1dc", emit="#ffe9c9", strength=4),
    "fin": mat("LED_Fin", "#7a3fa0", emit="#b04fd8", strength=3),
    "lamp": mat("Lantern", "#ffcc88", emit="#ffb357", strength=5),
}


def logo_material(name, path, strength=1.6):
    return mat(name, "#ffffff", rough=0.5, image=path, emit_image=True, strength=strength)


def logo(name, key_or_path, width, pos, facing, parent, strength=1.6):
    path = SPEC["logos"].get(key_or_path, key_or_path)
    w, h = image_size(path)
    return plane(name, width, width * h / w, pos, logo_material(name + "Mat", path, strength), parent, facing)


def scaled(points, k):
    return [(x * k, z * k) for x, z in points]


# ------------------------------------------------------------------ floors

floors = {}
for lv in SPEC["levels"]:
    lid, zone, h = lv["id"], lv["zone"], lv["height"]
    root = empty(f"Floor_{lid}", (0, lv["elevation"], 0))
    floors[lid] = root
    fp = FP[lv["footprint"]]
    prism(f"Floor_{lid}_Slab", fp, 0, SLAB, M["slab"], root)
    if lid == "Roof":
        # glass parapet round the open rooftop (the facade shader draws it at low opacity)
        prism(f"Floor_{lid}_Facade", fp, SLAB, SLAB + 1.2, M["facade"], root, caps=False)
    elif lid == "29":
        # pool-level pavilion, glazed and set back behind the pool deck
        prism(f"Floor_{lid}_Facade", scaled(fp, 0.9), SLAB, 6.6, M["facade"], root)
    else:
        # the drop-off lobby and the sky-lobby break sit back from the facade line
        k = 0.93 if zone == "lobby" else 0.96 if zone == "mice" else 1.0
        prism(f"Floor_{lid}_Facade", scaled(fp, k), SLAB, h, M["facade"], root)


# ------------------------------------------------------------------ ground: drop-off (north / city face)

def drop_off(root):
    g = empty("DropOff", (0, 0, -PH[1]), root)
    box("Canopy", (36, 0.8, 12), (0, 7.6, -5), M["canopy"], g)
    box("CanopySoffit", (35, 0.02, 11.5), (0, 7.19, -5), M["soffit"], g)
    for i, x in enumerate(range(-15, 16, 4)):
        for j, z in enumerate((-1.5, -5, -8.5)):
            cyl(f"Downlight_{i}_{j}", 0.28, 0.03, (x, 7.17, z), M["downlight"], g, segs=12)
    for x in (-9, 9):
        cyl(f"Column_{x}", 0.65, 7.2, (x, 3.6, -9), M["column"], g)
    # steel V-braces across the glazed Level 1 band
    y0, y1 = 8.3, 13.7
    dx, dy = 4, y1 - y0
    ln, ang = math.hypot(dx, dy), math.atan2(dx, dy)
    for i, x in enumerate(range(-24, 24, 8)):
        for k, (ox, a) in enumerate(((2, -ang), (6, ang))):
            o = box(f"Brace_{i}_{k}", (0.45, ln, 0.45), (x + ox, (y0 + y1) / 2, -0.6), M["steel"], g)
            o.rotation_euler = (0, -a, 0)  # three z-rotation = Blender -y rotation


drop_off(floors["G"])


def lobby_entrance(root):
    """Glazed entrance under the canopy: a dark metal portal with door mullions, and a lit edge on the canopy."""
    g = empty("LobbyEntrance", (0, 0, -PH[1] * 0.93 - 0.15), root)
    box("PortalHead", (13, 0.6, 0.5), (0, 4.6, 0), M["steel"], g)
    for i, x in enumerate((-6.5, 6.5)):
        box(f"PortalJamb_{i}", (0.5, 4.6, 0.5), (x, 2.3, 0), M["steel"], g)
    for i, x in enumerate((-3.9, -1.3, 1.3, 3.9)):
        box(f"DoorMullion_{i}", (0.08, 4.3, 0.12), (x, 2.15, 0), M["steel"], g)
    box("Threshold", (13, 0.06, 1.2), (0, 0.03, -0.4), M["steel"], g)
    # a strip of light along the canopy's street edge
    box("CanopyEdgeLight", (36, 0.08, 0.1), (0, 7.14, -PH[1] * 0.07 - 10.85), M["ledstrip"], g)


lobby_entrance(floors["G"])

# Quayside JBCC sign on the podium's LED face above the drop-off (gedung (2).jpg)
lv2 = floors["2"]
logo("Sign_Quayside", "quayside", 15, (0, 4.2, -PH[1] - 0.3), "-z", lv2, strength=2.2)


# ------------------------------------------------------------------ L6A sky garden (podium roof ledge)

def sky_garden(root, height):
    s = [5]

    def r():
        s[0] = (s[0] * 16807) % 2147483647
        return s[0] / 2147483647

    pts = []
    x = -25.0
    while x <= 25:
        pts.append((x + r(), -17.6 - r() * 0.8))
        pts.append((x + r(), 17.6 + r() * 0.8))
        x += 3.2
    z = -15.0
    while z <= 15:
        pts.append((26 + r(), z + r()))
        z += 3.2
    bm = bmesh.new()
    for i, (px, pz) in enumerate(pts):
        k = 0.8 + ((i * 37) % 10) / 20
        ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1)
        vs = ret["verts"]
        bmesh.ops.scale(bm, vec=(1.3 * k, 1.3 * k, 1.6 * k), verts=vs)
        bmesh.ops.translate(bm, vec=B(px, height + 0.2 + 1.6 * k, pz), verts=vs)
    me = bpy.data.meshes.new("SkyGarden")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M["leaves"])
    o = bpy.data.objects.new("SkyGarden", me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = root


sky_garden(floors["6A"], LV["6A"]["height"])

# Oakwood sign at the crown of the north / city face (gedung (1).jpg), right of centre seen from outside
logo("Sign_Oakwood", "oakwood", 24, (-10, LV["28"]["height"] * 0.2 + 5.1, -TH[1] - 0.35), "-z", floors["28"])


# ------------------------------------------------------------------ L29: cantilever infinity pool (south / Singapore face)

def pool_level(root):
    g = empty("PoolDeck", (0, 0, 0), root)
    # teak deck in the band between the pavilion glazing and the edge
    prism("PoolDeckTeak", FP["tower"], SLAB, SLAB + 0.08, M["deck"], g)
    # thick white frame slab over the pavilion, oversailing all round (rooftop.jpg)
    box("PavilionRoof", (51.5, 1.4, 34.5), (0, 7.3, 0), M["white"], g)
    # the pool: x -4 … 20, projecting 5.5 m beyond the south face
    x0, x1, z0, z1 = -4.0, 20.0, 9.5, TH[1] + 5.5
    cx, cz, w, d = (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0
    box("PoolBasin", (w + 0.6, 1.7, d + 0.6), (cx, SLAB + 0.35, cz), M["pooltile"], g)
    box("PoolWater", (w - 0.2, 0.08, d - 0.2), (cx, SLAB + 1.18, cz), M["water"], g)
    # frameless glass edge on the three open sides
    box("PoolGlass_S", (w + 0.6, 1.3, 0.06), (cx, SLAB + 1.6, z1 + 0.3), M["glass"], g)
    box("PoolGlass_E", (0.06, 1.3, d - (TH[1] - z0) + 0.6), (x0 - 0.3, SLAB + 1.6, (TH[1] + z1) / 2 + 0.15), M["glass"], g)
    box("PoolGlass_W", (0.06, 1.3, d - (TH[1] - z0) + 0.6), (x1 + 0.3, SLAB + 1.6, (TH[1] + z1) / 2 + 0.15), M["glass"], g)
    # dark fascia box hung under the cantilever, carrying the Hyatt Place sign
    fz0, fz1 = TH[1], z1 + 0.3
    box("PoolFascia", (w + 0.6, 4.8, fz1 - fz0), (cx, -2.0, (fz0 + fz1) / 2), M["fascia"], g)
    box("PoolFasciaLight", (w + 0.6, 0.12, 0.12), (cx, -4.35, fz1 + 0.02), M["ledstrip"], g)
    logo("Sign_HyattPlace", os.path.join(TEX, "sign-hyatt-place.png"), 16, (cx - 1, -1.9, fz1 + 0.03), "+z", g, strength=2.4)
    # loungers along the pool
    for i in range(7):
        x = x0 + 1.8 + i * 3.1
        box(f"Lounger_{i}", (0.75, 0.35, 1.9), (x, SLAB + 0.25, z0 - 1.6), M["cushion"], g, bevel=0.06)
    # the fine-dining room inside the pavilion glows behind the glazing
    for i, x in enumerate((-16, -8, 0, 8, 16)):
        box(f"PavilionLamp_{i}", (1.2, 0.2, 1.2), (x, 6.3, 0), M["lamp"], g)


pool_level(floors["29"])


# ------------------------------------------------------------------ open rooftop: sky bar (pool-rooftop.jpg) and crown (rooftop.jpg)

def tree(name, pos, scale, parent):
    x, y, z = pos
    box(name + "_Planter", (2.2 * scale, 0.9, 2.2 * scale), (x, y + 0.45, z), M["planter"], parent, bevel=0.05)
    cyl(name + "_Trunk", 0.12 * scale, 3.2 * scale, (x, y + 0.9 + 1.6 * scale, z), M["trunk"], parent, segs=8)
    for i, (ox, oy, oz, r) in enumerate(((0, 3.6, 0, 1.4), (0.8, 3.0, 0.3, 1.0), (-0.7, 3.2, -0.4, 1.1), (0.2, 4.3, 0.2, 0.9))):
        sphere(f"{name}_Crown{i}", r * scale, (x + ox * scale, y + 0.9 + oy * scale, z + oz * scale), M["leaves"], parent, segs=10)


def sofa(name, pos, length, parent, rot=0.0):
    x, y, z = pos
    g = empty(name, (x, y, z), parent)
    g.rotation_euler = (0, 0, rot)
    box(name + "_Base", (length, 0.42, 0.95), (0, 0.21, 0), M["cushion"], g, bevel=0.05)
    box(name + "_Back", (length, 0.45, 0.22), (0, 0.62, 0.37), M["cushion"], g, bevel=0.05)
    box(name + "_Glow", (length, 0.05, 0.05), (0, 0.03, -0.5), M["ledstrip"], g)


def rooftop(root):
    g = empty("SkyBar", (0, 0, 0), root)
    y = SLAB
    prism("SkyDeck", FP["tower"], y, y + 0.12, M["deck"], g)
    y += 0.12
    # raised dining terrace on the west half, stepped down to the bar (lit step nosings)
    prism("DiningTerrace", [(-24.2, -15.5), (-4, -15.5), (-4, 15.5), (-24.2, 15.5)], y, y + 0.9, M["deck"], g)
    for i in range(3):
        box(f"Step_{i}", (0.45, 0.3, 31), (-4 + 0.45 * (i + 0.5), y + 0.3 * (2 - i) + 0.15, 0), M["deck"], g)
        box(f"StepLight_{i}", (0.04, 0.04, 31), (-4 + 0.45 * (i + 1), y + 0.3 * (3 - i) - 0.05, 0), M["ledstrip"], g)
    # dining tables with chairs on the terrace
    for i, (tx, tz) in enumerate([(-20, -10), (-14, -10), (-8.5, -10), (-20, -3), (-14, -3), (-8.5, -3), (-20, 4), (-14, 4)]):
        ty = y + 0.9
        box(f"Table_{i}", (1.4, 0.05, 0.9), (tx, ty + 0.75, tz), M["table"], g)
        cyl(f"TableLeg_{i}", 0.06, 0.75, (tx, ty + 0.37, tz), M["steel"], g, segs=8)
        for k, (cx, cz) in enumerate(((-0.55, -0.75), (0.55, -0.75), (-0.55, 0.75), (0.55, 0.75))):
            box(f"Chair_{i}_{k}", (0.5, 0.85, 0.5), (tx + cx, ty + 0.42, tz + cz), M["chair"], g, bevel=0.04)
    # marble bar island with light under the counter
    bx, bz = 6.0, 2.0
    box("BarIsland", (9, 1.1, 3.2), (bx, y + 0.55 + 0.08, bz), M["marble"], g, bevel=0.03)
    box("BarTop", (9.4, 0.08, 3.6), (bx, y + 1.2, bz), M["marble"], g)
    box("BarGlow", (9.1, 0.06, 3.3), (bx, y + 0.06, bz), M["ledstrip"], g)
    for i in range(6):
        cyl(f"Stool_{i}", 0.22, 0.75, (bx - 3.8 + i * 1.5, y + 0.38, bz - 2.3), M["cushion"], g, segs=12)
    # lounge sofas along the south and east balustrades, low tables, lanterns
    for i in range(4):
        sofa(f"LoungeS_{i}", (-1 + i * 6.2, y, 14.6), 5.2, g, rot=0)
    for i in range(3):
        sofa(f"LoungeE_{i}", (-23.0, y + 0.9, -9 + i * 7), 5.0, g, rot=-math.pi / 2)
    for i in range(4):
        cyl(f"LowTable_{i}", 0.6, 0.35, (1 + i * 6.2, y + 0.18, 12.6), M["cushion_dark"], g, segs=16)
        cyl(f"Lantern_{i}", 0.18, 0.5, (2.8 + i * 6.2, y + 0.25, 13.2), M["lamp"], g, segs=10)
    # trees in planters (pool-rooftop.jpg, left)
    tree("TreeA", (-22, y + 0.9, 13), 1.0, g)
    tree("TreeB", (21.5, y, 12.5), 1.1, g)
    tree("TreeC", (21.5, y, -12.5), 0.9, g)
    # glass balustrade on the terrace edge
    box("TerraceGlass", (0.05, 1.1, 31), (-4.05, y + 0.9 + 0.55, 0), M["glass"], g)

    # crown (rooftop.jpg): white-framed glazed fine-dining box, deep white canopy over the bar,
    # the dark lift / services core with vertical light slots, LED fins at the north-west corner
    fx, fz = -13.0, -9.0
    box("FineDining", (14, 4.2, 9), (fx, y + 0.9 + 2.1, fz), M["warmglass"], g)
    box("FineDiningRoof", (16, 0.9, 11), (fx, y + 0.9 + 4.65, fz), M["white"], g)
    for i in range(6):
        box(f"FineDiningFin_{i}", (0.35, 4.2, 0.35), (fx - 6.5 + i * 2.6, y + 0.9 + 2.1, fz + 4.6), M["white"], g)
    box("BarCanopy", (20, 0.8, 9), (8, y + 4.8, -3), M["white"], g)
    for x in (-1.5, 17.5):
        box(f"BarCanopyPost_{x}", (0.5, 4.4, 0.5), (x, y + 2.4, -7), M["white"], g)
    box("Core", (10, 9.5, 8), (14, y + 4.75, -10.5), M["core"], g)
    for i in range(4):
        box(f"CoreSlot_{i}", (0.18, 7.5, 0.05), (10.5 + i * 2.2, y + 4.8, -14.52), M["corelight"], g)
        box(f"CoreSlotS_{i}", (0.18, 7.5, 0.05), (10.5 + i * 2.2, y + 4.8, -6.48), M["corelight"], g)
    for i, (x, z) in enumerate(((-24.2, -15.6), (-24.2, -12.0))):
        box(f"LedFin_{i}", (0.8, 18, 1.6), (x, y + 5, z), M["fin"], g)


rooftop(floors["Roof"])


def coping(name, pts, y, parent, width=0.45, height=0.35):
    """A white coping band capping the parapet all round the crown."""
    for i in range(len(pts)):
        (x1, z1), (x2, z2) = pts[i], pts[(i + 1) % len(pts)]
        ln = math.hypot(x2 - x1, z2 - z1)
        if ln < 0.05:
            continue
        box(f"{name}_{i}", (ln + width, height, width), ((x1 + x2) / 2, y, (z1 + z2) / 2), M["white"], parent, rot=math.atan2(-(z2 - z1), x2 - x1))


coping("RoofCoping", FP["tower"], SLAB + 1.2 + 0.17, floors["Roof"])


# ------------------------------------------------------------------ facade detail: aluminium fins

FIN = mat("FacadeFin", "#9aa0a6", rough=0.32, metal=0.95)  # lit live (metal), not baked


def _inside(pts, x, z):
    c = False
    for i in range(len(pts)):
        (x1, z1), (x2, z2) = pts[i], pts[(i + 1) % len(pts)]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            c = not c
    return c


def _box_into(bm, centre, size, yaw=0.0):
    """Box in three space (centre, size w/h/d) turned `yaw` about the vertical, added to bm."""
    w, h, d = size
    m = Matrix.Translation(B(*centre)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Diagonal((w, d, h, 1))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def fins(name, pts, y0, y1, parent, spacing=3.0, depth=0.22, width=0.08):
    """Vertical fins every `spacing` metres along each edge of the footprint, standing proud of the glazing."""
    bm = bmesh.new()
    for i in range(len(pts)):
        (x1, z1), (x2, z2) = pts[i], pts[(i + 1) % len(pts)]
        dx, dz = x2 - x1, z2 - z1
        ln = math.hypot(dx, dz)
        if ln < 2.5:
            continue
        tx, tz = dx / ln, dz / ln
        nx, nz = tz, -tx
        mx, mz = (x1 + x2) / 2, (z1 + z2) / 2
        if _inside(pts, mx + nx * 0.5, mz + nz * 0.5):
            nx, nz = -nx, -nz
        yaw = math.atan2(-dz, dx)  # three direction (dx, dz) → Blender z rotation
        n = max(1, round(ln / spacing))
        for k in range(n + 1):
            s = ln * k / n
            cx, cz = x1 + tx * s + nx * depth / 2, z1 + tz * s + nz * depth / 2
            _box_into(bm, (cx, (y0 + y1) / 2, cz), (width, y1 - y0, depth), yaw)
    _finish(name, bm, FIN, parent, (0, 0, 0))


for lv in SPEC["levels"]:
    lid, zone = lv["id"], lv["zone"]
    if zone == "basement" or lid in ("29", "Roof"):
        continue
    k = 0.93 if zone == "lobby" else 0.96 if zone == "mice" else 1.0
    fins(f"Floor_{lid}_Fins", scaled(FP[lv["footprint"]], k), SLAB, lv["height"], floors[lid])


# ------------------------------------------------------------------ the plot round the tower (plaza, planting, street furniture)

# the OSM block the tower stands on (public/assets/site/jbcc-site.json "bare", turned into tower space)
PLOT = [(-28.0, -22.7), (-27.7, 24.5), (49.9, 24.3), (39.2, -5.7), (29.7, -23.0)]
S = {
    "paving": mat("Paving", "#ffffff", rough=0.75, image=os.path.join(TEX, "paving-granite.jpg"), tile=2.4),
    "pavers": mat("Pavers", "#ffffff", rough=0.8, image=os.path.join(TEX, "paving-dark.jpg"), tile=2.4),
    "kerb": mat("Kerb", "#8d8a84", rough=0.7),
    "planter": mat("PlanterGranite", "#5e5b57", rough=0.6),
    "lawn": mat("Lawn", "#ffffff", rough=0.95, image=os.path.join(TEX, "grass.jpg"), tile=2.0),
    "bark": mat("Bark", "#4a3a2c", rough=0.95),
    "foliage": mat("Foliage", "#93b078", rough=0.9, detail=os.path.join(TEX, "grass.jpg"), tile=1.5),
    "palm": mat("PalmFrond", "#5d7a3a", rough=0.85),
    "palmtrunk": mat("PalmTrunk", "#8a7a64", rough=0.95),
    "bench": mat("BenchTimber", "#ffffff", rough=0.7, image=os.path.join(TEX, "deck-teak.jpg"), tile=2.0),
    "metal": mat("StreetMetal", "#2a2d30", rough=0.4, metal=0.95),
    "lamp": mat("StreetLamp", "#ffd8a8", emit="#ffc98a", strength=8),
}


def _jitter(seed):
    s = [seed]

    def r():
        s[0] = (s[0] * 16807) % 2147483647
        return s[0] / 2147483647

    return r


def rain_tree(name, pos, scale, parent, seed=1):
    """Broad umbrella canopy on a short trunk, as the rain trees along JB streets."""
    r = _jitter(seed)
    x, y, z = pos
    g = empty(name, (x, y, z), parent)
    g["tree"] = "rain"  # drawn on the site with the leaf-card trees (site/Trees.tsx), this tall
    g["tree_h"] = round(6.5 * scale, 2)
    cyl(name + "_Trunk", 0.28 * scale, 4.2 * scale, (0, 2.1 * scale, 0), S["bark"], g, segs=10, radius2=0.18 * scale)
    bm = bmesh.new()
    for i in range(11):
        a = i / 11 * math.tau + r()
        d = (1.2 + r() * 2.6) * scale if i else 0
        rr = (1.6 + r() * 1.0) * scale
        ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
        vs = ret["verts"]
        for v in vs:  # lumpy, so it reads as leaves rather than balls
            v.co *= 1 + 0.18 * math.sin(v.co.x * 5 + seed + i) * math.sin(v.co.y * 4 + i) * math.sin(v.co.z * 6)
        bmesh.ops.scale(bm, vec=(rr * 1.2, rr * 1.2, rr * 0.7), verts=vs)
        bmesh.ops.translate(bm, vec=B(math.cos(a) * d, (5.0 + r() * 1.2) * scale, math.sin(a) * d), verts=vs)
    _finish(name + "_Canopy", bm, S["foliage"], g, (0, 0, 0), smooth=True)
    return g


def palm(name, pos, h, parent, seed=1):
    r = _jitter(seed)
    x, y, z = pos
    g = empty(name, (x, y, z), parent)
    g["tree"] = "palm"
    g["tree_h"] = round(h * 1.1, 2)
    cyl(name + "_Trunk", 0.22, h, (0, h / 2, 0), S["palmtrunk"], g, segs=10, radius2=0.16)
    crown = B(0, h, 0)  # in the palm's own space
    for i in range(12):
        az = i / 12 * math.tau + r() * 0.3
        droop = math.radians(15 + r() * 35)
        L = 3.2 + r() * 0.8
        o = box(f"{name}_Frond{i}", (L, 0.04, 0.55), (0, 0, 0), S["palm"], g)
        o.rotation_euler = (0, droop, az)  # droop about Blender y, then turn about z
        dvec = Vector((math.cos(droop) * math.cos(az), math.cos(droop) * math.sin(az), -math.sin(droop)))
        o.location = crown + dvec * (L / 2)
    return g


def bench(name, pos, yaw, parent):
    g = empty(name, pos, parent)
    g.rotation_euler = (0, 0, yaw)
    box(name + "_Seat", (2.0, 0.08, 0.5), (0, 0.45, 0), S["bench"], g)
    for sx in (-0.8, 0.8):
        box(f"{name}_Leg{sx}", (0.08, 0.42, 0.45), (sx, 0.21, 0), S["metal"], g)


def street_lamp(name, pos, parent):
    g = empty(name, pos, parent)
    cyl(name + "_Pole", 0.08, 6.0, (0, 3.0, 0), S["metal"], g, segs=10)
    box(name + "_Head", (0.6, 0.12, 0.25), (0, 6.0, 0), S["metal"], g)
    box(name + "_Lens", (0.55, 0.02, 0.2), (0, 5.93, 0), S["lamp"], g)


def edge_points(a, b, step, inset):
    """Points along the plot edge a→b every `step` metres, `inset` metres inside the plot."""
    (x1, z1), (x2, z2) = a, b
    ln = math.hypot(x2 - x1, z2 - z1)
    tx, tz = (x2 - x1) / ln, (z2 - z1) / ln
    nx, nz = -tz, tx
    if not _inside(PLOT, (x1 + x2) / 2 + nx * 0.5, (z1 + z2) / 2 + nz * 0.5):
        nx, nz = -nx, -nz
    n = int(ln // step)
    off = (ln - n * step) / 2
    return [(x1 + tx * (off + i * step) + nx * inset, z1 + tz * (off + i * step) + nz * inset) for i in range(n + 1)]


def site():
    g = empty("Site", (0, 0, 0))
    prism("Plaza", PLOT, 0.0, 0.15, S["paving"], g)
    # granite kerb round the block
    for i in range(len(PLOT)):
        (x1, z1), (x2, z2) = PLOT[i], PLOT[(i + 1) % len(PLOT)]
        ln = math.hypot(x2 - x1, z2 - z1)
        box(f"Kerb_{i}", (ln, 0.22, 0.3), ((x1 + x2) / 2, 0.11, (z1 + z2) / 2), S["kerb"], g, rot=math.atan2(-(z2 - z1), x2 - x1))
    # drop-off apron under the canopy, dark pavers, bollards on the street side
    box("DropOffApron", (36, 0.1, 11.5), (0, 0.05, -PH[1] - 5.6), S["pavers"], g)
    for i, x in enumerate(range(-17, 18, 3)):
        cyl(f"Bollard_{i}", 0.11, 0.9, (x, 0.55, -PH[1] - 11.6), S["metal"], g, segs=12)
    palm("PalmW", (-22.0, 0.15, -21.2), 9.0, g, seed=3)
    palm("PalmE", (22.0, 0.15, -21.4), 8.4, g, seed=7)
    # east forecourt: two raised lawn planters with rain trees, benches along them
    for i, (cx, cz, w, d) in enumerate(((36.5, 3.0, 9.0, 12.0), (35.0, 17.5, 11.0, 6.5))):
        box(f"Planter_{i}", (w, 0.55, d), (cx, 0.15 + 0.275, cz), S["planter"], g)
        box(f"PlanterLawn_{i}", (w - 0.5, 0.04, d - 0.5), (cx, 0.72, cz), S["lawn"], g)
        bench(f"Bench_{i}", (cx - w / 2 - 0.6, 0.15, cz), math.pi / 2, g)
    rain_tree("TreeE1", (36.5, 0.72, 0.0), 1.0, g, seed=11)
    rain_tree("TreeE2", (37.5, 0.72, 6.5), 0.85, g, seed=17)
    rain_tree("TreeE3", (35.0, 0.72, 17.5), 1.1, g, seed=23)
    # street trees and lamps along the south (Singapore-side) street and the east edge
    for i, (x, z) in enumerate(edge_points(PLOT[1], PLOT[2], 9.0, 1.6)):
        rain_tree(f"TreeS{i}", (x, 0.15, z), 0.7, g, seed=31 + i)
    for i, (x, z) in enumerate(edge_points(PLOT[1], PLOT[2], 12.0, 0.6)):
        street_lamp(f"LampS{i}", (x + 4.5, 0.15, z), g)
    for i, (x, z) in enumerate(edge_points(PLOT[2], PLOT[3], 10.0, 0.6) + edge_points(PLOT[3], PLOT[4], 10.0, 0.6)):
        street_lamp(f"LampE{i}", (x, 0.15, z), g)
    return g


SITE = site()


# ------------------------------------------------------------------ baked sunset light (BAKE=0 skips it)

if os.environ.get("BAKE", "1") != "0":
    import city_osm  # noqa: E402
    import lightmap  # noqa: E402

    ours = set(bpy.context.scene.objects)
    city = city_osm.build(reach=450.0, street_lights=False)  # neighbours cast the long sunset shadows
    lightmap.sunset(sky_strength=1.2)  # the sky fills the long shadows, as the site's hemisphere light does

    def floor_or_site(o):
        p = o.parent
        while p is not None:
            if p.name.startswith("Floor_") or p.name == "Site":
                return p
            p = p.parent
        return SITE

    # the plaza trees only cast their shade here: the site draws them as leaf-card trees
    trees = {o for o in ours if o.type == "MESH" and o.parent is not None and "tree" in o.parent}
    lightmap.bake(OUT.replace(".glb", "-lightmap.png"), SITE, size=2048, samples=256, include=lambda o: o in ours and o not in trees, exclude=("LED_Facade", "Slab"), group_of=floor_or_site)
    # only the tower goes into the .glb
    for o in [o for o in bpy.context.scene.objects if o not in ours or o in trees]:
        bpy.data.objects.remove(o, do_unlink=True)

export(OUT)
