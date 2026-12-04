"""Pico tipo Gardex: mango claro, cabeza de acero, etiqueta roja."""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
SEGS = 12
L = 0.90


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


def head_loft(name, secs, material):
    """secs: (x, y_center, hy, hz)"""
    verts, faces = [], []
    for x, yc, hy, hz in secs:
        verts.extend([
            (x, yc - hy, -hz),
            (x, yc + hy, -hz),
            (x, yc + hy, hz),
            (x, yc - hy, hz),
        ])
    n = len(secs)
    for i in range(n - 1):
        a, b = i * 4, (i + 1) * 4
        faces.append((a, a + 1, b + 1, b))
        faces.append((a + 1, a + 2, b + 2, b + 1))
        faces.append((a + 2, a + 3, b + 3, b + 2))
        faces.append((a + 3, a, b, b + 3))
    faces.append((0, 3, 2, 1))
    t = (n - 1) * 4
    faces.append((t, t + 1, t + 2, t + 3))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    return ob


def dump(name):
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"{name}.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK", name)


def main():
    nuke()
    wood = mat("Wood", (0.78, 0.62, 0.32), 0.0, 0.62)
    steel = mat("Steel", (0.28, 0.29, 0.31), 0.82, 0.48)
    red = mat("Label", (0.78, 0.08, 0.08), 0.05, 0.45)
    white = mat("Mark", (0.92, 0.9, 0.85), 0.0, 0.5)
    ye = 0.855
    lathe("Haft", [
        (0.017, 0.0), (0.019, 0.03), (0.016, 0.12),
        (0.015, 0.55), (0.0145, 0.78), (0.014, 0.92),
    ], SEGS, wood)
    box("Label", -0.016, 0.016, 0.70, 0.80, -0.0165, 0.0165, red)
    box("Stripe", -0.0162, 0.0162, 0.738, 0.762, 0.0162, 0.0172, white)
    # pico izq (punta) + cincel der, ambos caen un poco
    head_loft("Head", [
        (-0.22, ye - 0.018, 0.005, 0.004),
        (-0.16, ye - 0.008, 0.010, 0.008),
        (-0.08, ye + 0.002, 0.016, 0.014),
        (-0.028, ye + 0.006, 0.028, 0.024),
        (0.0, ye + 0.008, 0.034, 0.030),
        (0.028, ye + 0.006, 0.028, 0.024),
        (0.10, ye - 0.002, 0.014, 0.026),
        (0.18, ye - 0.014, 0.007, 0.020),
    ], steel)
    dump("pickaxe")


if __name__ == "__main__":
    main()
