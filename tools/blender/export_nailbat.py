"""Palo con clavos (tipo 2x4). Uso:
  blender --background --python tools/blender/export_nailbat.py
+Y, mango en origen, clavos hacia +Y.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
L = 0.82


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


def club_body(wood):
    """Mango redondo → palo rectangular con canto."""
    segs = 12
    verts, faces = [], []
    # rings: (rx, rz, y) — rx ancho, rz canto
    rings = [
        (0.018, 0.018, 0.0),
        (0.020, 0.020, 0.03),
        (0.019, 0.019, 0.22),
        (0.022, 0.020, 0.38),
        (0.028, 0.018, 0.48),
        (0.034, 0.016, 0.55),
        (0.038, 0.015, 0.68),
        (0.040, 0.014, 0.78),
        (0.038, 0.013, L),
    ]
    for rx, rz, y in rings:
        for i in range(segs):
            a = (i / segs) * math.tau
            # superellipse → más cuadrado hacia la punta
            t = y / L
            p = 2.0 + t * 4.0
            c, s = math.cos(a), math.sin(a)
            x = rx * math.copysign(abs(c) ** (2 / p), c)
            z = rz * math.copysign(abs(s) ** (2 / p), s)
            verts.append((x, y, z))
    for ri in range(len(rings) - 1):
        qs(faces, ri * segs, (ri + 1) * segs, segs)
    bot, top = len(verts), len(verts) + 1
    verts.append((0, 0, 0))
    verts.append((0, L, 0))
    last = (len(rings) - 1) * segs
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((bot, n, i))
        faces.append((top, last + i, last + n))
    ob = mesh("Club", verts, faces)
    ob.data.materials.append(wood)
    shade(ob)


def nail(name, origin, direction, length, rust, head_r=0.006):
    """Clavo: vástago + punta + cabeza."""
    dx, dy, dz = direction
    ln = math.hypot(dx, dy, dz) or 1
    ux, uy, uz = dx / ln, dy / ln, dz / ln
    # perpendicular
    px, py, pz = -uy, ux, 0.0
    pl = math.hypot(px, py) or 1
    px, py = px / pl, py / pl
    qx, qy, qz = uy * uz - uz * py, uz * px - ux * pz, ux * py - uy * px
    segs = 6
    r_shank = 0.0028
    verts, faces = [], []

    def ring(cx, cy, cz, r):
        out = []
        for i in range(segs):
            a = (i / segs) * math.tau
            c, s = math.cos(a), math.sin(a)
            out.append((cx + (px * c + qx * s) * r, cy + (py * c + qy * s) * r, cz + (pz * c + qz * s) * r))
        return out

    ox, oy, oz = origin
    # cabeza atrás
    hx, hy, hz = ox - ux * 0.004, oy - uy * 0.004, oz - uz * 0.004
    tx, ty, tz = ox + ux * length, oy + uy * length, oz + uz * length
    mx, my, mz = ox + ux * (length * 0.82), oy + uy * (length * 0.82), oz + uz * (length * 0.82)
    rings = [
        ring(hx, hy, hz, head_r * 0.4),
        ring(ox, oy, oz, head_r),
        ring(ox + ux * 0.003, oy + uy * 0.003, oz + uz * 0.003, r_shank),
        ring(mx, my, mz, r_shank * 0.85),
    ]
    for r in rings:
        verts.extend(r)
    verts.append((tx, ty, tz))
    tip = len(verts) - 1
    for ri in range(3):
        qs(faces, ri * segs, (ri + 1) * segs, segs)
    last = 3 * segs
    for i in range(segs):
        faces.append((last + i, last + (i + 1) % segs, tip))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(rust)
    shade(ob)


def nails(rust):
    # (ox, oy, oz, dx, dy, dz, length)
    specs = [
        (0.02, 0.72, 0.0, 0.9, 0.15, 0.2, 0.055),
        (-0.018, 0.70, 0.01, -0.85, 0.2, 0.25, 0.05),
        (0.0, 0.66, 0.016, 0.1, 0.1, 1.0, 0.048),
        (0.015, 0.62, -0.012, 0.7, -0.1, -0.6, 0.052),
        (-0.02, 0.64, -0.008, -0.9, 0.05, -0.3, 0.046),
        (0.008, 0.76, 0.012, 0.4, 0.35, 0.8, 0.058),
        (-0.01, 0.74, -0.014, -0.3, 0.2, -0.9, 0.05),
        (0.022, 0.68, 0.008, 1.0, 0.0, 0.15, 0.042),
        (0.0, 0.58, 0.014, -0.2, -0.15, 1.0, 0.04),
        (-0.016, 0.78, 0.006, -0.5, 0.4, 0.6, 0.054),
        (0.018, 0.54, -0.01, 0.8, -0.2, -0.4, 0.038),
        (0.006, 0.60, 0.0, 0.2, 0.9, 0.1, 0.035),  # cabeza visible (corto)
        (-0.008, 0.56, 0.004, -0.15, 0.95, 0.05, 0.032),
        (0.012, 0.50, 0.01, 0.55, 0.2, 0.7, 0.044),
        (-0.014, 0.52, -0.012, -0.6, 0.1, -0.7, 0.041),
        (0.02, 0.48, 0.006, 0.95, -0.05, 0.2, 0.036),
    ]
    for i, (ox, oy, oz, dx, dy, dz, length) in enumerate(specs):
        nail(f"Nail{i}", (ox, oy, oz), (dx, dy, dz), length, rust)


def main():
    nuke()
    wood = mat("NailbatWood", (0.42, 0.30, 0.18), 0.0, 0.72)
    rust = mat("NailRust", (0.45, 0.28, 0.16), 0.55, 0.48)
    club_body(wood)
    nails(rust)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "nailbat.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "nailbat.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print("OK nailbat")


if __name__ == "__main__":
    main()
