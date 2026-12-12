"""Photoreal path-traced views of the city round the tower, for the live site.

blender -b --factory-startup -P blender/photo_city.py -- <out_dir> <samples> <job> [job ...]

  views      one image per camera in blender/city-views.json (view-<n>.jpg)
  tower      the tower alone from the same cameras, its LEDs off, cut out (tower-<n>.png):
             the site lights its live LEDs over it
  sky        the same sky, equirectangular, in tower space (sky.jpg)
  stand-ins  the city's shape the site projects the views on (city-near.glb, city-far.glb, trees.json)
  still      the site's opening view with the tower in it, to judge the look
  view:<n>, tower:<n>   just that one

Run through scripts/render-city-views.mjs (npm run city-views), which also makes the web
files. Views that exist already are skipped, so a stopped run carries on.

The tower is left out of the pictures (the site draws it live, with its LEDs and its
floors that open) but still shades, lights and is mirrored in the city.
"""

import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
args = sys.argv[sys.argv.index("--") + 1 :]
OUT, SAMPLES, JOBS = os.path.abspath(args[0]), int(args[1]), args[2:]
# render.py runs on import: "tower" sets up the tower, its LEDs and the plain city; shot "none" renders nothing
sys.argv = ["blender", "--", "tower", OUT, str(SAMPLES), "100", "none"]
import render as R  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import city_detail  # noqa: E402

sc = bpy.context.scene
REACH = 1300.0
YAW = R.city_osm.SITE_YAW

# evening sun, 10 degrees up in the west-north-west (Johor Bahru in June), tower space, three.js axes;
# src/scene/sunset.ts has the same direction
SUN_H, SUN_ELEV = (-0.664, -0.747), 10.0
HAZE = (0.80, 0.50, 0.36)  # colour of the far distance
CLEAR = 9000.0  # metres over which the haze takes 63 %


def to_tower(x, y, z):
    """World (the site's axes) -> tower space."""
    c, s = math.cos(YAW), math.sin(YAW)
    return (x * c - z * s, y, x * s + z * c)


def light():
    for o in list(sc.objects):
        if o.type == "LIGHT":
            bpy.data.objects.remove(o)
    k = math.hypot(*SUN_H)
    e = math.radians(SUN_ELEV)
    R.sun((SUN_H[0] / k * math.cos(e), math.sin(e), SUN_H[1] / k * math.cos(e)), 8.0, (1.0, 0.60, 0.32), angle_deg=0.7)
    strength = 0.2
    # Blender's sky measures the sun clockwise from +y (north here: three's -z)
    R.sky_world(SUN_ELEV, math.degrees(math.atan2(SUN_H[0], -SUN_H[1])) % 360, strength)
    nt = sc.world.node_tree
    N, L = nt.nodes.new, nt.links.new
    bg = nt.nodes["Background"]
    sky = bg.inputs["Color"].links[0].from_socket
    sep = N("ShaderNodeSeparateXYZ")
    L(N("ShaderNodeTexCoord").outputs["Generated"], sep.inputs[0])
    M = lambda op, *v: city_detail._math(N, L, op, *v)

    def smooth(v, a, b, c, d):
        r = N("ShaderNodeMapRange")
        r.interpolation_type = "SMOOTHSTEP"
        L(v, r.inputs["Value"])
        for key, x in zip(("From Min", "From Max", "To Min", "To Max"), (a, b, c, d)):
            r.inputs[key].default_value = x
        return r.outputs["Result"]

    def blend(k, a, b):
        m = N("ShaderNodeMix")
        m.data_type = "RGBA"
        L(k, m.inputs[0])
        for sock, v in ((m.inputs[6], a), (m.inputs[7], b)):
            if isinstance(v, tuple):
                sock.default_value = v
            else:
                L(v, sock)
        return m.outputs[2]

    # a layer of cloud: noise on a plane overhead, lit from below by the sun
    z = M("ADD", M("MAXIMUM", sep.outputs["Z"], 0.0), 0.12)
    at = N("ShaderNodeCombineXYZ")
    L(M("DIVIDE", sep.outputs["X"], z), at.inputs[0])
    L(M("MULTIPLY", M("DIVIDE", sep.outputs["Y"], z), 1.7), at.inputs[1])
    n = N("ShaderNodeTexNoise")
    for key, v in (("Scale", 0.75), ("Detail", 10.0), ("Roughness", 0.58), ("Distortion", 0.5)):
        n.inputs[key].default_value = v
    L(at.outputs[0], n.inputs["Vector"])
    tone = N("ShaderNodeValToRGB")
    e0, e1 = tone.color_ramp.elements
    e0.position, e0.color = 0.5, (5.2, 2.5, 1.5, 1)
    e1.position, e1.color = 0.8, (1.9, 1.0, 0.95, 1)
    L(n.outputs["Fac"], tone.inputs[0])
    cloudy = blend(smooth(n.outputs["Fac"], 0.44, 0.66, 0.0, 0.8), sky, tone.outputs["Color"])
    # and the haze along the horizon
    L(blend(smooth(sep.outputs["Z"], 0.0, 0.11, 1.0, 0.0), cloudy, tuple(c / strength for c in HAZE) + (1,)), bg.inputs["Color"])


