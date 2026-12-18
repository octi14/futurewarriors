"""Armaduras torso rígidas → public/models/gear/armor/{style}.glb
Frame torsoGrip: origen pecho; +Y arriba; +Z frente. Ancho ~0.45, alto ~0.55.
"""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "gear" / "armor"
BLEND = ROOT / "tools" / "blender"
SEGS = 24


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
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
    ]
    faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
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
    verts, faces = [], []
    for cx, cy, cz, rx, rz in rings:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((cx + rx * math.cos(a), cy, cz + rz * math.sin(a)))
    for ring in range(len(rings) - 1):
        for i in range(segs):
            n = (i + 1) % segs
            a, b = ring * segs, (ring + 1) * segs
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


def dump(name):
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = next(iter(bpy.context.scene.objects))
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"armor_{name}.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK armor", name)


def torso_shell(cloth, *, thick=0.04, flare=1.0):
    """Cuerpo principal pecho→cintura."""
    ellipse_loft(
        "Torso",
        [
            (0, -0.22, 0.0, 0.16 * flare, 0.12 * flare),
            (0, -0.08, 0.0, 0.18 * flare, 0.14 * flare),
            (0, 0.08, 0.0, 0.2 * flare, 0.15 * flare),
            (0, 0.22, 0.0, 0.19 * flare, 0.13 * flare),
            (0, 0.32, 0.0, 0.14 * flare, 0.1 * flare),
        ],
        SEGS,
        cloth,
    )


def build_plate():
    nuke()
    metal = mat("Plate", (0.62, 0.6, 0.55), 0.92, 0.28)
    dark = mat("Trim", (0.25, 0.22, 0.18), 0.8, 0.4)
    leather = mat("Leather", (0.15, 0.1, 0.06), 0.05, 0.8)
    torso_shell(metal, flare=1.05)
    # breastplate facets
    box("PectoralL", -0.14, -0.01, 0.0, 0.22, 0.1, 0.16, metal)
    box("PectoralR", 0.01, 0.14, 0.0, 0.22, 0.1, 0.16, metal)
    box("AbPlate", -0.12, 0.12, -0.2, 0.0, 0.1, 0.15, metal)
    for i, y in enumerate((-0.15, -0.08, -0.01)):
        box(f"Fauld{i}", -0.14, 0.14, y, y + 0.05, 0.08, 0.145, dark)
    # pauldrons
    for sx, name in ((-1, "L"), (1, "R")):
        ellipse_loft(
            f"Pauldron{name}",
            [
                (sx * 0.2, 0.18, 0.0, 0.08, 0.07),
                (sx * 0.24, 0.26, 0.02, 0.09, 0.08),
                (sx * 0.22, 0.34, 0.0, 0.07, 0.06),
            ],
            16,
            metal,
        )
        box(f"PauldronRim{name}", sx * 0.28, sx * 0.18, 0.2, 0.32, -0.05, 0.08, dark)
    # gorget
    ellipse_loft("Gorget", [(0, 0.3, 0.0, 0.1, 0.08), (0, 0.36, 0.0, 0.08, 0.07), (0, 0.4, 0.0, 0.06, 0.05)], 16, metal)
    # straps
    for sx in (-1, 1):
        box(f"Strap{sx}", sx * 0.02 - 0.015, sx * 0.02 + 0.015, -0.05, 0.25, 0.14, 0.165, leather)
    dump("plate")


def build_cuirass():
    nuke()
    metal = mat("Plate", (0.55, 0.58, 0.62), 0.9, 0.32)
    dark = mat("Trim", (0.2, 0.22, 0.25), 0.75, 0.45)
    torso_shell(metal, flare=1.0)
    box("Breast", -0.15, 0.15, 0.02, 0.26, 0.11, 0.17, metal)
    box("Back", -0.14, 0.14, 0.0, 0.24, -0.16, -0.1, metal)
    for i, y in enumerate((-0.18, -0.1, -0.02)):
        box(f"Lame{i}", -0.13, 0.13, y, y + 0.055, 0.09, 0.15, dark)
    dump("cuirass")


def build_vest():
    nuke()
    cloth = mat("Cloth", (0.12, 0.14, 0.12), 0.05, 0.82)
    plate = mat("Plate", (0.35, 0.35, 0.32), 0.7, 0.4)
    trim = mat("Trim", (0.08, 0.08, 0.06), 0.1, 0.7)
    torso_shell(cloth, flare=1.02)
    # open front
    box("PlateFront", -0.1, 0.1, -0.1, 0.2, 0.12, 0.155, plate)
    for sx in (-1, 1):
        box(f"Strap{sx}", sx * 0.12 - 0.02, sx * 0.12 + 0.02, -0.15, 0.22, 0.11, 0.14, trim)
    for i, y in enumerate((-0.05, 0.05, 0.15)):
        box(f"Pocket{i}", -0.08 if i != 1 else 0.02, -0.02 if i != 1 else 0.08, y, y + 0.07, 0.13, 0.16, trim)
    dump("vest")


