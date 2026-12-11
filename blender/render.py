"""Photoreal renders of the exported models (Cycles, path traced, GPU when there is one).

blender -b --factory-startup -P blender/render.py -- <target> <out_dir> [samples] [scale%] [shots]

  tower                stills of the tower: LED media facade, OSM city, sunset
  pano-<unit>          one equirectangular 360° image per tour stop (blender/stops.json),
                       the unit placed at its floor in the tower, the city outside
  flyin-<unit>         the film of the flight from outside the tower, through the glazing,
                       to the unit's entry stop (frames; scripts/render-flyin.mjs makes the video)
  sky, ground          the site's sunset sky (equirect) and ground maps (top down)
  unit-a1|unit-premier ordinary stills of a unit

Everything is lit at sunset (MOOD=bluehour for the old tower look). Positions are
three.js space (x, y up, z), as in src/data/units.ts; DEVICE=CPU forces the CPU.
"""

import math
import os
import sys

import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
import lightmap  # noqa: E402  (GPU setup)
import city_osm  # noqa: E402  (Johor Bahru from the site's OpenStreetMap data)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
a = sys.argv[sys.argv.index("--") + 1 :]
TARGET, OUT = a[0], os.path.abspath(a[1])
SAMPLES = int(a[2]) if len(a) > 2 else 384
SCALE = int(a[3]) if len(a) > 3 else 100
ONLY = a[4].split(",") if len(a) > 4 else None  # optional: render just these shots
os.makedirs(OUT, exist_ok=True)


def B(x, y, z):
    return Vector((x, -z, y))


def hexc(h, a=1.0):
    h = h.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, a)


bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
lightmap._gpu(sc)
if os.environ.get("DEVICE"):
    sc.cycles.device = os.environ["DEVICE"]  # e.g. DEVICE=CPU to compare
sc.cycles.samples = SAMPLES
sc.cycles.use_adaptive_sampling = True
sc.cycles.adaptive_threshold = 0.01
sc.cycles.use_denoising = True
try:
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
except Exception:
    pass
sc.cycles.max_bounces = 10
sc.cycles.transparent_max_bounces = 16
sc.cycles.caustics_reflective = False
sc.cycles.caustics_refractive = False
sc.cycles.blur_glossy = 1.0
sc.render.resolution_x, sc.render.resolution_y = 1920, 1200
sc.render.resolution_percentage = SCALE
sc.render.image_settings.file_format = "JPEG"
sc.render.image_settings.quality = 92
try:
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    pass

# "pano-unit-a1" renders the 360° room views of unit-a1 for the site,
# "flyin-unit-a1" the film from outside the tower into that unit
PANO = TARGET.startswith("pano-")
FLYIN = TARGET.startswith("flyin-")
MODEL = TARGET[5:] if PANO else TARGET[6:] if FLYIN else TARGET
SITE = TARGET in ("ground", "sky")  # backdrops for the site, no model
if not SITE:
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "public", "models", f"{MODEL}.glb"))


# ---------------------------------------------------------------- helpers

def node_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree.nodes, m.node_tree.links


def sky_world(elevation_deg, rotation_deg, strength, tint=None, sun_disc=False):
    """Physical sky (Nishita / multiple scattering), optionally tinted."""
    w = bpy.data.worlds.new("Sky")
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    sky = nt.nodes.new("ShaderNodeTexSky")
    for t in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING"):
        try:
            sky.sky_type = t
            break
        except Exception:
            continue
    for k, v in (("sun_elevation", math.radians(elevation_deg)), ("sun_rotation", math.radians(rotation_deg)), ("sun_disc", sun_disc), ("altitude", 60.0), ("air_density", 1.0), ("dust_density", 2.0)):
        try:
            setattr(sky, k, v)
        except Exception:
            pass
    out = sky.outputs[0]
    if tint:
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1.0
        nt.links.new(out, mix.inputs[6])
        mix.inputs[7].default_value = tint
        out = mix.outputs[2]
    nt.links.new(out, bg.inputs["Color"])
    bg.inputs["Strength"].default_value = strength
    sc.world = w
    return w


def sun(direction_three, energy, color, angle_deg=1.5):
    l = bpy.data.lights.new("Sun", "SUN")
    l.energy = energy
    l.color = color
    l.angle = math.radians(angle_deg)
    o = bpy.data.objects.new("Sun", l)
    sc.collection.objects.link(o)
    d = B(*direction_three).normalized()
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return o


