"""Quayside JBCC · Type A1 corner loft, from the photos in quayside-jbcc/unit-tipe-a1/.

A narrow corner unit (4.4 × 11 m) glazed full height along its long side (x = 0)
and its end (z = 0, the view), with a double-height living room at the window
end and a mezzanine over the back half. Three.js space, metres, origin at the
inner corner of the floor; y up.

Lower level (white marble): entrance corridor along the glass with walnut
joinery and lit niches; stone-clad bathroom (round brass mirror, vessel basin,
wall-hung WC, glass shower); kitchen of charcoal cabinets with open shelving;
long white-marble dining table with burgundy velvet chairs and globe pendants;
black steel stair with glass balustrade over display shelving; living room with
cream sofa, boucle lounge chair, black oval table, arc lamp and grey drapes.
Upper level (herringbone oak): oak-slat and marble TV wall, grey sofa, lounge
chair, brass side table, bed at the back, glass balustrade over the void.

Naming contract with the site (src/scene/unit/UnitScene.tsx):
  Ceiling*  hidden in the dollhouse overview
  Upper     the mezzanine and everything on it (can be hidden to see below)
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import box, cli, cyl, empty, export, mat, plane, reset, sphere  # noqa: E402
import furniture as F  # noqa: E402
import lightmap  # noqa: E402

OUT, _ = cli()
reset()
TEX = os.path.join(os.path.dirname(__file__), "textures")

W, D = 4.4, 11.0  # width (x), depth (z)
MZ = 5.2  # mezzanine edge (z)
H1 = 3.1  # mezzanine floor level
H = 6.1  # ceiling
T = 0.15  # wall thickness

M = {
    "marble": mat("MarbleWhite", "#ecebe8", rough=0.12, image=os.path.join(TEX, "marble-white.jpg"), tile=1.2),
    "marble_dark": mat("MarbleDark", "#2e2b2a", rough=0.15, image=os.path.join(TEX, "marble-dark.jpg"), tile=1.2),
    "calacatta": mat("Calacatta", "#f3f1ec", rough=0.12, image=os.path.join(TEX, "marble-calacatta.jpg"), tile=1.4),
    "oak_floor": mat("OakHerringbone", "#c49a6c", rough=0.45, image=os.path.join(TEX, "oak-herringbone.jpg"), tile=1.697, normal=os.path.join(TEX, "oak-herringbone-n.png"), nstrength=0.6),
    "oak_slats": mat("OakSlats", "#b88f63", rough=0.55, image=os.path.join(TEX, "oak-slats.jpg"), tile=0.6, normal=os.path.join(TEX, "oak-slats-n.png"), nstrength=0.8),
    "walnut": mat("Walnut", "#4a3426", rough=0.45, image=os.path.join(TEX, "veneer-dark.jpg"), tile=2.0, normal=os.path.join(TEX, "veneer-dark-n.png"), nstrength=0.4),
    "wallpaper": mat("Wallcovering", "#d3ccc1", rough=0.95, detail=os.path.join(TEX, "wall-linen.jpg"), normal=os.path.join(TEX, "wall-linen-n.png"), nstrength=0.5, tile=0.6),
    "plaster": mat("Plaster", "#f3f1ed", rough=0.9, detail=os.path.join(TEX, "plaster.jpg"), normal=os.path.join(TEX, "plaster-n.png"), nstrength=0.3, tile=1.5),
    "steel": mat("BlackSteel", "#141414", rough=0.35, metal=0.6),
    "gold": mat("Brass", "#c9a25e", rough=0.28, metal=1.0),
    "glass": mat("Glass", "#d4eaf0", rough=0.04, alpha=0.14),
    "mirror": mat("Mirror", "#dde6ea", rough=0.03, metal=1.0),
    "cream": mat("FabricCream", "#e9e3d9", rough=0.95, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.7, tile=0.12),
    "boucle": mat("Boucle", "#f1ede6", rough=1.0, detail=os.path.join(TEX, "fabric-boucle.jpg"), normal=os.path.join(TEX, "fabric-boucle-n.png"), nstrength=1.0, tile=0.18),
    "grey_sofa": mat("FabricGrey", "#7b7977", rough=0.95, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.7, tile=0.12),
    "burgundy": mat("VelvetBurgundy", "#6e2636", rough=0.7, detail=os.path.join(TEX, "velvet.jpg"), normal=os.path.join(TEX, "velvet-n.png"), nstrength=0.4, tile=0.4),
    "charcoal": mat("CabinetCharcoal", "#2d2f32", rough=0.5),
    "black_stone": mat("BlackStone", "#1b1b1c", rough=0.25),
    "white_gloss": mat("WhiteGloss", "#f4f3f0", rough=0.2),
    "ceramic": mat("Ceramic", "#fbfbfa", rough=0.15),
    "screen": mat("Screen", "#0b0c0e", rough=0.15),
    "curtain": mat("Drape", "#a29d97", rough=1.0, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.6, tile=0.15),
    "sheer": mat("Sheer", "#efece6", rough=1.0, alpha=0.55),
    "rug": mat("RugGrey", "#bfbab3", rough=1.0, detail=os.path.join(TEX, "rug-pile.jpg"), normal=os.path.join(TEX, "rug-pile-n.png"), nstrength=0.9, tile=0.35),
    "rug_dark": mat("RugDark", "#77736f", rough=1.0, detail=os.path.join(TEX, "rug-pile.jpg"), normal=os.path.join(TEX, "rug-pile-n.png"), nstrength=0.9, tile=0.35),
    "leaf": mat("Leaf", "#3e6b36", rough=0.8),
    "pot": mat("PotStone", "#d9d4cc", rough=0.7),
    "linen": mat("Linen", "#f6f4f0", rough=1.0, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.4, tile=0.08),
    "throw": mat("ThrowGrey", "#5e5b58", rough=1.0, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.9, tile=0.2),
    "glow": mat("LedCove", "#fff3df", emit="#ffe8c4", strength=3.0),
    "globe": mat("GlobeLamp", "#fff6e8", emit="#ffe2b8", strength=2.0),
    "sculpture": mat("Plaster Sculpture", "#f2efe9", rough=0.8),
    "door": mat("DoorWalnut", "#3a2a20", rough=0.5),
}

root = empty("UnitA1")

# ------------------------------------------------------------------ shell
box("FloorLower", (W, 0.1, D), (W / 2, -0.05, D / 2), M["marble"], root)
box("WallInner", (T, H, D), (W + T / 2, H / 2, D / 2), M["wallpaper"], root)
box("WallBack", (W + T, H, T), ((W + T) / 2, H / 2, D + T / 2), M["wallpaper"], root)
box("EntranceDoor", (0.95, 2.3, 0.05), (1.0, 1.15, D - 0.03), M["door"], root)
box("DoorHandle", (0.03, 0.3, 0.04), (0.62, 1.05, D - 0.07), M["gold"], root)

# curtain wall: glass, black mullions every ~1.47 m, transom at the mezzanine line
box("Glass_Side", (0.03, H, D), (-0.015, H / 2, D / 2), M["glass"], root)
box("Glass_End", (W, H, 0.03), (W / 2, H / 2, -0.015), M["glass"], root)
for i in range(9):
    z = i * D / 8
    box(f"Mullion_S{i}", (0.07, H, 0.07), (-0.02, H / 2, z), M["steel"], root)
for i in range(4):
    x = i * W / 3
    box(f"Mullion_E{i}", (0.07, H, 0.07), (x, H / 2, -0.02), M["steel"], root)
for y in (0.02, H1 + 0.05, H - 0.02):
    box(f"Transom_S{y:.1f}", (0.07, 0.07, D), (-0.02, y, D / 2), M["steel"], root)
    box(f"Transom_E{y:.1f}", (W, 0.07, 0.07), (W / 2, y, -0.02), M["steel"], root)
# brass trims where the walls meet the glass
box("Trim_Inner", (0.03, H, 0.03), (W - 0.015, H / 2, 0.02), M["gold"], root)
box("Trim_Back", (0.03, H, 0.03), (0.02, H / 2, D - 0.015), M["gold"], root)

# ceiling (hidden in the dollhouse view)
ceil = empty("Ceiling", (0, 0, 0), root)
box("Ceiling_Slab", (W + T, 0.14, D + T), ((W + T) / 2, H + 0.07, (D + T) / 2), M["plaster"], ceil)
box("Ceiling_Cove", (W - 0.3, 0.03, 0.06), (W / 2, H - 0.02, 0.25), M["glow"], ceil)
for i, x in enumerate((1.3, 3.0)):
    box(f"Ceiling_Track{i}", (0.05, 0.04, D - 1.0), (x, H - 0.02, D / 2), M["steel"], ceil)
    for k in range(6):
        cyl(f"Ceiling_Spot{i}_{k}", 0.04, 0.12, (x, H - 0.1, 1.0 + k * 1.7), M["steel"], ceil, segs=8)

# ------------------------------------------------------------------ living room (double height, z 0 … 5.2)
F.sofa("LivingSofa", (1.6, 0, 3.45), root, M["cream"], w=2.4, d=0.95)
F.armchair("LoungeChair", (0.7, 0, 1.3), root, M["boucle"], M["steel"], rot=-math.pi / 2)
F.round_table("CoffeeTable", (1.7, 0, 2.15), root, M["black_stone"], M["steel"], r=0.48, h=0.38)
F.round_table("SideTable", (2.95, 0, 3.4), root, M["gold"], M["gold"], r=0.25, h=0.55)
F.rug("LivingRug", (1.7, 0, 2.3), root, M["rug"], 2.8, 2.6)
F.floor_lamp_arc("ArcLamp", (0.35, 0, 3.6), root, M["steel"], M["steel"], rot=math.pi, reach=1.3)
F.plant("LivingPlant", (2.9, 0, 0.55), root, M["pot"], M["leaf"], h=1.3)
box("Drape_A", (0.12, H - 0.3, 0.7), (0.12, (H - 0.3) / 2, 0.45), M["curtain"], root, bevel=0.03)
box("Drape_B", (0.12, H - 0.3, 0.7), (0.12, (H - 0.3) / 2, MZ - 0.4), M["curtain"], root, bevel=0.03)
box("Sheer_End", (W - 0.6, H - 0.3, 0.05), (W / 2 + 0.2, (H - 0.3) / 2, 0.18), M["sheer"], root)

# stair: black steel stringer, treads, glass balustrade, display shelving under it (x 3.4 … 4.4)
SX0, SZ0, SZ1 = 3.4, 0.9, MZ
n = 16
run, rise = (SZ1 - SZ0) / n, H1 / n
stair = empty("Stair", (0, 0, 0), root)
for i in range(n):
    box(f"Tread{i}", (1.0, 0.05, run + 0.02), (SX0 + 0.5, rise * (i + 1) - 0.025, SZ0 + run * (i + 0.5)), M["steel"], stair)
ang = -math.atan2(H1, SZ1 - SZ0)
diag = math.hypot(H1, SZ1 - SZ0)
s = box("Stringer", (0.06, 0.28, diag), (SX0 + 0.03, H1 / 2 - 0.1, (SZ0 + SZ1) / 2), M["steel"], stair)
s.rotation_euler = (ang, 0, 0)
g = box("StairGlass", (0.02, 0.95, diag), (SX0 - 0.01, H1 / 2 + 0.55, (SZ0 + SZ1) / 2), M["glass"], stair)
g.rotation_euler = (ang, 0, 0)
r = box("StairRail", (0.05, 0.05, diag), (SX0 - 0.01, H1 / 2 + 1.04, (SZ0 + SZ1) / 2), M["steel"], stair)
r.rotation_euler = (ang, 0, 0)
# shelving under the flight: oak boxes with white sculptures and books
for i, (z, h) in enumerate(((1.4, 0.55), (2.3, 1.15), (3.2, 1.7), (4.1, 2.3))):
    box(f"Shelf{i}_Back", (0.4, h, 0.85), (W - 0.2, h / 2, z), M["oak_slats"], stair)
    for k, y in enumerate((h * 0.33, h * 0.66)):
        box(f"Shelf{i}_Board{k}", (0.42, 0.03, 0.85), (W - 0.21, y, z), M["steel"], stair)
    sphere(f"Shelf{i}_Bust", 0.11, (W - 0.3, h * 0.33 + 0.13, z), M["sculpture"], stair, scale=(0.8, 1.3, 0.8))

# ------------------------------------------------------------------ dining (z 5.2 … 8.4, along the glass)
F.table("DiningTable", (1.25, 0, 6.85), root, M["calacatta"], M["gold"], w=2.5, d=0.95, rot=math.pi / 2, legs="frame", top=0.04)
for i, z in enumerate((6.05, 6.85, 7.65)):
    F.dining_chair(f"DiningChairW{i}", (0.6, 0, z), root, M["burgundy"], M["gold"], rot=-math.pi / 2)
    F.dining_chair(f"DiningChairE{i}", (1.9, 0, z), root, M["burgundy"], M["gold"], rot=math.pi / 2)
for i, z in enumerate((6.25, 7.45)):
    F.pendant(f"DiningPendant{i}", (1.25, H1 - 0.15, z), root, M["gold"], M["globe"], drop=0.95, r=0.17)

# kitchen on the inner wall (z 5.3 … 8.5)
k0, k1 = 5.3, 8.5
box("KitchenBase", (0.62, 0.88, k1 - k0 - 0.9), (W - 0.31, 0.44, (k0 + k1 - 0.9) / 2), M["charcoal"], root)
box("KitchenTop", (0.66, 0.04, k1 - k0 - 0.9), (W - 0.33, 0.9, (k0 + k1 - 0.9) / 2), M["calacatta"], root)
box("KitchenTall", (0.64, 2.5, 0.9), (W - 0.32, 1.25, k1 - 0.45), M["charcoal"], root)
box("Oven", (0.02, 0.6, 0.58), (W - 0.64, 1.25, k1 - 0.45), M["screen"], root)
box("Splashback", (0.02, 0.6, k1 - k0 - 0.9), (W - 0.01, 1.22, (k0 + k1 - 0.9) / 2), M["calacatta"], root)
for i, y in enumerate((1.75, 2.2)):
    box(f"OpenShelf{i}", (0.32, 0.03, k1 - k0 - 0.9), (W - 0.16, y, (k0 + k1 - 0.9) / 2), M["oak_slats"], root)
    box(f"OpenShelfEdge{i}", (0.01, 0.035, k1 - k0 - 0.9), (W - 0.32, y, (k0 + k1 - 0.9) / 2), M["gold"], root)
cyl("Tap", 0.015, 0.3, (W - 0.12, 1.07, 6.3), M["gold"], root, segs=8)

# bathroom (x 2.4 … 4.4, z 8.6 … 11) and the entrance corridor beside it
BX, BZ = 2.4, 8.6
box("BathWall_W", (0.12, H1 - 0.15, D - BZ), (BX + 0.06, (H1 - 0.15) / 2, (BZ + D) / 2), M["marble_dark"], root)
box("BathWall_N", (W - BX, H1 - 0.15, 0.12), ((BX + W) / 2, (H1 - 0.15) / 2, BZ + 0.06), M["charcoal"], root)
box("BathFloor", (W - BX - 0.12, 0.012, D - BZ - 0.12), ((BX + W) / 2 + 0.06, 0.006, (BZ + D) / 2 + 0.06), M["marble_dark"], root)
box("BathCladding", (0.02, H1 - 0.15, D - BZ - 0.12), (W - 0.01, (H1 - 0.15) / 2, (BZ + D) / 2 + 0.06), M["marble_dark"], root)
box("BathCladdingBack", (W - BX - 0.12, H1 - 0.15, 0.02), ((BX + W) / 2 + 0.06, (H1 - 0.15) / 2, D - 0.01), M["marble_dark"], root)
box("Vanity", (1.1, 0.14, 0.45), (3.5, 0.85, D - 0.25), M["walnut"], root, bevel=0.01)
cyl("VesselBasin", 0.2, 0.12, (3.5, 0.98, D - 0.27), M["ceramic"], root, segs=24, radius2=0.16)
cyl("MirrorRing", 0.38, 0.03, (3.5, 1.65, D - 0.03), M["gold"], root, segs=40).rotation_euler = (math.pi / 2, 0, 0)
cyl("MirrorDisc", 0.36, 0.031, (3.5, 1.65, D - 0.035), M["mirror"], root, segs=40).rotation_euler = (math.pi / 2, 0, 0)
box("WC", (0.55, 0.35, 0.37), (W - 0.3, 0.45, 9.35), M["ceramic"], root, bevel=0.08)
box("ShowerGlass", (0.02, 2.1, 0.9), (2.95, 1.05, 9.1), M["glass"], root)
cyl("RainShower", 0.15, 0.02, (2.9, 2.6, 9.4), M["gold"], root, segs=20)
box("ShowerNiche", (0.02, 0.3, 0.6), (W - 0.02, 1.2, 9.3), M["glow"], root)
# corridor joinery on the bathroom wall: walnut wardrobe with lit open niches
box("Joinery", (0.5, 2.6, 1.8), (BX - 0.25, 1.3, 9.9), M["walnut"], root, bevel=0.01)
for i, y in enumerate((0.95, 1.55)):
    box(f"JoineryNiche{i}", (0.02, 0.4, 0.5), (BX - 0.51, y, 9.4), M["glow"], root)
box("CorridorRunner", (1.0, 0.012, 2.2), (1.0, 0.006, 9.8), M["rug_dark"], root)
box("CorridorBench", (0.4, 0.45, 1.0), (BX - 0.3, 0.225, 8.85), M["calacatta"], root, bevel=0.02)

# ------------------------------------------------------------------ mezzanine (z 5.2 … 11), on its own group
up = empty("Upper", (0, 0, 0), root)
box("MezzanineSlab", (W, 0.3, D - MZ), (W / 2, H1 - 0.15 - 0.03, (MZ + D) / 2), M["plaster"], up)
box("MezzanineFloor", (W, 0.03, D - MZ), (W / 2, H1 - 0.015, (MZ + D) / 2), M["oak_floor"], up)
box("MezzanineFascia", (W, 0.32, 0.04), (W / 2, H1 - 0.16, MZ - 0.02), M["steel"], up)
box("MezzanineGlass", (SX0, 1.0, 0.02), (SX0 / 2, H1 + 0.5, MZ), M["glass"], up)
box("MezzanineRail", (SX0, 0.05, 0.05), (SX0 / 2, H1 + 1.0, MZ), M["steel"], up)
# TV wall on the inner wall: oak slats with a book-matched marble panel
box("TvWallSlats", (0.04, 2.7, 2.6), (W - 0.02, H1 + 1.35, 7.9), M["oak_slats"], up)
box("TvWallMarble", (0.03, 2.7, 1.1), (W - 0.02, H1 + 1.35, 6.0), M["calacatta"], up)
box("TvWallTrim", (0.035, 2.7, 0.03), (W - 0.02, H1 + 1.35, 6.57), M["gold"], up)
F.tv("Tv", (W - 0.07, H1 + 1.35, 7.9), up, M["screen"], M["steel"], w=1.4, rot=math.pi / 2)
box("TvConsole", (0.42, 0.34, 2.2), (W - 0.25, H1 + 0.17, 7.9), M["white_gloss"], up, bevel=0.02)
F.l_sofa("UpperSofa", (1.25, H1, 7.9), up, M["grey_sofa"], w=2.6, chaise=1.5, rot=-math.pi / 2)
F.armchair("UpperChair", (2.6, H1, 6.0), up, M["boucle"], M["gold"], rot=math.pi)
box("UpperCoffeeTable", (0.75, 0.33, 1.2), (2.55, H1 + 0.165, 7.9), M["calacatta"], up, bevel=0.02)
F.round_table("UpperSideTable", (0.55, H1, 6.2), up, M["gold"], M["gold"], r=0.25, h=0.5)
F.rug("UpperRug", (2.3, H1, 7.9), up, M["rug"], 2.6, 2.8)
F.plant("UpperPlant", (0.45, H1, 9.0), up, M["pot"], M["leaf"], h=1.0, pot=0.2)
F.bed("Bed", (2.1, H1, D - 1.12), up, M["linen"], M["throw"], M["walnut"], w=1.6, l=2.0, head_h=1.1)
F.nightstand("NightstandW", (0.85, H1, D - 0.35), up, M["walnut"])
F.nightstand("NightstandE", (3.35, H1, D - 0.35), up, M["walnut"])
for i, x in enumerate((0.85, 3.35)):
    F.pendant(f"BedPendant{i}", (x, H, D - 0.35), up, M["gold"], M["globe"], drop=1.8, r=0.12)

# morning sun low over the strait, through the corner glazing (west and north faces)
# dawn, as in the reference walkthrough: low warm sun, lavender sky
lightmap.daylight(sun_from=(-1.0, 0.22, -0.45), sun_strength=2.8, sun_angle=4.0, sun_color=(1.0, 0.7, 0.48), sky=(0.88, 0.8, 0.94), sky_strength=1.15, ground=(0.62, 0.52, 0.5))
lightmap.bake(OUT.replace(".glb", "-lightmap.png"), root)
export(OUT)