def haze():
    """Distance fades every surface to the horizon's colour. For the camera only: a real
    volume would swallow the low sun."""
    for m in bpy.data.materials:
        if not m.use_nodes or not m.users:
            continue
        nt = m.node_tree
        for out in [x for x in nt.nodes if x.type == "OUTPUT_MATERIAL" and x.inputs["Surface"].is_linked]:
            src = out.inputs["Surface"].links[0].from_socket
            N, L = nt.nodes.new, nt.links.new
            lp = N("ShaderNodeLightPath")
            k = city_detail._math(N, L, "SUBTRACT", 1.0, city_detail._math(N, L, "EXPONENT", city_detail._math(N, L, "DIVIDE", lp.outputs["Ray Length"], -CLEAR)))
            em = N("ShaderNodeEmission")
            em.inputs[0].default_value = (*HAZE, 1)
            mix = N("ShaderNodeMixShader")
            L(city_detail._math(N, L, "MULTIPLY", k, lp.outputs["Is Camera Ray"]), mix.inputs[0])
            L(src, mix.inputs[1])
            L(em.outputs[0], mix.inputs[2])
            L(mix.outputs[0], out.inputs["Surface"])


def water():
    nt = bpy.data.materials["Sea"].node_tree
    pos = nt.nodes.new("ShaderNodeNewGeometry")
    for n in nt.nodes:
        if n.type == "BSDF_PRINCIPLED":
            n.inputs["Roughness"].default_value = 0.13
        elif n.type == "BUMP":
            n.inputs["Strength"].default_value, n.inputs["Distance"].default_value = 0.5, 0.6
        elif n.type == "TEX_NOISE":
            n.inputs["Scale"].default_value = 0.25
            nt.links.new(pos.outputs["Position"], n.inputs["Vector"])


