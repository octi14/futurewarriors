"""Insecticida tipo Baygon. Uso:
  blender --background --python tools/blender/export_insecticide.py
Lata +Y, spray +Z.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
SEGS = 32


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def mat(name, rgb, metal, rough, img=None, emit=None, alpha=1.0):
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
        if img:
            tex = m.node_tree.nodes.new("ShaderNodeTexImage")
            tex.image = img
            m.node_tree.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    return m


def shade(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def lathe_z(name, profile, segs, material, ox=0.0, oy=0.0, oz=0.0):
    verts, faces = [], []
    for r, z in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((ox + r * math.cos(a), oy + r * math.sin(a), oz + z))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def lathe(name, profile, segs, material, ox=0.0, oz=0.0, uvs=False):
    verts, faces, uv_c = [], [], []
    ys = [p[1] for p in profile]
    ymin, ymax = min(ys), max(ys)
    for r, y in profile:
        v = (y - ymin) / (ymax - ymin + 1e-6)
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((ox + r * math.cos(a), y, oz + r * math.sin(a)))
            uv_c.append((i / segs, v))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    if uvs:
        uv = ob.data.uv_layers.new(name="UVMap")
        li = 0
        for f in ob.data.polygons:
            for vi in f.vertices:
                uv.data[li].uv = uv_c[vi]
                li += 1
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


def plane(name, x0, x1, y0, y1, z, material):
    v = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    ob = mesh(name, v, [(0, 1, 2, 3)])
    uv = ob.data.uv_layers.new(name="UVMap")
    for i, t in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[i].uv = t
    ob.data.materials.append(material)
    return ob


def main():
    nuke()
    OUT.mkdir(parents=True, exist_ok=True)
    img = bpy.data.images.load(str(OUT / "insecticide.png"))
    body = mat("Body", (0.08, 0.52, 0.22), 0.06, 0.48)
    label = mat("BodyLabel", (1, 1, 1), 0.04, 0.4, img)
    silver = mat("Silver", (0.72, 0.73, 0.75), 0.92, 0.18)
    black = mat("Black", (0.04, 0.04, 0.05), 0.12, 0.32)
    mist = mat("SprayOut", (0.55, 0.95, 0.35), 0.0, 0.2, emit=((0.45, 0.95, 0.25), 6.0), alpha=0.4)
    mist2 = mat("SprayIn", (0.85, 1.0, 0.7), 0.0, 0.15, emit=((0.8, 1.0, 0.65), 4.0), alpha=0.55)

    lathe("Foot", [(0.028, 0.0), (0.032, 0.006), (0.033, 0.014)], 24, silver)
    lathe("Body", [(0.033, 0.012), (0.034, 0.03), (0.034, 0.20), (0.032, 0.218)], SEGS, body)
    lathe("Rim", [(0.032, 0.216), (0.030, 0.226), (0.026, 0.232)], 20, silver)
    lathe("Cap", [(0.024, 0.230), (0.028, 0.240), (0.030, 0.258), (0.028, 0.276), (0.016, 0.286)], 20, black)
    box("Trigger", -0.010, 0.010, 0.268, 0.286, 0.004, 0.028, black)
    box("Nozzle", -0.006, 0.006, 0.252, 0.268, 0.026, 0.042, black)
    plane("BodyLabel", -0.030, 0.030, 0.012, 0.286, 0.035, label)

    hy = 0.260
    lathe_z("SprayOut", [(0.004, 0.0), (0.016, 0.03), (0.022, 0.08), (0.018, 0.14), (0.008, 0.20)], 10, mist, oy=hy, oz=0.040)
    lathe_z("SprayIn", [(0.002, 0.0), (0.008, 0.025), (0.010, 0.07), (0.004, 0.12)], 8, mist2, oy=hy, oz=0.042)

    BLEND.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "insecticide.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "insecticide.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK insecticide")


if __name__ == "__main__":
    main()
