"""Tijeras de podar (cerco). Uso:
  blender --background --python tools/blender/export_pruning_shears.py
+Y, mangos en origen, puntas en +Y.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "models" / "weapons"
BLEND_DIR = ROOT / "tools" / "blender"
L = 0.82
PIVOT_Y = 0.36
ANG = 0.16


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


def rz(p: tuple[float, float, float], a: float) -> tuple[float, float, float]:
    x, y, z = p
    c, s = math.cos(a), math.sin(a)
    yy = y - PIVOT_Y
    return (x * c - yy * s, PIVOT_Y + x * s + yy * c, z)


def quad_strip(faces: list, a: int, b: int, segs: int) -> None:
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def wood_handle(name: str, sx: float, ang: float, wood) -> bpy.types.Object:
    segs = 14
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    # radio y offset X local (hacia afuera)
    profile = [
        (0.013, 0.0, sx * 0.038),
        (0.0155, 0.02, sx * 0.036),
        (0.016, 0.08, sx * 0.032),
        (0.0155, 0.18, sx * 0.026),
        (0.0145, 0.26, sx * 0.02),
        (0.0135, 0.30, sx * 0.016),
    ]
    for r, y, ox in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append(rz((ox + r * math.cos(a), y, r * math.sin(a) * 0.92), ang))
    for s in range(len(profile) - 1):
        quad_strip(faces, s * segs, (s + 1) * segs, segs)
    bot, top = len(verts), len(verts) + 1
    verts.append(rz((profile[0][2], profile[0][1], 0.0), ang))
    verts.append(rz((profile[-1][2], profile[-1][1], 0.0), ang))
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((bot, n, i))
        faces.append((top, (len(profile) - 1) * segs + i, (len(profile) - 1) * segs + n))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(wood)
    shade(ob)
    return ob


def ferrule(name: str, sx: float, ang: float, steel) -> bpy.types.Object:
    segs = 16
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    ox = sx * 0.015
    rings = [(0.0155, 0.295), (0.0162, 0.305), (0.0162, 0.328), (0.0148, 0.338)]
    for r, y in rings:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append(rz((ox + r * math.cos(a), y, r * math.sin(a) * 0.9), ang))
    for s in range(3):
        quad_strip(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(steel)
    shade(ob)
    return ob


def blade(name: str, sx: float, ang: float, steel) -> bpy.types.Object:
    """Hoja plana ancha, filo interior, punta en diagonal."""
    th = 0.0026
    y0, y_mid, y1 = 0.348, 0.62, L
    # x inner (filo) cerca del eje, outer más afuera
    def ring(y: float, w_out: float, w_in: float, z: float) -> list[tuple[float, float, float]]:
        return [
            rz((sx * w_in, y, -z), ang),
            rz((sx * w_out, y, -z), ang),
            rz((sx * w_out, y, z), ang),
            rz((sx * w_in, y, z * 0.25), ang),
        ]

    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    rows = [
        ring(y0, 0.022, 0.002, th),
        ring(0.42, 0.028, 0.0012, th),
        ring(y_mid, 0.030, 0.0008, th * 0.95),
        ring(0.74, 0.026, 0.0006, th * 0.85),
        ring(y1 - 0.04, 0.018, 0.0004, th * 0.7),
        ring(y1, 0.004, 0.0002, th * 0.4),
    ]
    for row in rows:
        verts.extend(row)
    n = 4
    for i in range(len(rows) - 1):
        a, b = i * n, (i + 1) * n
        for k in range(n):
            k2 = (k + 1) % n
            faces.append((a + k, a + k2, b + k2, b + k))
    # tapa talón
    faces.append((0, 3, 2, 1))
    last = (len(rows) - 1) * n
    faces.append((last, last + 1, last + 2, last + 3))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(steel)
    shade(ob)
    return ob


def rivet(steel) -> None:
    segs = 16
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    zs = [-0.005, -0.0038, 0.0038, 0.005]
    rs = [0.005, 0.0072, 0.0072, 0.005]
    for z, r in zip(zs, rs):
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), PIVOT_Y, z))
    for ri in range(3):
        quad_strip(faces, ri * segs, (ri + 1) * segs, segs)
    bot, top = len(verts), len(verts) + 1
    verts.append((0.0, PIVOT_Y, zs[0]))
    verts.append((0.0, PIVOT_Y, zs[-1]))
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((bot, n, i))
        faces.append((top, 3 * segs + i, 3 * segs + n))
    ob = mesh("Rivet", verts, faces)
    ob.data.materials.append(steel)
    shade(ob)


def main() -> None:
    nuke()
    steel = mat("ShearSteel", (0.12, 0.12, 0.13), 0.85, 0.38)
    ferrule_m = mat("ShearFerrule", (0.72, 0.73, 0.74), 0.9, 0.28)
    wood = mat("ShearWood", (0.72, 0.55, 0.28), 0.0, 0.62)
    blade("BladeR", 1.0, ANG, steel)
    blade("BladeL", -1.0, -ANG, steel)
    wood_handle("HandleR", 1.0, ANG, wood)
    wood_handle("HandleL", -1.0, -ANG, wood)
    ferrule("FerruleR", 1.0, ANG, ferrule_m)
    ferrule("FerruleL", -1.0, -ANG, ferrule_m)
    rivet(steel)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    BLEND_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_DIR / "pruningShears.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_DIR / "pruningShears.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print(f"OK {OUT_DIR / 'pruningShears.glb'}")


if __name__ == "__main__":
    main()
