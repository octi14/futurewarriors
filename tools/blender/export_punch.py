"""Piña en GLB aparte. No toca HumanMale.glb. Huesos QUATERNION."""
from __future__ import annotations

from pathlib import Path
import bpy
from mathutils import Quaternion, Vector

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "public" / "models" / "HumanMale.glb"
OUT = ROOT / "public" / "models" / "anims" / "punch.glb"


def q_axis(axis, ang):
    return Quaternion(Vector(axis).normalized(), ang)


def main():
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.transforms_clear()
    for b in arm.pose.bones:
        b.rotation_mode = "QUATERNION"
    rest = {b.name: b.rotation_quaternion.copy() for b in arm.pose.bones}

    if arm.animation_data is None:
        arm.animation_data_create()
    act = bpy.data.actions.new("Man_Fist")
    arm.animation_data.action = act
    if hasattr(act, "slots"):
        slot = act.slots.new(id_type="OBJECT", name="Man_Fist")
        arm.animation_data.action_slot = slot

    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 28

    # Lista: hueso -> [(eje local, radianes), ...]
    poses = [
        (
            1,
            {
                "Hips": [((0, 0, 1), -0.08)],
                "Torso": [((0, 0, 1), -0.12), ((1, 0, 0), 0.06)],
                "UpperArm.R": [((1, 0, 0), -0.45), ((0, 0, 1), 0.25)],
                "LowerArm.R": [((1, 0, 0), -0.7)],
                "UpperArm.L": [((1, 0, 0), -0.55), ((0, 0, 1), -0.2)],
                "LowerArm.L": [((1, 0, 0), -0.85)],
            },
        ),
        (
            7,
            {
                "Hips": [((0, 0, 1), -0.35), ((1, 0, 0), 0.04)],
                "Abdomen": [((0, 0, 1), -0.22)],
                "Torso": [((0, 0, 1), -0.55), ((1, 0, 0), 0.12)],
                "Neck": [((0, 0, 1), 0.18)],
                "Shoulder.R": [((0, 0, 1), 0.25)],
                "UpperArm.R": [((1, 0, 0), -1.35), ((0, 1, 0), -0.45), ((0, 0, 1), 0.85)],
                "LowerArm.R": [((1, 0, 0), -1.45)],
                "Palm.R": [((1, 0, 0), -0.25)],
                "UpperArm.L": [((1, 0, 0), -0.95), ((0, 0, 1), 0.45)],
                "LowerArm.L": [((1, 0, 0), -1.1)],
            },
        ),
        (
            13,
            {
                "Hips": [((0, 0, 1), 0.42), ((1, 0, 0), 0.08)],
                "Abdomen": [((0, 0, 1), 0.28)],
                "Torso": [((0, 0, 1), 0.62), ((1, 0, 0), 0.1)],
                "Neck": [((0, 0, 1), -0.15), ((1, 0, 0), -0.08)],
                "Shoulder.R": [((0, 0, 1), -0.2)],
                "UpperArm.R": [((1, 0, 0), -1.55), ((0, 1, 0), 0.15), ((0, 0, 1), -0.35)],
                "LowerArm.R": [((1, 0, 0), -0.2)],
                "Palm.R": [((1, 0, 0), 0.15), ((0, 0, 1), -0.35)],
                "UpperArm.L": [((1, 0, 0), -0.7), ((0, 0, 1), -0.35)],
                "LowerArm.L": [((1, 0, 0), -0.9)],
            },
        ),
        (
            19,
            {
                "Hips": [((0, 0, 1), 0.28)],
                "Torso": [((0, 0, 1), 0.38)],
                "Abdomen": [((0, 0, 1), 0.18)],
                "UpperArm.R": [((1, 0, 0), -0.85), ((0, 0, 1), -0.55)],
                "LowerArm.R": [((1, 0, 0), -0.45)],
                "UpperArm.L": [((1, 0, 0), -0.5), ((0, 0, 1), -0.15)],
                "LowerArm.L": [((1, 0, 0), -0.7)],
            },
        ),
        (
            28,
            {
                "Hips": [((0, 0, 1), -0.05)],
                "Torso": [((0, 0, 1), -0.08)],
                "UpperArm.R": [((1, 0, 0), -0.4), ((0, 0, 1), 0.12)],
                "LowerArm.R": [((1, 0, 0), -0.65)],
                "UpperArm.L": [((1, 0, 0), -0.5), ((0, 0, 1), -0.12)],
                "LowerArm.L": [((1, 0, 0), -0.8)],
            },
        ),
    ]

    for frame, deltas in poses:
        bpy.context.scene.frame_set(frame)
        for b in arm.pose.bones:
            q = rest[b.name].copy()
            for axis, ang in deltas.get(b.name, []):
                q = q @ q_axis(axis, ang)
            b.rotation_mode = "QUATERNION"
            b.rotation_quaternion = q
            b.keyframe_insert(data_path="rotation_quaternion", frame=frame)

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    act.use_fake_user = True
    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT),
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_apply=False,
        export_skins=True,
        export_morph=False,
    )
    modes = {b.rotation_mode for b in arm.pose.bones}
    print("OUT", OUT, "modes", modes, "actions", [a.name for a in bpy.data.actions if a.name.startswith("Man_Fist")])


if __name__ == "__main__":
    main()