def build_hoodie():
    nuke()
    cloth = mat("Cloth", (0.25, 0.35, 0.55), 0, 0.88)
    accent = mat("Accent", (0.9, 0.9, 0.92), 0, 0.8)
    dark = mat("Dark", (0.12, 0.15, 0.22), 0, 0.9)
    torso_shell(cloth, flare=1.08)
    # hood
    ellipse_loft(
        "Hood",
        [
            (0, 0.28, -0.02, 0.12, 0.1),
            (0, 0.38, -0.05, 0.13, 0.12),
            (0, 0.48, -0.02, 0.11, 0.11),
            (0, 0.52, 0.05, 0.08, 0.08),
        ],
        18,
        cloth,
    )
    # kangaroo pocket
    box("Pocket", -0.1, 0.1, -0.08, 0.06, 0.12, 0.17, dark)
    # zipper
    box("ZipTape", -0.012, 0.012, -0.2, 0.28, 0.145, 0.162, dark)
    for i in range(10):
        y = -0.18 + i * 0.045
        box(f"ZipTooth{i}", -0.008, 0.008, y, y + 0.02, 0.155, 0.168, accent)
    # cords
    for sx in (-1, 1):
        box(f"Cord{sx}", sx * 0.03 - 0.005, sx * 0.03 + 0.005, 0.2, 0.35, 0.14, 0.16, accent)
    # sleeves stubs
    for sx, name in ((-1, "L"), (1, "R")):
        ellipse_loft(
            f"Sleeve{name}",
            [
                (sx * 0.18, 0.2, 0.0, 0.06, 0.06),
                (sx * 0.28, 0.12, 0.02, 0.055, 0.055),
                (sx * 0.34, 0.0, 0.0, 0.05, 0.05),
                (sx * 0.36, -0.12, 0.0, 0.048, 0.048),
            ],
            14,
            cloth,
        )
    dump("hoodie")


def build_jacket():
    nuke()
    cloth = mat("Cloth", (0.18, 0.18, 0.2), 0.05, 0.75)
    accent = mat("Accent", (0.7, 0.15, 0.12), 0, 0.6)
    metal = mat("Zip", (0.7, 0.7, 0.72), 0.9, 0.25)
    torso_shell(cloth, flare=1.06)
    box("Lapels", -0.08, 0.08, 0.1, 0.28, 0.13, 0.17, cloth)
    box("Zip", -0.01, 0.01, -0.2, 0.26, 0.15, 0.17, metal)
    for sx in (-1, 1):
        box(f"Pocket{sx}", sx * 0.1 - 0.05, sx * 0.1 + 0.05, -0.12, -0.02, 0.13, 0.165, accent)
        ellipse_loft(
            f"Sleeve{sx}",
            [
                (sx * 0.18, 0.18, 0, 0.055, 0.055),
                (sx * 0.3, 0.08, 0.02, 0.05, 0.05),
                (sx * 0.36, -0.05, 0, 0.048, 0.048),
                (sx * 0.38, -0.18, 0, 0.045, 0.045),
            ],
            14,
            cloth,
        )
    dump("jacket")


def build_leatherJacket():
    nuke()
    leather = mat("Leather", (0.08, 0.06, 0.05), 0.08, 0.55)
    accent = mat("Accent", (0.35, 0.08, 0.05), 0.05, 0.5)
    metal = mat("Stud", (0.75, 0.7, 0.4), 0.95, 0.25)
    torso_shell(leather, flare=1.05)
    box("Lapels", -0.09, 0.09, 0.12, 0.3, 0.13, 0.175, leather)
    for i in range(6):
        y = -0.1 + i * 0.06
        box(f"Stud{i}", -0.008, 0.008, y, y + 0.015, 0.16, 0.175, metal)
    for sx in (-1, 1):
        ellipse_loft(
            f"Sleeve{sx}",
            [
                (sx * 0.17, 0.2, 0, 0.055, 0.055),
                (sx * 0.29, 0.1, 0.02, 0.05, 0.05),
                (sx * 0.35, -0.02, 0, 0.048, 0.048),
                (sx * 0.37, -0.16, 0, 0.045, 0.045),
            ],
            14,
            leather,
        )
        box(f"ZipPocket{sx}", sx * 0.1 - 0.04, sx * 0.1 + 0.04, 0.0, 0.08, 0.14, 0.17, accent)
    dump("leatherJacket")


