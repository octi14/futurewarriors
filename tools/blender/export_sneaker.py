"""Zapatilla rígida de prueba: +Y caña, +Z puntera (frame bootGrip)."""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "gear" / "boots"
BLEND = ROOT / "tools" / "blender"
SEGS = 32


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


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
    try:
        bpy.ops.object.modifier_add(type="WEIGHTED_NORMAL")
        bpy.ops.object.modifier_apply(modifier="WeightedNormal")
    except Exception:
        pass


def box(name, x0, x1, y0, y1, z0, z1, material):
    verts = [
        (x0, y0, z0),
        (x1, y0, z0),
        (x1, y1, z0),
        (x0, y1, z0),
        (x0, y0, z1),
        (x1, y0, z1),
        (x1, y1, z1),
        (x0, y1, z1),
    ]
    faces = [
        (0, 1, 2, 3),
        (4, 7, 6, 5),
        (0, 4, 5, 1),
        (1, 5, 6, 2),
        (2, 6, 7, 3),
        (3, 7, 4, 0),
    ]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if material:
        ob.data.materials.append(material)
    shade(ob)
    return ob


def lathe_y(name, profile, segs, material):
    """Perfil (radius, y) → sólido alrededor de +Y."""
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), y, r * math.sin(a)))
    for ring in range(len(profile) - 1):
        for i in range(segs):
            n = (i + 1) % segs
            a = ring * segs
            b = (ring + 1) * segs
            faces.append((a + i, a + n, b + n, b + i))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if material:
        ob.data.materials.append(material)
    shade(ob)
    return ob


def ellipse_loft(name, rings, segs, material):
    """rings: list of (cx, cy, cz, rx, rz) en plano XZ, cy = altura."""
    verts, faces = [], []
    for cx, cy, cz, rx, rz in rings:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((cx + rx * math.cos(a), cy, cz + rz * math.sin(a)))
    for ring in range(len(rings) - 1):
        for i in range(segs):
            n = (i + 1) % segs
            a = ring * segs
            b = (ring + 1) * segs
            faces.append((a + i, a + n, b + n, b + i))
    # tapas
    for i in range(1, segs - 1):
        faces.append((0, i, i + 1))
    last = (len(rings) - 1) * segs
    for i in range(1, segs - 1):
        faces.append((last, last + i + 1, last + i))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if material:
        ob.data.materials.append(material)
    shade(ob)
    return ob


def dump(name):
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"boot_{name}.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK boot", name)


