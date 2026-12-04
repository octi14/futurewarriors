"""Tijeras de cocina. Uso:
  blender --background --python tools/blender/export_scissors.py
+Y, aros cerca del origen, puntas en +Y.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "models" / "weapons"
BLEND_DIR = ROOT / "tools" / "blender"
L = 0.42
PIVOT_Y = 0.128


def nuke() -> None:
    bpy.ops.wm.read_homefile(use_empty=True)


def mesh(name: str, verts: list, faces: list) -> bpy.types.Object:
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def mat(name: str, color: tuple[float, float, float], metal: float, rough: float) -> bpy.types.Material:
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1)
        bsdf.inputs["Metallic"].default_value = metal
        bsdf.inputs["Roughness"].default_value = rough
    return m


def shade(ob: bpy.types.Object) -> None:
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def rot_z(p: tuple[float, float, float], a: float, oy: float) -> tuple[float, float, float]:
    x, y, z = p
    cy, sy = y - oy, 0.0
    c, s = math.cos(a), math.sin(a)
    nx = x * c - (y - oy) * s
    ny = oy + x * s + (y - oy) * c
    return (nx, ny, z)


def boxish(name: str, pts: list[tuple[float, float, float]]) -> bpy.types.Object:
    """8 verts: 0-3 bottom, 4-7 top (CCW)."""
    faces = [
        (0, 1, 2, 3),
        (4, 7, 6, 5),
        (0, 4, 5, 1),
        (1, 5, 6, 2),
        (2, 6, 7, 3),
        (3, 7, 4, 0),
    ]
    return mesh(name, pts, faces)


def blade(name: str, sx: float, ang: float, steel) -> bpy.types.Object:
    """Hoja cónica con filo interior biselado."""
    y0, y1 = PIVOT_Y - 0.012, L
    w0, w1 = 0.026, 0.0045
    th = 0.0028
    bevel = 0.007
    # x: sx*outer, inner (filo), z ±th
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    rings = 10
    for i in range(rings):
        t = i / (rings - 1)
        y = y0 + (y1 - y0) * t
        w = w0 * (1 - t) + w1 * t
        bv = bevel * (1 - t * 0.7)
        xo = sx * w
        xi = sx * bv * 0.15
        z0, z1 = -th * (1 - t * 0.35), th * (1 - t * 0.35)
        zf = th * 0.12
        # outer-back, outer-front, inner-bevel-front, inner-edge, inner-bevel-back
        raw = [
            (xo, y, z0),
            (xo, y, z1),
            (xi + sx * bv * 0.55, y, zf),
            (xi, y, 0.0),
            (xi + sx * bv * 0.55, y, -zf),
        ]
        for p in raw:
            verts.append(rot_z(p, ang, PIVOT_Y))
    n = 5
    for i in range(rings - 1):
        a, b = i * n, (i + 1) * n
        for k in range(n):
            k2 = (k + 1) % n
            faces.append((a + k, a + k2, b + k2, b + k))
    tip = len(verts)
    verts.append(rot_z((sx * 0.0008, y1 + 0.006, 0.0), ang, PIVOT_Y))
    last = (rings - 1) * n
    for k in range(n):
        faces.append((last + k, last + (k + 1) % n, tip))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(steel)
    shade(ob)
    return ob


def shank(name: str, sx: float, ang: float, steel) -> bpy.types.Object:
    y0, y1 = 0.078, PIVOT_Y + 0.012
    w, th = 0.007, 0.0032
    xo = sx * 0.011
    pts = [
        rot_z((xo - w * 0.35, y0, -th), ang, PIVOT_Y),
        rot_z((xo + w * 0.55, y0, -th), ang, PIVOT_Y),
        rot_z((xo + w * 0.55, y0, th), ang, PIVOT_Y),
        rot_z((xo - w * 0.35, y0, th), ang, PIVOT_Y),
        rot_z((sx * 0.004, y1, -th), ang, PIVOT_Y),
        rot_z((sx * 0.014, y1, -th), ang, PIVOT_Y),
        rot_z((sx * 0.014, y1, th), ang, PIVOT_Y),
        rot_z((sx * 0.004, y1, th), ang, PIVOT_Y),
    ]
    ob = boxish(name, pts)
    ob.data.materials.append(steel)
    shade(ob)
    return ob


def loop(name: str, cx: float, cy: float, R: float, r: float, plastic) -> bpy.types.Object:
    segs, sides = 22, 10
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for i in range(segs):
        a = (i / segs) * math.tau
        ox, oy = math.cos(a) * R, math.sin(a) * R
        for j in range(sides):
            b = (j / sides) * math.tau
            rr, zz = math.cos(b) * r, math.sin(b) * r
            verts.append((cx + ox * (1 + rr / R), cy + oy * (1 + rr / R), zz))
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(sides):
            nj = (j + 1) % sides
            a0 = i * sides + j
            a1 = i * sides + nj
            b0 = ni * sides + j
            b1 = ni * sides + nj
            faces.append((a0, b0, b1, a1))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(plastic)
    shade(ob)
    return ob


def screw(steel) -> bpy.types.Object:
    segs = 16
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    r_head, r_shaft = 0.0062, 0.0034
    zs = [-0.0048, -0.0032, 0.0032, 0.0048]
    rs = [r_head * 0.7, r_head, r_head, r_head * 0.7]
    for z, r in zip(zs, rs):
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), PIVOT_Y, z + r * 0 * 0))
            verts[-1] = (r * math.cos(a), PIVOT_Y, z)
    for ri in range(3):
        for i in range(segs):
            n = (i + 1) % segs
            a = ri * segs + i
            b = ri * segs + n
            c = (ri + 1) * segs + n
            d = (ri + 1) * segs + i
            faces.append((a, b, c, d))
    bot, top = len(verts), len(verts) + 1
    verts.append((0.0, PIVOT_Y, zs[0]))
    verts.append((0.0, PIVOT_Y, zs[-1]))
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((bot, n, i))
        faces.append((top, 3 * segs + i, 3 * segs + n))
    # slot
    slot = mesh("ScrewSlot", [
        (-0.0035, PIVOT_Y, 0.0049),
        (0.0035, PIVOT_Y, 0.0049),
        (0.0035, PIVOT_Y, 0.0056),
        (-0.0035, PIVOT_Y, 0.0056),
        (-0.0007, PIVOT_Y - 0.0002, 0.0049),
        (0.0007, PIVOT_Y - 0.0002, 0.0049),
        (0.0007, PIVOT_Y - 0.0002, 0.0056),
        (-0.0007, PIVOT_Y - 0.0002, 0.0056),
    ], [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
    ob = mesh("Screw", verts, faces)
    ob.data.materials.append(steel)
    slot.data.materials.append(steel)
    shade(ob)
    shade(slot)
    return ob


def main() -> None:
    nuke()
    steel = mat("ScissorSteel", (0.78, 0.80, 0.83), 0.95, 0.18)
    plastic = mat("ScissorPlastic", (0.42, 0.08, 0.07), 0.02, 0.48)
    ang = 0.13
    blade("BladeR", 1.0, ang, steel)
    blade("BladeL", -1.0, -ang, steel)
    shank("ShankR", 1.0, ang, steel)
    shank("ShankL", -1.0, -ang, steel)
    loop("LoopR", 0.026, 0.042, 0.022, 0.0048, plastic)
    loop("LoopL", -0.022, 0.038, 0.018, 0.0046, plastic)
    screw(steel)

    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    BLEND_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_DIR / "scissors.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_DIR / "scissors.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print(f"OK {OUT_DIR / 'scissors.glb'}")


if __name__ == "__main__":
    main()
