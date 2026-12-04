"""Soplete de cocina. Uso:
  blender --background --python tools/blender/export_torch.py
Lata +Y, cabezal/tobera/llama +Z (horizontal).
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
PHOTO = Path(r"C:\Users\rocto\.cursor\projects\d-dev-futurewarriors\assets\image-712e0041-af5c-47d6-ab80-4a50eaf090ad.jpg")
SEGS = 32
L = 0.38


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
    img = bpy.data.images.load(str(OUT / "torch.png"))
    stick = bpy.data.images.load(str(OUT / "torch_sticker.png")) if (OUT / "torch_sticker.png").exists() else None
    body = mat("Body", (0.9, 0.35, 0.08), 0.12, 0.42, img)
    silver = mat("Silver", (0.72, 0.73, 0.75), 0.92, 0.18)
    black = mat("Black", (0.06, 0.06, 0.07), 0.08, 0.38)
    orange = mat("Orange", (0.92, 0.38, 0.05), 0.06, 0.36)
    chrome = mat("Chrome", (0.78, 0.80, 0.82), 1.0, 0.12)
    flame_in = mat("FlameIn", (0.7, 0.9, 1.0), 0.0, 0.15, emit=((0.55, 0.85, 1.0), 18.0), alpha=0.85)
    flame_out = mat("FlameOut", (0.15, 0.45, 1.0), 0.0, 0.2, emit=((0.2, 0.45, 1.0), 8.0), alpha=0.45)
    flame_tip = mat("FlameTip", (1.0, 0.45, 0.08), 0.0, 0.25, emit=((1.0, 0.4, 0.05), 10.0), alpha=0.55)
    sticker_m = mat("Sticker", (0.92, 0.38, 0.06), 0.04, 0.4, stick) if stick else orange

    # lata vertical
    lathe("Foot", [(0.034, 0.0), (0.038, 0.008), (0.039, 0.016)], 24, silver)
    lathe("Body", [(0.040, 0.014), (0.041, 0.03), (0.041, 0.155), (0.039, 0.168)], SEGS, body, uvs=True)
    lathe("Shoulder", [(0.039, 0.166), (0.032, 0.178), (0.022, 0.186)], 24, silver)
    lathe("Collar", [(0.020, 0.184), (0.022, 0.198), (0.018, 0.208)], 16, black)
    lathe("Neck", [(0.016, 0.205), (0.020, 0.218), (0.022, 0.228)], 16, black)

    hy, hz = 0.248, 0.018
    box("Head", -0.024, 0.024, 0.222, 0.278, -0.018, 0.072, black)
    box("Trigger", -0.010, 0.010, 0.208, 0.226, 0.004, 0.048, black)
    box("Guard", -0.008, 0.008, 0.198, 0.214, 0.028, 0.062, black)
    lathe("Knob", [(0.014, 0.276), (0.016, 0.284), (0.015, 0.308), (0.011, 0.316)], 14, orange, oz=hz)
    if stick:
        box("HeadSticker", 0.024, 0.026, 0.228, 0.272, 0.004, 0.056, sticker_m)
    lathe_z("Nozzle", [(0.013, 0.0), (0.014, 0.018), (0.0135, 0.088), (0.012, 0.108)], 16, chrome, oy=hy, oz=0.068)
    lathe_z("NozzleHole", [(0.0085, 0.090), (0.0085, 0.112)], 12, chrome, oy=hy, oz=0.068)
    lathe_z("Screw", [(0.0035, 0.0), (0.0055, 0.012), (0.0035, 0.022)], 8, silver, ox=-0.018, oy=hy, oz=0.028)

    lathe_z("FlameOut", [(0.004, 0.0), (0.013, 0.022), (0.011, 0.072), (0.006, 0.132), (0.002, 0.192)], 12, flame_out, oy=hy, oz=0.176)
    lathe_z("FlameIn", [(0.002, 0.0), (0.006, 0.025), (0.004, 0.090), (0.001, 0.150)], 10, flame_in, oy=hy, oz=0.178)
    lathe_z("FlameTip", [(0.001, 0.0), (0.004, 0.040), (0.002, 0.080), (0.0, 0.110)], 8, flame_tip, oy=hy, oz=0.326)

    BLEND.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "torch.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "torch.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK torch")


if __name__ == "__main__":
    main()