def sneaker():
    """
    Zapatilla moderna baja.
    Origen ≈ centro suela; +Y arriba; +Z puntera.
    Largo ~0.28, ancho ~0.11, alto ~0.12.
    """
    nuke()
    upper = mat("Upper", (0.82, 0.18, 0.22), 0.0, 0.62)
    upperDark = mat("UpperDark", (0.55, 0.1, 0.12), 0.0, 0.7)
    midsole = mat("Midsole", (0.92, 0.92, 0.9), 0.0, 0.55)
    outsole = mat("Outsole", (0.08, 0.08, 0.09), 0.0, 0.92)
    lace = mat("Lace", (0.95, 0.95, 0.93), 0.0, 0.75)
    metal = mat("Eyelet", (0.75, 0.75, 0.78), 0.85, 0.28)
    tongue = mat("Tongue", (0.75, 0.15, 0.18), 0.0, 0.68)
    meshFab = mat("Mesh", (0.9, 0.9, 0.88), 0.0, 0.78)

    # Outsole footprint (heel → toe along +Z)
    ellipse_loft(
        "Outsole",
        [
            (0.0, 0.0, -0.09, 0.048, 0.042),
            (0.0, 0.008, -0.04, 0.052, 0.048),
            (0.0, 0.01, 0.02, 0.05, 0.055),
            (0.0, 0.012, 0.08, 0.046, 0.05),
            (0.0, 0.014, 0.13, 0.04, 0.042),
            (0.0, 0.01, 0.155, 0.028, 0.028),
        ],
        SEGS,
        outsole,
    )
    # Midsole / foxing
    ellipse_loft(
        "Midsole",
        [
            (0.0, 0.012, -0.088, 0.05, 0.044),
            (0.0, 0.028, -0.04, 0.054, 0.05),
            (0.0, 0.032, 0.02, 0.052, 0.057),
            (0.0, 0.034, 0.08, 0.048, 0.052),
            (0.0, 0.036, 0.128, 0.042, 0.044),
            (0.0, 0.03, 0.15, 0.03, 0.03),
        ],
        SEGS,
        midsole,
    )
    # Heel cup
    ellipse_loft(
        "HeelCup",
        [
            (0.0, 0.03, -0.09, 0.05, 0.04),
            (0.0, 0.055, -0.095, 0.048, 0.038),
            (0.0, 0.085, -0.088, 0.045, 0.032),
            (0.0, 0.1, -0.07, 0.042, 0.02),
        ],
        24,
        upperDark,
    )
    # Toe box
    ellipse_loft(
        "ToeCap",
        [
            (0.0, 0.032, 0.1, 0.045, 0.04),
            (0.0, 0.05, 0.125, 0.04, 0.038),
            (0.0, 0.055, 0.145, 0.032, 0.03),
            (0.0, 0.04, 0.158, 0.02, 0.018),
        ],
        24,
        upper,
    )
    # Vamp / upper body
    ellipse_loft(
        "Upper",
        [
            (0.0, 0.035, -0.05, 0.051, 0.05),
            (0.0, 0.06, -0.02, 0.05, 0.055),
            (0.0, 0.072, 0.03, 0.048, 0.055),
            (0.0, 0.068, 0.08, 0.044, 0.048),
            (0.0, 0.05, 0.11, 0.038, 0.038),
        ],
        SEGS,
        upper,
    )
    # Lateral mesh panels
    for side, sx in (("L", -1), ("R", 1)):
        ellipse_loft(
            f"Mesh{side}",
            [
                (sx * 0.04, 0.04, -0.02, 0.012, 0.04),
                (sx * 0.048, 0.055, 0.02, 0.01, 0.045),
                (sx * 0.045, 0.06, 0.06, 0.01, 0.04),
                (sx * 0.038, 0.05, 0.095, 0.008, 0.03),
            ],
            16,
            meshFab,
        )
    # Collar
    ellipse_loft(
        "Collar",
        [
            (0.0, 0.09, -0.055, 0.04, 0.028),
            (0.0, 0.105, -0.04, 0.038, 0.03),
            (0.0, 0.11, -0.01, 0.036, 0.032),
            (0.0, 0.1, 0.02, 0.034, 0.028),
        ],
        24,
        upperDark,
    )
    # Tongue
    ellipse_loft(
        "Tongue",
        [
            (0.0, 0.055, 0.02, 0.028, 0.01),
            (0.0, 0.08, 0.04, 0.03, 0.012),
            (0.0, 0.1, 0.055, 0.028, 0.01),
            (0.0, 0.112, 0.07, 0.022, 0.008),
        ],
        16,
        tongue,
    )
    # Heel tab
    box("HeelTab", -0.018, 0.018, 0.095, 0.125, -0.108, -0.09, upperDark)
    # Foxing stripe
    ellipse_loft(
        "Foxing",
        [
            (0.0, 0.028, -0.08, 0.053, 0.046),
            (0.0, 0.034, 0.0, 0.054, 0.056),
            (0.0, 0.036, 0.1, 0.046, 0.048),
            (0.0, 0.032, 0.14, 0.034, 0.034),
        ],
        SEGS,
        midsole,
    )
    # Eyestay + laces
    for i in range(6):
        z = 0.0 + i * 0.018
        y = 0.072 + i * 0.004
        for sx in (-1, 1):
            lathe_y(f"Eyelet{i}{sx}", [(0.0, y - 0.004), (0.005, y), (0.004, y + 0.006), (0.0, y + 0.007)], 8, metal)
            bpy.context.scene.objects[-1].location = (sx * 0.022, 0, z + 0.02)
        # lace bar
        box(f"Lace{i}", -0.02, 0.02, y + 0.004, y + 0.012, z + 0.012, z + 0.028, lace)
    # Lace bow
    box("LaceBowL", -0.035, -0.005, 0.108, 0.118, 0.055, 0.09, lace)
    box("LaceBowR", 0.005, 0.035, 0.108, 0.118, 0.055, 0.09, lace)
    box("LaceKnot", -0.012, 0.012, 0.105, 0.122, 0.06, 0.08, lace)
    # Side logo swoosh hint
    for sx in (-1, 1):
        box(f"Swoosh{sx}", sx * 0.052, sx * 0.048, 0.045, 0.065, -0.01, 0.07, midsole)
    # Tread nubs under sole
    for i, (z, x) in enumerate(
        [(-0.06, 0), (-0.02, -0.025), (-0.02, 0.025), (0.04, -0.02), (0.04, 0.02), (0.1, 0), (0.13, 0)]
    ):
        box(f"Tread{i}", x - 0.015, x + 0.015, -0.004, 0.004, z - 0.012, z + 0.012, outsole)

    dump("sneaker")


if __name__ == "__main__":
    sneaker()
    print("SNEAKER DONE")