def build_chain():
    nuke()
    metal = mat("Chain", (0.55, 0.55, 0.58), 0.85, 0.4)
    dark = mat("Dark", (0.25, 0.25, 0.28), 0.7, 0.5)
    torso_shell(metal, flare=1.04)
    # ring pattern as small boxes
    idx = 0
    for yi in range(8):
        for xi in range(6):
            x = -0.14 + xi * 0.055
            y = -0.18 + yi * 0.06
            box(f"Ring{idx}", x - 0.012, x + 0.012, y - 0.01, y + 0.01, 0.13, 0.155, metal if (xi + yi) % 2 == 0 else dark)
            idx += 1
    for sx, name in ((-1, "L"), (1, "R")):
        ellipse_loft(
            f"Sleeve{name}",
            [
                (sx * 0.16, 0.18, 0, 0.05, 0.05),
                (sx * 0.26, 0.08, 0, 0.048, 0.048),
                (sx * 0.32, -0.05, 0, 0.045, 0.045),
            ],
            12,
            metal,
        )
    dump("chain")


def build_scale():
    nuke()
    metal = mat("Scale", (0.5, 0.45, 0.3), 0.8, 0.35)
    dark = mat("Dark", (0.25, 0.2, 0.12), 0.7, 0.45)
    torso_shell(dark, flare=1.03)
    idx = 0
    for yi in range(9):
        for xi in range(5):
            x = -0.12 + xi * 0.06 + (0.03 if yi % 2 else 0)
            y = -0.18 + yi * 0.055
            box(f"Scale{idx}", x - 0.025, x + 0.025, y - 0.015, y + 0.025, 0.12, 0.155, metal)
            idx += 1
    dump("scale")


def build_swat():
    nuke()
    cloth = mat("Cloth", (0.08, 0.08, 0.09), 0.05, 0.75)
    plate = mat("Plate", (0.2, 0.2, 0.22), 0.4, 0.55)
    accent = mat("Accent", (0.7, 0.55, 0.1), 0.3, 0.5)
    torso_shell(cloth, flare=1.1)
    box("FrontCarrier", -0.12, 0.12, -0.05, 0.22, 0.12, 0.18, plate)
    box("BackCarrier", -0.12, 0.12, -0.05, 0.22, -0.17, -0.11, plate)
    for i, y in enumerate((0.0, 0.08, 0.16)):
        box(f"MagPouch{i}", -0.1 + i * 0.07, -0.05 + i * 0.07, y - 0.04, y + 0.04, 0.17, 0.22, cloth)
    box("Badge", -0.03, 0.03, 0.18, 0.24, 0.175, 0.185, accent)
    dump("swat")


def build_padded():
    nuke()
    cloth = mat("Cloth", (0.45, 0.4, 0.28), 0, 0.9)
    stitch = mat("Stitch", (0.25, 0.2, 0.12), 0, 0.85)
    torso_shell(cloth, flare=1.12)
    for i in range(6):
        y = -0.18 + i * 0.08
        box(f"Quilt{i}", -0.16, 0.16, y, y + 0.01, 0.13, 0.15, stitch)
    for i in range(4):
        x = -0.12 + i * 0.08
        box(f"QuiltV{i}", x, x + 0.01, -0.18, 0.28, 0.13, 0.15, stitch)
    dump("padded")


def build_brigandine():
    nuke()
    cloth = mat("Cloth", (0.35, 0.12, 0.1), 0.05, 0.7)
    plate = mat("Plate", (0.45, 0.45, 0.48), 0.85, 0.35)
    rivet = mat("Rivet", (0.7, 0.65, 0.4), 0.95, 0.25)
    torso_shell(cloth, flare=1.04)
    idx = 0
    for yi in range(7):
        for xi in range(4):
            x = -0.12 + xi * 0.07
            y = -0.16 + yi * 0.07
            box(f"Plate{idx}", x - 0.028, x + 0.028, y - 0.02, y + 0.04, 0.125, 0.155, plate)
            box(f"Rivet{idx}", x - 0.006, x + 0.006, y + 0.005, y + 0.015, 0.15, 0.162, rivet)
            idx += 1
    dump("brigandine")


BUILDERS = {
    "plate": build_plate,
    "cuirass": build_cuirass,
    "vest": build_vest,
    "hoodie": build_hoodie,
    "jacket": build_jacket,
    "leatherJacket": build_leatherJacket,
    "chain": build_chain,
    "scale": build_scale,
    "swat": build_swat,
    "padded": build_padded,
    "brigandine": build_brigandine,
}


if __name__ == "__main__":
    import sys
    want = [a for a in sys.argv[sys.argv.index("--") + 1 :] if not a.startswith("-")] if "--" in sys.argv else []
    styles = want or list(BUILDERS.keys())
    for s in styles:
        fn = BUILDERS.get(s)
        if not fn:
            print("skip", s)
            continue
        fn()
    print("ARMOR DONE", len(styles))
