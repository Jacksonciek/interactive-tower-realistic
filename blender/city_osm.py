"""Johor Bahru round the tower, built in Blender from the site's own map data
(public/assets/site/jbcc-site.json, OpenStreetMap via scripts/build-site.mjs):
the shoreline and the Johor Strait, parks, rivers, every building footprint
extruded to its height, the streets, the Causeway and the rail viaducts.

Coordinates in the JSON are world metres round the tower, +x east, +z south
(three.js axes). The tower itself is turned by SITE_YAW inside that world, so
`build(tower_space=True)` turns the whole city by -SITE_YAW to sit round a tower
or unit modelled in tower space; `tower_space=False` keeps world axes (the ground
textures for the site, which are sampled in world space).
"""

import json
import math
import os

import bmesh
import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE_YAW = math.radians(25.4)  # src/config.ts
LOCAL_RECT = (-10240.0, -7680.0, 20480.0, 15360.0)  # src/scene/City.tsx, x0 z0 width depth
REGION_RECT = (-81920.0, -61440.0, 163840.0, 122880.0)

ROAD_W = {"motorway": 22, "trunk": 18, "primary": 14, "secondary": 11, "tertiary": 9, "residential": 6, "unclassified": 6, "living_street": 5}
LIT_ROADS = {"motorway", "trunk", "primary", "secondary"}


def B(x, y, z):
    return Vector((x, -z, y))


def hexc(h, a=1.0):
    h = h.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return (*[c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb], a)


def _pts(p):
    out = []
    for i in range(0, len(p) - 1, 2):
        q = (p[i], p[i + 1])
        if not out or abs(q[0] - out[-1][0]) + abs(q[1] - out[-1][1]) > 0.05:
            out.append(q)
    if len(out) > 2 and abs(out[0][0] - out[-1][0]) + abs(out[0][1] - out[-1][1]) < 0.05:
        out.pop()
    return out


def _obj(name, bm, mat, parent):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    return o


def _mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree.nodes, m.node_tree.links


