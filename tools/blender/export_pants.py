"""Pantalones / calzas → public/models/gear/pants/{style}.glb
Frame hips: origen entre piernas a cintura; +Y arriba; +Z frente. Largo pierna ~0.55.
"""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "gear" / "pants"
BLEND = ROOT / "tools" / "blender"
SEGS = 20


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
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"pants_{name}.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK pants", name)


def pelvis(cloth, *, w=1.0):
    ellipse_loft(
        "Pelvis",
        [
            (0, 0.02, 0.0, 0.14 * w, 0.1 * w),
            (0, -0.05, 0.0, 0.15 * w, 0.11 * w),
            (0, -0.12, 0.0, 0.14 * w, 0.1 * w),
        ],
        SEGS,
        cloth,
    )


def leg(cloth, sx, name, *, length=0.55, baggy=1.0):
    x = sx * 0.09
    ellipse_loft(
        f"Leg{name}",
        [
            (x, -0.1, 0.0, 0.07 * baggy, 0.065 * baggy),
            (x, -0.25, 0.0, 0.065 * baggy, 0.06 * baggy),
            (x, -0.4, 0.0, 0.055 * baggy, 0.052 * baggy),
            (x, -0.1 - length, 0.0, 0.05 * baggy, 0.048 * baggy),
        ],
        SEGS,
        cloth,
    )


def build_jeans():
    nuke()
    denim = mat("Denim", (0.15, 0.25, 0.45), 0, 0.85)
    stitch = mat("Stitch", (0.7, 0.55, 0.2), 0, 0.7)
    rivet = mat("Rivet", (0.75, 0.6, 0.25), 0.9, 0.3)
    pelvis(denim, w=1.05)
    leg(denim, -1, "L", baggy=1.02)
    leg(denim, 1, "R", baggy=1.02)
    # fly
    box("Fly", -0.015, 0.015, -0.12, 0.0, 0.09, 0.115, stitch)
    # pockets
    box("PocketL", -0.14, -0.04, -0.08, 0.0, 0.08, 0.12, denim)
    box("PocketR", 0.04, 0.14, -0.08, 0.0, 0.08, 0.12, denim)
    box("BackPocketL", -0.13, -0.03, -0.1, -0.02, -0.12, -0.08, denim)
    box("BackPocketR", 0.03, 0.13, -0.1, -0.02, -0.12, -0.08, denim)
    for i, (x, y) in enumerate([(-0.12, -0.02), (0.12, -0.02), (-0.05, -0.06), (0.05, -0.06)]):
        box(f"Rivet{i}", x - 0.006, x + 0.006, y - 0.006, y + 0.006, 0.11, 0.125, rivet)
    # belt loops
    for i, x in enumerate([-0.12, -0.04, 0.04, 0.12]):
        box(f"Loop{i}", x - 0.01, x + 0.01, -0.02, 0.04, 0.09, 0.12, stitch)
    dump("jeans")


def build_cargo():
    nuke()
    cloth = mat("Cloth", (0.35, 0.32, 0.22), 0, 0.88)
    dark = mat("Dark", (0.2, 0.18, 0.12), 0, 0.85)
    pelvis(cloth, w=1.08)
    leg(cloth, -1, "L", baggy=1.12)
    leg(cloth, 1, "R", baggy=1.12)
    for sx, name in ((-1, "L"), (1, "R")):
        box(f"Cargo{name}", sx * 0.14 - 0.05, sx * 0.14 + 0.05, -0.32, -0.18, 0.05, 0.12, dark)
        box(f"Flap{name}", sx * 0.14 - 0.05, sx * 0.14 + 0.05, -0.2, -0.16, 0.08, 0.13, dark)
    box("PocketL", -0.14, -0.04, -0.08, 0.0, 0.08, 0.12, dark)
    box("PocketR", 0.04, 0.14, -0.08, 0.0, 0.08, 0.12, dark)
    dump("cargo")


