"""Hira-shuriken 4 puntas. Uso:
  blender --background --python tools/blender/export_shuriken.py
Plano XY, espesor Z, orificio central.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public" / "models" / "weapons"
BLEND_DIR = ROOT / "tools" / "blender"
R = 0.12
R_HOLE = 0.018
TH = 0.0055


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
        spec = bsdf.inputs.get("Specular IOR Level") or bsdf.inputs.get("Specular")
        if spec:
            spec.default_value = 0.55
    return m


def shade(ob: bpy.types.Object) -> None:
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def polar(r: float, a: float) -> tuple[float, float]:
    return (r * math.cos(a), r * math.sin(a))


def outline() -> list[tuple[float, float]]:
    """Silueta tipo la foto: 4 brazos, un filo más largo, concavidad entre puntas."""
    pts: list[tuple[float, float]] = []
    for i in range(4):
        a = i * (math.pi / 2) - math.pi / 2
        pts += [
            polar(0.026, a - 0.58),
            polar(0.038, a - 0.42),
            polar(0.072, a - 0.22),
            polar(0.108, a - 0.10),
            polar(R, a),
            polar(0.092, a + 0.16),
            polar(0.048, a + 0.38),
            polar(0.028, a + 0.52),
        ]
    return pts


def ring(r: float, n: int) -> list[tuple[float, float]]:
    return [polar(r, (i / n) * math.tau) for i in range(n)]


def extrude_with_hole(name: str, outer: list[tuple[float, float]], inner: list[tuple[float, float]], z0: float, z1: float, steel):
    no, ni = len(outer), len(inner)
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    for x, y in outer:
        verts.append((x, y, z0))
    for x, y in outer:
        verts.append((x, y, z1))
    off_i0 = len(verts)
    for x, y in inner:
        verts.append((x, y, z0))
    off_i1 = len(verts)
    for x, y in inner:
        verts.append((x, y, z1))
    # paredes exteriores
    for i in range(no):
        n = (i + 1) % no
        faces.append((i, n, no + n, no + i))
    # paredes del agujero (invertidas)
    for i in range(ni):
        n = (i + 1) % ni
        faces.append((off_i0 + i, off_i1 + i, off_i1 + n, off_i0 + n))
    # tapas: fan via puente outer→inner por índice proporcional
    for i in range(no):
        j0 = int(i * ni / no) % ni
        j1 = int(((i + 1) % no) * ni / no) % ni
        n = (i + 1) % no
        # tapa z0 invertida
        faces.append((i, off_i0 + j0, off_i0 + j1 if j1 != j0 else off_i0 + (j0 + 1) % ni, n))
        # tapa z1
        faces.append((no + i, no + n, off_i1 + (j1 if j1 != j0 else (j0 + 1) % ni), off_i1 + j0))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(steel)
    shade(ob)
    return ob


def bevel_rim(name: str, outer: list[tuple[float, float]], steel) -> bpy.types.Object:
    """Filo más fino en el perímetro."""
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, ...]] = []
    n = len(outer)
    inset = [(x * 0.94, y * 0.94) for x, y in outer]
    for x, y in outer:
        verts.append((x, y, 0.0))
    for x, y in inset:
        verts.append((x, y, TH * 0.35))
    for x, y in inset:
        verts.append((x, y, -TH * 0.35))
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
        faces.append((i, 2 * n + i, 2 * n + j, j))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(steel)
    shade(ob)
    return ob


def main() -> None:
    nuke()
    steel = mat("ShurikenSteel", (0.78, 0.80, 0.83), 0.96, 0.16)
    edge = mat("ShurikenEdge", (0.88, 0.90, 0.93), 0.98, 0.08)
    outer = outline()
    inner = ring(R_HOLE, 20)
    extrude_with_hole("Star", outer, inner, -TH, TH, steel)
    bevel_rim("Edge", outer, edge)
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    BLEND_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_DIR / "shuriken.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_DIR / "shuriken.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        use_selection=True,
    )
    print(f"OK {OUT_DIR / 'shuriken.glb'}")


if __name__ == "__main__":
    main()
