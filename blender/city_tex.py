"""Facade and roof textures for the city's buildings, rendered in Cycles from
real 3D modules (npm run city-tex → public/renders/site/).

Each facade texture is one repeat of a building type, seen straight on:
  v 0 - 1/3   the ground floor (shopfronts, lobby, car park openings)
  v 1/3 - 1   two typical floors, which repeat up the building
  u 0 - 1     one horizontal repeat (W metres)
RGB = colour with the module's own ambient occlusion (lit by a uniform white
sky, so recesses, sills and balconies darken as in daylight), A = glass mask
(the site's shader puts sky reflections and lit rooms where A = 1).
The roof texture is a 48 m square of flat concrete roof seen from above.

  blender -b --factory-startup -P blender/city_tex.py -- <out_dir>

Module sizes are shared with src/scene/site/materials.ts (FACADES).
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
import lightmap  # noqa: E402  (GPU setup)
from common import B  # noqa: E402

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

OUT = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

# (bay width, floor height, bays per repeat) per type, as in materials.ts
TYPES = {"shophouse": (4.5, 3.6, 2), "apartment": (3.2, 3.0, 3), "office": (1.6, 3.8, 6)}


# ------------------------------------------------------------------ materials

def mat(name, color, rough=0.7, noise=None):
    """noise = (scale, darker colour): weathering stains mixed over the base colour."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = 0.0  # colour and occlusion only: the site adds the reflections
    if noise:
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = noise[0]
        n.inputs["Detail"].default_value = 8
        r = nt.nodes.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].position = 0.42
        r.color_ramp.elements[0].color = (*noise[1], 1)
        r.color_ramp.elements[1].position = 0.62
        r.color_ramp.elements[1].color = (*color, 1)
        nt.links.new(n.outputs["Fac"], r.inputs["Fac"])
        nt.links.new(r.outputs["Color"], b.inputs["Base Color"])
    m["glass"] = 0
    return m


def glass_mat():
    m = mat("Glass", (0.025, 0.03, 0.035), 0.05)
    m["glass"] = 1
    return m


PLASTER = mat("Plaster", (0.78, 0.74, 0.66), 0.85, (4.0, (0.55, 0.52, 0.46)))
CONCRETE = mat("Concrete", (0.62, 0.62, 0.6), 0.9, (3.0, (0.42, 0.42, 0.41)))
WHITE = mat("Paint", (0.82, 0.82, 0.8), 0.8, (5.0, (0.64, 0.64, 0.62)))
FRAME = mat("Frame", (0.09, 0.09, 0.09), 0.5)
ALU = mat("Aluminium", (0.45, 0.46, 0.47), 0.4)
SHUTTER_G = mat("ShutterGreen", (0.12, 0.24, 0.18), 0.7)
SHUTTER_B = mat("ShutterBrown", (0.26, 0.15, 0.08), 0.7)
ROLLER = mat("RollerShutter", (0.42, 0.43, 0.44), 0.6, (20.0, (0.3, 0.3, 0.3)))
DARK = mat("Recess", (0.035, 0.03, 0.028), 0.9)
SPANDREL = mat("Spandrel", (0.06, 0.07, 0.08), 0.3)
AC = mat("ACUnit", (0.78, 0.78, 0.75), 0.6)
GRILLE = mat("Grille", (0.12, 0.12, 0.12), 0.6)
TANK = mat("Tank", (0.62, 0.64, 0.66), 0.35)
TANK_B = mat("TankBlack", (0.07, 0.07, 0.07), 0.6)
ROOF = mat("RoofConcrete", (0.55, 0.54, 0.51), 0.95, (2.0, (0.36, 0.35, 0.33)))
MEMBRANE = mat("Membrane", (0.46, 0.455, 0.44), 0.9, (1.2, (0.4, 0.395, 0.385)))
SIGNS = [mat(f"Sign{i}", c, 0.5) for i, c in enumerate([(0.6, 0.08, 0.05), (0.75, 0.55, 0.08), (0.08, 0.2, 0.5), (0.85, 0.85, 0.82), (0.1, 0.4, 0.2)])]
GLASS = glass_mat()


# ------------------------------------------------------------------ geometry (three axes: x along the facade, y up, z out of the wall)

