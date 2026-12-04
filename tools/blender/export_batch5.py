"""golf whip plank pickaxe pipe barreta o2tank plasticBottle"""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
SEGS = 20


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


def lathe(name, profile, segs, material, ox=0.0, oz=0.0):
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((ox + r * math.cos(a), y, oz + r * math.sin(a)))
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


def whip():
    nuke()
    leather = mat("Leather", (0.32, 0.14, 0.08), 0.0, 0.72)
    dark = mat("Dark", (0.12, 0.07, 0.04), 0.0, 0.68)
    lathe("Handle", [(0.018, 0.0), (0.02, 0.03), (0.016, 0.14), (0.014, 0.16)], 10, leather)
    # látigo cónico ondulado
    verts, faces = [], []
    n, ring = 28, 8
    for u in range(n + 1):
        t = u / n
        y = 0.16 + t * 0.98
        r = 0.01 * (1 - t * 0.85) + 0.002
        ox = 0.04 * math.sin(t * 4.2)
        oz = 0.02 * math.sin(t * 2.1)
        for v in range(ring):
            a = v / ring * math.tau
            verts.append((ox + r * math.cos(a), y, oz + r * math.sin(a)))
    for u in range(n):
        qs(faces, u * ring, (u + 1) * ring, ring)
    ob = mesh("Lash", verts, faces)
    ob.data.materials.append(dark)
    shade(ob)
    dump("whip")


def plank():
    nuke()
    w = mat("Wood", (0.62, 0.42, 0.2), 0.0, 0.72)
    box("Board", -0.055, 0.055, 0.0, 1.0, -0.011, 0.011, w)
    g = mat("Groove", (0.48, 0.32, 0.14), 0.0, 0.78)
    for i in range(4):
        y0 = 0.08 + i * 0.22
        box(f"G{i}", -0.052, 0.052, y0, y0 + 0.006, 0.009, 0.012, g)
    dump("plank")


def pickaxe():
    nuke()
    wood = mat("Wood", (0.42, 0.26, 0.12), 0.0, 0.7)
    steel = mat("Steel", (0.55, 0.56, 0.58), 0.9, 0.28)
    lathe("Haft", [(0.016, 0.0), (0.018, 0.04), (0.015, 0.82), (0.014, 0.9)], 10, wood)
    box("Eye", -0.022, 0.022, 0.84, 0.92, -0.022, 0.022, steel)
    # pico + pala
    box("Pick", -0.22, -0.02, 0.86, 0.905, -0.012, 0.012, steel)
    box("PickTip", -0.26, -0.2, 0.872, 0.895, -0.006, 0.006, steel)
    box("Adze", 0.02, 0.14, 0.86, 0.91, -0.04, 0.04, steel)
    dump("pickaxe")


def pipe():
    nuke()
    galv = mat("Galv", (0.62, 0.64, 0.6), 0.75, 0.38)
    lathe("Tube", [(0.018, 0.0), (0.022, 0.02), (0.022, 0.74), (0.018, 0.78)], SEGS, galv)
    lathe("Thread", [(0.023, 0.72), (0.024, 0.76), (0.02, 0.78)], 12, galv)
    dump("pipe")


def barreta():
    nuke()
    s = mat("Steel", (0.5, 0.52, 0.54), 0.88, 0.32)
    lathe("Shaft", [(0.014, 0.0), (0.015, 0.04), (0.014, 0.92)], 8, s)
    box("Chisel", -0.006, 0.006, 0.9, 1.05, -0.018, 0.002, s)
    box("Claw", -0.004, 0.028, -0.02, 0.04, -0.01, 0.01, s)
    dump("barreta")


def o2tank():
    nuke()
    green = mat("Green", (0.12, 0.42, 0.28), 0.35, 0.38)
    steel = mat("Steel", (0.7, 0.72, 0.74), 0.9, 0.22)
    black = mat("Black", (0.08, 0.08, 0.09), 0.2, 0.45)
    lathe("Boot", [(0.048, 0.0), (0.055, 0.02), (0.052, 0.05)], 16, black)
    lathe("Body", [(0.055, 0.04), (0.058, 0.1), (0.058, 0.52), (0.04, 0.58), (0.022, 0.6)], SEGS, green)
    lathe("Neck", [(0.018, 0.59), (0.02, 0.64)], 10, steel)
    box("Valve", -0.012, 0.012, 0.63, 0.68, -0.012, 0.018, steel)
    box("Knob", -0.016, 0.016, 0.655, 0.672, 0.014, 0.028, black)
    dump("o2tank")


def plastic_bottle():
    nuke()
    pet = mat("Pet", (0.55, 0.78, 0.88), 0.05, 0.18)
    cap = mat("Cap", (0.15, 0.45, 0.22), 0.05, 0.4)
    lathe("Body", [
        (0.012, 0.0), (0.032, 0.012), (0.036, 0.04), (0.034, 0.16),
        (0.022, 0.2), (0.014, 0.22), (0.013, 0.24),
    ], SEGS, pet)
    lathe("Cap", [(0.014, 0.235), (0.015, 0.255), (0.01, 0.26)], 12, cap)
    dump("plasticBottle")


if __name__ == "__main__":
    whip()
    plank()
    pickaxe()
    pipe()
    barreta()
    o2tank()
    plastic_bottle()
