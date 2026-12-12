"""Textured trees for the city (public/models/trees.glb), instanced thousands of
times by src/scene/City.tsx: alpha-cut leaf cards, as real-time architectural
and game scenes do, so each tree is a few dozen triangles but reads as foliage.

1. The texture atlas (one material for every tree) is rendered here in Cycles:
     u 0.0-0.5          a cluster of leaves seen from the side, alpha cut out
     u 0.5-1, v .25-1   a palm frond seen from above
     u 0.5-1, v 0-.25   bark
2. Three meshes, origin at the foot of the trunk, ~1 m tall at scale 1:
     RainTree (umbrella canopy), RoundTree (dense crown), Palm.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import B, cli, export, reset  # noqa: E402

import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

OUT, _ = cli()
TEX = os.path.join(os.path.dirname(__file__), "textures")
ATLAS = os.path.join(TEX, "tree-atlas.png")
reset()
sc = bpy.context.scene

LEAF_TONES = [(0.07, 0.17, 0.04), (0.10, 0.22, 0.05), (0.06, 0.13, 0.04), (0.13, 0.24, 0.07), (0.16, 0.22, 0.06)]


# ------------------------------------------------------------------ 1. atlas

def _leaf_mats():
    out = []
    for i, c in enumerate(LEAF_TONES):
        m = bpy.data.materials.new(f"Leaf{i}")
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*c, 1)
        b.inputs["Roughness"].default_value = 0.55
        b.inputs["Subsurface Weight"].default_value = 0.15
        out.append(m)
    return out


def _quad(bm, centre, u, v):
    return bm.faces.new([bm.verts.new(centre + a * u + b * v) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


def _render(name, w, h, ortho):
    cam = bpy.data.objects.new(name + "Cam", bpy.data.cameras.new(name + "Cam"))
    sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = ortho
    cam.location = (0, -5, 0)
    cam.rotation_euler = (math.pi / 2, 0, 0)  # looks along +y at the x/z plane
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    path = os.path.join(TEX, f"_{name}.png")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def _clear_meshes():
    for o in [o for o in sc.objects if o.type == "MESH"]:
        bpy.data.objects.remove(o, do_unlink=True)


def build_atlas():
    import lightmap  # GPU setup

    lightmap._gpu(sc)
    sc.cycles.samples = 64
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("Atlas")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.55, 0.6, 0.7, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    sc.world = w
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3.0
    sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(50), 0, math.radians(20))  # from above and in front

    rnd = random.Random(5)
    mats = _leaf_mats()

    # leaf clump: twigs of small leaves with gaps between them, a ragged outline (a full
    # ball would show every card as a disc)
    bm = bmesh.new()
    twigs = [(Vector((0, 0, 0)), 0.42)] * 4
    for k in range(16):
        a = k / 16 * math.tau + rnd.uniform(-0.15, 0.15)
        d = rnd.uniform(0.35, 0.68)
        twigs.append((Vector((math.cos(a) * d, rnd.uniform(-0.3, 0.3), math.sin(a) * d * 0.95)), rnd.uniform(0.14, 0.27)))
    for _ in range(2600):
        c, r = twigs[rnd.randrange(len(twigs))]
        p = c + Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))) * r * 0.5
        if max(abs(p.x), abs(p.z)) > 0.93:
            continue
        a = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))).normalized()
        b = a.cross(Vector((0.3, 0.2, 1))).normalized()
        f = _quad(bm, p, a * 0.045, b * 0.022)
        f.material_index = rnd.randrange(len(mats))
    me = bpy.data.meshes.new("Cluster")
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    sc.collection.objects.link(bpy.data.objects.new("Cluster", me))
    leaf = _render("leaf", 512, 512, 2.0)
    _clear_meshes()

    # palm frond from above: a rib with leaflets swept forward, tapering at both ends
    bm = bmesh.new()
    frond_m = mats[3]
    for k in range(42):
        t = k / 41
        x = -0.92 + 1.84 * t
        ln = 0.42 * math.sin(math.pi * min(1.0, t * 1.15)) + 0.04
        for s in (-1, 1):
            d = Vector((0.45 + rnd.uniform(-0.15, 0.15), 0, s * 1.0)).normalized()
            f = _quad(bm, Vector((x, 0, 0)) + d * ln / 2, d * ln / 2, Vector((0.007, 0, 0)))
            f.material_index = 0
    f = _quad(bm, Vector((0, 0, 0)), Vector((0.92, 0, 0)), Vector((0, 0, 0.012)))
    me = bpy.data.meshes.new("Frond")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(frond_m)
    sc.collection.objects.link(bpy.data.objects.new("Frond", me))
    frond = _render("frond", 512, 384, 2.0)
    _clear_meshes()

    # compose the atlas (Blender pixel rows run bottom to top, as UV v does)
    def px(path, w, h):
        img = bpy.data.images.load(path)
        a = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(a)
        return a.reshape(h, w, 4)

    atlas = np.zeros((512, 1024, 4), dtype=np.float32)
    atlas[:, 0:512] = px(leaf, 512, 512)
    atlas[128:512, 512:1024] = px(frond, 512, 384)
    # empty pixels take the average leaf colour (else black bleeds into the edges in the
    # smaller mipmaps); their alpha stays just above 0, as WebP drops the colour at 0
    for x0 in (0, 512):
        part = atlas[:, x0:x0 + 512]
        solid = part[..., 3] > 0.9
        part[part[..., 3] < 0.5, :3] = part[solid, :3].mean(axis=0)
        part[..., 3] = np.maximum(part[..., 3], 0.02)
    nr = np.random.default_rng(3)
    streak = nr.random((1, 512)) * 0.5 + nr.random((128, 512)) * 0.2
    atlas[0:128, 512:1024, 0] = 0.07 + 0.05 * streak
    atlas[0:128, 512:1024, 1] = 0.05 + 0.035 * streak
    atlas[0:128, 512:1024, 2] = 0.035 + 0.025 * streak
    atlas[0:128, 512:1024, 3] = 1.0
    out = bpy.data.images.new("TreeAtlas", 1024, 512, alpha=True)
    out.pixels.foreach_set(atlas.ravel())
    out.filepath_raw = ATLAS
    out.file_format = "PNG"
    out.save()
    for p in (leaf, frond):
        os.remove(p)
    bpy.data.objects.remove(sun, do_unlink=True)


os.makedirs(TEX, exist_ok=True)
build_atlas()
for o in list(sc.objects):
    bpy.data.objects.remove(o, do_unlink=True)


# ------------------------------------------------------------------ 2. meshes

def tree_material():
    m = bpy.data.materials.new("TreeAtlas")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.8
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(ATLAS)
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], b.inputs["Alpha"])
    for attr, val in (("surface_render_method", "DITHERED"), ("blend_method", "CLIP")):
        if hasattr(m, attr):
            try:
                setattr(m, attr, val)
            except Exception:
                pass
    return m


MAT = tree_material()
LEAF_UV = ((0.0, 0.0), (0.5, 0.0), (0.5, 1.0), (0.0, 1.0))


def card(bm, uv, centre, u, v, uvs=LEAF_UV):
    f = _quad(bm, centre, u, v)
    for l, c in zip(f.loops, uvs):
        l[uv].uv = c


def trunk(bm, uv, h, r0, r1, segs=6, lean=(0.0, 0.0)):
    ring = []
    for k in (0, 1):
        z, r = (0.0, r0) if k == 0 else (h, r1)
        ring.append([bm.verts.new((lean[0] * k + r * math.cos(i / segs * math.tau), lean[1] * k + r * math.sin(i / segs * math.tau), z)) for i in range(segs)])
    for i in range(segs):
        j = (i + 1) % segs
        f = bm.faces.new((ring[0][i], ring[0][j], ring[1][j], ring[1][i]))
        for l, (a, b) in zip(f.loops, ((i, 0), (i + 1, 0), (i + 1, 1), (i, 1))):
            l[uv].uv = (0.5 + 0.5 * a / segs, 0.25 * b)
    return Vector((lean[0], lean[1], h))


def finish(name, bm, x):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MAT)
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    o.location = B(x, 0, 0)  # side by side in the file; the site reads each mesh on its own
    return o


def rain_tree():
    """~1 m tall: trunk to 0.55, umbrella canopy 0.6-1.0, ~1.4 m across."""
    rnd = random.Random(4)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    top = trunk(bm, uv, 0.6, 0.045, 0.026, lean=(0.03, 0.0))
    for i in range(30):  # upright cards at all angles through a flat dome
        a = i * 2.39996 + rnd.random() * 0.3
        d = 0.56 * math.sqrt((i + 0.5) / 30)
        c = Vector((top.x + math.cos(a) * d, top.y + math.sin(a) * d, 0.84 - d * d * 0.5 + rnd.uniform(-0.04, 0.04)))
        s = rnd.uniform(0.17, 0.25)
        t = a + math.pi / 2 + rnd.uniform(-0.9, 0.9)
        tilt = rnd.uniform(-0.7, 0.7)
        h = Vector((math.cos(t), math.sin(t), 0))
        v = (Vector((0, 0, 1)) * math.cos(tilt) + h.cross(Vector((0, 0, 1))) * math.sin(tilt))
        card(bm, uv, c, h * s, v * s * 0.72)
    for i in range(12):  # lying cards over the top, the canopy seen from the air
        a = i * 2.39996 + 1.0
        d = 0.48 * math.sqrt((i + 0.5) / 12)
        c = Vector((top.x + math.cos(a) * d, top.y + math.sin(a) * d, 0.95 - d * d * 0.55))
        u = Vector((math.cos(a), math.sin(a), -d * 0.8)).normalized()
        w = Vector((-math.sin(a), math.cos(a), rnd.uniform(-0.2, 0.2))).normalized()
        card(bm, uv, c, u * 0.24, w * 0.24)
    return finish("RainTree", bm, 0)


def round_tree():
    rnd = random.Random(9)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    trunk(bm, uv, 0.5, 0.035, 0.022)
    for i in range(26):  # cards at all angles over an upright ball
        z = 1 - 2 * (i + 0.5) / 26
        a = i * 2.39996
        q = math.sqrt(1 - z * z)
        n = Vector((math.cos(a) * q, math.sin(a) * q, z))
        c = Vector((0, 0, 0.66)) + Vector((n.x * 0.2, n.y * 0.2, n.z * 0.22))
        h = n.cross(Vector((0.2, 0.1, 1))).normalized()
        v = n.cross(h)
        v = (v + n * rnd.uniform(-0.8, 0.8)).normalized()
        card(bm, uv, c, h * 0.16, v * 0.16)
    return finish("RoundTree", bm, 3)


def palm():
    """Trunk to 0.88, nine fronds drooping from the crown, each bent in two."""
    rnd = random.Random(2)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    top = trunk(bm, uv, 0.88, 0.026, 0.019, segs=5, lean=(0.05, 0.02))
    for i in range(9):
        az = i / 9 * math.tau + rnd.random() * 0.3
        L = 0.42 + rnd.random() * 0.06
        side = Vector((-math.sin(az), math.cos(az), 0.0)) * 0.1
        pts = [top]
        for droop in (math.radians(-10 + rnd.random() * 15), math.radians(35 + rnd.random() * 20)):
            d = Vector((math.cos(az) * math.cos(droop), math.sin(az) * math.cos(droop), -math.sin(droop)))
            pts.append(pts[-1] + d * L / 2)
        for k in range(2):
            a, b = pts[k], pts[k + 1]
            vs = [bm.verts.new(a - side), bm.verts.new(b - side), bm.verts.new(b + side), bm.verts.new(a + side)]
            f = bm.faces.new(vs)
            u0, u1 = 0.5 + 0.25 * k, 0.75 + 0.25 * k
            for l, c in zip(f.loops, ((u0, 0.3), (u1, 0.3), (u1, 0.95), (u0, 0.95))):
                l[uv].uv = c
    return finish("Palm", bm, 6)


rain_tree()
round_tree()
palm()
export(OUT)
