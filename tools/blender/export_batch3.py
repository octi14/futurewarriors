"""wrench nunchaku cleaver stick bone. blender --background --python tools/blender/export_batch3.py"""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
SEGS = 16


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def mat(name, rgb, metal, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b:
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
    return m


def shade(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def lathe(name, profile, segs, material):
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), y, r * math.sin(a)))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def box(name, x0, x1, y0, y1, z0, z1, material):
    v = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
    ]
    f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    ob = mesh(name, v, f)
    ob.data.materials.append(material)
    return ob


def dump(name):
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"{name}.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"), export_format="GLB", export_yup=True, export_apply=True, export_materials="EXPORT",
    )
    print("OK", name)


def wrench():
    nuke()
    s = mat("Steel", (0.72, 0.74, 0.76), 0.9, 0.28)
    lathe("Handle", [(0.01, 0.0), (0.012, 0.02), (0.011, 0.16)], 10, s)
    box("Head", -0.022, 0.028, 0.155, 0.22, -0.008, 0.008, s)
    box("JawFix", 0.012, 0.028, 0.2, 0.255, -0.007, 0.007, s)
    box("JawMov", -0.022, -0.002, 0.2, 0.248, -0.007, 0.007, s)
    box("Screw", -0.006, 0.01, 0.168, 0.2, 0.006, 0.016, s)
    dump("wrench")


def nunchaku():
    nuke()
    w = mat("Wood", (0.35, 0.2, 0.1), 0.0, 0.7)
    c = mat("Cord", (0.12, 0.1, 0.08), 0.05, 0.5)
    lathe("A", [(0.014, 0.0), (0.015, 0.02), (0.015, 0.16), (0.012, 0.18)], 10, w)
    lathe("B", [(0.012, 0.22), (0.015, 0.24), (0.015, 0.38), (0.014, 0.40)], 10, w)
    lathe("Cord", [(0.004, 0.175), (0.004, 0.225)], 6, c)
    dump("nunchaku")


def cleaver():
    nuke()
    w = mat("Wood", (0.42, 0.26, 0.12), 0.0, 0.65)
    s = mat("Steel", (0.78, 0.8, 0.82), 0.92, 0.22)
    lathe("Handle", [(0.012, 0.0), (0.014, 0.02), (0.013, 0.12)], 8, w)
    box("Blade", -0.006, 0.008, 0.11, 0.34, -0.055, 0.055, s)
    box("Spine", -0.008, 0.01, 0.11, 0.34, 0.048, 0.058, s)
    dump("cleaver")


def stick():
    nuke()
    w = mat("Wood", (0.55, 0.38, 0.18), 0.0, 0.72)
    lathe("Stick", [(0.014, 0.0), (0.016, 0.03), (0.015, 0.75), (0.012, 0.80)], 10, w)
    dump("stick")


def bone():
    nuke()
    b = mat("Bone", (0.9, 0.86, 0.75), 0.0, 0.55)
    lathe("Bone", [
        (0.018, 0.0), (0.022, 0.02), (0.016, 0.05), (0.012, 0.12),
        (0.011, 0.28), (0.016, 0.35), (0.022, 0.38), (0.018, 0.40),
    ], 12, b)
    dump("bone")


if __name__ == "__main__":
    wrench()
    nunchaku()
    cleaver()
    stick()
    bone()
