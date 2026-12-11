"""Richmond JBCC · Hyatt Place Premier Suite 57 m², from the photos in
richmond-jbcc/Unit View/Premier Suite 57 SQM/.

A 12.6 × 4.5 m suite laid out in a line from the door (x = 0) to the full-height
window (x = 12.6). Three.js space, metres, origin at the entrance corner; y up.

Entrance corridor with dark walnut walls and an oval mirror; bathroom beside it
(floating walnut vanity, backlit rounded mirror, glass shower, WC); pantry
kitchen of dark cabinets with a tall fridge and a round marble dining table with
cream chairs; bronze lattice screens into the living room: terracotta sofa with
striped cushions, round stone table, zebra rug, long dark-stone ledge with a TV
panel and lattice art; work desk under a terracotta panel with a brass ring
mirror; walnut fins into the bedroom: terracotta headboard wall, round walnut
nightstands, brass ring pendants, striped rug, full-height window. Light
herringbone oak floors throughout, beige walls, white coved ceiling.

Naming contract with the site (src/scene/unit/UnitScene.tsx):
  Ceiling*  hidden in the dollhouse overview
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import box, cli, cyl, empty, export, mat, reset, sphere  # noqa: E402
import furniture as F  # noqa: E402
import lightmap  # noqa: E402

OUT, _ = cli()
reset()
TEX = os.path.join(os.path.dirname(__file__), "textures")

L, D, H, T = 12.6, 4.5, 2.9, 0.15

M = {
    "oak": mat("OakHerringboneLight", "#c49a6c", rough=0.45, image=os.path.join(TEX, "oak-herringbone.jpg"), tile=1.697, normal=os.path.join(TEX, "oak-herringbone-n.png"), nstrength=0.6),
    "stone_floor": mat("StoneFloor", "#6d6a66", rough=0.4, image=os.path.join(TEX, "stone-grey.jpg"), tile=1.2),
    "beige": mat("WallBeige", "#d8d0c3", rough=0.95, detail=os.path.join(TEX, "wall-linen.jpg"), normal=os.path.join(TEX, "wall-linen-n.png"), nstrength=0.5, tile=0.6),
    "walnut": mat("WalnutVeneer", "#3a2a20", rough=0.45, image=os.path.join(TEX, "veneer-dark.jpg"), tile=2.0, normal=os.path.join(TEX, "veneer-dark-n.png"), nstrength=0.4),
    "walnut_slats": mat("WalnutSlats", "#4a3426", rough=0.5, image=os.path.join(TEX, "walnut-slats.jpg"), tile=0.6, normal=os.path.join(TEX, "walnut-slats-n.png"), nstrength=0.8),
    "ceiling": mat("CeilingWhite", "#f2efea", rough=0.9, detail=os.path.join(TEX, "plaster.jpg"), normal=os.path.join(TEX, "plaster-n.png"), nstrength=0.3, tile=1.5),
    "terracotta": mat("Terracotta", "#c1653a", rough=0.85, detail=os.path.join(TEX, "velvet.jpg"), normal=os.path.join(TEX, "velvet-n.png"), nstrength=0.4, tile=0.4),
    "terracotta_wall": mat("TerracottaPanel", "#b8643f", rough=0.8, detail=os.path.join(TEX, "wall-linen.jpg"), normal=os.path.join(TEX, "wall-linen-n.png"), nstrength=0.4, tile=0.6),
    "dark_stone": mat("DarkStone", "#2e2b2a", rough=0.2, image=os.path.join(TEX, "marble-dark.jpg"), tile=1.2),
    "grey_stone": mat("GreyStone", "#8d8a85", rough=0.3, image=os.path.join(TEX, "stone-grey.jpg"), tile=1.2),
    "marble": mat("MarbleTop", "#ecebe8", rough=0.15, image=os.path.join(TEX, "marble-white.jpg"), tile=1.2),
    "brass": mat("Brass", "#c9a25e", rough=0.28, metal=1.0),
    "black": mat("BlackMetal", "#141414", rough=0.35, metal=0.6),
    "steel": mat("Stainless", "#b9bcbf", rough=0.25, metal=1.0),
    "glass": mat("Glass", "#d4eaf0", rough=0.04, alpha=0.14),
    "mirror": mat("Mirror", "#dde6ea", rough=0.03, metal=1.0),
    "cream": mat("FabricCream", "#e6dccb", rough=0.95, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.7, tile=0.12),
    "stripe": mat("CushionStripe", "#8a5a3c", rough=0.95, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.6, tile=0.12),
    "linen": mat("Linen", "#f6f4f0", rough=1.0, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.4, tile=0.08),
    "throw": mat("ThrowBrown", "#3b2b25", rough=1.0, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.9, tile=0.2),
    "pillow": mat("PillowGrey", "#9c9894", rough=1.0, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.6, tile=0.12),
    "zebra": mat("RugZebra", "#d9d2c6", rough=1.0, image=os.path.join(TEX, "rug-zebra.jpg"), tile=2.4),
    "lattice": mat("LatticeBronze", "#9a7148", rough=0.4, metal=0.6, image=os.path.join(TEX, "lattice-bronze.png"), tile=0.6),
    "ceramic": mat("Ceramic", "#fbfbfa", rough=0.15),
    "screen": mat("Screen", "#0b0c0e", rough=0.15),
    "glow": mat("LedCove", "#fff1da", emit="#ffe2b8", strength=3.0),
    "lamp": mat("WallLamp", "#fff2dc", emit="#ffdcae", strength=4.0),
    "leaf": mat("Leaf", "#3e6b36", rough=0.8),
    "pot": mat("PotDark", "#3a3734", rough=0.7),
    "sheer": mat("Sheer", "#efece6", rough=1.0, alpha=0.5),
    "curtain": mat("DrapeTaupe", "#8e8378", rough=1.0, detail=os.path.join(TEX, "fabric-weave.jpg"), normal=os.path.join(TEX, "fabric-weave-n.png"), nstrength=0.6, tile=0.15),
}

root = empty("UnitPremier")

# ------------------------------------------------------------------ shell
BX, BZ = 3.2, 2.5  # bathroom corner
box("Floor", (L, 0.1, D), (L / 2, -0.05, D / 2), M["oak"], root)
box("BathFloor", (BX, 0.012, BZ), (BX / 2, 0.006, BZ / 2), M["stone_floor"], root)
box("WallNorth", (L, H, T), (L / 2, H / 2, -T / 2), M["beige"], root)  # z = 0 side
box("WallSouth", (L, H, T), (L / 2, H / 2, D + T / 2), M["beige"], root)
box("WallDoor", (T, H, D + 2 * T), (-T / 2, H / 2, D / 2), M["walnut"], root)
box("Door", (0.05, 2.2, 0.95), (0.03, 1.1, 3.5), M["walnut_slats"], root)
box("DoorHandle", (0.04, 0.25, 0.03), (0.07, 1.05, 3.1), M["brass"], root)
# skirting and a walnut dado along the long walls
for name, z in (("N", 0.02), ("S", D - 0.02)):
    box(f"Skirting{name}", (L - BX, 0.08, 0.03), ((L + BX) / 2, 0.04, z), M["walnut"], root)

# full-height window at the east end, black frames, sheers and drapes
box("WindowGlass", (0.03, H, D), (L + 0.015, H / 2, D / 2), M["glass"], root)
for i in range(4):
    box(f"WindowMullion{i}", (0.07, H, 0.07), (L + 0.02, H / 2, i * D / 3), M["black"], root)
for y in (0.03, H - 0.03):
    box(f"WindowTransom{y:.1f}", (0.07, 0.07, D), (L + 0.02, y, D / 2), M["black"], root)
box("DrapeN", (0.14, H - 0.15, 0.55), (L - 0.15, (H - 0.15) / 2, 0.3), M["curtain"], root, bevel=0.03)
box("DrapeS", (0.14, H - 0.15, 0.55), (L - 0.15, (H - 0.15) / 2, D - 0.3), M["curtain"], root, bevel=0.03)

ceil = empty("Ceiling", (0, 0, 0), root)
box("Ceiling_Slab", (L + T, 0.12, D + 2 * T), (L / 2, H + 0.06, D / 2), M["ceiling"], ceil)
box("Ceiling_Recess", (L - 4.0, 0.02, D - 1.2), (L / 2 + 1.6, H - 0.01, D / 2), M["ceiling"], ceil)
for i, (x0, x1) in enumerate(((3.6, 6.0), (6.2, 9.6), (9.9, 12.4))):
    box(f"Ceiling_Cove{i}", (x1 - x0, 0.03, 0.05), ((x0 + x1) / 2, H - 0.03, 0.7), M["glow"], ceil)
    box(f"Ceiling_CoveS{i}", (x1 - x0, 0.03, 0.05), ((x0 + x1) / 2, H - 0.03, D - 0.7), M["glow"], ceil)
for i, x in enumerate((1.0, 2.2, 4.0, 5.2, 7.0, 8.6, 10.6)):
    cyl(f"Ceiling_Downlight{i}", 0.05, 0.02, (x, H - 0.015, 3.5 if x < 3 else 2.25), M["glow"], ceil, segs=12)

# ------------------------------------------------------------------ entrance + bathroom (x 0 … 3.2)
box("BathWall_S", (BX - 0.9, H, 0.1), ((BX - 0.9) / 2, H / 2, BZ + 0.05), M["walnut"], root)
box("BathWall_E", (0.1, H, BZ + 0.1), (BX + 0.05, H / 2, (BZ + 0.1) / 2), M["walnut"], root)
box("BathDoorHead", (0.9, H - 2.2, 0.1), (BX - 0.45, 2.2 + (H - 2.2) / 2, BZ + 0.05), M["walnut"], root)
box("BathWallStone", (BX, H, 0.02), (BX / 2, H / 2, 0.01), M["grey_stone"], root)
box("Vanity", (1.5, 0.35, 0.5), (1.4, 0.65, 0.27), M["walnut"], root, bevel=0.01)
box("VanityTop", (1.55, 0.06, 0.52), (1.4, 0.85, 0.27), M["ceramic"], root, bevel=0.01)
box("BasinRecess", (0.45, 0.02, 0.3), (1.2, 0.885, 0.27), M["ceramic"], root)
box("MirrorGlow", (1.12, 0.92, 0.02), (1.4, 1.6, 0.03), M["glow"], root, bevel=0.1)
box("Mirror", (1.0, 0.8, 0.025), (1.4, 1.6, 0.04), M["mirror"], root, bevel=0.1)
box("WC", (0.38, 0.38, 0.6), (2.65, 0.4, 0.35), M["ceramic"], root, bevel=0.1)
box("ShowerGlass", (0.02, 2.1, 1.1), (0.95, 1.05, 1.9), M["glass"], root)
cyl("RainShower", 0.14, 0.02, (0.5, 2.3, 1.9), M["brass"], root, segs=20)
box("Towel", (0.08, 0.6, 0.4), (3.12, 1.3, 1.5), M["linen"], root, bevel=0.03)
# corridor: wardrobe niche and the oval mirror (kitchen photo, far end)
box("Wardrobe", (1.6, 2.4, 0.55), (1.6, 1.2, D - 0.28), M["walnut_slats"], root, bevel=0.01)
box("WardrobeNicheLight", (0.6, 0.02, 0.4), (2.0, 1.9, D - 0.3), M["glow"], root)
sphere("OvalMirror", 0.32, (3.15, 1.5, 3.6), M["mirror"], root, scale=(0.05, 1.6, 1.0), segs=24)

# ------------------------------------------------------------------ pantry kitchen + dining (x 3.2 … 6.0)
box("KitchenBase", (2.0, 0.88, 0.6), (4.6, 0.44, 0.32), M["walnut"], root)
box("KitchenTop", (2.0, 0.04, 0.62), (4.6, 0.9, 0.33), M["dark_stone"], root)
box("KitchenWall", (2.0, 0.75, 0.32), (4.6, 1.95, 0.17), M["walnut"], root)
box("KitchenGlow", (2.0, 0.02, 0.05), (4.6, 1.56, 0.3), M["glow"], root)
box("Fridge", (0.7, 2.0, 0.65), (3.6 + 0.0, 1.0, 0.35), M["steel"], root, bevel=0.02)
F.round_table("DiningTable", (4.7, 0, 3.0), root, M["marble"], M["black"], r=0.5, h=0.75)
for i, a in enumerate((math.pi * 0.15, math.pi * 0.85, math.pi * 1.5)):
    x, z = 4.7 + math.cos(a) * 0.75, 3.0 + math.sin(a) * 0.75
    F.armchair(f"DiningChair{i}", (x, 0, z), root, M["cream"], M["black"], rot=math.pi / 2 - a, w=0.6)
F.pendant("DiningPendant", (4.7, H, 3.0), root, M["brass"], M["lamp"], drop=0.95, r=0.14)
# bronze lattice screens into the living room
for i, (z0, z1) in enumerate(((0.0, 1.3), (3.2, 4.5))):
    box(f"LatticeScreen{i}", (0.06, H, z1 - z0), (6.0, H / 2, (z0 + z1) / 2), M["lattice"], root)
    box(f"LatticeFrame{i}", (0.1, H, 0.06), (6.0, H / 2, z1 if i == 0 else z0), M["walnut"], root)

# ------------------------------------------------------------------ living + work space (x 6.0 … 9.7)
box("Ledge", (2.4, 0.42, 0.45), (7.3, 0.21, 0.25), M["walnut"], root)
box("LedgeTop", (2.45, 0.05, 0.48), (7.3, 0.44, 0.26), M["dark_stone"], root)
box("LedgeGlow", (2.3, 0.02, 0.04), (7.3, 0.02, 0.5), M["glow"], root)
box("TvPanel", (1.4, H, 0.06), (7.6, H / 2, 0.03), M["walnut_slats"], root)
F.tv("Tv", (7.6, 1.35, 0.09), root, M["screen"], M["black"], w=1.25, rot=math.pi)
for i, x in enumerate((6.5, 8.7)):
    box(f"LatticeArt{i}", (0.9, 0.7, 0.03), (x, 1.55, 0.02), M["lattice"], root)
F.sofa("Sofa", (7.6, 0, D - 0.55), root, M["terracotta"], w=2.3, d=0.9)
for i, x in enumerate((6.9, 8.3)):
    box(f"SofaCushionStripe{i}", (0.5, 0.42, 0.13), (x, 0.66, D - 0.78), M["stripe"], root, bevel=0.06)
F.round_table("CoffeeTable", (7.6, 0, 2.95), root, M["grey_stone"], M["black"], r=0.46, h=0.42)
F.rug("Rug", (7.6, 0, 3.0), root, M["zebra"], 2.6, 2.1)
F.plant("Plant", (6.35, 0, D - 0.4), root, M["pot"], M["leaf"], h=1.1, pot=0.2)
# work space: dark-stone desk under a terracotta panel with a brass ring mirror
box("Desk", (1.3, 0.05, 0.55), (9.0, 0.75, 0.3), M["dark_stone"], root)
box("DeskDrawers", (0.45, 0.7, 0.5), (9.4, 0.36, 0.28), M["walnut"], root)
box("DeskPanel", (1.3, 1.5, 0.04), (9.0, 1.65, 0.02), M["terracotta_wall"], root)
cyl("RingMirror", 0.26, 0.03, (9.0, 1.75, 0.06), M["brass"], root, segs=40).rotation_euler = (math.pi / 2, 0, 0)
cyl("RingMirrorGlass", 0.22, 0.032, (9.0, 1.75, 0.065), M["mirror"], root, segs=40).rotation_euler = (math.pi / 2, 0, 0)
F.dining_chair("DeskChair", (9.0, 0, 0.95), root, M["walnut"], M["black"])
# walnut fins into the bedroom
for i, (z0, z1) in enumerate(((0.0, 0.7), (3.7, 4.5))):
    box(f"BedroomFin{i}", (0.14, H, z1 - z0), (9.75, H / 2, (z0 + z1) / 2), M["walnut_slats"], root)

# ------------------------------------------------------------------ bedroom (x 9.7 … 12.6)
box("HeadboardWall", (2.7, H, 0.05), (11.1, H / 2, 0.03), M["terracotta_wall"], root)
F.bed("Bed", (11.05, 0, 1.18), root, M["linen"], M["throw"], M["terracotta"], w=1.8, l=2.05, rot=math.pi, head_h=1.15)
for i, x in enumerate((10.62, 11.48)):
    box(f"PillowGrey{i}", (0.6, 0.2, 0.2), (x, 0.72, 0.45), M["pillow"], root, bevel=0.07)
for i, x in enumerate((9.98, 12.15)):
    F.nightstand(f"Nightstand{i}", (x, 0, 0.32), root, M["walnut"])
    sphere(f"WallLamp{i}", 0.11, (x, 1.25, 0.08), M["lamp"], root, scale=(1, 1, 0.4))
    cyl(f"RingPendant{i}", 0.2, 0.02, (x, 1.75, 0.45), M["brass"], root, segs=32).rotation_euler = (math.pi / 2, 0, 0)
    cyl(f"RingPendantCord{i}", 0.004, 1.0, (x, 2.4, 0.45), M["black"], root, segs=4)
F.rug("BedRug", (11.05, 0, 2.0), root, M["zebra"], 2.4, 1.8, rot=math.pi / 2)

# afternoon sun through the full-height window at the bedroom end (+x)
# dawn, as in the reference walkthrough: low warm sun, lavender sky
lightmap.daylight(sun_from=(1.0, 0.2, 0.35), sun_strength=2.8, sun_angle=4.0, sun_color=(1.0, 0.7, 0.48), sky=(0.88, 0.8, 0.94), sky_strength=1.15, ground=(0.62, 0.52, 0.5))
lightmap.bake(OUT.replace(".glb", "-lightmap.png"), root)
export(OUT)
