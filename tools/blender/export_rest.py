"""Primera pasada de armas restantes (no espadas/hachas). +Y, mango en origen."""
from __future__ import annotations

import math
import sys
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
SKIP = {
    "bat", "pipe", "scissors", "pruningShears", "racket", "golf", "shovel",
    "flyswatter", "slingshot", "shuriken", "throwingAxe",
}


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def mat(name, rgb, metal=0.0, rough=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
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


def lathe(name, profile, segs, material, oval=1.0):
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), y, r * math.sin(a) * oval))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    bot, top = len(verts), len(verts) + 1
    verts.append((0, profile[0][1], 0))
    verts.append((0, profile[-1][1], 0))
    last = (len(profile) - 1) * segs
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((bot, n, i))
        faces.append((top, last + i, last + n))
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


def tube(name, pts, r, segs, material):
    verts, faces = [], []
    for i, (x, y, z) in enumerate(pts):
        if i < len(pts) - 1:
            dx, dy, dz = pts[i + 1][0] - x, pts[i + 1][1] - y, pts[i + 1][2] - z
        else:
            dx, dy, dz = x - pts[i - 1][0], y - pts[i - 1][1], z - pts[i - 1][2]
        ln = math.hypot(dx, dy, dz) or 1
        ux, uy, uz = dx / ln, dy / ln, dz / ln
        px, py = -uy, ux
        pl = math.hypot(px, py) or 1
        px, py = px / pl, py / pl
        qx, qy, qz = uy * 0 - uz * py, uz * px - ux * 0, ux * py - uy * px
        for k in range(segs):
            a = (k / segs) * math.tau
            c, s = math.cos(a), math.sin(a)
            verts.append((x + (px * c + qx * s) * r, y + (py * c + qy * s) * r, z + qz * s * r))
    for i in range(len(pts) - 1):
        qs(faces, i * segs, (i + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def save(name: str):
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    if bpy.context.scene.objects:
        bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print("OK", name)


# --- builders ---
WOOD = (0.55, 0.36, 0.18)
STEEL = (0.62, 0.64, 0.66)
DARK = (0.12, 0.12, 0.13)
PLAS = (0.2, 0.45, 0.75)


def stick():
    w = mat("w", WOOD, 0, 0.7)
    lathe("s", [(0.018, 0), (0.02, 0.04), (0.016, 0.4), (0.014, 0.75), (0.01, 0.8)], 10, w)


def pan():
    i, h = mat("i", (0.14, 0.14, 0.15), 0.85, 0.4), mat("h", WOOD, 0, 0.75)
    lathe("dish", [(0.11, 0.0), (0.12, 0.008), (0.118, 0.03), (0.1, 0.032)], 24, i)
    box("handle", 0.11, 0.32, -0.012, 0.012, -0.01, 0.01, h)


def crowbar():
    s = mat("s", (0.35, 0.12, 0.08), 0.8, 0.35)
    lathe("sh", [(0.012, 0), (0.013, 0.5), (0.013, 0.62)], 8, s)
    tube("hook", [(0, 0.62, 0), (0.02, 0.68, 0), (0.05, 0.7, 0), (0.07, 0.64, 0)], 0.011, 8, s)
    tube("chisel", [(0, 0, 0), (0.04, -0.02, 0)], 0.01, 6, s)


def nunchaku():
    w, c = mat("w", DARK, 0, 0.6), mat("c", (0.2, 0.2, 0.2), 0, 0.8)
    lathe("a", [(0.014, 0), (0.015, 0.16)], 8, w)
    lathe("b", [(0.014, 0.24), (0.015, 0.4)], 8, w)
    tube("cord", [(0, 0.16, 0), (0, 0.24, 0)], 0.004, 6, c)


def cleaver():
    w, s = mat("w", WOOD, 0, 0.7), mat("s", STEEL, 0.9, 0.25)
    lathe("h", [(0.014, 0), (0.015, 0.12)], 8, w)
    box("b", -0.01, 0.09, 0.1, 0.34, -0.006, 0.006, s)


def umbrella():
    s, f = mat("s", DARK, 0.4, 0.4), mat("f", (0.15, 0.2, 0.45), 0, 0.55)
    lathe("shaft", [(0.008, 0.04), (0.007, 0.85)], 8, s)
    lathe("handle", [(0.016, 0), (0.018, 0.05), (0.01, 0.06)], 8, mat("h", WOOD, 0, 0.6))
    for i in range(8):
        a = i / 8 * math.tau
        tube(f"r{i}", [(0, 0.86, 0), (0.09 * math.cos(a), 0.78, 0.09 * math.sin(a))], 0.003, 5, s)
    lathe("cap", [(0.012, 0.85), (0.004, 0.9)], 8, s)


def bottle():
    g = mat("g", (0.25, 0.55, 0.35), 0.05, 0.15)
    g.use_nodes = True
    lathe("b", [(0.032, 0), (0.038, 0.04), (0.036, 0.16), (0.018, 0.2), (0.014, 0.28)], 12, g)


def extinguisher():
    r, m = mat("r", (0.7, 0.08, 0.08), 0.3, 0.4), mat("s", STEEL, 0.85, 0.3)
    lathe("body", [(0.055, 0.02), (0.06, 0.08), (0.06, 0.38), (0.04, 0.42)], 14, r)
    lathe("valve", [(0.018, 0.42), (0.02, 0.48)], 8, m)
    box("hose", 0.02, 0.08, 0.44, 0.47, -0.01, 0.01, m)


def rollingPin():
    w = mat("w", (0.78, 0.62, 0.4), 0, 0.55)
    lathe("p", [(0.012, 0), (0.014, 0.06), (0.028, 0.1), (0.03, 0.32), (0.014, 0.36), (0.012, 0.42)], 14, w)


def chain():
    s = mat("s", STEEL, 0.9, 0.3)
    for i in range(8):
        y = 0.02 + i * 0.055
        segs, R, r = 10, 0.018, 0.005
        verts, faces = [], []
        for v in range(8):
            ph = v / 7 * math.tau
            for u in range(segs):
                th = u / segs * math.tau
                # torus in XY or XZ alternating
                if i % 2 == 0:
                    x = (R + r * math.cos(th)) * math.cos(ph)
                    z = (R + r * math.cos(th)) * math.sin(ph)
                    yy = y + r * math.sin(th)
                else:
                    x = r * math.sin(th)
                    z = (R + r * math.cos(th)) * math.sin(ph)
                    yy = y + (R + r * math.cos(th)) * math.cos(ph)
                verts.append((x, yy, z))
        for v in range(7):
            qs(faces, v * segs, (v + 1) * segs, segs)
        ob = mesh(f"L{i}", verts, faces)
        ob.data.materials.append(s)


def skateboard():
    w, m = mat("w", (0.75, 0.55, 0.25), 0, 0.55), mat("t", DARK, 0.4, 0.5)
    box("deck", -0.1, 0.1, 0.0, 0.78, -0.008, 0.008, w)
    for y in (0.12, 0.66):
        box(f"tr{y}", -0.07, 0.07, y - 0.02, y + 0.02, -0.025, -0.008, m)


def hammer():
    w, s = mat("w", WOOD, 0, 0.7), mat("s", STEEL, 0.9, 0.28)
    lathe("h", [(0.014, 0), (0.015, 0.28)], 8, w)
    box("head", -0.055, 0.04, 0.26, 0.34, -0.018, 0.018, s)
    box("claw", 0.03, 0.08, 0.27, 0.33, -0.006, 0.006, s)


def wrench():
    s = mat("s", STEEL, 0.9, 0.28)
    box("bar", -0.01, 0.01, 0.02, 0.22, -0.006, 0.006, s)
    box("open", -0.028, 0.028, 0.2, 0.26, -0.007, 0.007, s)
    box("box", -0.022, 0.022, 0.0, 0.04, -0.01, 0.01, s)


def machete():
    w, s = mat("w", WOOD, 0, 0.7), mat("s", STEEL, 0.9, 0.22)
    lathe("h", [(0.016, 0), (0.017, 0.12)], 8, w)
    box("b", -0.008, 0.04, 0.1, 0.52, -0.004, 0.004, s)


def pickaxe():
    w, s = mat("w", WOOD, 0, 0.7), mat("s", STEEL, 0.85, 0.3)
    lathe("h", [(0.016, 0), (0.018, 0.85)], 8, w)
    box("p", -0.16, 0.16, 0.82, 0.9, -0.02, 0.02, s)


def bone():
    b = mat("b", (0.86, 0.82, 0.7), 0, 0.55)
    lathe("b", [(0.028, 0), (0.022, 0.04), (0.016, 0.2), (0.022, 0.36), (0.03, 0.4)], 10, b)


def selfie():
    p, s = mat("p", DARK, 0.05, 0.4), mat("s", STEEL, 0.7, 0.3)
    lathe("h", [(0.014, 0), (0.012, 0.9)], 8, s)
    box("phone", -0.04, 0.04, 0.9, 1.06, -0.006, 0.006, p)


def gpu():
    pcb, s = mat("p", (0.08, 0.35, 0.12), 0.1, 0.4), mat("s", (0.2, 0.22, 0.25), 0.6, 0.35)
    box("card", -0.02, 0.02, 0.0, 0.27, -0.11, 0.11, pcb)
    lathe("fan", [(0.04, 0.08), (0.042, 0.1), (0.01, 0.1)], 12, s)


def barreta():
    s = mat("s", STEEL, 0.85, 0.32)
    lathe("b", [(0.014, 0), (0.015, 1.0)], 8, s)
    box("ch", -0.004, 0.028, 0.98, 1.05, -0.008, 0.008, s)


def rake():
    w, s = mat("w", WOOD, 0, 0.7), mat("s", STEEL, 0.8, 0.35)
    lathe("h", [(0.014, 0), (0.015, 1.0)], 8, w)
    box("head", -0.12, 0.12, 0.98, 1.02, -0.008, 0.008, s)
    for i in range(9):
        x = -0.1 + i * 0.025
        box(f"t{i}", x - 0.004, x + 0.004, 1.0, 1.12, -0.004, 0.004, s)


def o2tank():
    t, s = mat("t", (0.15, 0.35, 0.7), 0.4, 0.35), mat("s", STEEL, 0.85, 0.3)
    lathe("tank", [(0.05, 0.02), (0.055, 0.08), (0.055, 0.55), (0.03, 0.6)], 14, t)
    lathe("val", [(0.016, 0.6), (0.018, 0.66)], 8, s)


def anchor():
    s = mat("s", (0.35, 0.38, 0.4), 0.8, 0.4)
    lathe("sh", [(0.016, 0.15), (0.018, 0.7)], 8, s)
    box("ring", -0.04, 0.04, 0.0, 0.08, -0.01, 0.01, s)
    tube("arm", [(0, 0.2, 0), (0.12, 0.05, 0), (0.14, 0.12, 0)], 0.014, 8, s)
    tube("arm2", [(0, 0.2, 0), (-0.12, 0.05, 0), (-0.14, 0.12, 0)], 0.014, 8, s)


def cricket():
    w = mat("w", (0.72, 0.58, 0.32), 0, 0.6)
    lathe("h", [(0.016, 0), (0.018, 0.28)], 8, w)
    box("face", -0.04, 0.04, 0.26, 0.85, -0.012, 0.018, w)


def morningstar():
    w, s = mat("w", WOOD, 0, 0.7), mat("s", STEEL, 0.9, 0.28)
    lathe("h", [(0.016, 0), (0.017, 0.7)], 8, w)
    lathe("ball", [(0.05, 0.78), (0.055, 0.82), (0.02, 0.88)], 12, s)
    for i in range(8):
        a = i / 8 * math.tau
        tube(f"sp{i}", [(0, 0.82, 0), (0.07 * math.cos(a), 0.82, 0.07 * math.sin(a))], 0.006, 5, s)


def whip():
    l = mat("l", (0.35, 0.18, 0.1), 0, 0.7)
    pts = [(0.02 * math.sin(i * 0.4), i * 0.06, 0) for i in range(20)]
    tube("w", pts, 0.007, 6, l)
    lathe("h", [(0.016, 0), (0.017, 0.08)], 8, l)


def guitar():
    w, s = mat("w", (0.45, 0.22, 0.1), 0, 0.5), mat("n", WOOD, 0, 0.6)
    lathe("body", [(0.08, 0.05), (0.12, 0.15), (0.1, 0.28), (0.04, 0.35)], 16, w, oval=0.35)
    box("neck", -0.018, 0.018, 0.32, 0.85, -0.01, 0.01, s)


def cable():
    c = mat("c", DARK, 0.05, 0.55)
    pts = [(0.03 * math.sin(i * 0.5), i * 0.055, 0.02 * math.cos(i * 0.4)) for i in range(22)]
    tube("c", pts, 0.008, 6, c)


def aerosol():
    m = mat("m", (0.75, 0.75, 0.78), 0.7, 0.3)
    lathe("c", [(0.022, 0), (0.025, 0.03), (0.024, 0.16), (0.012, 0.19)], 12, m)
    box("noz", -0.006, 0.006, 0.18, 0.22, -0.008, 0.008, DARK and mat("n", DARK, 0.1, 0.4))


def torch():
    s, n = mat("s", STEEL, 0.85, 0.3), mat("n", (0.8, 0.35, 0.08), 0.2, 0.4)
    lathe("h", [(0.018, 0), (0.02, 0.25), (0.016, 0.55)], 10, s)
    lathe("tip", [(0.012, 0.55), (0.02, 0.62), (0.008, 0.7)], 8, n)


def ham():
    m, b = mat("m", (0.7, 0.4, 0.38), 0, 0.55), mat("b", WOOD, 0, 0.7)
    lathe("h", [(0.05, 0.08), (0.07, 0.18), (0.045, 0.4), (0.02, 0.48)], 12, m)
    lathe("bone", [(0.014, 0.45), (0.016, 0.58)], 8, b)


def plank():
    w = mat("w", (0.62, 0.42, 0.2), 0, 0.7)
    box("p", -0.06, 0.06, 0, 1.0, -0.012, 0.012, w)


def plasticBottle():
    p = mat("p", (0.45, 0.7, 0.85), 0.05, 0.25)
    lathe("b", [(0.03, 0), (0.035, 0.04), (0.032, 0.18), (0.014, 0.22), (0.012, 0.26)], 12, p)


def plasticKnife():
    p = mat("p", (0.85, 0.88, 0.9), 0.05, 0.4)
    box("h", -0.01, 0.01, 0, 0.1, -0.006, 0.006, p)
    box("b", -0.008, 0.008, 0.08, 0.22, -0.002, 0.002, p)


def insecticide():
    g, n = mat("g", (0.15, 0.45, 0.18), 0.05, 0.45), mat("n", DARK, 0.1, 0.4)
    lathe("c", [(0.028, 0), (0.03, 0.18), (0.014, 0.22)], 10, g)
    box("noz", -0.008, 0.008, 0.2, 0.28, -0.006, 0.02, n)


def nailbat():
    w, s = mat("w", WOOD, 0, 0.7), mat("s", STEEL, 0.9, 0.3)
    lathe("b", [(0.02, 0), (0.028, 0.08), (0.022, 0.3), (0.035, 0.7), (0.02, 0.82)], 12, w)
    for i in range(10):
        y = 0.35 + i * 0.04
        box(f"n{i}", 0.02, 0.045, y, y + 0.008, -0.004, 0.004, s)


def throwingDagger():
    s, w = mat("s", STEEL, 0.95, 0.2), mat("w", DARK, 0, 0.5)
    box("b", -0.012, 0.012, 0.08, 0.28, -0.003, 0.003, s)
    lathe("h", [(0.012, 0), (0.013, 0.09)], 8, w)


def boleadora():
    l, s = mat("l", WOOD, 0, 0.7), mat("st", STEEL, 0.7, 0.4)
    tube("c", [(0, 0, 0), (0, 0.25, 0), (0.08, 0.45, 0)], 0.005, 6, l)
    tube("c2", [(0, 0, 0), (0, 0.25, 0), (-0.08, 0.45, 0)], 0.005, 6, l)
    lathe("b1", [(0.028, 0.48), (0.03, 0.52), (0.01, 0.55)], 10, s)
    # offset second ball
    ob = lathe("b2", [(0.028, 0.48), (0.03, 0.52), (0.01, 0.55)], 10, s)
    ob.location.x = -0.08


def javelin():
    w, s = mat("w", WOOD, 0, 0.65), mat("s", STEEL, 0.9, 0.22)
    lathe("sh", [(0.012, 0), (0.011, 1.5)], 8, w)
    lathe("tip", [(0.014, 1.48), (0.004, 1.62)], 8, s)


def molotov():
    g, r = mat("g", (0.2, 0.45, 0.25), 0.05, 0.15), mat("r", (0.7, 0.55, 0.3), 0, 0.8)
    lathe("b", [(0.03, 0), (0.035, 0.04), (0.032, 0.14), (0.014, 0.18), (0.012, 0.22)], 12, g)
    lathe("rag", [(0.016, 0.2), (0.01, 0.28)], 8, r)


def tearGas():
    s, y = mat("s", STEEL, 0.7, 0.35), mat("y", (0.75, 0.65, 0.1), 0.1, 0.4)
    lathe("c", [(0.028, 0), (0.032, 0.04), (0.03, 0.12), (0.02, 0.14)], 12, s)
    lathe("top", [(0.022, 0.14), (0.018, 0.16)], 8, y)


def bazooka():
    s = mat("s", (0.28, 0.32, 0.22), 0.5, 0.45)
    lathe("t", [(0.055, 0), (0.06, 0.08), (0.058, 0.7), (0.05, 0.78)], 14, s)
    box("sight", -0.02, 0.02, 0.4, 0.5, 0.05, 0.08, s)


def frisbee():
    p = mat("p", (0.85, 0.2, 0.12), 0.05, 0.4)
    lathe("f", [(0.11, 0), (0.12, 0.008), (0.08, 0.016), (0.02, 0.014)], 20, p)


def bow():
    w, st = mat("w", WOOD, 0, 0.55), mat("s", (0.85, 0.82, 0.7), 0, 0.4)
    pts = [(0.04 * ((i / 16) - 0.5) ** 2 * 4, (i / 16) * 1.2, 0) for i in range(17)]
    tube("limb", pts, 0.01, 8, w)
    tube("string", [(pts[0][0] - 0.02, pts[0][1], 0), (pts[-1][0] - 0.02, pts[-1][1], 0)], 0.002, 5, st)


def crossbow():
    w, s = mat("w", WOOD, 0, 0.55), mat("m", STEEL, 0.85, 0.3)
    box("stock", -0.02, 0.02, 0, 0.45, -0.018, 0.018, w)
    box("prod", -0.18, 0.18, 0.4, 0.45, -0.01, 0.01, s)


BUILD = {
    "stick": stick, "pan": pan, "crowbar": crowbar, "nunchaku": nunchaku,
    "cleaver": cleaver, "umbrella": umbrella, "bottle": bottle,
    "extinguisher": extinguisher, "rollingPin": rollingPin, "chain": chain,
    "skateboard": skateboard, "hammer": hammer, "wrench": wrench,
    "machete": machete, "pickaxe": pickaxe, "bone": bone, "selfie": selfie,
    "gpu": gpu, "barreta": barreta, "rake": rake, "o2tank": o2tank,
    "anchor": anchor, "cricket": cricket, "morningstar": morningstar,
    "whip": whip, "guitar": guitar, "cable": cable, "aerosol": aerosol,
    "torch": torch, "ham": ham, "plank": plank, "plasticBottle": plasticBottle,
    "plasticKnife": plasticKnife, "insecticide": insecticide, "nailbat": nailbat,
    "throwingDagger": throwingDagger, "boleadora": boleadora, "javelin": javelin,
    "molotov": molotov, "tearGas": tearGas, "bazooka": bazooka, "frisbee": frisbee,
    "bow": bow, "crossbow": crossbow,
}


def main():
    only = [a for a in sys.argv if a in BUILD]
    names = only or list(BUILD)
    for name in names:
        if name in SKIP:
            continue
        nuke()
        BUILD[name]()
        save(name)


if __name__ == "__main__":
    main()
