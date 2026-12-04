"""Paraguas cerrado. Uso:
  blender --background --python tools/blender/export_umbrella.py
+Y, gancho en origen, contera al final.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
L = 0.96
FOLDS = 8
SEGS = FOLDS * 6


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


def tube_path(name, pts, r, segs, material):
    verts, faces = [], []
    for i, (x, y, z) in enumerate(pts):
        if i == 0:
            dx, dy, dz = pts[1][0] - x, pts[1][1] - y, pts[1][2] - z
        elif i == len(pts) - 1:
            dx, dy, dz = x - pts[i - 1][0], y - pts[i - 1][1], z - pts[i - 1][2]
        else:
            dx, dy, dz = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1], pts[i + 1][2] - pts[i - 1][2]
        ln = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
        dx, dy, dz = dx / ln, dy / ln, dz / ln
        ax, ay, az = 1.0, 0.0, 0.0
        if abs(dx) > 0.9:
            ax, ay, az = 0.0, 1.0, 0.0
        px, py, pz = ay * dz - az * dy, az * dx - ax * dz, ax * dy - ay * dx
        pl = math.sqrt(px * px + py * py + pz * pz) or 1
        px, py, pz = px / pl, py / pl, pz / pl
        qx, qy, qz = dy * pz - dz * py, dz * px - dx * pz, dx * py - dy * px
        for k in range(segs):
            a = k / segs * math.tau
            c, s = math.cos(a), math.sin(a)
            verts.append((x + (px * c + qx * s) * r, y + (py * c + qy * s) * r, z + (pz * c + qz * s) * r))
    for s in range(len(pts) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def crook_pts():
    """Paraguas: toldo en +Y. El J queda en y≤0, punta otra vez hacia +Y (se cuelga del brazo)."""
    rad = 0.048
    cx, cy = rad, 0.0
    pts = []
    n = 36
    a0 = math.pi * 0.22
    a1 = -math.pi
    for i in range(n):
        t = i / (n - 1)
        a = a0 + t * (a1 - a0)
        pts.append((cx + rad * math.cos(a), cy + rad * math.sin(a), 0.0))
    pts.append((0.0, 0.04, 0.0))
    pts.append((0.0, 0.12, 0.0))
    return pts


def canopy(name, y0, y1, r0, r1, material):
    stacks = 18
    verts, faces = [], []
    for s in range(stacks + 1):
        t = s / stacks
        y = y0 + (y1 - y0) * t
        rt = r0 + (r1 - r0) * (t ** 1.15)
        # ensanche suave al inicio (corona)
        if t < 0.08:
            rt *= 0.55 + t / 0.08 * 0.45
        for i in range(SEGS):
            a = i / SEGS * math.tau
            fold = 0.5 + 0.5 * math.cos(a * FOLDS)
            r = rt * (0.72 + 0.28 * fold)
            # pliegue suelto tipo foto
            bulge = 0.006 * math.sin(t * math.pi) * (0.4 + fold)
            r += bulge
            verts.append((r * math.cos(a), y, r * math.sin(a)))
    for s in range(stacks):
        qs(faces, s * SEGS, (s + 1) * SEGS, SEGS)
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


def main():
    nuke()
    wood = mat("Wood", (0.78, 0.50, 0.18), 0.05, 0.38)
    cloth = mat("Cloth", (0.06, 0.06, 0.07), 0.02, 0.62)
    chrome = mat("Chrome", (0.78, 0.79, 0.81), 1.0, 0.18)
    ferr = mat("Ferrule", (0.08, 0.08, 0.09), 0.15, 0.45)
    strap_m = mat("Strap", (0.05, 0.05, 0.055), 0.02, 0.55)

    crook = crook_pts()
    tube_path("Handle", crook, 0.012, 12, wood)
    tx, ty, tz = crook[0]
    lathe("HandleTip", [(0.0, ty - 0.012), (0.012, ty - 0.003), (0.012, ty + 0.003), (0.0, ty + 0.012)], 12, wood, ox=tx, oz=tz)
    lathe("Shaft", [(0.012, 0.10), (0.008, 0.22), (0.0075, 0.78)], 10, wood)
    canopy("Canopy", 0.155, 0.84, 0.038, 0.016, cloth)

    # puntas de varilla bajo el gancho
    for i in range(FOLDS):
        a = i / FOLDS * math.tau
        x, z = 0.028 * math.cos(a), 0.028 * math.sin(a)
        lathe(f"Tip{i}", [(0.0018, 0.148), (0.0024, 0.162)], 6, chrome, ox=x, oz=z)

    # cinta / broche
    lathe("Strap", [(0.024, 0.38), (0.026, 0.392), (0.024, 0.404)], 16, strap_m)
    box("Buckle", 0.022, 0.030, 0.386, 0.400, -0.006, 0.006, ferr)

    lathe("WoodEnd", [(0.008, 0.84), (0.009, 0.86), (0.007, 0.875)], 10, wood)
    lathe("Ferrule", [(0.007, 0.875), (0.0072, 0.93), (0.006, 0.955), (0.004, 0.96)], 10, ferr)

    OUT.mkdir(parents=True, exist_ok=True)
    BLEND.mkdir(parents=True, exist_ok=True)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "umbrella.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "umbrella.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK umbrella")


if __name__ == "__main__":
    main()
