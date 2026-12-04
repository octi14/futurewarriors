"""Añade clips Man_Slash1H / Man_Slash2H al HumanMale.glb (Quaternius)."""
from __future__ import annotations

from pathlib import Path
import bpy
from mathutils import Euler

ROOT = Path(__file__).resolve().parents[2]
GLB = ROOT / "public" / "models" / "HumanMale.glb"


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def bone(arm, name):
    return arm.pose.bones.get(name)


def set_eul(pb, xyz):
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler(xyz, "XYZ")


def key(arm, names, frame, rest, delta):
    for n in names:
        pb = bone(arm, n)
        if not pb:
            continue
        r = rest[n]
        d = delta.get(n, (0.0, 0.0, 0.0))
        set_eul(pb, (r[0] + d[0], r[1] + d[1], r[2] + d[2]))
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def make_action(arm, name, rest, frames):
    bpy.ops.pose.transforms_clear()
    if arm.animation_data is None:
        arm.animation_data_create()
    act = bpy.data.actions.get(name) or bpy.data.actions.new(name)
    arm.animation_data.action = act
    if hasattr(act, "slots"):
        slot = act.slots.new(id_type="OBJECT", name=name)
        arm.animation_data.action_slot = slot
    bones = list(rest.keys())
    for frame, delta in frames:
        key(arm, bones, frame, rest, delta)
    return act


def main():
    nuke()
    bpy.ops.import_scene.gltf(filepath=str(GLB))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.transforms_clear()
    rest = {b.name: tuple(b.rotation_euler) for b in arm.pose.bones}
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 30

    # 1H: wind-up alto → corte diagonal → follow. Izq suelta.
    slash1 = [
        (
            1,
            {
                "Torso": (0.04, -0.12, 0.0),
                "Abdomen": (0.02, -0.08, 0.0),
                "UpperArm.R": (-0.55, -0.35, 0.55),
                "LowerArm.R": (-0.85, 0.0, 0.0),
                "UpperArm.L": (0.08, 0.12, 0.08),
            },
        ),
        (
            8,
            {
                "Hips": (0.0, -0.18, 0.0),
                "Torso": (0.08, -0.35, 0.06),
                "Abdomen": (0.05, -0.22, 0.0),
                "Neck": (0.05, 0.12, 0.0),
                "UpperArm.R": (-1.65, -0.85, 0.95),
                "LowerArm.R": (-1.15, 0.1, 0.05),
                "Shoulder.R": (0.0, 0.0, 0.25),
                "UpperArm.L": (0.15, 0.35, 0.2),
                "LowerArm.L": (-0.2, 0.0, 0.0),
            },
        ),
        (
            15,
            {
                "Hips": (0.04, 0.22, 0.0),
                "Torso": (0.12, 0.45, -0.08),
                "Abdomen": (0.08, 0.28, 0.0),
                "Neck": (-0.04, -0.1, 0.0),
                "UpperArm.R": (-0.55, 0.35, -0.15),
                "LowerArm.R": (-0.35, 0.0, 0.0),
                "Shoulder.R": (0.0, 0.0, -0.1),
                "Palm.R": (0.4, -0.15, -0.55),
                "UpperArm.L": (-0.15, -0.15, -0.12),
            },
        ),
        (
            22,
            {
                "Hips": (0.02, 0.32, 0.0),
                "Torso": (0.06, 0.55, -0.1),
                "Abdomen": (0.04, 0.35, 0.0),
                "UpperArm.R": (0.35, 0.95, -0.85),
                "LowerArm.R": (0.15, 0.0, 0.0),
                "Palm.R": (0.85, -0.25, -1.05),
                "UpperArm.L": (-0.25, -0.25, -0.18),
                "LowerArm.L": (-0.15, 0.0, 0.0),
            },
        ),
        (
            30,
            {
                "Torso": (0.02, 0.08, 0.0),
                "Abdomen": (0.01, 0.04, 0.0),
                "UpperArm.R": (-0.45, 0.15, 0.12),
                "LowerArm.R": (-0.55, 0.0, 0.0),
                "UpperArm.L": (0.05, 0.08, 0.05),
            },
        ),
    ]
    # 2H: ambas manos, más cadera y torso.
    slash2 = [
        (
            1,
            {
                "Torso": (0.06, -0.1, 0.0),
                "UpperArm.R": (-0.7, 0.2, 0.35),
                "LowerArm.R": (-0.9, 0.0, 0.0),
                "UpperArm.L": (-0.65, -0.45, -0.25),
                "LowerArm.L": (-0.85, 0.0, 0.0),
            },
        ),
        (
            8,
            {
                "Hips": (0.0, -0.22, 0.0),
                "Torso": (0.14, -0.42, 0.08),
                "Abdomen": (0.08, -0.28, 0.0),
                "UpperArm.R": (-1.75, -0.55, 0.75),
                "LowerArm.R": (-1.05, 0.05, 0.0),
                "UpperArm.L": (-1.45, -0.95, -0.15),
                "LowerArm.L": (-1.15, 0.0, 0.0),
                "Shoulder.R": (0.0, 0.0, 0.2),
                "Shoulder.L": (0.0, 0.0, -0.15),
            },
        ),
        (
            15,
            {
                "Hips": (0.06, 0.28, 0.0),
                "Torso": (0.18, 0.52, -0.1),
                "Abdomen": (0.1, 0.32, 0.0),
                "UpperArm.R": (-0.45, 0.4, -0.2),
                "LowerArm.R": (-0.4, 0.0, 0.0),
                "UpperArm.L": (-0.55, -0.15, -0.35),
                "LowerArm.L": (-0.45, 0.0, 0.0),
                "Palm.R": (0.25, -0.1, -0.4),
            },
        ),
        (
            22,
            {
                "Hips": (0.04, 0.38, 0.0),
                "Torso": (0.1, 0.62, -0.12),
                "Abdomen": (0.06, 0.4, 0.0),
                "UpperArm.R": (0.25, 0.85, -0.7),
                "LowerArm.R": (0.05, 0.0, 0.0),
                "UpperArm.L": (0.05, 0.15, -0.55),
                "LowerArm.L": (-0.1, 0.0, 0.0),
                "Palm.R": (0.55, -0.2, -0.85),
            },
        ),
        (
            30,
            {
                "Torso": (0.04, 0.1, 0.0),
                "UpperArm.R": (-0.55, 0.25, 0.15),
                "LowerArm.R": (-0.7, 0.0, 0.0),
                "UpperArm.L": (-0.5, -0.35, -0.2),
                "LowerArm.L": (-0.75, 0.0, 0.0),
            },
        ),
    ]
    make_action(arm, "Man_Slash1H", rest, slash1)
    bpy.ops.pose.transforms_clear()
    make_action(arm, "Man_Slash2H", rest, slash2)

    bpy.ops.object.mode_set(mode="OBJECT")
    for a in bpy.data.actions:
        a.use_fake_user = True
    bpy.ops.export_scene.gltf(
        filepath=str(GLB),
        export_format="GLB",
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_apply=False,
        export_skins=True,
        export_morph=True,
    )
    print("actions", [a.name for a in bpy.data.actions])


if __name__ == "__main__":
    main()
