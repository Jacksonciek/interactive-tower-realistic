"""Quick look at an exported model: renders a .glb to PNG with Eevee.

blender -b --factory-startup -P blender/preview.py -- model.glb out.png  eye_x,eye_y,eye_z  look_x,look_y,look_z  [hide,names]
Positions are in three.js space (y up). Objects whose names start with any of
the comma-separated hide prefixes are hidden (e.g. Ceiling).
"""

import math
import sys

import bpy
from mathutils import Vector

a = sys.argv[sys.argv.index("--") + 1 :]
glb, out = a[0], a[1]
eye = [float(v) for v in a[2].split(",")]
look = [float(v) for v in a[3].split(",")]
hide = a[4].split(",") if len(a) > 4 else []


def B(x, y, z):
    return Vector((x, -z, y))


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
for o in bpy.context.scene.objects:
    if any(o.name.startswith(h) for h in hide if h):
        o.hide_render = True
        for c in o.children_recursive:
            c.hide_render = True

sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
sc.render.resolution_x, sc.render.resolution_y = 1100, 700
sc.render.filepath = out
w = bpy.data.worlds.new("w")
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.82, 0.9, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = 0.9
sc.world = w
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.lens = 24
sc.collection.objects.link(cam)
cam.location = B(*eye)
d = B(*look) - B(*eye)
cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
sc.camera = cam
bpy.ops.render.render(write_still=True)
print("rendered", out)
