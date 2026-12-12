"""Baked daylight for the unit interiors (Cycles, GPU when there is one).

bake() gives every opaque, non-emissive, non-metal mesh a second UV map
("lightmap", exported as TEXCOORD_1), packs all of them into one atlas and bakes
the light that reaches each surface: sun and sky through the glazing, bounced
round the room, plus the glow of the lamps. Colour is left out (diffuse pass,
direct + indirect only), so the site multiplies it with the materials' own
textures: three.js material.lightMap on uv channel 1.

The atlas is saved as an 8-bit sRGB PNG scaled so its brightest 0.3 % clip;
the scale (times pi, since Cycles' diffuse pass is radiance for a white surface
and three's lightMap is irradiance) goes on the root object as the custom
property "lightMapIntensity", which reaches the site as userData.
"""

import math
import time

import bpy
import numpy as np
from mathutils import Vector


def _principled(m):
    return m.node_tree.nodes.get("Principled BSDF") if m and m.use_nodes else None


def _kind(o):
    """'bake' | 'skip' (lit live: metal, lamps) | 'hide' (glass: let the light through)."""
    kinds = set()
    for slot in o.material_slots:
        b = _principled(slot.material)
        if b is None:
            kinds.add("skip")
            continue
        alpha = b.inputs["Alpha"]
        if alpha.default_value < 0.99 or alpha.is_linked:
            kinds.add("hide" if alpha.default_value < 0.4 or not alpha.is_linked else "skip")
        elif b.inputs["Emission Strength"].default_value > 0 and max(b.inputs["Emission Color"].default_value[:3]) > 0:
            kinds.add("skip")
        elif b.inputs["Metallic"].default_value > 0.9:
            kinds.add("skip")
        else:
            kinds.add("bake")
    if "hide" in kinds:
        return "hide"
    return "bake" if kinds == {"bake"} else "skip"


def _gpu(scene):
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for t in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = t
                prefs.get_devices()
            except Exception:
                continue
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                scene.cycles.device = "GPU"
                print("lightmap: baking on", t, gpus[0].name)
                return
    except Exception as e:  # pragma: no cover
        print("lightmap: no GPU", e)
    scene.cycles.device = "CPU"