def curtain_glass():
    """Coated facade glass: each pane mirrors the evening sky at its own slight angle,
    in front of the rooms and the LEDs. Slab edges are bronze-grey aluminium."""
    for m in R.mats("LED_Facade"):
        nt = m.node_tree
        N, L = nt.nodes.new, nt.links.new
        body = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        to = [l.to_socket for l in body.outputs[0].links]
        uv = N("ShaderNodeUVMap")
        uv.uv_map = "FacadeM"
        pane = N("ShaderNodeVectorMath")
        pane.operation = "DIVIDE"
        L(uv.outputs[0], pane.inputs[0])
        pane.inputs[1].default_value = (1.5, 4.6, 1)
        ids, frac = N("ShaderNodeVectorMath"), N("ShaderNodeVectorMath")
        ids.operation, frac.operation = "FLOOR", "FRACTION"
        L(pane.outputs[0], ids.inputs[0])
        L(pane.outputs[0], frac.inputs[0])
        rnd = N("ShaderNodeTexWhiteNoise")
        rnd.noise_dimensions = "2D"
        L(ids.outputs[0], rnd.inputs["Vector"])
        # pane tilt, and a soft bulge as insulated glass has
        tilt = N("ShaderNodeVectorMath")
        tilt.operation = "MULTIPLY_ADD"
        L(rnd.outputs["Color"], tilt.inputs[0])
        tilt.inputs[1].default_value, tilt.inputs[2].default_value = (0.05,) * 3, (-0.025,) * 3
        wob = N("ShaderNodeTexNoise")
        wob.inputs["Scale"].default_value = 0.6
        L(N("ShaderNodeNewGeometry").outputs["Position"], wob.inputs["Vector"])
        bump = N("ShaderNodeBump")
        bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 0.15, 0.05
        L(wob.outputs["Fac"], bump.inputs["Height"])
        nrm = N("ShaderNodeVectorMath")
        L(bump.outputs["Normal"], nrm.inputs[0])
        L(tilt.outputs[0], nrm.inputs[1])
        mirror = N("ShaderNodeBsdfGlossy")
        mirror.inputs["Roughness"].default_value = 0.02
        mirror.inputs["Color"].default_value = (0.82, 0.93, 1.0, 1)
        L(nrm.outputs[0], mirror.inputs["Normal"])
        fres = N("ShaderNodeLayerWeight")
        fres.inputs["Blend"].default_value = 0.35
        M = lambda op, *v: city_detail._math(N, L, op, *v)
        sep = N("ShaderNodeSeparateXYZ")
        L(frac.outputs[0], sep.inputs[0])
        glass = M("MULTIPLY", M("GREATER_THAN", sep.outputs["X"], 0.05), M("GREATER_THAN", sep.outputs["Y"], 0.11))
        k = M("MULTIPLY", M("MINIMUM", M("ADD", 0.30, M("ADD", fres.outputs["Fresnel"], M("MULTIPLY", rnd.outputs["Value"], 0.12))), 0.95), M("ADD", 0.15, M("MULTIPLY", glass, 0.85)))
        mix = N("ShaderNodeMixShader")
        L(k, mix.inputs[0])
        L(body.outputs[0], mix.inputs[1])
        L(mirror.outputs[0], mix.inputs[2])
        for t in to:
            L(mix.outputs[0], t)
    for m in R.mats("Slab"):
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                for l in list(n.inputs["Base Color"].links) + list(n.inputs["Emission Color"].links):
                    m.node_tree.links.remove(l)
                n.inputs["Base Color"].default_value = R.hexc("#8c857c")
                n.inputs["Emission Strength"].default_value = 0.0
                n.inputs["Metallic"].default_value, n.inputs["Roughness"].default_value = 0.8, 0.4


def grade():
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Punchy"
    sc.view_settings.exposure = 0.35
    sc.cycles.samples = SAMPLES
    sc.cycles.max_bounces, sc.cycles.transparent_max_bounces = 6, 12
    sc.cycles.sample_clamp_indirect = 4
    sc.cycles.denoising_use_gpu = True
    sc.render.use_persistent_data = True  # the city goes to the graphics card once
    sc.render.image_settings.quality = 95


spec = json.load(open(os.path.join(HERE, "city-views.json"), encoding="utf8"))


def parents(o):
    while o:
        yield o
        o = o.parent


def shot(name, pos, target, fov, res, tower):
    path = os.path.join(OUT, name + (".png" if name.startswith("tower") else ".jpg"))
    if os.path.exists(path) and not name.startswith("still"):
        return
    for o in sc.objects:
        if o.type == "MESH" and is_tower(o):
            o.visible_camera = tower
    sc.render.resolution_x, sc.render.resolution_y = res
    cam = R.camera(to_tower(*pos), to_tower(*target), fov)
    cam.data.clip_start, cam.data.clip_end = 1.0, 200000
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("rendered", name, flush=True)


