"""Raqueta de tenis (aro oval, encordado, grip). Uso:
  blender --background --python tools/blender/export_racket.py
+Y, mango en origen.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "models" / "weapons"
BLEND_DIR = ROOT / "tools" / "blender"
L = 0.685
CX, CY, A, B = 0.0, 0.50, 0.128, 0.168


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


def tube_path(name: str, pts: list[tuple[float, float, float]], radii: list[float], segs: int, material) -> bpy.types.Object:
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for i, ((x, y, z), r) in enumerate(zip(pts, radii)):
        if i < len(pts) - 1:
            dx, dy, dz = pts[i + 1][0] - x, pts[i + 1][1] - y, pts[i + 1][2] - z
        else:
            dx, dy, dz = x - pts[i - 1][0], y - pts[i - 1][1], z - pts[i - 1][2]
        ln = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
        ux, uy, uz = dx / ln, dy / ln, dz / ln
        px, py, pz = -uy, ux, 0.0
        pl = math.sqrt(px * px + py * py) or 1.0
        px, py = px / pl, py / pl
        qx, qy, qz = uy * pz - uz * py, uz * px - ux * pz, ux * py - uy * px
        for k in range(segs):
            ang = (k / segs) * math.tau
            c, s = math.cos(ang), math.sin(ang)
            verts.append((x + (px * c + qx * s) * r, y + (py * c + qy * s) * r, z + (pz * c + qz * s) * r))
    n = len(pts)
    for i in range(n - 1):
        quad_strip(faces, i * segs, (i + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def lathe(name: str, profile: list[tuple[float, float]], segs: int, material) -> bpy.types.Object:
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            # grip octogonal suave
            octt = 0.92 + 0.08 * abs(math.cos(a * 4))
            verts.append((r * math.cos(a) * octt, y, r * math.sin(a)))
    for s in range(len(profile) - 1):
        quad_strip(faces, s * segs, (s + 1) * segs, segs)
    bot = len(verts)
    verts.append((0.0, profile[0][1], 0.0))
    for i in range(segs):
        faces.append((bot, (i + 1) % segs, i))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def hoop(graphite) -> None:
    n = 48
    pts = []
    rs = []
    for i in range(n + 1):
        t = (i / n) * math.tau
        x = CX + A * math.cos(t)
        y = CY + B * math.sin(t)
        z = 0.0
        # beam ~11 mm, un poco más grueso en 3/9
        r = 0.011 + 0.002 * abs(math.cos(t))
        pts.append((x, y, z))
        rs.append(r)
    tube_path("Hoop", pts, rs, 8, graphite)


def throat(graphite) -> None:
    for sx in (-1.0, 1.0):
        pts = [
            (sx * 0.012, 0.20, 0.0),
            (sx * 0.028, 0.28, 0.0),
            (sx * 0.055, 0.36, 0.0),
            (sx * A * 0.72, CY - B * 0.72, 0.0),
        ]
        rs = [0.009, 0.010, 0.011, 0.011]
        tube_path(f"Throat{'R' if sx > 0 else 'L'}", pts, rs, 8, graphite)
    # puente del corazón
    pts = [(-A * 0.42, CY - B * 0.55, 0.0), (0.0, CY - B * 0.48, 0.0), (A * 0.42, CY - B * 0.55, 0.0)]
    tube_path("Yoke", pts, [0.008, 0.009, 0.008], 8, graphite)


def strings(string_m) -> None:
    mains, crosses = 16, 19
    xs = [CX + A * 0.82 * ((i + 0.5) / mains * 2 - 1) for i in range(mains)]
    ys = [CY + B * 0.82 * ((j + 0.5) / crosses * 2 - 1) for j in range(crosses)]

    def inside(x: float, y: float) -> bool:
        return ((x - CX) / (A * 0.88)) ** 2 + ((y - CY) / (B * 0.88)) ** 2 <= 1.0

    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    segs = 5
    r = 0.00115

    def add_seg(a: tuple[float, float], b: tuple[float, float]) -> None:
        ax, ay = a
        bx, by = b
        dx, dy = bx - ax, by - ay
        ln = math.sqrt(dx * dx + dy * dy) or 1
        px, py = -dy / ln, dx / ln
        base = len(verts)
        for t in (0.0, 1.0):
            x, y = ax + dx * t, ay + dy * t
            for k in range(segs):
                ang = (k / segs) * math.tau
                verts.append((x + math.cos(ang) * r * px * 0 + math.cos(ang) * r, y, math.sin(ang) * r))
                verts[-1] = (x + px * math.cos(ang) * r, y + py * math.cos(ang) * r, math.sin(ang) * r)
        quad_strip(faces, base, base + segs, segs)

    for x in xs:
        ys_in = [y for y in ys if inside(x, y)]
        if len(ys_in) >= 2:
            add_seg((x, min(ys_in)), (x, max(ys_in)))
    for y in ys:
        xs_in = [x for x in xs if inside(x, y)]
        if len(xs_in) >= 2:
            add_seg((min(xs_in), y), (max(xs_in), y))
    ob = mesh("Strings", verts, faces)
    ob.data.materials.append(string_m)
    shade(ob)


def bumper(plastic) -> None:
    pts = []
    rs = []
    for i in range(16):
        t = -0.55 + (i / 15) * 1.1
        x = CX + A * math.cos(t)
        y = CY + B * math.sin(t)
        pts.append((x, y, 0.0))
        rs.append(0.013)
    tube_path("Bumper", pts, rs, 6, plastic)


def main() -> None:
    nuke()
    graphite = mat("RacketFrame", (0.08, 0.08, 0.09), 0.15, 0.42)
    leather = mat("RacketGrip", (0.28, 0.16, 0.10), 0.0, 0.72)
    cap = mat("RacketCap", (0.85, 0.12, 0.12), 0.05, 0.4)
    string_m = mat("RacketString", (0.92, 0.90, 0.82), 0.0, 0.35)
    plastic = mat("RacketBumper", (0.12, 0.12, 0.13), 0.05, 0.5)
    lathe("Grip", [
        (0.018, 0.0),
        (0.0195, 0.012),
        (0.018, 0.05),
        (0.017, 0.12),
        (0.0155, 0.175),
        (0.012, 0.20),
    ], 12, leather)
    lathe("ButtCap", [(0.02, -0.004), (0.021, 0.006), (0.016, 0.012)], 12, cap)
    hoop(graphite)
    throat(graphite)
    bumper(plastic)
    strings(string_m)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_DIR / "racket.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_DIR / "racket.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print(f"OK {OUT_DIR / 'racket.glb'}")


if __name__ == "__main__":
    main()
