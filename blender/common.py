"""Shared helpers for the Blender model scripts (run headless, see scripts/build-models.mjs).

Everything is authored in three.js space so the numbers match the site's code:
+x east, +y up, +z south, metres. The glTF exporter's +Y-up conversion turns
Blender (x, y, z) into three (x, z, -y), so helpers map three → Blender with
B(x, y, z) = (x, -z, y).
"""

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector


def cli():
    """[out.glb, spec.json] after the -- separator."""
    a = sys.argv[sys.argv.index("--") + 1 :]
    spec = json.load(open(a[1], encoding="utf8")) if len(a) > 1 and os.path.exists(a[1]) else {}
    return a[0], spec


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def B(x, y, z):
    return Vector((x, -z, y))


# ---------------------------------------------------------------- materials

MATS = {}


def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb(hex_):
    h = hex_.lstrip("#")
    return tuple(_lin(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4))


def mat(name, color="#ffffff", rough=0.6, metal=0.0, emit=None, strength=1.0, alpha=1.0, image=None, tile=1.0, emit_image=False, detail=None, normal=None, nstrength=1.0):
    """Principled material. image = texture path (base colour, alpha if it has one);
    tile = metres per texture repeat for box/plane UVs.
    detail = greyscale texture multiplied with `color` (exported as baseColorFactor
    x texture); normal = tangent-space normal map at the same repeat."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb(color), 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*rgb(emit), 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    if image:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(image, check_existing=True)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if tex.image.alpha_mode != "NONE" and image.lower().endswith(".png"):
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            _blend(m)
        if emit_image:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = strength
    if detail and not image:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(detail, check_existing=True)
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        mul.inputs[6].default_value = (*rgb(color), 1)  # A
        nt.links.new(tex.outputs["Color"], mul.inputs[7])  # B
        nt.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
    if normal:
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = bpy.data.images.load(normal, check_existing=True)
        ntex.image.colorspace_settings.name = "Non-Color"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = nstrength
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
        _blend(m)
    m["tile"] = tile
    MATS[name] = m
    return m


def _blend(m):
    for attr, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
        if hasattr(m, attr):
            try:
                setattr(m, attr, val)
            except Exception:
                pass


# ---------------------------------------------------------------- objects


def link(obj, parent=None):
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def empty(name, pos=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None)
    o.location = B(*pos)
    return link(o, parent)


def _uv_box(bm, tile):
    """Planar UVs per face from its dominant axis, in metres / tile."""
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            co = l.vert.co
            if ax == 0:
                u, v = co.y, co.z
            elif ax == 1:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            l[uv].uv = (u / tile, v / tile)


def _finish(name, bm, material, parent, pos, rot=0.0, bevel=0.0, smooth=False):
    me = bpy.data.meshes.new(name)
    tile = material.get("tile", 1.0) if material else 1.0
    _uv_box(bm, tile)
    bm.to_mesh(me)
    bm.free()
    if material:
        me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    o.location = B(*pos)
    o.rotation_euler = (0, 0, rot)
    link(o, parent)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    if bevel > 0:
        md = o.modifiers.new("bevel", "BEVEL")
        md.width = bevel
        md.segments = 2
        md.limit_method = "ANGLE"
        md.harden_normals = False
    return o


def box(name, size, pos, material, parent=None, rot=0.0, bevel=0.0):
    """Axis box in three space: size = (w along x, h along y, d along z), pos = centre."""
    w, h, d = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((w, d, h)), verts=bm.verts)
    bm.normal_update()
    return _finish(name, bm, material, parent, pos, rot, bevel)


def cyl(name, radius, height, pos, material, parent=None, segs=24, radius2=None, smooth=True):
    """Upright cylinder / cone; pos = centre."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius if radius2 is None else radius2, depth=height)
    bm.normal_update()
    return _finish(name, bm, material, parent, pos, smooth=smooth)


def sphere(name, radius, pos, material, parent=None, scale=(1, 1, 1), segs=16):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=max(6, segs // 2), radius=radius)
    bmesh.ops.scale(bm, vec=Vector((scale[0], scale[2], scale[1])), verts=bm.verts)
    bm.normal_update()
    return _finish(name, bm, material, parent, pos, smooth=True)


def prism(name, pts, y0, y1, material, parent=None, pos=(0, 0, 0), caps=True):
    """Vertical extrusion of a polygon given in three x/z, from height y0 to y1."""
    bm = bmesh.new()
    bot = [bm.verts.new(B(x, y0, z)) for x, z in pts]
    top = [bm.verts.new(B(x, y1, z)) for x, z in pts]
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    if caps:
        bm.faces.new(list(reversed(bot)))
        bm.faces.new(top)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    return _finish(name, bm, material, parent, pos)


def plane(name, w, h, pos, material, parent=None, facing="+z", y_up=True):
    """Upright (or flat) textured quad, UVs 0..1. facing: the side it faces (three axes),
    "+z", "-z", "+x", "-x" for walls; "+y" / "-y" for floor / ceiling quads."""
    bm = bmesh.new()
    hw, hh = w / 2, h / 2
    if facing in ("+y", "-y"):
        corners = [(-hw, 0, hh), (hw, 0, hh), (hw, 0, -hh), (-hw, 0, -hh)]
    else:
        corners = [(-hw, -hh, 0), (hw, -hh, 0), (hw, hh, 0), (-hw, hh, 0)]
    vs = [bm.verts.new(B(*c)) for c in corners]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.verify()
    for l, (u, v) in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        l[uv].uv = (u, v)
    rot = {"+z": 0, "-z": math.pi, "+x": math.pi / 2, "-x": -math.pi / 2, "+y": 0, "-y": 0}[facing]
    if facing == "-y":
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.normal_update()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    o.location = B(*pos)
    o.rotation_euler = (0, 0, rot)
    return link(o, parent)


def image_size(path):
    img = bpy.data.images.load(path, check_existing=True)
    return img.size[0], img.size[1]


# ---------------------------------------------------------------- export


def export(out, draco=True):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_lights=False,
        export_cameras=False,
        export_extras=True,
        export_draco_mesh_compression_enable=draco,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=88,
    )
    print("exported", out)