def box(x0, y0, z0, x1, y1, z1, m):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    s = (abs(x1 - x0), abs(z1 - z0), abs(y1 - y0))  # Blender x, y(= -three z), z(= three y)
    bmesh.ops.scale(bm, vec=s, verts=bm.verts)
    bmesh.ops.translate(bm, vec=B(*c), verts=bm.verts)
    me = bpy.data.meshes.new("b")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    o = bpy.data.objects.new("b", me)
    sc.collection.objects.link(o)
    return o


def cylinder(x, y, z, r, h, m):
    """Upright cylinder centred at (x, y, z)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=r, radius2=r, depth=h)
    bmesh.ops.translate(bm, vec=B(x, y, z), verts=bm.verts)
    me = bpy.data.meshes.new("c")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    o = bpy.data.objects.new("c", me)
    sc.collection.objects.link(o)
    return o


def wall(x0, x1, y0, y1, m, holes, depth=0.25):
    """A wall slab with rectangular openings [(x0, y0, x1, y1)], face at z = 0."""
    xs = sorted({x0, x1, *[h[0] for h in holes], *[h[2] for h in holes]})
    ys = sorted({y0, y1, *[h[1] for h in holes], *[h[3] for h in holes]})
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            cx, cy = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            if any(h[0] < cx < h[2] and h[1] < cy < h[3] for h in holes):
                continue
            box(xs[i], ys[j], -depth, xs[i + 1], ys[j + 1], 0, m)


def window(x0, y0, x1, y1, recess=0.18, mullions=1, transoms=0):
    box(x0, y0, -recess - 0.05, x1, y1, -recess, GLASS)
    box(x0, y0 - 0.06, -recess, x1, y0, 0.06, FRAME if recess < 0.3 else ALU)  # sill
    for k in range(1, mullions + 1):
        x = x0 + (x1 - x0) * k / (mullions + 1)
        box(x - 0.03, y0, -recess - 0.02, x + 0.03, y1, -recess + 0.03, FRAME)
    for k in range(1, transoms + 1):
        y = y0 + (y1 - y0) * k / (transoms + 1)
        box(x0, y - 0.03, -recess - 0.02, x1, y + 0.03, -recess + 0.03, FRAME)
    box(x0, y0, -recess - 0.06, x1, y1, -recess - 0.05, DARK)  # room behind (mask stays glass)


def ac_unit(x, y, z):
    box(x - 0.4, y, z, x + 0.4, y + 0.55, z + 0.3, AC)
    box(x - 0.08, y + 0.08, z + 0.3, x + 0.32, y + 0.47, z + 0.31, GRILLE)  # fan grille


# ------------------------------------------------------------------ the three facade types

def shophouse(rnd, ox):
    bay, fh, n = TYPES["shophouse"]
    for b in range(n):
        x0 = ox + b * bay
        # ground floor: five-foot way behind square columns, shopfront and sign board
        box(x0, 0, -0.3, x0 + 0.45, fh, 0.15, PLASTER)
        box(x0 + 0.45, 0, -2.6, x0 + bay, fh, -2.5, DARK)
        sign = rnd.choice(SIGNS)
        box(x0 + 0.45, fh - 0.75, -0.2, x0 + bay, fh - 0.15, -0.05, sign)
        if rnd.random() < 0.45:
            box(x0 + 0.8, 0, -2.45, x0 + bay - 0.35, fh - 0.9, -2.4, ROLLER)
        else:
            box(x0 + 0.8, 0.1, -2.45, x0 + bay - 0.35, fh - 0.9, -2.42, GLASS)
        box(x0, fh - 0.15, -0.3, x0 + bay, fh + 0.25, 0.25, PLASTER)  # first-floor ledge / cornice
        # upper floors: pilasters, a pair of tall shuttered windows, cornice
        shutters = SHUTTER_G if rnd.random() < 0.5 else SHUTTER_B
        for f in (1, 2, 3):
            y0 = f * fh
            holes = [(x0 + 0.9, y0 + 0.6, x0 + 2.05, y0 + 2.8), (x0 + 2.45, y0 + 0.6, x0 + 3.6, y0 + 2.8)]
            wall(x0, x0 + bay, y0, y0 + fh, PLASTER, holes)
            box(x0, y0, 0, x0 + 0.4, y0 + fh, 0.12, PLASTER)  # pilaster
            box(x0, y0 + fh - 0.25, 0, x0 + bay, y0 + fh, 0.2, PLASTER)  # cornice
            for h in holes:
                window(*h, recess=0.2, mullions=1, transoms=1)
                if rnd.random() < 0.6:  # one open shutter leaf
                    box(h[0] - 0.5, h[1], 0.02, h[0] - 0.02, h[3], 0.06, shutters)
            if rnd.random() < 0.4:
                ac_unit(x0 + 3.9, y0 + 0.4, 0.0)


def apartment(rnd, ox):
    bay, fh, n = TYPES["apartment"]
    # ground floor: car park / lobby openings between columns
    for b in range(n):
        x0 = ox + b * bay
        box(x0, 0, -0.3, x0 + 0.5, fh, 0.2, CONCRETE)
        box(x0 + 0.5, 0, -3.0, x0 + bay, fh - 0.4, -2.9, DARK)
        box(x0, fh - 0.4, -0.3, x0 + bay, fh, 0.2, CONCRETE)
    for f in (1, 2, 3):
        y0 = f * fh
        for b in range(n):
            x0 = ox + b * bay
            holes = [(x0 + 0.5, y0 + 0.9, x0 + 2.6, y0 + 2.4)]
            wall(x0, x0 + bay, y0, y0 + fh, WHITE, holes)
            window(*holes[0], recess=0.15, mullions=2)
            # window grille and a planter / AC ledge
            for k in range(8):
                x = holes[0][0] + 0.1 + k * 0.26
                box(x, holes[0][1], 0.05, x + 0.025, holes[0][3], 0.08, GRILLE)
            box(x0 + 0.3, y0 + 0.75, 0, x0 + bay - 0.3, y0 + 0.9, 0.55, CONCRETE)
            if rnd.random() < 0.55:
                ac_unit(x0 + 2.8, y0 + 0.9, 0.05)
        # balcony slab and railing across the repeat on every floor
        box(ox, y0 - 0.05, 0, ox + n * bay, y0 + 0.15, 1.1, CONCRETE)
        box(ox, y0 + 1.05, 1.0, ox + n * bay, y0 + 1.12, 1.06, ALU)  # handrail
        for k in range(int(n * bay / 0.12)):  # balusters
            x = ox + k * 0.12
            box(x, y0 + 0.15, 1.01, x + 0.02, y0 + 1.05, 1.04, ALU)


def office(rnd, ox):
    bay, fh, n = TYPES["office"]
    # ground floor: double-glazed lobby behind slim columns
    for b in range(n):
        x0 = ox + b * bay
        box(x0, 0.0, -0.6, x0 + bay, fh, -0.55, GLASS)
        box(x0, 0.0, -0.5, x0 + 0.08, fh, -0.4, ALU)
    box(ox, fh - 0.5, -0.4, ox + n * bay, fh, 0.3, SPANDREL)
    for f in (1, 2, 3):
        y0 = f * fh
        for b in range(n):
            x0 = ox + b * bay
            box(x0, y0, -0.1, x0 + bay, y0 + fh, -0.05, GLASS)
            box(x0, y0, -0.05, x0 + 0.06, y0 + fh, 0.12, ALU)  # mullion
        box(ox, y0 - 0.45, -0.05, ox + n * bay, y0 + 0.45, 0.0, SPANDREL)  # spandrel at the slab
        box(ox, y0 + 0.43, -0.05, ox + n * bay, y0 + 0.48, 0.06, ALU)  # transom


# ------------------------------------------------------------------ rendering

def setup():
    lightmap._gpu(sc)
    sc.cycles.samples = 96
    sc.cycles.max_bounces = 3
    sc.cycles.diffuse_bounces = 2
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("White")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    sc.world = w
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"


def camera(cx, cy, w, h, top=False):
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(w, h)
    cam.data.clip_end = 200
    if top:
        cam.location = B(cx, 60, cy)
        cam.rotation_euler = (0, 0, 0)  # Blender camera looks down -Z = three -y
    else:
        cam.location = B(cx, cy, 40)
        cam.rotation_euler = (math.pi / 2, 0, 0)  # looks along Blender +y = three -z, at the wall
    sc.camera = cam
    sc.render.resolution_percentage = 100
    if w >= h:
        sc.render.resolution_x, sc.render.resolution_y = 1024, max(1, round(1024 * h / w))
    else:
        sc.render.resolution_x, sc.render.resolution_y = max(1, round(1024 * w / h)), 1024
    return cam


def render(path):
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def render_mask(path):
    """Glass white, everything else black, no lighting."""
    white = bpy.data.materials.new("MaskW")
    black = bpy.data.materials.new("MaskB")
    for m, c in ((white, 1.0), (black, 0.0)):
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.remove(nt.nodes["Principled BSDF"])
        e = nt.nodes.new("ShaderNodeEmission")
        e.inputs["Color"].default_value = (c, c, c, 1)
        nt.links.new(e.outputs[0], nt.nodes["Material Output"].inputs["Surface"])
    saved = {}
    for o in sc.objects:
        if o.type == "MESH":
            saved[o.name] = o.data.materials[0]
            o.data.materials[0] = white if o.data.materials[0].get("glass") else black
    samples = sc.cycles.samples
    sc.cycles.samples = 8
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    render(path)
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    sc.cycles.samples = samples
    for o in sc.objects:
        if o.type == "MESH":
            o.data.materials[0] = saved[o.name]


def clear():
    for o in list(sc.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def facade(name, build):
    bay, fh, n = TYPES[name]
    W = bay * n
    rnd = random.Random(7)
    for ox in (-W, 0, W):  # neighbours either side, so the shadows wrap at the repeat
        build(rnd, ox)
    # the view: one repeat wide, ground floor + two typical floors tall (floor 3 is the wrap)
    camera(W / 2, 1.5 * fh, W, 3 * fh)
    render(os.path.join(OUT, f"facade-{name}.png"))
    render_mask(os.path.join(OUT, f"facade-{name}-mask.png"))
    clear()


def roof():
    """48 m of flat roof. Every piece is repeated in the neighbouring tiles, so it tiles without blending."""
    S = 48.0
    rnd = random.Random(3)
    taken = []

    def spot(w, d, gap=0.6):
        """A free w × d m place (tiles wrap), or None."""
        for _ in range(60):
            x, z = rnd.uniform(0, S), rnd.uniform(0, S)
            if all(abs((x + w / 2 - a - S / 2) % S - S / 2) > (w + aw) / 2 + gap or abs((z + d / 2 - b - S / 2) % S - S / 2) > (d + ad) / 2 + gap for a, b, aw, ad in taken):
                taken.append((x + w / 2, z + d / 2, w, d))
                return x, z
        return None

    pieces = []  # (x0, y0, z0, x1, y1, z1, material), or (x, y, z, r, h, material) for a tank
    for _ in range(3):  # stair / lift housing
        p = spot(5, 4)
        if p:
            pieces += [(p[0], 0, p[1], p[0] + 5, 2.6, p[1] + 4, CONCRETE), (p[0] - 0.1, 2.6, p[1] - 0.1, p[0] + 5.1, 2.8, p[1] + 4.1, CONCRETE)]
    for _ in range(5):  # water tanks on plinths
        p = spot(2.4, 2.4)
        if p:
            pieces += [(p[0], 0, p[1], p[0] + 2.4, 0.4, p[1] + 2.4, CONCRETE), (p[0] + 1.2, 1.3, p[1] + 1.2, 1.0, 1.8, TANK if rnd.random() < 0.6 else TANK_B)]
    for _ in range(9):  # condensing units, in rows
        n = rnd.randint(2, 5)
        p = spot(n * 1.4, 0.5)
        for k in range(n if p else 0):
            x = p[0] + k * 1.4
            pieces += [(x, 0, p[1], x + 0.9, 0.7, p[1] + 0.4, AC), (x + 0.15, 0.7, p[1] + 0.05, x + 0.75, 0.71, p[1] + 0.35, GRILLE)]
    for _ in range(9):  # patched waterproofing
        w, d = rnd.uniform(2, 7), rnd.uniform(2, 5)
        p = spot(w, d)
        if p:
            pieces.append((p[0], 0, p[1], p[0] + w, 0.01, p[1] + d, MEMBRANE))
    for k in range(8):  # joints between the screed bays
        a = k * 6.0
        pieces += [(a, 0, 0, a + 0.05, 0.004, S, MEMBRANE), (0, 0, a, S, 0.004, a + 0.05, MEMBRANE)]
    box(-S, -0.2, -S, 2 * S, 0, 2 * S, ROOF)
    for ox in (-S, 0, S):
        for oz in (-S, 0, S):
            for q in pieces:
                if len(q) == 7:
                    box(q[0] + ox, q[1], q[2] + oz, q[3] + ox, q[4], q[5] + oz, q[6])
                else:
                    cylinder(q[0] + ox, q[1], q[2] + oz, q[3], q[4], q[5])
    camera(S / 2, S / 2, S, S, top=True)
    sc.render.film_transparent = False
    render(os.path.join(OUT, "roof.png"))
    clear()


def ground_tex(name, build, size=6.0):
    """A size × size m patch of street surface seen from above (tiles: built 3 × 3)."""
    m = build()
    for ox in (-size, 0, size):
        for oz in (-size, 0, size):
            box(ox, -0.1, oz, ox + size, 0, oz + size, m)
    camera(size / 2, size / 2, size, size, top=True)
    render(os.path.join(OUT, f"{name}.png"))
    clear()


def asphalt_mat():
    """Dark asphalt: aggregate speckle, patches of newer and older surface."""
    m = bpy.data.materials.new("Asphalt")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Specular IOR Level"].default_value = 0.0
    coord = nt.nodes.new("ShaderNodeTexCoord")
    patch = nt.nodes.new("ShaderNodeTexNoise")
    patch.inputs["Scale"].default_value = 0.35
    patch.inputs["Detail"].default_value = 4
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 28
    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].color = (0.06, 0.06, 0.062, 1)
    ramp_p.color_ramp.elements[1].color = (0.09, 0.087, 0.084, 1)
    ramp_p.color_ramp.elements[0].position = 0.3
    ramp_p.color_ramp.elements[1].position = 0.75
    ramp_s = nt.nodes.new("ShaderNodeValToRGB")
    ramp_s.color_ramp.elements[0].position = 0.0
    ramp_s.color_ramp.elements[0].color = (2.2, 2.2, 2.2, 1)
    ramp_s.color_ramp.elements[1].position = 0.08
    ramp_s.color_ramp.elements[1].color = (1, 1, 1, 1)
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs[0].default_value = 1.0
    for n_ in (patch, vor):
        nt.links.new(coord.outputs["Object"], n_.inputs["Vector"])
    nt.links.new(patch.outputs["Fac"], ramp_p.inputs["Fac"])
    nt.links.new(vor.outputs["Distance"], ramp_s.inputs["Fac"])
    nt.links.new(ramp_p.outputs["Color"], mul.inputs[6])
    nt.links.new(ramp_s.outputs["Color"], mul.inputs[7])
    nt.links.new(mul.outputs[2], b.inputs["Base Color"])
    return m


def paving_mat():
    """Concrete pavers, 0.3 × 0.3 m in a running bond, a little stained."""
    m = bpy.data.materials.new("Pavers")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Specular IOR Level"].default_value = 0.0
    coord = nt.nodes.new("ShaderNodeTexCoord")
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Brick Width"].default_value = 0.3
    brick.inputs["Row Height"].default_value = 0.3
    brick.inputs["Mortar Size"].default_value = 0.008
    brick.inputs["Color1"].default_value = (0.42, 0.4, 0.37, 1)
    brick.inputs["Color2"].default_value = (0.5, 0.48, 0.45, 1)
    brick.inputs["Mortar"].default_value = (0.2, 0.19, 0.18, 1)
    stain = nt.nodes.new("ShaderNodeTexNoise")
    stain.inputs["Scale"].default_value = 0.6
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.7, 0.68, 0.66, 1)
    ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs[0].default_value = 1.0
    nt.links.new(coord.outputs["Object"], brick.inputs["Vector"])
    nt.links.new(coord.outputs["Object"], stain.inputs["Vector"])
    nt.links.new(stain.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(brick.outputs["Color"], mul.inputs[6])
    nt.links.new(ramp.outputs["Color"], mul.inputs[7])
    nt.links.new(mul.outputs[2], b.inputs["Base Color"])
    return m


def ground_cover():
    """12 m of rough ground (patchy grass, bare soil, gravel) from above with a low sun:
    the detail the 5 m/px map lacks near the camera. Its average is taken out when packed."""
    S = 12.0
    rnd = random.Random(5)
    m = bpy.data.materials.new("Soil")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Specular IOR Level"].default_value = 0.0
    b.inputs["Roughness"].default_value = 1.0
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.5
    noise.inputs["Detail"].default_value = 10
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.45
    ramp.color_ramp.elements[0].color = (0.16, 0.12, 0.08, 1)  # soil
    ramp.color_ramp.elements[1].position = 0.55
    ramp.color_ramp.elements[1].color = (0.1, 0.14, 0.05, 1)  # grass
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    # bump from the same noise, finer
    bump = nt.nodes.new("ShaderNodeBump")
    fine = nt.nodes.new("ShaderNodeTexNoise")
    fine.inputs["Scale"].default_value = 30
    bump.inputs["Strength"].default_value = 0.6
    nt.links.new(coord.outputs["Object"], fine.inputs["Vector"])
    nt.links.new(fine.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    blades = [mat(f"Blade{i}", c, 0.8) for i, c in enumerate([(0.12, 0.2, 0.05), (0.18, 0.24, 0.07), (0.22, 0.2, 0.08), (0.09, 0.15, 0.04)])]
    stone = mat("Gravel", (0.35, 0.33, 0.3), 0.9)
    for ox in (-S, 0, S):
        for oz in (-S, 0, S):
            box(ox, -0.1, oz, ox + S, 0, oz + S, m)
    # grass tufts where the noise is green: approximated by clustered tufts
    bm_by_mat = {id(x): (x, bmesh.new()) for x in blades}
    gravel = bmesh.new()
    r = random.Random(9)
    centres = [(r.uniform(0, S), r.uniform(0, S)) for _ in range(40)]
    for _ in range(9000):
        cx, cz = r.choice(centres)
        x, z = (cx + r.gauss(0, 1.1)) % S, (cz + r.gauss(0, 1.1)) % S
        h = r.uniform(0.08, 0.3)
        a = r.uniform(0, math.tau)
        tilt = r.uniform(-0.5, 0.5)
        _, bm = bm_by_mat[id(r.choice(blades))]
        for ox in (-S, 0, S):  # wrap so the tile repeats
            for oz in (-S, 0, S):
                bx, bz = x + ox, z + oz
                if -0.5 < bx < S + 0.5 and -0.5 < bz < S + 0.5:
                    v = [bm.verts.new(B(bx - 0.012 * math.cos(a), 0, bz - 0.012 * math.sin(a))),
                         bm.verts.new(B(bx + 0.012 * math.cos(a), 0, bz + 0.012 * math.sin(a))),
                         bm.verts.new(B(bx + tilt * h * math.sin(a), h, bz - tilt * h * math.cos(a)))]
                    bm.faces.new(v)
    for _ in range(2500):
        x, z = r.uniform(0, S), r.uniform(0, S)
        s_ = r.uniform(0.02, 0.06)
        ret = bmesh.ops.create_icosphere(gravel, subdivisions=1, radius=s_)
        bmesh.ops.scale(gravel, vec=(1, 1, 0.5), verts=ret["verts"])
        bmesh.ops.translate(gravel, vec=B(x, 0, z), verts=ret["verts"])
    for x, bm in list(bm_by_mat.values()) + [(stone, gravel)]:
        me = bpy.data.meshes.new("g")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(x)
        o = bpy.data.objects.new("g", me)
        sc.collection.objects.link(o)
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3.0
    sun.data.angle = math.radians(2)
    sun.rotation_euler = (math.radians(60), 0, math.radians(-70))
    sc.collection.objects.link(sun)
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.5
    camera(S / 2, S / 2, S, S, top=True)
    render(os.path.join(OUT, "ground-cover.png"))
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    clear()


setup()
ground_cover()
ground_tex("asphalt", asphalt_mat)
ground_tex("pavers", paving_mat)
facade("shophouse", shophouse)
facade("apartment", apartment)
facade("office", office)
roof()
print("city textures →", OUT)
