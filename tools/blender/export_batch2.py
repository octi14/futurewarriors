"""rollingPin, crowbar, aerosol. blender --background --python tools/blender/export_batch2.py"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
SEGS = 24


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


def rolling_pin():
    nuke()
    w = mat("Wood", (0.86, 0.72, 0.48), 0.0, 0.62)
    # mango izq → barril → mango der, eje +Y, L=0.42
    lathe("Pin", [
        (0.0, 0.0), (0.011, 0.004), (0.013, 0.028), (0.011, 0.048),
        (0.007, 0.058), (0.008, 0.07),
        (0.026, 0.078), (0.029, 0.09), (0.029, 0.33), (0.026, 0.342),
        (0.008, 0.35), (0.007, 0.362),
        (0.011, 0.372), (0.013, 0.392), (0.011, 0.414), (0.0, 0.42),
    ], SEGS, w)
    dump("rollingPin")


def crowbar():
    nuke()
    s = mat("Steel", (0.18, 0.18, 0.2), 0.88, 0.32)
    # asta
    lathe("Shaft", [(0.011, 0.04), (0.012, 0.08), (0.012, 0.55)], 10, s)
    # punta cincel
    box("Chisel", -0.007, 0.007, 0.0, 0.05, -0.004, 0.018, s)
    # hook: arco en -X
    verts, faces = [], []
    segs, rad, tube = 12, 0.055, 0.011
    cx, cy = -rad, 0.55
    for t in range(segs + 1):
        ang = math.pi * 0.05 + t / segs * math.pi * 0.92
        ox = cx + rad * math.cos(ang)
        oy = cy + rad * math.sin(ang)
        for i in range(8):
            a = i / 8 * math.tau
            verts.append((ox + tube * math.cos(a), oy, tube * math.sin(a)))
    for t in range(segs):
        qs(faces, t * 8, (t + 1) * 8, 8)
    ob = mesh("Hook", verts, faces)
    ob.data.materials.append(s)
    shade(ob)
    # uña hendida
    tip_x, tip_y = cx + rad * math.cos(math.pi * 0.97), cy + rad * math.sin(math.pi * 0.97)
    box("ClawA", tip_x - 0.018, tip_x + 0.004, tip_y - 0.006, tip_y + 0.008, -0.01, -0.002, s)
    box("ClawB", tip_x - 0.018, tip_x + 0.004, tip_y - 0.006, tip_y + 0.008, 0.002, 0.01, s)
    dump("crowbar")


def aerosol():
    nuke()
    body = mat("Body", (0.92, 0.92, 0.94), 0.55, 0.28)
    cap = mat("Cap", (0.06, 0.06, 0.07), 0.1, 0.35)
    silver = mat("Silver", (0.7, 0.71, 0.73), 0.9, 0.2)
    red = mat("Band", (0.75, 0.12, 0.1), 0.15, 0.4)
    lathe("Foot", [(0.022, 0.0), (0.026, 0.006), (0.027, 0.012)], 16, silver)
    lathe("Body", [(0.028, 0.01), (0.029, 0.025), (0.029, 0.145), (0.026, 0.158)], SEGS, body)
    lathe("Band", [(0.0295, 0.055), (0.0296, 0.07), (0.0296, 0.10), (0.0295, 0.112)], 16, red)
    lathe("Shoulder", [(0.026, 0.156), (0.02, 0.168), (0.014, 0.176)], 16, silver)
    lathe("Cap", [(0.018, 0.174), (0.022, 0.186), (0.022, 0.205), (0.012, 0.214)], 16, cap)
    box("Trigger", -0.006, 0.006, 0.198, 0.212, 0.004, 0.02, cap)
    lathe_z("Nozzle", [(0.004, 0.0), (0.005, 0.012)], 8, cap, oy=0.204, oz=0.018)
    dump("aerosol")


if __name__ == "__main__":
    rolling_pin()
    crowbar()
    aerosol()