def build_leather():
    nuke()
    leather = mat("Leather", (0.08, 0.05, 0.03), 0.08, 0.55)
    accent = mat("Accent", (0.25, 0.08, 0.04), 0.05, 0.5)
    pelvis(leather)
    leg(leather, -1, "L", baggy=0.95)
    leg(leather, 1, "R", baggy=0.95)
    box("Fly", -0.012, 0.012, -0.1, 0.0, 0.09, 0.12, accent)
    for sx in (-1, 1):
        box(f"Seam{sx}", sx * 0.09 - 0.005, sx * 0.09 + 0.005, -0.55, -0.1, 0.05, 0.07, accent)
    dump("leather")


def build_plated():
    nuke()
    metal = mat("Plate", (0.55, 0.55, 0.58), 0.88, 0.32)
    dark = mat("Dark", (0.25, 0.22, 0.18), 0.7, 0.45)
    leather = mat("Leather", (0.15, 0.1, 0.06), 0.05, 0.75)
    pelvis(leather)
    leg(leather, -1, "L", baggy=1.0)
    leg(leather, 1, "R", baggy=1.0)
    for sx, name in ((-1, "L"), (1, "R")):
        for i, y in enumerate((-0.2, -0.3, -0.4, -0.5)):
            box(f"Plate{name}{i}", sx * 0.09 - 0.05, sx * 0.09 + 0.05, y, y + 0.08, 0.04, 0.1, metal if i % 2 == 0 else dark)
        box(f"Knee{name}", sx * 0.09 - 0.055, sx * 0.09 + 0.055, -0.38, -0.28, 0.06, 0.12, metal)
    dump("plated")


def build_armored():
    nuke()
    metal = mat("Plate", (0.45, 0.48, 0.5), 0.9, 0.3)
    dark = mat("Dark", (0.2, 0.2, 0.22), 0.75, 0.4)
    cloth = mat("Cloth", (0.12, 0.12, 0.14), 0.05, 0.8)
    pelvis(cloth, w=1.1)
    leg(cloth, -1, "L", baggy=1.05)
    leg(cloth, 1, "R", baggy=1.05)
    box("Codpiece", -0.05, 0.05, -0.15, -0.02, 0.08, 0.14, metal)
    for sx, name in ((-1, "L"), (1, "R")):
        box(f"Thigh{name}", sx * 0.1 - 0.055, sx * 0.1 + 0.055, -0.35, -0.15, 0.05, 0.12, metal)
        box(f"Greave{name}", sx * 0.09 - 0.045, sx * 0.09 + 0.045, -0.55, -0.38, 0.04, 0.1, dark)
    dump("armored")


def build_jogger():
    nuke()
    cloth = mat("Cloth", (0.2, 0.2, 0.22), 0, 0.9)
    cuff = mat("Cuff", (0.1, 0.1, 0.12), 0, 0.85)
    accent = mat("Accent", (0.8, 0.8, 0.85), 0, 0.7)
    pelvis(cloth, w=1.05)
    leg(cloth, -1, "L", baggy=1.15, length=0.52)
    leg(cloth, 1, "R", baggy=1.15, length=0.52)
    for sx, name in ((-1, "L"), (1, "R")):
        ellipse_loft(f"Cuff{name}", [(sx * 0.09, -0.6, 0, 0.04, 0.038), (sx * 0.09, -0.64, 0, 0.035, 0.033)], 12, cuff)
        box(f"Stripe{name}", sx * 0.09 - 0.005, sx * 0.09 + 0.005, -0.55, -0.12, 0.06, 0.075, accent)
    dump("jogger")


def build_shorts():
    nuke()
    cloth = mat("Cloth", (0.3, 0.35, 0.2), 0, 0.88)
    pelvis(cloth, w=1.05)
    for sx, name in ((-1, "L"), (1, "R")):
        ellipse_loft(
            f"Short{name}",
            [
                (sx * 0.09, -0.1, 0, 0.07, 0.065),
                (sx * 0.09, -0.22, 0, 0.068, 0.062),
                (sx * 0.09, -0.32, 0, 0.065, 0.06),
            ],
            SEGS,
            cloth,
        )
    dump("shorts")


