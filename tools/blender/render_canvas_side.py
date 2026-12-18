import bpy, math
from pathlib import Path
from mathutils import Vector
ROOT = Path(r"d:\dev\futurewarriors")
bpy.ops.wm.open_mainfile(filepath=str(ROOT / "tools" / "blender" / "boot_canvas.blend"))
for o in list(bpy.data.objects):
    if o.type == "CAMERA":
        bpy.data.objects.remove(o, do_unlink=True)
cam_data = bpy.data.cameras.new("SideCam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = 0.35
cam = bpy.data.objects.new("SideCam", cam_data)
bpy.context.collection.objects.link(cam)
# post fix_yup: +Z up, +Y toe
target = Vector((0.0, 0.05, 0.04))
cam.location = (1.2, 0.05, 0.04)
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
bpy.context.scene.camera = cam
bpy.context.scene.render.engine = "BLENDER_WORKBENCH"
bpy.context.scene.render.resolution_x = 800
bpy.context.scene.render.resolution_y = 500
bpy.context.scene.render.filepath = str(ROOT / "tools" / "blender" / "canvas_side.png")
bpy.ops.render.render(write_still=True)
import mathutils
mn = mathutils.Vector((1e9,1e9,1e9)); mx = mathutils.Vector((-1e9,-1e9,-1e9))
for o in bpy.context.scene.objects:
    if o.type != "MESH": continue
    for c in o.bound_box:
        w = o.matrix_world @ mathutils.Vector(c)
        mn = mathutils.Vector((min(mn.x,w.x), min(mn.y,w.y), min(mn.z,w.z)))
        mx = mathutils.Vector((max(mx.x,w.x), max(mx.y,w.y), max(mx.z,w.z)))
print("BBOX", tuple(mn), tuple(mx), "size", tuple(mx-mn))
print("OK")
