import bpy, math
from pathlib import Path
from mathutils import Vector
ROOT = Path(r"d:\dev\futurewarriors")
bpy.ops.wm.open_mainfile(filepath=str(ROOT / "tools" / "blender" / "boot_crocs.blend"))
for o in list(bpy.data.objects):
    if o.type == "CAMERA":
        bpy.data.objects.remove(o, do_unlink=True)
cam_data = bpy.data.cameras.new("SideCam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = 0.42
cam = bpy.data.objects.new("SideCam", cam_data)
bpy.context.collection.objects.link(cam)
# post fix_yup: +Z up, toe -Y, heel +Y — vista desde +X
target = Vector((0.0, -0.01, 0.06))
cam.location = (1.4, -0.01, 0.06)
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
bpy.context.scene.camera = cam
bpy.context.scene.render.engine = "BLENDER_WORKBENCH"
bpy.context.scene.render.resolution_x = 900
bpy.context.scene.render.resolution_y = 500
bpy.context.scene.render.filepath = str(ROOT / "tools" / "blender" / "crocs_side.png")
bpy.ops.render.render(write_still=True)
print("OK", cam.location, cam.rotation_euler)