def _principled(name, colour, rough, emit=None, strength=0.0, bump=None):
    m, n, l = _mat(name)
    b = n.new("ShaderNodeBsdfPrincipled")
    b.inputs["Base Color"].default_value = hexc(colour) if isinstance(colour, str) else colour
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = hexc(emit)
        b.inputs["Emission Strength"].default_value = strength
    if bump:
        # fine ripples / grain so the surface catches the low sun
        tex = n.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = bump[0]
        tex.inputs["Detail"].default_value = 6.0
        bu = n.new("ShaderNodeBump")
        bu.inputs["Strength"].default_value = bump[1]
        l.new(tex.outputs["Fac"], bu.inputs["Height"])
        l.new(bu.outputs["Normal"], b.inputs["Normal"])
    l.new(b.outputs[0], n.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return m


def _varied(name, colours, rough, scale, detail=8.0):
    """Ground that is not one flat colour: patches of the given colours."""
    m, n, l = _mat(name)
    b = n.new("ShaderNodeBsdfPrincipled")
    b.inputs["Roughness"].default_value = rough
    tc = n.new("ShaderNodeTexCoord")
    noise = n.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    l.new(tc.outputs["Object"], noise.inputs["Vector"])
    ramp = n.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position, cr.elements[0].color = 0.35, hexc(colours[0])
    cr.elements[1].position, cr.elements[1].color = 0.65, hexc(colours[-1])
    for i, c in enumerate(colours[1:-1]):
        e = cr.elements.new(0.35 + 0.3 * (i + 1) / (len(colours) - 1))
        e.color = hexc(c)
    l.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    l.new(ramp.outputs["Color"], b.inputs["Base Color"])
    l.new(b.outputs[0], n.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return m


def _windows_image(size=512, metres=96.0, lit_share=0.22, seed=11):
    """Facade texture: 3 m bays, 3.6 m floors. RGB = light in the room, A = glass."""
    import numpy as np

    rng = np.random.default_rng(seed)
    px = size / metres
    a = np.zeros((size, size, 4), np.float32)
    for fy in range(int(metres / 3.6)):
        y0, y1 = int((fy * 3.6 + 0.95) * px), int((fy * 3.6 + 3.15) * px)
        for bx in range(int(metres / 3.0)):
            x0, x1 = int((bx * 3.0 + 0.3) * px), int((bx * 3.0 + 2.7) * px)
            a[y0:y1, x0:x1, 3] = 1.0
            r = rng.random()
            if r < lit_share:
                warm = rng.random() < 0.75
                col = (1.0, 0.64, 0.34) if warm else (0.82, 0.9, 1.0)
                v = rng.uniform(0.15, 1.0) ** 1.5
                a[y0:y1, x0:x1, :3] = [c * v for c in col]
    img = bpy.data.images.new("FacadeWindows", size, size, alpha=True, float_buffer=True)
    img.alpha_mode = "CHANNEL_PACKED"
    img.pixels.foreach_set(a.ravel())
    return img


def _building_material(lights):
    """Concrete, render, stone and glass towers; windows reflect the sky, some rooms lit."""
    m, n, l = _mat("CityBuilding")
    b = n.new("ShaderNodeBsdfPrincipled")
    tc = n.new("ShaderNodeTexCoord")
    seed = n.new("ShaderNodeAttribute")
    seed.attribute_type, seed.attribute_name = "GEOMETRY", "seed"
    # facade colour per building
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    cols = ["#c9c3b8", "#a9a59e", "#ddd6c8", "#8d8a86", "#b7a58c", "#e8e4dc", "#6f7a82", "#c4b49b"]
    cr = ramp.color_ramp
    cr.elements[0].color = hexc(cols[0])
    cr.elements[1].position, cr.elements[1].color = 0.999, hexc(cols[-1])
    for i, c in enumerate(cols[1:-1]):
        cr.elements.new((i + 1) / len(cols)).color = hexc(c)
    l.new(seed.outputs["Fac"], ramp.inputs["Fac"])
    # window grid: object space metres / 96, offset per building
    off = n.new("ShaderNodeVectorMath")
    off.operation = "MULTIPLY_ADD"
    l.new(tc.outputs["Object"], off.inputs[0])
    off.inputs[1].default_value = (1 / 96, 1 / 96, 1 / 96)
    sv = n.new("ShaderNodeVectorMath")
    sv.operation = "SCALE"
    l.new(seed.outputs["Vector"], sv.inputs[0])
    sv.inputs["Scale"].default_value = 37.0
    l.new(sv.outputs[0], off.inputs[2])
    tex = n.new("ShaderNodeTexImage")
    tex.image = _windows_image()
    tex.projection, tex.projection_blend, tex.interpolation = "BOX", 0.0, "Closest"
    l.new(off.outputs[0], tex.inputs["Vector"])
    # walls only: roofs are plain
    geo = n.new("ShaderNodeNewGeometry")
    sep = n.new("ShaderNodeSeparateXYZ")
    l.new(geo.outputs["Normal"], sep.inputs[0])
    wall = n.new("ShaderNodeMath")
    wall.operation = "LESS_THAN"
    wall.inputs[1].default_value = 0.5
    l.new(sep.outputs["Z"], wall.inputs[0])
    glass = n.new("ShaderNodeMath")
    glass.operation = "MULTIPLY"
    l.new(tex.outputs["Alpha"], glass.inputs[0])
    l.new(wall.outputs[0], glass.inputs[1])
    # glass: dark, smooth, reflective; wall: the facade colour, matt
    base = n.new("ShaderNodeMix")
    base.data_type = "RGBA"
    l.new(glass.outputs[0], base.inputs[0])
    l.new(ramp.outputs["Color"], base.inputs[6])
    base.inputs[7].default_value = hexc("#1b2329")
    l.new(base.outputs[2], b.inputs["Base Color"])
    rough = n.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value, rough.inputs["To Max"].default_value = 0.8, 0.06
    l.new(glass.outputs[0], rough.inputs["Value"])
    l.new(rough.outputs["Result"], b.inputs["Roughness"])
    # lit rooms
    k = n.new("ShaderNodeMath")
    k.operation = "MULTIPLY"
    l.new(wall.outputs[0], k.inputs[0])
    k.inputs[1].default_value = lights
    l.new(tex.outputs["Color"], b.inputs["Emission Color"])
    l.new(k.outputs[0], b.inputs["Emission Strength"])
    l.new(b.outputs[0], n.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return m


def _flat(name, rings, y, mat, parent):
    """Flat polygons. Blender's own ngon fill gets the long concave coastline wrong
    (it closed over the strait), so each ring is tessellated with polyfill first."""
    from mathutils.geometry import tessellate_polygon

    bm = bmesh.new()
    for p in rings:
        pts = _pts(p)
        if len(pts) < 3:
            continue
        tris = tessellate_polygon([[Vector((x, z, 0.0)) for x, z in pts]])
        vs = [bm.verts.new(B(x, y, z)) for x, z in pts]
        for a, b, c in tris:
            try:
                f = bm.faces.new((vs[a], vs[b], vs[c]))
            except ValueError:
                continue
            if f.normal.z < 0:
                f.normal_flip()
    return _obj(name, bm, mat, parent)


def _ribbons(name, lines, mat, parent, y=0.0, edge=None):
    """lines: (points, width, deck height). edge: width of a strip along both kerbs instead of the deck."""
    bm = bmesh.new()
    for pts, w, h, ramp_a, ramp_b in lines:
        n = len(pts)
        if n < 2:
            continue
        dist = [0.0]
        for i in range(1, n):
            dist.append(dist[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
        total = dist[-1] or 1.0
        rl = min(120.0, total / 2.2)

        def height(d):
            if not h:
                return 0.0
            k = 1.0
            if ramp_a:
                k = min(k, d / rl)
            if ramp_b:
                k = min(k, (total - d) / rl)
            k = max(0.0, min(1.0, k))
            return h * k * k * (3 - 2 * k)

        rows = []
        for i in range(n):
            ax, az = pts[max(0, i - 1)]
            bx, bz = pts[min(n - 1, i + 1)]
            dx, dz = bx - ax, bz - az
            ln = math.hypot(dx, dz) or 1.0
            nx, nz = -dz / ln, dx / ln
            x, z = pts[i]
            yy = y + height(dist[i])
            if edge:
                sides = ((w / 2, w / 2 - edge), (-w / 2 + edge, -w / 2))
            else:
                sides = ((w / 2, -w / 2),)
            rows.append([(bm.verts.new(B(x + nx * a, yy, z + nz * a)), bm.verts.new(B(x + nx * c, yy, z + nz * c))) for a, c in sides])
        for r0, r1 in zip(rows, rows[1:]):
            for (a0, b0), (a1, b1) in zip(r0, r1):
                try:
                    f = bm.faces.new((a0, a1, b1, b0))
                    if f.normal.z < 0:
                        f.normal_flip()
                except ValueError:
                    pass
    return _obj(name, bm, mat, parent)


def _line_list(items, width_of, height_of):
    key = lambda x, z: (round(x), round(z))
    ends = {}
    for it in items:
        if height_of(it):
            for i in (0, len(it["p"]) - 2):
                k = key(it["p"][i], it["p"][i + 1])
                ends[k] = ends.get(k, 0) + 1
    out = []
    for it in items:
        pts = _pts(it["p"]) if len(it["p"]) > 4 else [(it["p"][0], it["p"][1]), (it["p"][-2], it["p"][-1])]
        if len(pts) < 2:
            continue
        h = height_of(it)
        ra = bool(h) and ends.get(key(*pts[0]), 0) < 2
        rb = bool(h) and ends.get(key(*pts[-1]), 0) < 2
        out.append((pts, width_of(it), h, ra, rb))
    return out


PODIUM_HALF = (27.7 + 3.0, 19.45 + 3.0)  # the tower's plot in tower space, plus a margin


def _on_plot(pts):
    c, s_ = math.cos(SITE_YAW), math.sin(SITE_YAW)
    for x, z in pts:
        tx, tz = x * c - z * s_, x * s_ + z * c  # world → tower space
        if abs(tx) < PODIUM_HALF[0] and abs(tz) < PODIUM_HALF[1]:
            return True
    return False


def build(tower_space=True, reach=4200.0, window_lights=1.0, with_buildings=True, street_lights=True):
    """Adds the city to the scene; returns its root empty."""
    site = json.load(open(os.path.join(ROOT, "public", "assets", "site", "jbcc-site.json"), encoding="utf8"))
    root = bpy.data.objects.new("City", None)
    bpy.context.scene.collection.objects.link(root)
    if tower_space:
        root.rotation_euler.z = -SITE_YAW

    near = lambda p: any(math.hypot(p[i], p[i + 1]) < reach for i in range(0, len(p), 2))

    # the strait, region beyond the mapped coast, then the mapped land on top
    sea = _principled("Sea", "#1d4257", 0.07, bump=(0.35, 0.05))
    sea.node_tree.nodes["Principled BSDF"].inputs["IOR"].default_value = 1.33
    region = _varied("RegionLand", ["#3b4532", "#4a4b3b", "#565146"], 0.95, 0.0004)
    # built-up ground in town, greener scrub and lawns further out, in broad patches
    land = _varied("UrbanGround", ["#59614a", "#6b6a5a", "#7a7565", "#83806f"], 0.92, 0.0012, detail=3.0)
    green = _varied("Park", ["#2f4a22", "#3d5a2a", "#4b6631"], 0.95, 0.01)
    bare = _varied("BareEarth", ["#8a7558", "#9c8664", "#7a6a52"], 0.95, 0.01)
    asphalt = _principled("Asphalt", "#2d2f31", 0.85, bump=(2.0, 0.05))
    rail_m = _principled("RailDeck", "#4a4a48", 0.8)
    kerb = _principled("StreetLights", "#ffb46a", 0.6, emit="#ffa95c", strength=2.5)

    bpy.ops.mesh.primitive_plane_add(size=1, location=B(0, -3.0, 0))
    g = bpy.context.active_object
    g.name, g.scale = "Region", (REGION_RECT[2] * 1.2, REGION_RECT[3] * 1.2, 1)
    g.data.materials.append(region)
    g.parent = root
    bpy.ops.mesh.primitive_plane_add(size=1, location=B(0, -1.0, 0))
    s = bpy.context.active_object
    s.name, s.scale = "Strait", (LOCAL_RECT[2], LOCAL_RECT[3], 1)
    s.data.materials.append(sea)
    s.parent = root

    _flat("Land", site["land"], 0.0, land, root)
    _flat("Parks", [g_["p"] for g_ in site["green"] if near(g_["p"])], 0.06, green, root)
    _flat("Bare", [b_["p"] for b_ in site["bare"] if near(b_["p"])], 0.04, bare, root)
    _flat("InlandWater", [w["p"] for w in site["water"] if not w.get("line")], 0.1, sea, root)
    _ribbons("Rivers", _line_list([w for w in site["water"] if w.get("line")], lambda w: w.get("w", 10), lambda w: 0), sea, root, y=0.1)

    def road_w(r):
        base = max(6, ROAD_W.get(r["c"], 6) * 0.55) if r.get("o") and not r.get("l") else ROAD_W.get(r["c"], 6)
        if r.get("l"):
            return min(base, 8)
        return max(5, min(r["w"] * 3.4, base * 1.3)) if r.get("w") else base

    def road_h(r):
        return max(1, r.get("y", 1)) * 7 if r.get("b") or r.get("y", 0) > 0 else 0

    roads = [r for r in site["roads"] if r.get("y", 0) >= 0 and near(r["p"])]
    _ribbons("Roads", _line_list(roads, road_w, road_h), asphalt, root, y=0.15)
    if street_lights:
        _ribbons("RoadLights", _line_list([r for r in roads if r["c"] in LIT_ROADS], road_w, road_h), kerb, root, y=0.2, edge=0.35)
    rails = [r for r in site["rail"] if r.get("y", 0) >= 0 and near(r["p"])]
    _ribbons(
        "Rail",
        _line_list(rails, lambda r: 5 if r["c"] == "rail" else 7, lambda r: 13 if r.get("b") or r.get("y", 0) > 0 or r["c"] == "construction" else 0),
        rail_m,
        root,
        y=0.15,
    )

    if with_buildings:
        bm = bmesh.new()
        layer = bm.faces.layers.float.new("seed")
        for i, b in enumerate(site["buildings"]):
            pts = _pts(b["p"])
            if len(pts) < 3:
                continue
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            if math.hypot(cx, cz) > reach or _on_plot(pts):  # the tower stands on its own plot
                continue
            y0 = b.get("m", 0.0)
            y1 = max(b["h"], y0 + 2.0)
            ring = [B(x, 0, z) for x, z in pts]
            area = sum(a.x * c.y - c.x * a.y for a, c in zip(ring, ring[1:] + ring[:1]))
            if area < 0:  # counter-clockwise seen from above: walls face out, roof faces up
                ring.reverse()
            lo = [bm.verts.new((v.x, v.y, y0)) for v in ring]
            hi = [bm.verts.new((v.x, v.y, y1)) for v in ring]
            sd = (math.sin(i * 127.1 + 311.7) * 43758.5453) % 1.0
            faces = []
            try:
                faces.append(bm.faces.new(hi))
            except ValueError:
                pass
            for k in range(len(ring)):
                k2 = (k + 1) % len(ring)
                try:
                    faces.append(bm.faces.new((lo[k], lo[k2], hi[k2], hi[k])))
                except ValueError:
                    pass
            for f in faces:
                f[layer] = sd
        for f in bm.faces:
            f.smooth = False
        _obj("Buildings", bm, _building_material(window_lights), root)
    return root