def camera(eye, look, fov_v_deg=50, name="Cam"):
    c = bpy.data.objects.get(name)
    if c is None:
        c = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        sc.collection.objects.link(c)
    c.data.sensor_fit = "VERTICAL"
    c.data.angle_y = math.radians(fov_v_deg)
    c.data.clip_start = 0.03
    c.data.clip_end = 20000
    c.location = B(*eye)
    c.rotation_euler = (B(*look) - B(*eye)).to_track_quat("-Z", "Y").to_euler()
    sc.camera = c
    return c


def render(name):
    if ONLY and not any(name.endswith("-" + o) for o in ONLY):
        return
    sc.render.filepath = os.path.join(OUT, name + ".jpg")
    bpy.ops.render.render(write_still=True)
    print("rendered", sc.render.filepath, flush=True)


def thin_glass(mat, tint=(0.92, 0.97, 0.98, 1)):
    """Thin architectural glass: see-through, Fresnel reflections, lets sun and sky in."""
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    tr.inputs[0].default_value = tint
    gl = nt.nodes.new("ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = 0.02
    fr = nt.nodes.new("ShaderNodeLayerWeight")
    fr.inputs["Blend"].default_value = 0.12
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(fr.outputs["Fresnel"], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(gl.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    try:
        mat.surface_render_method = "BLENDED"
    except Exception:
        pass


def mats(name):
    return [m for m in bpy.data.materials if m.name == name or m.name.startswith(name + ".")]


# ---------------------------------------------------------------- units

UNITS = {
    "unit-a1": dict(
        size=(4.4, 11.0), height=6.1, view_dir=(-1, 0, -1), sun_from=(-1.0, 0.22, -0.45), exposure=0.9,
        shots=[
            ("living", (3.2, 2.3, 5.0), (1.0, 0.6, 1.6)),
            ("living-lamp", (0.7, 1.6, 0.7), (3.4, 1.7, 4.0)),
            ("dining", (2.9, 1.65, 4.3), (1.0, 1.1, 8.0)),
        ],
    ),
    "unit-premier": dict(
        size=(12.6, 4.5), height=2.9, view_dir=(1, 0, 0), sun_from=(1.0, 0.2, 0.35), exposure=2.0,
        shots=[
            ("living", (6.3, 1.6, 4.0), (12.2, 1.2, 1.4)),
            ("kitchen", (7.4, 1.6, 1.4), (3.6, 1.1, 3.2)),
            ("bedroom", (9.95, 1.6, 4.1), (12.4, 1.2, 0.8)),
            ("entrance", (0.5, 1.6, 3.6), (6.0, 1.3, 3.0)),
        ],
    ),
}


def panorama(cx, cz, view_dir, image):
    """The view-1 photo on a cylinder outside the glazing: seen by the camera and
    through the glass, invisible to the lighting (the sky lights the room)."""
    r, arc = 40.0, math.pi * 1.1
    img = bpy.data.images.load(image)
    aspect = img.size[0] / img.size[1]
    h = r * arc / aspect
    centre = math.atan2(view_dir[0], view_dir[2])
    me = bpy.data.meshes.new("Panorama")
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new()
    n = 96
    cols = []
    for i in range(n + 1):
        t = centre - arc / 2 + arc * i / n
        x, z = cx + r * math.sin(t), cz + r * math.cos(t)
        cols.append((bm.verts.new(B(x, -h * 0.5 + h * 0.18, z)), bm.verts.new(B(x, h * 0.5 + h * 0.18, z)), i / n))
    for (a0, a1, u0), (b0, b1, u1) in zip(cols, cols[1:]):
        f = bm.faces.new((a0, b0, b1, a1))
        # seen from inside: mirror u
        for loop, (u, v) in zip(f.loops, ((1 - u0, 0), (1 - u1, 0), (1 - u1, 1), (1 - u0, 1))):
            loop[uv].uv = (u, v)
    bm.to_mesh(me)
    o = bpy.data.objects.new("Panorama", me)
    sc.collection.objects.link(o)
    m, nodes, links = node_mat("PanoramaMat")
    out = nodes.new("ShaderNodeOutputMaterial")
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = img
    em = nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 0.38
    links.new(tex.outputs[0], em.inputs[0])
    links.new(em.outputs[0], out.inputs["Surface"])
    o.data.materials.append(m)
    for k in ("visible_diffuse", "visible_glossy", "visible_shadow", "visible_volume_scatter"):
        setattr(o, k, False)
    return o


def do_unit(spec):
    w, d = spec["size"]
    for m in mats("Glass"):
        thin_glass(m)
    # dawn: lavender sky lit by a sun just over the horizon, plus the sun itself
    sky_world(5, 0, 3.0, tint=(1.0, 0.9, 0.95, 1))
    sun(spec["sun_from"], 5.0, (1.0, 0.72, 0.5), angle_deg=2.0)
    panorama(w / 2, d / 2, spec["view_dir"], os.path.join(ROOT, "public", "assets", "img", "view-1-2560.webp"))
    # A1 is glazed on two sides and two storeys tall: it needs less exposure than the deep Premier suite
    sc.view_settings.exposure = spec["exposure"]

    for name, eye, look in spec["shots"]:
        camera(eye, look, 52)
        render(f"{TARGET}-{name}")

    # the maquette the site opens on: no ceiling, glass off, from the glazed corner, on a light board
    for o in sc.objects:
        if o.name.startswith("Ceiling") or o.name == "Panorama":
            o.hide_render = True
            for c in o.children_recursive:
                c.hide_render = True
        if any(s.material and s.material.name.startswith(("Glass", "Sheer")) for s in o.material_slots):
            o.hide_render = True
    span = max(w, d)
    dist = (span * 1.05 + spec["height"]) * 1.25
    vx, _, vz = spec["view_dir"]
    dv = Vector((vx or 0.35, 0, vz or 0.35)).normalized()
    eye = (w / 2 + dv.x * dist * 0.74, dist * 0.66, d / 2 + dv.z * dist * 0.74)
    camera(eye, (w / 2, spec["height"] * 0.25, d / 2), 38)
    board = bpy.data.objects.new("Board", bpy.data.meshes.new("Board"))
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=60)
    bm.to_mesh(board.data)
    board.location = B(w / 2, -0.02, d / 2)
    m, nodes, links = node_mat("BoardMat")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = hexc("#e9e6e0")
    bsdf.inputs["Roughness"].default_value = 0.8
    links.new(bsdf.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
    board.data.materials.append(m)
    sc.collection.objects.link(board)
    sky_world(35, 0, 0.9, tint=(1.0, 0.97, 0.95, 1))
    sc.view_settings.exposure = -0.6
    render(f"{TARGET}-maquette")


# ---------------------------------------------------------------- tower

ZONE = {"quayside": "#d08a5c", "richmond": "#4fb3c4"}


def facade_images():
    """The site's LED animation (one frame) and the lit rooms behind it, as float images."""
    import json
    import facade_tex as FT

    spec = json.load(open(os.path.join(ROOT, "blender", "spec.json"), encoding="utf8"))
    led, rooms, W, H = FT.build(spec["levels"])
    imgs = []
    for name, arr in (("FacadeLED", led), ("FacadeRooms", rooms)):
        img = bpy.data.images.new(name, W, H, alpha=True, float_buffer=True)
        img.alpha_mode = "CHANNEL_PACKED"  # alpha is data (mesh cover / frame), not transparency
        img.pixels.foreach_set(arr.ravel())
        imgs.append(img)
    return imgs, FT


def facade_uvs(obj, FT):
    """Unroll the facade the way the site shader does: u round the perimeter, y up."""
    me = obj.data
    if me.users > 1:
        obj.data = me = me.copy()
    mw = obj.matrix_world
    rot = mw.to_3x3()
    img_uv = me.uv_layers.new(name="FacadeImg")
    m_uv = me.uv_layers.new(name="FacadeM")
    hx, hz = FT.TOWER_HALF
    for poly in me.polygons:
        n = (rot @ poly.normal).normalized()
        nx, nz = n.x, -n.y
        for li in poly.loop_indices:
            v = mw @ me.vertices[me.loops[li].vertex_index].co
            x, z, y = v.x, -v.y, v.z
            u = FT.perimeter_u(x, z, nx, nz, hx, hz)
            m_uv.data[li].uv = (u, y)
            img_uv.data[li].uv = ((u - FT.U0) / (FT.U_MAX - FT.U0), (y - FT.Y0) / (FT.Y1 - FT.Y0))


LED_K, ROOM_K = 2.6, 1.5


def led_facade(mat, imgs):
    """Glass curtain wall behind the LED media mesh: the site's animation on a grid of
    round LEDs every 0.7 m, lit rooms between the mullions, dark glass reflecting the sky."""
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new

    def mop(op, a=None, b=None):
        m = N("ShaderNodeMath")
        m.operation = op
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                m.inputs[i].default_value = v
            else:
                L(v, m.inputs[i])
        return m.outputs[0]

    def vmath(op, a, b=None):
        m = N("ShaderNodeVectorMath")
        m.operation = op
        L(a, m.inputs[0])
        if b is not None:
            m.inputs[1].default_value = b
        return m

    out = N("ShaderNodeOutputMaterial")
    uvi, uvm = N("ShaderNodeUVMap"), N("ShaderNodeUVMap")
    uvi.uv_map, uvm.uv_map = "FacadeImg", "FacadeM"
    tex = []
    for img in imgs:
        t = N("ShaderNodeTexImage")
        t.image, t.extension, t.interpolation = img, "EXTEND", "Linear"
        L(uvi.outputs["UV"], t.inputs["Vector"])
        tex.append(t)
    tl, tr = tex
    # round LEDs on a 0.7 m pitch
    cell = vmath("SUBTRACT", vmath("FRACTION", vmath("DIVIDE", uvm.outputs["UV"], (0.7, 0.7, 1)).outputs[0]).outputs[0], (0.5, 0.5, 0))
    rad = vmath("LENGTH", cell.outputs[0]).outputs["Value"]
    dot = N("ShaderNodeMapRange")
    dot.inputs["From Min"].default_value, dot.inputs["From Max"].default_value = 0.2, 0.3
    dot.inputs["To Min"].default_value, dot.inputs["To Max"].default_value = 1.0, 0.0
    L(rad, dot.inputs["Value"])
    # no mesh on roofs and soffits
    geo = N("ShaderNodeNewGeometry")
    sep = N("ShaderNodeSeparateXYZ")
    L(geo.outputs["Normal"], sep.inputs[0])
    wall = mop("LESS_THAN", mop("ABSOLUTE", sep.outputs["Z"]), 0.6)
    cover = mop("MULTIPLY", tl.outputs["Alpha"], wall)
    k = mop("MULTIPLY", mop("MULTIPLY", dot.outputs["Result"], cover), LED_K)
    led = N("ShaderNodeVectorMath")
    led.operation = "SCALE"
    L(tl.outputs["Color"], led.inputs[0])
    L(k, led.inputs["Scale"])
    rooms = vmath("SCALE", tr.outputs["Color"])
    rooms.inputs["Scale"].default_value = ROOM_K
    emit = N("ShaderNodeVectorMath")
    emit.operation = "ADD"
    L(led.outputs[0], emit.inputs[0])
    L(rooms.outputs[0], emit.inputs[1])
    bsdf = N("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = hexc("#070b10")
    bsdf.inputs["Emission Strength"].default_value = 1.0
    L(emit.outputs[0], bsdf.inputs["Emission Color"])
    # glass is smooth, the aluminium frames and spandrels less so; the mesh hides reflections
    L(mop("ADD", mop("MULTIPLY", tr.outputs["Alpha"], 0.35), 0.04), bsdf.inputs["Roughness"])
    L(mop("SUBTRACT", 0.6, mop("MULTIPLY", cover, 0.4)), bsdf.inputs["Specular IOR Level"])
    L(bsdf.outputs[0], out.inputs["Surface"])


# tower lighting: "sunset" (default) or "bluehour", e.g. MOOD=bluehour blender -b -P render.py -- tower ...
MOOD = os.environ.get("MOOD", "sunset")
SUNSET_ELEV, SUNSET_ROT, SUNSET_SKY, SUNSET_SUN, SUNSET_EXPOSURE = 2.5, 254, 0.35, 6.0, 0.0


def do_tower():
    bpy.context.view_layer.update()
    imgs, FT = facade_images()
    facade = mats("LED_Facade")
    for o in sc.objects:
        if o.type == "MESH" and any(m in facade for m in o.data.materials):
            facade_uvs(o, FT)
    for m in facade:
        led_facade(m, imgs)
    for m in mats("WarmGlass"):
        thin_glass(m, (1.0, 0.92, 0.82, 1))
    # AgX bleaches the saturated LED colours to lavender; PBR Neutral keeps them as on the site
    sc.view_settings.view_transform = "Khronos PBR Neutral"
    if MOOD == "sunset":
        # the sun low over the west, raking orange light across the city face, a pink-gold sky
        sky_world(SUNSET_ELEV, SUNSET_ROT, SUNSET_SKY)
        sun((-1.0, 0.07, 0.28), SUNSET_SUN, (1.0, 0.55, 0.28), angle_deg=1.0)
        sc.view_settings.exposure = SUNSET_EXPOSURE
    else:
        # blue hour: the sun a few degrees under the horizon, a deep blue sky
        sky_world(-2.5, 200, 1.1, tint=(0.35, 0.5, 1.0, 1))
        sun((-0.5, 0.6, 0.6), 0.08, (0.7, 0.8, 1.0))
        sc.view_settings.exposure = -0.3
    city_osm.build(window_lights=0.6 if MOOD == "sunset" else 1.6)
    sc.cycles.samples = min(SAMPLES, 256)
    # the developer's aerial: three-quarter view across the city, the strait behind
    camera((-300, 175, -385), (0, 92, 0), 28)
    render(f"{TARGET}-aerial")
    # from the street, looking up the facade
    camera((22, 1.7, -55), (0, 72, 0), 66)
    render(f"{TARGET}-street")
    # mid-height: the hotel floors with their facade
    camera((-150, 80, -170), (0, 85, 0), 30)
    render(f"{TARGET}-hotels")


# ---------------------------------------------------------------- 360° room views for the site

# where each unit sits in the tower (tower space, three.js axes, before the site's SITE_YAW): where its
# (0, 0) corner goes, its floor level, and how far it is turned about the vertical (radians, as three's
# rotation.y), so the city outside the glazing is the right way round and at the right height.
# Both follow the typical floor plans (src/data/floorPlans.ts), turned half round so their glazing faces out:
PLACE = {
    "unit-a1": (24.7, 123.9, 16.05, math.pi),  # Quayside level 20: unit 1, the corner on the Singapore-view side
    "unit-premier": (-8.6, 73.3, 2.09, math.pi),  # Richmond level 10: Premier Suite 25, its window in the west face (x = -21.2), towards the sunset
}


def placed(unit):
    """Unit space (three.js) → Blender world, as the unit sits in the tower."""
    ox, oy, oz, yaw = PLACE[unit]
    c, s = math.cos(yaw), math.sin(yaw)
    return lambda x, y, z: B(ox + x * c + z * s, oy + y, oz - x * s + z * c)


def place_unit(unit):
    """Turn and move the unit's model into the tower (yaw about three's y is a turn about Blender's z)."""
    from mathutils import Matrix

    _, _, _, yaw = PLACE[unit]
    m = Matrix.Translation(placed(unit)(0, 0, 0)) @ Matrix.Rotation(yaw, 4, "Z")
    for o in list(sc.objects):
        if o.parent is None:
            o.matrix_world = m @ o.matrix_world
PANO_EXPOSURE = {"unit-a1": 1.3, "unit-premier": 1.9}  # A1 faces away from the sunset sun (south-east corner): opened up
# the A1 bathroom (x 2.4 … 4.4, z 8.6 … 11, ceiling 2.77): two warm ceiling downlights
PANO_LAMPS = {"unit-a1": [("BathLampA", (3.0, 2.68, 9.4), 0.4, 60), ("BathLampB", (3.8, 2.68, 10.3), 0.4, 60)]}
# rooms away from the glazing get only lamp light: open the exposure as the eye would
PANO_STOP_EXPOSURE = {"unit-a1/bathroom": 0.9, "unit-premier/entrance": 3.0, "unit-premier/bathroom": 3.2}


def do_pano(unit):
    """One equirectangular image per tour stop (blender/stops.json, written by
    scripts/render-panos.mjs from src/data/units.ts), sunset, with the city outside.
    The image centre faces three.js +x and its right-hand side +z, the convention
    of three's equirectangular mapping, so the site can use it without rotation."""
    import json

    at = placed(unit)
    place_unit(unit)
    for m in mats("Glass"):
        thin_glass(m)
    sc.view_settings.view_transform = "AgX"
    sky_world(SUNSET_ELEV, SUNSET_ROT, SUNSET_SKY)
    sun((-1.0, 0.07, 0.28), SUNSET_SUN, (1.0, 0.55, 0.28), angle_deg=1.0)
    city_osm.build(window_lights=0.6 if MOOD == "sunset" else 1.6)
    # rooms without glazing get their own lamps (three.js position, size m, watts)
    for name, (lx, ly, lz), size, watts in PANO_LAMPS.get(unit, []):
        ld = bpy.data.lights.new(name, "AREA")
        ld.shape, ld.size, ld.energy = "DISK", size, watts
        ld.color = (1.0, 0.82, 0.62)
        lo = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo)
        lo.location = at(lx, ly, lz)  # area lights shine down -z: straight at the floor
        if os.environ.get("DEBUG_LAMPS"):
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            hit = sc.ray_cast(dg, lo.location, Vector((0, 0, -1)))
            up = sc.ray_cast(dg, lo.location, Vector((0, 0, 1)))
            print("LAMP", name, tuple(round(v, 2) for v in lo.location), "down", hit[0] and hit[4].name, round((hit[1] - lo.location).length, 2) if hit[0] else None, "up", up[0] and up[4].name, round((up[1] - lo.location).length, 2) if up[0] else None)
    sc.view_settings.exposure = PANO_EXPOSURE[unit]
    sc.render.resolution_x, sc.render.resolution_y = 4096, 2048
    cam = bpy.data.objects.new("Pano", bpy.data.cameras.new("Pano"))
    sc.collection.objects.link(cam)
    cam.data.type = "PANO"
    try:
        cam.data.panorama_type = "EQUIRECTANGULAR"
    except Exception:
        cam.data.cycles.panorama_type = "EQUIRECTANGULAR"
    cam.data.clip_start = 0.05
    cam.data.clip_end = 20000
    # looks along the unit's +x, z up: the image stays in the unit's own axes, as the site expects
    cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2 + PLACE[unit][3])
    sc.camera = cam
    stops = json.load(open(os.path.join(ROOT, "blender", "stops.json"), encoding="utf8"))[unit]
    for s in stops:
        ex, ey, ez = s["eye"]
        cam.location = at(ex, ey, ez)
        sc.view_settings.exposure = PANO_STOP_EXPOSURE.get(f"{unit}/{s['id']}", PANO_EXPOSURE[unit])
        render(f"{unit}-{s['id']}")


# ---------------------------------------------------------------- the flight into a unit

# per unit (as src/data/units.ts): the entry stop the film ends on, the room round it
# (x0, y0, z0, x1, y1, z1, unit space) and the way out through its glazing (unit space)
FLYIN_UNITS = {
    "unit-a1": dict(stop="living-2", room=(0, 0, 0, 4.55, 6.1, 11.1)),
    "unit-premier": dict(stop="window", room=(0, 0, 0, 12.6, 2.9, 4.5)),
}
FLYIN_FPS, FLYIN_SECONDS = 24, 3.6
# the camera starts this far out from the glass and this much higher, looking at the window
FLYIN_OUT, FLYIN_UP = 95.0, 16.0
# vertical lens: the tower camera's on the site (desktop, phone)
FLYIN_FOV = {"desktop": 38.0, "mobile": 50.0}
FLYIN_RES = {"desktop": (1280, 720), "mobile": (720, 1280)}


def cut_tower(lo, hi):
    """Open the tower where the unit sits: every tower face inside the box lo…hi
    (three.js space) goes, cut cleanly at the box, so the unit's own glazing shows."""
    bl = B(lo[0], lo[1], lo[2])
    bh = B(hi[0], hi[1], hi[2])
    mn = Vector((min(bl.x, bh.x), min(bl.y, bh.y), min(bl.z, bh.z)))
    mx = Vector((max(bl.x, bh.x), max(bl.y, bh.y), max(bl.z, bh.z)))
    for o in [o for o in sc.objects if o.type == "MESH" and o.get("tower")]:
        ws = [o.matrix_world @ Vector(c) for c in o.bound_box]
        if any(max(w[i] for w in ws) < mn[i] or min(w[i] for w in ws) > mx[i] for i in range(3)):
            continue
        if o.data.users > 1:
            o.data = o.data.copy()
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.transform(o.matrix_world)
        for i in range(3):
            for v, sign in ((mn[i], 1), (mx[i], -1)):
                no = Vector((0, 0, 0))
                no[i] = sign
                geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
                bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-4, plane_co=no * 0 + Vector([v if j == i else 0 for j in range(3)]), plane_no=no)
        inside = [f for f in bm.faces if all(mn[i] - 1e-3 <= f.calc_center_median()[i] <= mx[i] + 1e-3 for i in range(3))]
        bmesh.ops.delete(bm, geom=inside, context="FACES")
        bm.transform(o.matrix_world.inverted())
        bm.to_mesh(o.data)
        bm.free()


def do_flyin(unit):
    """The flight from out in front of the tower, through the unit's glazing, to its
    entry stop: one frame per file (OUT/flyin-<unit>-<variant>/0001.jpg …) and a
    JSON of the camera's start (tower space) for the site. The last frame is the view
    the entry 360° opens on, so the site cuts from the film to the room unseen."""
    import json

    variant = os.environ.get("VARIANT", "desktop")
    spec = FLYIN_UNITS[unit]
    stop = next(s for s in json.load(open(os.path.join(ROOT, "blender", "stops.json"), encoding="utf8"))[unit] if s["id"] == spec["stop"])
    if PLACE[unit][3]:
        sys.exit("flyin: the fly-in films predate the units' move to their floor-plan places (turned units "
                 "are not supported here); the site no longer plays them")
    ox, oy, oz, _ = PLACE[unit]
    # the unit at its floor, lit as for its 360°s
    for o in list(sc.objects):
        if o.parent is None:
            o.location += B(ox, oy, oz)
    for m in mats("Glass"):
        thin_glass(m)
    for name, (lx, ly, lz), size, watts in PANO_LAMPS.get(unit, []):
        ld = bpy.data.lights.new(name, "AREA")
        ld.shape, ld.size, ld.energy = "DISK", size, watts
        ld.color = (1.0, 0.82, 0.62)
        lo = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo)
        lo.location = B(lx + ox, ly + oy, lz + oz)
    # the tower round it, open where the unit is
    before = set(sc.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "public", "models", "tower.glb"))
    for o in set(sc.objects) - before:
        o["tower"] = True
    bpy.context.view_layer.update()
    imgs, FT = facade_images()
    facade = mats("LED_Facade")
    for o in sc.objects:
        if o.type == "MESH" and o.get("tower") and any(m in facade for m in o.data.materials):
            facade_uvs(o, FT)
    for m in facade:
        led_facade(m, imgs)
    for m in mats("WarmGlass"):
        thin_glass(m, (1.0, 0.92, 0.82, 1))
    x0, y0, z0, x1, y1, z1 = spec["room"]
    cut_tower((ox + x0 - 0.8, oy - 0.02, oz + z0 - 0.8), (ox + x1 + 0.8, oy + y1, oz + z1 + 0.8))
    sc.view_settings.view_transform = "AgX"
    sky_world(SUNSET_ELEV, SUNSET_ROT, SUNSET_SKY)
    sun((-1.0, 0.07, 0.28), SUNSET_SUN, (1.0, 0.55, 0.28), angle_deg=1.0)
    city_osm.build(window_lights=0.6)

    # the path (three.js tower space)
    V = lambda t: Vector(t)
    eye = V(stop["eye"]) + V((ox, oy, oz))
    view = (V(stop["look"]) - V(stop["eye"])).normalized()
    inward = Vector((view.x, 0, view.z)).normalized()
    window = eye - inward * 1.5
    start = eye - inward * FLYIN_OUT + Vector((0, FLYIN_UP, 0))
    p1 = start + (window - start) * 0.45
    p2 = eye - inward * 9.0
    final = eye + view * 40.0

    def bez(t):
        u = 1 - t
        return start * u**3 + p1 * 3 * u * u * t + p2 * 3 * u * t * t + eye * t**3

    def ease(u):  # a swoop in towards the glass, slowing into the room
        return 0.45 * (1 - (1 - u) ** 2) + 0.55 * u * u * (3 - 2 * u)

    fov = FLYIN_FOV[variant]
    sc.render.resolution_x, sc.render.resolution_y = FLYIN_RES[variant]
    cam = camera(tuple(start), tuple(window), fov)
    n = int(FLYIN_FPS * FLYIN_SECONDS)
    ex_out, ex_in = 0.0, PANO_STOP_EXPOSURE.get(f"{unit}/{stop['id']}", PANO_EXPOSURE[unit])
    folder = os.path.join(OUT, f"flyin-{unit}-{variant}")
    os.makedirs(folder, exist_ok=True)
    meta = dict(fps=FLYIN_FPS, frames=n, fov=fov, width=sc.render.resolution_x, height=sc.render.resolution_y,
                start=list(start), target=list(window), eye=list(eye), look=list(final))
    json.dump(meta, open(os.path.join(folder, "meta.json"), "w"), indent=1)
    sc.render.use_persistent_data = True  # only the camera moves: keep the scene on the GPU between frames
    only = {int(f) for f in os.environ["FRAMES"].split(",")} if os.environ.get("FRAMES") else None
    for f in range(1, n + 1):
        if only and f not in only:
            continue
        if os.environ.get("RESUME") and os.path.exists(os.path.join(folder, f"{f:04d}.jpg")):
            continue  # already rendered by a run that was stopped
        u = (f - 1) / (n - 1)
        t = ease(u)
        pos = bez(t)
        k = min(1.0, max(0.0, (t - 0.55) / 0.4))
        k = k * k * (3 - 2 * k)
        tgt = window.lerp(final, k)
        cam.location = B(*pos)
        cam.rotation_euler = (B(*tgt) - B(*pos)).to_track_quat("-Z", "Y").to_euler()
        # the eye adjusts to the room as the camera comes in
        sc.view_settings.exposure = ex_out + (ex_in - ex_out) * max(0.0, min(1.0, (t - 0.7) / 0.28))
        sc.render.filepath = os.path.join(folder, f"{f:04d}.jpg")
        bpy.ops.render.render(write_still=True)
        print("frame", f, "/", n, flush=True)


