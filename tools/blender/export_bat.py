"""Bate de béisbol de forma fija. Uso:
  blender --background --python tools/blender/export_bat.py
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "models" / "weapons"
BLEND_DIR = ROOT / "tools" / "blender"
L = 0.86  # metros, mango en origen, barrel +Y


def nuke() -> None:
    bpy.ops.wm.read_homefile(use_empty=True)


def mesh(name: str, verts: list, faces: list) -> bpy.types.Object:
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def lathe(name: str, profile: list[tuple[float, float]], segs: int = 24) -> bpy.types.Object:
    """profile: (radius, y) from knob to tip."""
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, int, int, int]] = []
    rings = len(profile)
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), y, r * math.sin(a)))
    for ri in range(rings - 1):
        for i in range(segs):
            a = ri * segs + i
            b = ri * segs + (i + 1) % segs
            c = (ri + 1) * segs + (i + 1) % segs
            d = (ri + 1) * segs + i
            faces.append((a, b, c, d))
    bot = len(verts)
    verts.append((0.0, profile[0][1], 0.0))
    top = len(verts)
    verts.append((0.0, profile[-1][1], 0.0))
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((bot, n, i))
        faces.append((top, (rings - 1) * segs + i, (rings - 1) * segs + n))
    return mesh(name, verts, faces)


def wood_mat() -> bpy.types.Material:
    m = bpy.data.materials.new("BatWood")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.42, 0.26, 0.12, 1)
        bsdf.inputs["Roughness"].default_value = 0.55
        spec = bsdf.inputs.get("Specular IOR Level") or bsdf.inputs.get("Specular")
        if spec:
            spec.default_value = 0.25
    return m


def main() -> None:
    nuke()
    profile = [
        (0.026, 0.0),
        (0.040, 0.014),
        (0.032, 0.045),
        (0.023, 0.09),
        (0.022, 0.22),
        (0.028, 0.34),
        (0.042, 0.50),
        (0.050, 0.64),
        (0.054, 0.76),
        (0.050, 0.84),
        (0.016, L),
    ]
    ob = lathe("Bat", profile, 28)
    ob.data.materials.append(wood_mat())
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    BLEND_DIR.mkdir(parents=True, exist_ok=True)
    blend = BLEND_DIR / "bat.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend))
    glb = OUT_DIR / "bat.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print(f"OK {glb}")


if __name__ == "__main__":
    main()