def build_fatigues():
    nuke()
    cloth = mat("Cloth", (0.28, 0.32, 0.18), 0, 0.9)
    dark = mat("Dark", (0.18, 0.22, 0.12), 0, 0.85)
    pelvis(cloth, w=1.06)
    leg(cloth, -1, "L", baggy=1.08)
    leg(cloth, 1, "R", baggy=1.08)
    for sx, name in ((-1, "L"), (1, "R")):
        box(f"Cargo{name}", sx * 0.13 - 0.045, sx * 0.13 + 0.045, -0.3, -0.18, 0.05, 0.11, dark)
    box("Seat", -0.12, 0.12, -0.12, -0.02, -0.12, -0.08, dark)
    dump("fatigues")


def build_kilt():
    nuke()
    cloth = mat("Cloth", (0.35, 0.1, 0.1), 0, 0.85)
    plaid = mat("Plaid", (0.15, 0.2, 0.35), 0, 0.8)
    leather = mat("Leather", (0.15, 0.1, 0.05), 0.05, 0.7)
    pelvis(leather, w=1.1)
    # wrap skirt
    for i in range(10):
        a = (i / 10) * math.tau
        x = math.cos(a) * 0.14
        z = math.sin(a) * 0.11
        box(f"Pleat{i}", x - 0.04, x + 0.04, -0.4, 0.02, z - 0.02, z + 0.02, cloth if i % 2 == 0 else plaid)
    box("Apron", -0.08, 0.08, -0.35, 0.0, 0.1, 0.16, cloth)
    dump("kilt")


def build_chaps():
    nuke()
    leather = mat("Leather", (0.2, 0.1, 0.05), 0.05, 0.65)
    # open front - only outer legs
    for sx, name in ((-1, "L"), (1, "R")):
        ellipse_loft(
            f"Chap{name}",
            [
                (sx * 0.12, -0.05, 0, 0.06, 0.05),
                (sx * 0.12, -0.25, 0, 0.058, 0.048),
                (sx * 0.11, -0.45, 0, 0.05, 0.045),
                (sx * 0.1, -0.6, 0, 0.048, 0.042),
            ],
            SEGS,
            leather,
        )
        box(f"Belt{name}", sx * 0.02 - 0.03, sx * 0.15, -0.02, 0.04, -0.05, 0.08, leather)
    dump("chaps")


def build_breeches():
    nuke()
    cloth = mat("Cloth", (0.4, 0.35, 0.25), 0, 0.8)
    pelvis(cloth)
    for sx, name in ((-1, "L"), (1, "R")):
        ellipse_loft(
            f"Breech{name}",
            [
                (sx * 0.09, -0.1, 0, 0.075, 0.07),
                (sx * 0.09, -0.28, 0, 0.08, 0.075),
                (sx * 0.09, -0.4, 0, 0.055, 0.05),
                (sx * 0.09, -0.48, 0, 0.045, 0.042),
            ],
            SEGS,
            cloth,
        )
    dump("breeches")


def build_football():
    nuke()
    cloth = mat("Cloth", (0.7, 0.15, 0.12), 0, 0.75)
    white = mat("White", (0.9, 0.9, 0.92), 0, 0.7)
    pelvis(cloth, w=1.1)
    for sx, name in ((-1, "L"), (1, "R")):
        ellipse_loft(
            f"Pad{name}",
            [
                (sx * 0.1, -0.08, 0, 0.08, 0.07),
                (sx * 0.1, -0.22, 0, 0.085, 0.075),
                (sx * 0.1, -0.35, 0, 0.07, 0.065),
            ],
            SEGS,
            cloth,
        )
    box("Stripe", -0.02, 0.02, -0.35, 0.0, 0.1, 0.13, white)
    dump("football")


def build_cloth():
    nuke()
    cloth = mat("Cloth", (0.35, 0.32, 0.28), 0, 0.9)
    pelvis(cloth)
    leg(cloth, -1, "L")
    leg(cloth, 1, "R")
    dump("cloth")


BUILDERS = {
    "jeans": build_jeans,
    "cargo": build_cargo,
    "leather": build_leather,
    "plated": build_plated,
    "armored": build_armored,
    "jogger": build_jogger,
    "shorts": build_shorts,
    "fatigues": build_fatigues,
    "kilt": build_kilt,
    "chaps": build_chaps,
    "breeches": build_breeches,
    "football": build_football,
    "cloth": build_cloth,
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
    print("PANTS DONE", len(styles))