def daylight(sun_from, sun_strength=3.5, sun_angle=2.5, sky=(0.78, 0.86, 1.0), sky_strength=1.2, ground=(0.55, 0.52, 0.48), sun_color=(1.0, 0.94, 0.86)):
    """Sky (bright above, warm grey below the horizon) and a soft sun.
    sun_from: direction towards the sun in three space (x, y up, z)."""
    sc = bpy.context.scene
    w = bpy.data.worlds.new("Daylight")
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.46
    ramp.color_ramp.elements[0].color = (*ground, 1)
    ramp.color_ramp.elements[1].position = 0.56
    ramp.color_ramp.elements[1].color = (*sky, 1)
    mapr = nt.nodes.new("ShaderNodeMapRange")  # z (-1..1) -> 0..1
    mapr.inputs["From Min"].default_value = -1
    nt.links.new(coord.outputs["Generated"], sep.inputs[0])  # world: the view direction
    nt.links.new(sep.outputs["Z"], mapr.inputs["Value"])
    nt.links.new(mapr.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = sky_strength
    sc.world = w

    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = sun_strength
    sun.angle = math.radians(sun_angle)
    sun.color = sun_color
    o = bpy.data.objects.new("Sun", sun)
    sc.collection.objects.link(o)
    x, y, z = sun_from
    d = Vector((x, -z, y)).normalized()  # three -> Blender
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()  # light shines along -Z
    return o


def sunset(sun_from=(-1.0, 0.07, 0.28), elevation_deg=2.5, rotation_deg=254, sky_strength=0.35, sun_strength=6.0):
    """The site's sunset (as blender/render.py: SUNSET_*, SUN_TOWER): physical sky
    and a low orange sun. sun_from: direction towards the sun in three space."""
    sc = bpy.context.scene
    w = bpy.data.worlds.new("Sunset")
    w.use_nodes = True
    nt = w.node_tree
    sky = nt.nodes.new("ShaderNodeTexSky")
    for t in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING"):
        try:
            sky.sky_type = t
            break
        except Exception:
            continue
    for k, v in (("sun_elevation", math.radians(elevation_deg)), ("sun_rotation", math.radians(rotation_deg)), ("sun_disc", False), ("altitude", 60.0), ("air_density", 1.0), ("dust_density", 2.0)):
        try:
            setattr(sky, k, v)
        except Exception:
            pass
    nt.links.new(sky.outputs[0], nt.nodes["Background"].inputs["Color"])
    nt.nodes["Background"].inputs["Strength"].default_value = sky_strength
    sc.world = w
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = sun_strength
    sun.angle = math.radians(1.0)
    sun.color = (1.0, 0.55, 0.28)
    o = bpy.data.objects.new("Sun", sun)
    sc.collection.objects.link(o)
    x, y, z = sun_from
    o.rotation_euler = Vector((x, -z, y)).normalized().to_track_quat("Z", "Y").to_euler()
    return o


GROUPS = ("Ceiling", "Upper")


def _denoise(img, tmp_exr):
    """OIDN through the compositor (no render layers, so nothing is rendered)."""
    sc = bpy.context.scene
    tree = bpy.data.node_groups.new("LightmapDenoise", "CompositorNodeTree")
    sc.compositing_node_group = tree
    src = tree.nodes.new("CompositorNodeImage")
    src.image = img
    dn = tree.nodes.new("CompositorNodeDenoise")
    out = tree.nodes.new("NodeGroupOutput")
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    tree.links.new(src.outputs["Image"], dn.inputs["Image"])
    tree.links.new(dn.outputs["Image"], out.inputs[0])
    r = sc.render
    r.resolution_x, r.resolution_y = img.size
    r.resolution_percentage = 100
    r.use_compositing = True
    r.filepath = tmp_exr
    r.image_settings.file_format = "OPEN_EXR"
    r.image_settings.color_depth = "32"
    sc.view_settings.view_transform = "Standard"
    bpy.ops.render.render(write_still=True)
    res = bpy.data.images.load(tmp_exr)
    sc.compositing_node_group = None
    return res


def bake(out_png, root, size=2048, samples=512, margin=6, include=None, exclude=(), group_of=None):
    """include: which meshes may be baked (default all; the rest only cast light and shadow).
    exclude: material names never baked (they are replaced on the site, e.g. the LED facade).
    group_of: object -> the parent its baked meshes are joined under (default: GROUPS / root)."""
    t0 = time.time()
    log = lambda msg: print(f"lightmap [{time.time() - t0:6.1f}s] {msg}", flush=True)
    sc = bpy.context.scene
    vl = bpy.context.view_layer
    meshes = [o for o in sc.objects if o.type == "MESH" and (include is None or include(o))]

    # bevels etc. become real geometry, so the lightmap UVs cover what is exported
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    vl.objects.active = meshes[0]
    bpy.ops.object.convert(target="MESH")

    targets, hidden = [], []
    for o in meshes:
        k = _kind(o)
        if any(sl.material and sl.material.name.split(".")[0] in exclude for sl in o.material_slots):
            k = "skip"
        if k == "bake":
            targets.append(o)
        elif k == "hide":
            o.hide_render = True
            hidden.append(o)
    print(f"lightmap: {len(targets)} baked, {len(hidden)} glass hidden, {len(meshes) - len(targets) - len(hidden)} lit live")

    # one object per contract group (Ceiling, Upper, the rest): Cycles bakes it in
    # one pass instead of re-syncing the scene per object, and the site draws
    # one mesh per material instead of hundreds
    def _group_of(o):
        p = o.parent
        while p is not None:
            if p.name.split(".")[0] in GROUPS:
                return p
            p = p.parent
        return root

    by_group = {}
    for o in targets:
        by_group.setdefault((group_of or _group_of)(o), []).append(o)
    targets = []
    for g, objs in by_group.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        vl.objects.active = objs[0]
        bpy.ops.object.join()
        j = vl.objects.active
        mw = j.matrix_world.copy()
        j.parent = g
        j.matrix_world = mw
        j.name = f"{g.name}_Baked"
        targets.append(j)
    log(f"joined into {len(targets)} objects")

    for o in targets:
        uvs = o.data.uv_layers
        if not len(uvs):
            uvs.new(name="UVMap")
        lm = uvs.new(name="lightmap")
        uvs[0].active_render = True
        uvs.active = lm

    # one atlas for everything, texel density proportional to world size
    bpy.ops.object.select_all(action="DESELECT")
    for o in targets:
        o.select_set(True)
    vl.objects.active = targets[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    log("unwrapping")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    log("packing")
    bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=margin * 1.4 / size, shape_method="CONVEX")
    bpy.ops.object.mode_set(mode="OBJECT")

    img = bpy.data.images.new("Lightmap", size, size, alpha=False, float_buffer=True)
    nodes_added = []
    # normal maps are finer than a lightmap texel: they stay live, out of the bake
    unlinked = []
    for m in {s.material for o in targets for s in o.material_slots}:
        b = _principled(m)
        for l in list(b.inputs["Normal"].links):
            unlinked.append((m, l.from_socket, b.inputs["Normal"]))
            m.node_tree.links.remove(l)
    for m in {s.material for o in targets for s in o.material_slots}:
        n = m.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = img
        m.node_tree.nodes.active = n
        nodes_added.append((m, n))

    _gpu(sc)
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 8
    sc.cycles.diffuse_bounces = 5
    b = sc.render.bake
    b.use_pass_direct = True
    b.use_pass_indirect = True
    b.use_pass_color = False
    b.margin = margin
    b.margin_type = "EXTEND"
    log(f"baking {size}px, {samples} samples")
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=margin)

    for m, n in nodes_added:
        m.node_tree.nodes.remove(n)
    for m, a, b_ in unlinked:
        m.node_tree.links.new(a, b_)
    log("denoising")
    clean = _denoise(img, out_png.replace(".png", ".exr"))
    for o in hidden:
        o.hide_render = False

    # float -> 8-bit sRGB with an exposure scale
    px = np.empty(size * size * 4, dtype=np.float32)
    clean.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    rgb = px[:, :3]
    lum = rgb.max(axis=1)
    scale = float(np.percentile(lum[lum > 1e-4], 99.7)) if np.any(lum > 1e-4) else 1.0
    v = np.clip(rgb / scale, 0, 1)
    v = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055)
    out = bpy.data.images.new("LightmapLDR", size, size, alpha=False)
    out.colorspace_settings.name = "sRGB"
    o4 = np.ones((size * size, 4), dtype=np.float32)
    o4[:, :3] = v
    # byte images take display values when written raw: write through a Non-Color view
    out.colorspace_settings.name = "Non-Color"
    out.pixels.foreach_set(o4.ravel())
    out.filepath_raw = out_png
    out.file_format = "PNG"
    out.save()
    root["lightMapIntensity"] = round(scale * math.pi, 4)
    log(f"saved {out_png} (scale {scale:.4f})")
    bpy.data.images.remove(img)
    import os

    os.remove(clean.filepath_raw)
    return scale
