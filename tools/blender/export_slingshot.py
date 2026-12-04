"""Gomera de madera. Uso:
  blender --background --python tools/blender/export_slingshot.py
+Y, mango en origen, horquilla hacia +Y.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "models" / "weapons"
BLEND_DIR = ROOT / "tools" / "blender"
H = 0.22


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


def quad_strip(faces: list, a: int, b: int, segs: int) -> None:
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def lathe(name: str, profile: list[tuple[float, float]], segs: int, material) -> bpy.types.Object:
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), y, r * math.sin(a) * 0.88))
    for s in range(len(profile) - 1):
        quad_strip(faces, s * segs, (s + 1) * segs, segs)
    bot, top = len(verts), len(verts) + 1
    verts.append((0.0, profile[0][1], 0.0))
    verts.append((0.0, profile[-1][1], 0.0))
    last = (len(profile) - 1) * segs
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((bot, n, i))
        faces.append((top, last + i, last + n))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def arm(name: str, sx: float, wood) -> bpy.types.Object:
    segs = 12
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    # (r, x, y, z)
    pts = [
        (0.014, sx * 0.006, 0.095, 0.0),
        (0.013, sx * 0.022, 0.12, 0.002),
        (0.012, sx * 0.038, 0.148, 0.004),
        (0.011, sx * 0.05, 0.175, 0.006),
        (0.0105, sx * 0.056, 0.198, 0.004),
        (0.0115, sx * 0.054, 0.208, 0.0),
        (0.006, sx * 0.05, 0.214, -0.002),
    ]
    for r, x, y, z in pts:
        for i in range(segs):
            a = (i / segs) * math.tau
            # ovalado, más chato en Z
            verts.append((x + r * math.cos(a) * 0.75, y + r * math.sin(a) * 0.15, z + r * math.sin(a) * 0.7))
    for s in range(len(pts) - 1):
        quad_strip(faces, s * segs, (s + 1) * segs, segs)
    cap = len(verts)
    verts.append((pts[-1][1], pts[-1][2], pts[-1][3]))
    last = (len(pts) - 1) * segs
    for i in range(segs):
        faces.append((last + i, last + (i + 1) % segs, cap))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(wood)
    shade(ob)
    return ob


def wrap(name: str, cx: float, cy: float, cz: float, rope) -> bpy.types.Object:
    segs, turns, sides = 10, 5, 6
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    R, r = 0.012, 0.0022
    n = turns * segs
    for i in range(n + 1):
        t = i / n
        a = t * turns * math.tau
        y = cy - 0.008 + t * 0.016
        ox, oz = math.cos(a) * R * 0.7, math.sin(a) * R
        for j in range(sides):
            b = (j / sides) * math.tau
            verts.append((
                cx + ox + math.cos(b) * r * math.cos(a),
                y + math.sin(b) * r,
                cz + oz + math.cos(b) * r * math.sin(a),
            ))
        if i < n:
            a0, b0 = i * sides, (i + 1) * sides
            for j in range(sides):
                j2 = (j + 1) % sides
                faces.append((a0 + j, a0 + j2, b0 + j2, b0 + j))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(rope)
    shade(ob)
    return ob


def tube_band(name: str, a: tuple[float, float, float], b: tuple[float, float, float], r: float, rubber) -> bpy.types.Object:
    segs, steps = 8, 8
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    dx, dy, dz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
    length = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
    ux, uy, uz = dx / length, dy / length, dz / length
    # perpendicular
    px, py, pz = -uy, ux, 0.0
    pl = math.sqrt(px * px + py * py) or 1
    px, py = px / pl, py / pl
    qx, qy, qz = uy * pz - uz * py, uz * px - ux * pz, ux * py - uy * px
    for s in range(steps + 1):
        t = s / steps
        cx = a[0] + dx * t
        cy = a[1] + dy * t
        cz = a[2] + dz * t
        rr = r * (1.0 + 0.15 * math.sin(t * math.pi))
        for i in range(segs):
            ang = (i / segs) * math.tau
            c, si = math.cos(ang), math.sin(ang)
            verts.append((cx + (px * c + qx * si) * rr, cy + (py * c + qy * si) * rr, cz + (pz * c + qz * si) * rr))
    for s in range(steps):
        quad_strip(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(rubber)
    shade(ob)
    return ob


def pouch(leather) -> bpy.types.Object:
    segs_u, segs_v = 12, 8
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    rx, ry, rz = 0.028, 0.012, 0.016
    for v in range(segs_v + 1):
        phi = (v / segs_v) * math.pi
        for u in range(segs_u):
            th = (u / segs_u) * math.tau
            verts.append((
                rx * math.sin(phi) * math.cos(th),
                0.062 + ry * math.cos(phi),
                -0.028 + rz * math.sin(phi) * math.sin(th),
            ))
    for v in range(segs_v):
        for u in range(segs_u):
            n = (u + 1) % segs_u
            a = v * segs_u + u
            b = v * segs_u + n
            c = (v + 1) * segs_u + n
            d = (v + 1) * segs_u + u
            faces.append((a, b, c, d))
    ob = mesh("Pouch", verts, faces)
    ob.data.materials.append(leather)
    shade(ob)
    return ob


def crotch(wood) -> bpy.types.Object:
    segs = 14
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    profile = [
        (0.016, 0.088),
        (0.02, 0.098),
        (0.018, 0.108),
        (0.008, 0.118),
    ]
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            # más ancho en X
            verts.append((r * math.cos(a) * 1.35, y, r * math.sin(a) * 0.7))
    for s in range(len(profile) - 1):
        quad_strip(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh("Crotch", verts, faces)
    ob.data.materials.append(wood)
    shade(ob)
    return ob


def main() -> None:
    nuke()
    wood = mat("SlingWood", (0.55, 0.36, 0.18), 0.0, 0.48)
    rope = mat("SlingRope", (0.62, 0.52, 0.32), 0.0, 0.78)
    rubber = mat("SlingRubber", (0.86, 0.78, 0.62), 0.0, 0.42)
    leather = mat("SlingLeather", (0.48, 0.32, 0.18), 0.0, 0.7)
    lathe("Grip", [
        (0.017, 0.0),
        (0.021, 0.01),
        (0.019, 0.028),
        (0.015, 0.055),
        (0.0135, 0.078),
        (0.014, 0.095),
    ], 16, wood)
    crotch(wood)
    arm("ArmR", 1.0, wood)
    arm("ArmL", -1.0, wood)
    wrap("WrapR", 0.054, 0.202, 0.002, rope)
    wrap("WrapL", -0.054, 0.202, 0.002, rope)
    pouch(leather)
    tip_r = (0.05, 0.198, 0.004)
    tip_l = (-0.05, 0.198, 0.004)
    pouch_r = (0.016, 0.058, -0.03)
    pouch_l = (-0.016, 0.058, -0.03)
    tube_band("BandR", tip_r, pouch_r, 0.0036, rubber)
    tube_band("BandL", tip_l, pouch_l, 0.0036, rubber)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    BLEND_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_DIR / "slingshot.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_DIR / "slingshot.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print(f"OK {OUT_DIR / 'slingshot.glb'}")


if __name__ == "__main__":
    main()
