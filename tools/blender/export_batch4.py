"""boleadora tearGas frisbee machete cable"""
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


def boleadora():
    nuke()
    leather = mat("Leather", (0.28, 0.14, 0.08), 0.0, 0.72)
    cord = mat("Cord", (0.45, 0.32, 0.16), 0.0, 0.55)
    lathe("Cord", [(0.004, 0.02), (0.005, 0.27), (0.004, 0.53)], 8, cord)
    lathe("BallA", [(0.0, 0.0), (0.028, 0.012), (0.032, 0.028), (0.022, 0.048), (0.0, 0.055)], 12, leather)
    lathe("BallB", [(0.0, 0.495), (0.022, 0.505), (0.032, 0.525), (0.028, 0.542), (0.0, 0.55)], 12, leather)
    dump("boleadora")


def tear_gas():
    nuke()
    yel = mat("Body", (0.92, 0.82, 0.12), 0.15, 0.4)
    blk = mat("Cap", (0.05, 0.05, 0.06), 0.08, 0.38)
    red = mat("Noz", (0.75, 0.08, 0.06), 0.05, 0.4)
    sil = mat("Silver", (0.7, 0.71, 0.73), 0.9, 0.22)
    lathe("Foot", [(0.014, 0.0), (0.016, 0.004), (0.0165, 0.008)], 16, sil)
    lathe("Body", [(0.017, 0.006), (0.018, 0.02), (0.018, 0.105), (0.015, 0.115)], SEGS, yel)
    lathe("Cap", [(0.016, 0.112), (0.017, 0.122), (0.016, 0.142), (0.01, 0.152)], 14, blk)
    box("Guard", -0.008, 0.008, 0.128, 0.155, 0.004, 0.016, blk)
    box("Nozzle", -0.004, 0.004, 0.138, 0.15, 0.012, 0.022, red)
    dump("tearGas")


def frisbee():
    nuke()
    p = mat("Plastic", (0.82, 0.12, 0.08), 0.02, 0.38)
    verts, faces = [], []
    segs, rings = 28, 6
    R, th = 0.12, 0.012
    # disco de canto: diámetro en Y, eje X
    rs = [0.02, 0.05, 0.08, 0.105, 0.115, 0.12]
    for ri, r in enumerate(rs):
        for i in range(segs):
            a = i / segs * math.tau
            y = 0.12 + r * math.cos(a)
            z = r * math.sin(a)
            t = th * (0.4 if ri < 2 else 1.0)
            verts.append((-t, y, z))
    for ri in range(len(rs)):
        for i in range(segs):
            a = i / segs * math.tau
            y = 0.12 + rs[ri] * math.cos(a)
            z = rs[ri] * math.sin(a)
            t = th * (0.4 if ri < 2 else 1.0)
            verts.append((t, y, z))
    n = segs * len(rs)
    for ri in range(len(rs) - 1):
        qs(faces, ri * segs, (ri + 1) * segs, segs)
        qs(faces, n + ri * segs, n + (ri + 1) * segs, segs)
    for i in range(segs):
        n2 = (i + 1) % segs
        outer = (len(rs) - 1) * segs
        faces.append((outer + i, outer + n2, n + outer + n2, n + outer + i))
    ob = mesh("Disc", verts, faces)
    ob.data.materials.append(p)
    shade(ob)
    dump("frisbee")


def machete():
    nuke()
    w = mat("Wood", (0.42, 0.26, 0.12), 0.0, 0.68)
    s = mat("Steel", (0.7, 0.72, 0.74), 0.92, 0.24)
    lathe("Handle", [(0.016, 0.0), (0.018, 0.02), (0.016, 0.12), (0.014, 0.14)], 10, w)
    box("Guard", -0.02, 0.02, 0.13, 0.145, -0.012, 0.012, s)
    # hoja ancha, leve curva
    verts, faces = [], []
    pts = [
        (-0.004, 0.14, -0.012), (0.006, 0.14, -0.012), (0.008, 0.14, 0.012), (-0.004, 0.14, 0.012),
        (-0.003, 0.28, -0.018), (0.005, 0.28, -0.022), (0.006, 0.28, 0.028), (-0.003, 0.28, 0.022),
        (-0.002, 0.42, -0.012), (0.004, 0.42, -0.016), (0.004, 0.42, 0.042), (-0.002, 0.42, 0.032),
        (0.0, 0.51, 0.0), (0.002, 0.52, 0.008), (0.002, 0.515, 0.028), (0.0, 0.50, 0.022),
    ]
    verts = pts
    faces = [
        (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
        (4, 5, 9, 8), (5, 6, 10, 9), (6, 7, 11, 10), (7, 4, 8, 11),
        (8, 9, 13, 12), (9, 10, 14, 13), (10, 11, 15, 14), (11, 8, 12, 15),
        (12, 13, 14, 15),
    ]
    ob = mesh("Blade", verts, faces)
    ob.data.materials.append(s)
    dump("machete")


def cable():
    nuke()
    c = mat("Rubber", (0.08, 0.08, 0.09), 0.05, 0.55)
    p = mat("Plug", (0.12, 0.12, 0.13), 0.1, 0.4)
    s = mat("Steel", (0.75, 0.76, 0.78), 0.9, 0.25)
    # mango / conector
    box("Plug", -0.016, 0.016, 0.0, 0.055, -0.012, 0.012, p)
    box("ProngA", -0.008, -0.002, 0.052, 0.078, -0.003, 0.003, s)
    box("ProngB", 0.002, 0.008, 0.052, 0.078, -0.003, 0.003, s)
    # bobina
    verts, faces = [], []
    segs_u, segs_v = 40, 8
    r_coil, r_tube = 0.028, 0.007
    turns = 6
    for u in range(segs_u + 1):
        t = u / segs_u
        ang = t * turns * math.tau
        y = 0.09 + t * 0.95
        cx = r_coil * math.cos(ang)
        cz = r_coil * math.sin(ang)
        for v in range(segs_v):
            a = v / segs_v * math.tau
            verts.append((cx + r_tube * math.cos(a) * math.cos(ang), y + r_tube * math.sin(a), cz + r_tube * math.cos(a) * math.sin(ang)))
    for u in range(segs_u):
        qs(faces, u * segs_v, (u + 1) * segs_v, segs_v)
    ob = mesh("Coil", verts, faces)
    ob.data.materials.append(c)
    shade(ob)
    dump("cable")


if __name__ == "__main__":
    boleadora()
    tear_gas()
    frisbee()
    machete()
    cable()
