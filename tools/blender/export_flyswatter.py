"""Matamoscas (reja trapecio, mango con ojal). Uso:
  blender --background --python tools/blender/export_flyswatter.py
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "models" / "weapons"
BLEND_DIR = ROOT / "tools" / "blender"
L = 0.46
Y0, Y1 = 0.268, 0.455  # paleta
W0, W1 = 0.038, 0.074  # semi-ancho cuello / punta


def nuke() -> None:
    bpy.ops.wm.read_homefile(use_empty=True)


def mesh(name: str, verts: list, faces: list) -> bpy.types.Object:
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], [f for f in faces if len(set(f)) >= 3])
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


def quad_strip(faces: list, a: int, b: int, segs: int, closed: bool = True) -> None:
    n = segs if closed else segs - 1
    for i in range(n):
        j = (i + 1) % segs if closed else i + 1
        faces.append((a + i, a + j, b + j, b + i))


def box_prism(x0, x1, y0, y1, z0, z1) -> tuple[list, list]:
    v = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
    ]
    f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    return v, f


def append_prism(verts: list, faces: list, x0, x1, y0, y1, z0, z1) -> None:
    b = len(verts)
    v, f = box_prism(x0, x1, y0, y1, z0, z1)
    verts.extend(v)
    faces.extend(tuple(i + b for i in face) for face in f)


def tube_along(pts: list[tuple[float, float, float]], radius: float, segs: int) -> tuple[list, list]:
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for i, (x, y, z) in enumerate(pts):
        if i < len(pts) - 1:
            dx, dy, dz = pts[i + 1][0] - x, pts[i + 1][1] - y, pts[i + 1][2] - z
        else:
            dx, dy, dz = x - pts[i - 1][0], y - pts[i - 1][1], z - pts[i - 1][2]
        ln = math.hypot(dx, dy, dz) or 1.0
        ux, uy, uz = dx / ln, dy / ln, dz / ln
        px, py, pz = -uy, ux, 0.0
        pl = math.hypot(px, py) or 1.0
        px, py = px / pl, py / pl
        qx, qy, qz = uy * pz - uz * py, uz * px - ux * pz, ux * py - uy * px
        for k in range(segs):
            a = (k / segs) * math.tau
            c, s = math.cos(a), math.sin(a)
            verts.append((x + (px * c + qx * s) * radius, y + (py * c + qy * s) * radius, z + (pz * c + qz * s) * radius))
    for i in range(len(pts) - 1):
        quad_strip(faces, i * segs, (i + 1) * segs, segs)
    return verts, faces


def rounded_trap_loop(inset: float = 0.0) -> list[tuple[float, float]]:
    """Contorno trapecio con esquinas redondeadas, XY."""
    w0, w1 = W0 - inset, W1 - inset
    y0, y1 = Y0 + inset, Y1 - inset
    r = 0.012
    pts: list[tuple[float, float]] = []

    def corner(cx, cy, a0, a1) -> None:
        for k in range(5):
            t = a0 + (a1 - a0) * (k / 4)
            pts.append((cx + r * math.cos(t), cy + r * math.sin(t)))

    # sentido horario desde cuello izq
    corner(-w0 + r, y0 + r, math.pi, math.pi * 1.5)
    corner(w0 - r, y0 + r, -math.pi * 0.5, 0)
    corner(w1 - r, y1 - r, 0, math.pi * 0.5)
    corner(-w1 + r, y1 - r, math.pi * 0.5, math.pi)
    pts.append(pts[0])
    return pts


def handle(plastic) -> None:
    segs = 14
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    profile = [
        (0.0118, 0.0),
        (0.0124, 0.01),
        (0.0116, 0.035),
        (0.0108, 0.10),
        (0.0102, 0.18),
        (0.0106, 0.235),
        (0.016, 0.255),
        (0.022, Y0 + 0.004),
    ]
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a) * 1.25, y, r * math.sin(a) * 0.38))
    for s in range(len(profile) - 1):
        quad_strip(faces, s * segs, (s + 1) * segs, segs)
    # tapa punta mango (y=0) con ojal
    hy, hr_out, hr_in = 0.016, 0.0072, 0.0044
    # recorte: no tapa sólida; anillo en y≈0.016 a través de Z
    ob = mesh("Handle", verts, faces)
    ob.data.materials.append(plastic)
    shade(ob)

    # ojal: tubo corto en Z
    hv, hf = [], []
    hs = 14
    for z in (-0.008, 0.008):
        for r in (hr_out, hr_in):
            for i in range(hs):
                a = (i / hs) * math.tau
                hv.append((r * math.cos(a), hy, z))
    # z0 outer 0, z0 inner hs, z1 outer 2hs, z1 inner 3hs
    for i in range(hs):
        n = (i + 1) % hs
        hf.append((i, n, 2 * hs + n, 2 * hs + i))  # outer
        hf.append((hs + i, 3 * hs + i, 3 * hs + n, hs + n))  # inner
        hf.append((i, hs + i, hs + n, n))  # z0 rim
        hf.append((2 * hs + i, 2 * hs + n, 3 * hs + n, 3 * hs + i))
    hole = mesh("HangHole", hv, hf)
    hole.data.materials.append(plastic)
    shade(hole)


def frame_and_grid(plastic) -> None:
    loop = rounded_trap_loop(0.0)
    pts3 = [(x, y, 0.0) for x, y in loop]
    fv, ff = tube_along(pts3, 0.0046, 8)
    fr = mesh("Frame", fv, ff)
    fr.data.materials.append(plastic)
    shade(fr)

    # varillas verticales (paralelas al mango = +Y), una pieza cada una
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    n = 17
    pad = 0.007
    thick, z = 0.00135, 0.0024
    for i in range(n):
        u = (i + 0.5) / n
        xb = (-W0 + 2 * W0 * u) * 0.78
        xt = (-W1 + 2 * W1 * u) * 0.78
        yb, yt = Y0 + pad, Y1 - pad
        # prisma que interpola x
        steps = 1
        x0s, x1s = xb - thick, xb + thick
        x0e, x1e = xt - thick, xt + thick
        b = len(verts)
        verts += [
            (x0s, yb, -z), (x1s, yb, -z), (x1e, yt, -z), (x0e, yt, -z),
            (x0s, yb, z), (x1s, yb, z), (x1e, yt, z), (x0e, yt, z),
        ]
        faces += [
            (b, b + 1, b + 2, b + 3),
            (b + 4, b + 7, b + 6, b + 5),
            (b, b + 4, b + 5, b + 1),
            (b + 1, b + 5, b + 6, b + 2),
            (b + 2, b + 6, b + 7, b + 3),
            (b + 3, b + 7, b + 4, b),
        ]
    sl = mesh("Slats", verts, faces)
    sl.data.materials.append(plastic)


def main() -> None:
    nuke()
    plastic = mat("SwatterBlue", (0.16, 0.36, 0.66), 0.04, 0.38)
    handle(plastic)
    frame_and_grid(plastic)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_DIR / "flyswatter.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_DIR / "flyswatter.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print(f"OK {OUT_DIR / 'flyswatter.glb'}")


if __name__ == "__main__":
    main()