# ---------------------------------------------------------------- backdrops for the site

SUN_TOWER = (-1.0, 0.07, 0.28)  # the sunset sun in tower space (three.js axes)


def do_sky():
    """The sunset sky alone, equirectangular, in tower space (the site turns it by SITE_YAW)."""
    sc.view_settings.view_transform = "AgX"
    sky_world(SUNSET_ELEV, SUNSET_ROT, SUNSET_SKY, sun_disc=True)
    sc.view_settings.exposure = 0.0
    sc.render.resolution_x, sc.render.resolution_y = 4096, 2048
    cam = bpy.data.objects.new("Pano", bpy.data.cameras.new("Pano"))
    sc.collection.objects.link(cam)
    cam.data.type = "PANO"
    cam.data.panorama_type = "EQUIRECTANGULAR"
    cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
    sc.camera = cam
    sc.cycles.samples = 16
    render("sky")


def do_ground():
    """The mapped ground (land, parks, streets, the strait) seen straight down at sunset,
    in world axes, over the site's two map rectangles (src/scene/City.tsx). Buildings
    are left out: the site draws them in 3D. Image top = north (z0)."""
    city_osm.build(tower_space=False, with_buildings=False, street_lights=False)
    yaw = city_osm.SITE_YAW
    sx, sy, sz = SUN_TOWER
    sun((sx * math.cos(yaw) + sz * math.sin(yaw), sy, -sx * math.sin(yaw) + sz * math.cos(yaw)), SUNSET_SUN, (1.0, 0.55, 0.28), angle_deg=1.0)
    sky_world(SUNSET_ELEV, SUNSET_ROT + math.degrees(yaw), SUNSET_SKY)
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.exposure = 0.0
    sc.cycles.samples = 16
    cam = bpy.data.objects.new("Top", bpy.data.cameras.new("Top"))
    sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.clip_end = 20000
    sc.camera = cam
    for name, (x0, z0, w, d), res in (("ground-local", city_osm.LOCAL_RECT, (4096, 3072)), ("ground-region", city_osm.REGION_RECT, (2048, 1536))):
        sc.render.resolution_x, sc.render.resolution_y = res
        cam.data.ortho_scale = max(w, d)
        cam.location = B(x0 + w / 2, 8000, z0 + d / 2)
        cam.rotation_euler = (0, 0, 0)
        render(name)


if TARGET == "sky":
    do_sky()
elif TARGET == "ground":
    do_ground()
elif PANO:
    do_pano(MODEL)
elif FLYIN:
    do_flyin(MODEL)
elif TARGET == "tower":
    do_tower()
else:
    do_unit(UNITS[TARGET])
