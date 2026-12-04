from pathlib import Path
import bpy

GLB = Path(__file__).resolve().parents[2] / "public" / "models" / "HumanMale.glb"
bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(GLB))
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="POSE")
print("ARMATURE", arm.name)
for b in arm.pose.bones:
    print(f"{b.name}\tmode={b.rotation_mode}\teuler={tuple(round(x,3) for x in b.rotation_euler)}\thead={tuple(round(x,3) for x in b.head)}\ttail={tuple(round(x,3) for x in b.tail)}")
print("ACTIONS", [a.name for a in bpy.data.actions])
