"""Martillo de uña Hamilton. Uso:
  blender --background --python tools/blender/export_hammer.py
+Y, mango en origen, cabeza al final.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
L = 0.40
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


def lathe(name, profile, segs, material, oval=0.62, ox=0.0):
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((ox + r * math.cos(a), y, r * math.sin(a) * oval))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def tube_path(name, pts, r, segs, material, oval_z=1.0):
    verts, faces = [], []
    for i, (x, y, z) in enumerate(pts):
        if i == 0:
            dx, dy, dz = pts[1][0] - x, pts[1][1] - y, pts[1][2] - z
        elif i == len(pts) - 1:
            dx, dy, dz = x - pts[i - 1][0], y - pts[i - 1][1], z - pts[i - 1][2]
        else:
            dx, dy, dz = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1], pts[i + 1][2] - pts[i - 1][2]
        ln = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
        dx, dy, dz = dx / ln, dy / ln, dz / ln
        ax, ay, az = (0.0, 1.0, 0.0) if abs(dx) > 0.9 else (1.0, 0.0, 0.0)
        px, py, pz = ay * dz - az * dy, az * dx - ax * dz, ax * dy - ay * dx
        pl = math.sqrt(px * px + py * py + pz * pz) or 1.0
        px, py, pz = px / pl, py / pl, pz / pl
        qx, qy, qz = dy * pz - dz * py, dz * px - dx * pz, dx * py - dy * px
        for k in range(segs):
            a = k / segs * math.tau
            c, s = math.cos(a), math.sin(a) * oval_z
            verts.append((x + (px * c + qx * s) * r, y + (py * c + qy * s) * r, z + (pz * c + qz * s) * r))
    for s in range(len(pts) - 1):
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


def lathe_x(name, profile, segs, material, oy):
    """Cilindro en X (cara de golpe). profile = (r, x)."""
    verts, faces = [], []
    for r, x in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((x, oy + r * math.cos(a), r * math.sin(a)))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def claw_pts(z):
    """Uña hacia −X (atrás), curva hacia el mango."""
    pts = []
    n = 16
    for i in range(n):
        t = i / (n - 1)
        a = t * 1.25
        x = -0.016 - 0.062 * math.sin(a)
        y = 0.372 - 0.055 * (1 - math.cos(a))
        pts.append((x, y, z))
    return pts


def main():
    nuke()
    steel = mat("Steel", (0.62, 0.64, 0.66), 0.92, 0.34)
    orange = mat("Orange", (0.92, 0.28, 0.06), 0.05, 0.48)
    rubber = mat("Rubber", (0.10, 0.10, 0.11), 0.02, 0.82)
    darko = mat("OrangeDark", (0.75, 0.18, 0.04), 0.04, 0.5)

    # pomo + agujero
    lathe("Pommel", [(0.010, 0.0), (0.018, 0.008), (0.020, 0.022), (0.016, 0.032)], 14, rubber, oval=0.72)
    lathe("Hole", [(0.006, 0.006), (0.0065, 0.018)], 8, rubber, oval=0.5)

    # grip negro texturizado
    lathe("Grip", [(0.016, 0.028), (0.0175, 0.05), (0.018, 0.12), (0.017, 0.165), (0.015, 0.178)], 14, rubber)
    for i in range(6):
        y = 0.045 + i * 0.02
        lathe(f"GripRib{i}", [(0.0182, y), (0.0188, y + 0.004), (0.0182, y + 0.008)], 12, rubber)

    # fuste naranja
    lathe("Shaft", [(0.014, 0.168), (0.0155, 0.20), (0.016, 0.26), (0.0145, 0.318), (0.013, 0.338)], 14, orange)
    for i in range(5):
        y = 0.20 + i * 0.022
        lathe(f"ShaftRib{i}", [(0.0162, y), (0.017, y + 0.005), (0.0162, y + 0.01)], 12, darko)

    # collar naranja bajo la cabeza
    lathe("Collar", [(0.013, 0.328), (0.018, 0.338), (0.017, 0.348), (0.012, 0.352)], 12, orange)

    # cara de golpe (+X), uña (−X): no se pisan
    lathe_x("Face", [(0.014, 0.018), (0.016, 0.032), (0.0155, 0.052), (0.015, 0.068)], 14, steel, 0.372)
    box("Cheek", -0.018, 0.020, 0.352, 0.392, -0.013, 0.013, steel)
    tube_path("ClawA", claw_pts(0.008), 0.0065, 8, steel, oval_z=0.7)
    tube_path("ClawB", claw_pts(-0.008), 0.0065, 8, steel, oval_z=0.7)

    OUT.mkdir(parents=True, exist_ok=True)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "hammer.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "hammer.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK hammer")


if __name__ == "__main__":
    main()
