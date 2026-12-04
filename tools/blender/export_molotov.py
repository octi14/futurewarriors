"""Molotov: vidrio, trapo colgando, llama. Uso:
  blender --background --python tools/blender/export_molotov.py
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
SEGS = 28


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def glass_mat():
    m = bpy.data.materials.new("Glass")
    m.use_nodes = True
    m.blend_method = "BLEND"
    b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b:
        b.inputs["Base Color"].default_value = (0.85, 0.92, 0.88, 1)
        b.inputs["Metallic"].default_value = 0.0
        b.inputs["Roughness"].default_value = 0.04
        tw = b.inputs.get("Transmission Weight") or b.inputs.get("Transmission")
        if tw:
            tw.default_value = 0.95
        ior = b.inputs.get("IOR")
        if ior:
            ior.default_value = 1.5
        spec = b.inputs.get("Specular IOR Level") or b.inputs.get("Specular")
        if spec:
            spec.default_value = 1.0
        if "Alpha" in b.inputs:
            b.inputs["Alpha"].default_value = 0.28
    return m


def mat(name, rgb, metal, rough, emit=None, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    if alpha < 1:
        m.blend_method = "BLEND"
    b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b:
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        if "Alpha" in b.inputs:
            b.inputs["Alpha"].default_value = alpha
        if emit:
            col, st = emit
            emc = b.inputs.get("Emission Color") or b.inputs.get("Emission")
            ems = b.inputs.get("Emission Strength")
            if emc:
                emc.default_value = (*col, 1)
            if ems:
                ems.default_value = st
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


def rag_strip(name, material, twist, w0, w1):
    n = 10
    verts, faces = [], []
    for i in range(n):
        u = i / (n - 1)
        x = 0.006 + 0.058 * u + 0.012 * u * u
        y = 0.250 - 0.165 * u * u - 0.02 * u
        z0 = 0.006 * math.sin(u * 4 + twist)
        w = w0 + (w1 - w0) * u
        t = 0.0035
        c, s = math.cos(twist * 0.4 + u * 0.6), math.sin(twist * 0.4 + u * 0.6)
        dx, dz = -s * w, c * w
        verts.append((x + dx, y, z0 + dz))
        verts.append((x - dx, y, z0 - dz))
        verts.append((x + dx * 0.2, y - t, z0 + dz * 0.2))
        verts.append((x - dx * 0.2, y - t, z0 - dz * 0.2))
    for i in range(n - 1):
        a = i * 4
        b = a + 4
        faces.append((a, a + 1, b + 1, b))
        faces.append((a + 2, b + 2, b + 3, a + 3))
        faces.append((a, b, b + 2, a + 2))
        faces.append((a + 1, a + 3, b + 3, b + 1))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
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


def main():
    nuke()
    OUT.mkdir(parents=True, exist_ok=True)
    glass = glass_mat()
    liquid = mat("Liquid", (0.72, 0.42, 0.08), 0.0, 0.18)
    paper = mat("Label", (0.96, 0.95, 0.92), 0.0, 0.55)
    cloth = mat("Rag", (0.93, 0.91, 0.86), 0.0, 0.85)
    lathe("Glass", [
        (0.006, 0.0), (0.032, 0.006), (0.036, 0.018), (0.037, 0.12),
        (0.034, 0.145), (0.020, 0.175), (0.013, 0.20), (0.012, 0.235), (0.0135, 0.248),
    ], SEGS, glass)
    lathe("Liquid", [(0.028, 0.01), (0.032, 0.02), (0.032, 0.09), (0.026, 0.105)], 16, liquid)
    lathe("Label", [(0.038, 0.04), (0.0382, 0.048), (0.0382, 0.118), (0.0375, 0.125)], 20, paper)
    lathe("RagStuff", [(0.009, 0.236), (0.011, 0.248), (0.010, 0.258)], 10, cloth)
    rag_strip("Rag", cloth, 0.0, 0.018, 0.032)
    rag_strip("Rag2", cloth, 0.35, 0.012, 0.022)
    rag_strip("Rag3", cloth, -0.4, 0.010, 0.018)

    BLEND.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "molotov.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "molotov.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK molotov")


if __name__ == "__main__":
    main()