def stand_ins():
    """The shapes the views are projected on, in world axes."""
    def mesh(name, verts, faces):
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], faces)
        me.validate()
        o = bpy.data.objects.new(name, me)
        sc.collection.objects.link(o)
        return o

    v, f = [], []
    for ring, y0, h in city_detail.build.blocks:
        n, i = len(ring), len(v)
        v += [(x, y, y0) for x, y in ring] + [(x, y, h) for x, y in ring]
        f += [(i + k, i + (k + 1) % n, i + n + (k + 1) % n, i + n + k) for k in range(n)]
    near = [mesh("NearWalls", v, f)]

    def copy(name):
        src = bpy.data.objects[name]
        o = bpy.data.objects.new("S_" + name, src.data.copy())
        sc.collection.objects.link(o)
        o.data.materials.clear()
        for k in [a.name for a in o.data.attributes if not a.is_internal and a.name not in ("position",) and not a.is_required]:
            o.data.attributes.remove(o.data.attributes[k])
        o.location = src.location
        o.scale = src.scale
        return o

    near += [copy(n) for n in ("RoofDecks", "TileRoofs", "Gables")]
    far = [copy(n) for n in ("Buildings", "Land", "Strait", "Roads", "Rail")]
    for name, objs, bits in (("city-near", near, 16), ("city-far", far, 16)):
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        bpy.ops.export_scene.gltf(
            filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", use_selection=True, export_yup=True, export_normals=False, export_texcoords=False,
            export_materials="NONE", export_apply=True, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=bits,
        )
        print("stand-in", name, len(bpy.context.view_layer.objects.active.data.polygons), "faces", flush=True)
        bpy.data.objects.remove(bpy.context.view_layer.objects.active)
    trees = [[round(x, 1), round(-y, 1), round(z, 1), round(s, 2), k] for x, y, z, s, k in city_detail.build.trees]
    json.dump(trees, open(os.path.join(OUT, "trees.json"), "w"), separators=(",", ":"))


def is_tower(o):
    return any(p.name.startswith("Floor_") for p in parents(o))


def tower_only():
    """The tower's floors with the LEDs off; whatever stands in front of them cuts them out."""
    for o in sc.objects:
        if o.type in ("MESH", "EMPTY"):
            o.is_holdout = not is_tower(o)
            if is_tower(o):
                o.visible_camera = True
    for m in R.mats("LED_Facade"):
        for n in bpy.data.materials[m if isinstance(m, str) else m.name].node_tree.nodes:
            if n.type == "MATH" and n.operation == "MULTIPLY" and abs(n.inputs[1].default_value - R.LED_K) < 1e-6:
                n.inputs[1].default_value = 0.0
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"


root = bpy.data.objects["City"]
city_detail.build(root, reach=REACH)
for name in ("RoadLights", "Region"):
    if name in bpy.data.objects:
        bpy.data.objects[name].hide_render = True
light()
water()
curtain_glass()
haze()
grade()

for job in JOBS:
    if job == "still":
        shot("still", (-236.8, 150.0, -335.3), spec["target"], 38, (1920, 1080), True)
    elif job == "stand-ins":
        stand_ins()
    elif job == "sky":
        shown = [o for o in sc.objects if o.type != "CAMERA" and not o.hide_render]
        for o in shown:
            o.hide_render = True
        cam = bpy.data.objects.new("Pano", bpy.data.cameras.new("Pano"))
        sc.collection.objects.link(cam)
        cam.data.type, cam.data.panorama_type = "PANO", "EQUIRECTANGULAR"
        cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
        sc.camera = cam
        sc.render.resolution_x, sc.render.resolution_y = 4096, 2048
        sc.cycles.samples = 8
        sc.render.filepath = os.path.join(OUT, "sky.jpg")
        bpy.ops.render.render(write_still=True)
        for o in shown:
            o.hide_render = False
        sc.cycles.samples = SAMPLES
    else:
        close = spec["close"]
        which = [int(job.split(":")[1])] if ":" in job else range(close["from"] if job == "tower" else len(spec["views"]))
        if job.startswith("tower"):  # from here on only tower jobs: it leaves the scene changed
            tower_only()
            for i in which:
                shot(f"tower-{i:03d}", spec["views"][i], spec["target"], spec["tower"]["fov"], spec["tower"]["size"], True)
            continue
        for i in which:
            at = close if i >= close["from"] else spec
            if i >= spec["flight"]["from"]:  # on the way down from the clouds
                at = {"target": spec["flight"]["targets"][i - spec["flight"]["from"]], "fov": spec["flight"]["fov"]}
            shot(f"view-{i:03d}", spec["views"][i], at["target"], at["fov"], spec["size"], False)
