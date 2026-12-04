"""Pala cuadrada con mango D. Uso:
  blender --background --python tools/blender/export_shovel.py
+Y, D-handle en origen, hoja hacia +Y.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "models" / "weapons"
BLEND_DIR = ROOT / "tools" / "blender"
L = 1.12
BLADE_Y0 = 0.68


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
            verts.append((r * math.cos(a), y, r * math.sin(a)))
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


def tube_path(name: str, pts: list[tuple[float, float, float]], r: float, segs: int, material) -> bpy.types.Object:
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for i, (x, y, z) in enumerate(pts):
        if i < len(pts) - 1:
            dx, dy, dz = pts[i + 1][0] - x, pts[i + 1][1] - y, pts[i + 1][2] - z
        else:
            dx, dy, dz = x - pts[i - 1][0], y - pts[i - 1][1], z - pts[i - 1][2]
        ln = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
        ux, uy, uz = dx / ln, dy / ln, dz / ln
        px, py = -uy, ux
        pl = math.sqrt(px * px + py * py) or 1
        px, py = px / pl, py / pl
        qx, qy, qz = uy * 0 - uz * py, uz * px - ux * 0, ux * py - uy * px
        for k in range(segs):
            ang = (k / segs) * math.tau
            c, s = math.cos(ang), math.sin(ang)
            verts.append((x + (px * c + qx * s) * r, y + (py * c + qy * s) * r, z + (0 * c + qz * s) * r))
    for i in range(len(pts) - 1):
        quad_strip(faces, i * segs, (i + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def d_handle(wood, blue) -> None:
    # mango de madera (eje X)
    segs = 12
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    r, half = 0.016, 0.055
    for s, x in enumerate((-half, half)):
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((x, r * math.cos(a) * 0.35 + 0.012, r * math.sin(a)))
    quad_strip(faces, 0, segs, segs)
    ob = mesh("DWood", verts, faces)
    ob.data.materials.append(wood)
    shade(ob)
    # D azul: de cuello a extremos
    for sx in (-1.0, 1.0):
        pts = [
            (sx * 0.018, 0.055, 0.0),
            (sx * 0.038, 0.032, 0.0),
            (sx * 0.052, 0.014, 0.0),
            (sx * 0.055, 0.012, 0.0),
        ]
        tube_path(f"DArm{'R' if sx > 0 else 'L'}", pts, 0.0075, 8, blue)
    # tapas azules en el palo
    tube_path("DCapL", [(-0.056, 0.012, 0.0), (-0.062, 0.012, 0.0)], 0.017, 8, blue)
    tube_path("DCapR", [(0.056, 0.012, 0.0), (0.062, 0.012, 0.0)], 0.017, 8, blue)


def blade(steel) -> None:
    """Hoja cuadrada cóncava, 3 nervaduras, hombros al cuello."""
    nx, ny = 10, 12
    w0, w1 = 0.095, 0.118  # ancho arriba / abajo
    h = 0.38
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []

    def z_dish(u: float, v: float) -> float:
        # u 0..1 x, v 0..1 y  (0 cuello, 1 filo)
        dish = -0.022 * math.sin(v * math.pi * 0.85) * (1 - abs(u - 0.5) * 1.4)
        # 3 ribs
        for cx in (0.28, 0.5, 0.72):
            d = abs(u - cx)
            if d < 0.07:
                dish += 0.009 * (1 - d / 0.07) * (0.2 + 0.8 * v)
        return dish

    for j in range(ny + 1):
        v = j / ny
        y = BLADE_Y0 + v * h
        half = w0 + (w1 - w0) * (v ** 0.85)
        # hombros: angosto cerca del cuello
        if v < 0.12:
            half *= 0.28 + v / 0.12 * 0.72
        for i in range(nx + 1):
            u = i / nx
            x = -half + 2 * half * u
            verts.append((x, y, z_dish(u, v)))
    # dorso (offset +Z pequeño = reverso)
    back = len(verts)
    for j in range(ny + 1):
        v = j / ny
        y = BLADE_Y0 + v * h
        half = w0 + (w1 - w0) * (v ** 0.85)
        if v < 0.12:
            half *= 0.28 + v / 0.12 * 0.72
        for i in range(nx + 1):
            u = i / nx
            x = -half + 2 * half * u
            verts.append((x, y, z_dish(u, v) + 0.0035))
    col = nx + 1
    for j in range(ny):
        for i in range(nx):
            a = j * col + i
            b = a + 1
            c = a + col + 1
            d = a + col
            faces.append((a, b, c, d))
            a2 = back + a
            faces.append((a2, a2 + col, a2 + col + 1, a2 + 1))
    # bordes
    for j in range(ny):
        # izq
        a = j * col
        faces.append((a, a + col, back + a + col, back + a))
        # der
        a = j * col + nx
        faces.append((a, back + a, back + a + col, a + col))
    for i in range(nx):
        # filo
        a = ny * col + i
        faces.append((a, back + a, back + a + 1, a + 1))
        # hombro
        a = i
        faces.append((a, a + 1, back + a + 1, back + a))
    ob = mesh("Blade", verts, faces)
    ob.data.materials.append(steel)
    shade(ob)


def neck(steel) -> None:
    lathe("Collar", [
        (0.016, 0.62),
        (0.022, 0.64),
        (0.024, 0.70),
        (0.018, BLADE_Y0 + 0.02),
    ], 12, steel)
    # aletas a la hoja
    for sx in (-1.0, 1.0):
        pts = [
            (sx * 0.012, 0.70, 0.0),
            (sx * 0.035, 0.74, -0.004),
            (sx * 0.055, 0.78, -0.012),
        ]
        tube_path(f"Shoulder{'R' if sx > 0 else 'L'}", pts, 0.008, 6, steel)


def main() -> None:
    nuke()
    wood = mat("ShovelWood", (0.76, 0.62, 0.38), 0.0, 0.55)
    blue = mat("ShovelBlue", (0.22, 0.28, 0.62), 0.25, 0.38)
    steel = mat("ShovelSteel", (0.18, 0.19, 0.20), 0.88, 0.28)
    black = mat("ShovelBlack", (0.06, 0.06, 0.07), 0.4, 0.45)
    d_handle(wood, blue)
    lathe("BlueSocket", [(0.018, 0.048), (0.019, 0.085), (0.016, 0.10)], 10, blue)
    lathe("Shaft", [
        (0.0145, 0.095),
        (0.015, 0.25),
        (0.0152, 0.45),
        (0.0155, 0.62),
    ], 10, wood)
    lathe("Ferrule", [(0.016, 0.60), (0.018, 0.63), (0.017, 0.68)], 10, black)
    neck(steel)
    blade(steel)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_DIR / "shovel.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_DIR / "shovel.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print(f"OK {OUT_DIR / 'shovel.glb'}")


if __name__ == "__main__":
    main()
