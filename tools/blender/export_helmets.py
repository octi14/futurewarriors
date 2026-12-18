"""Cascos/gorros: todos los HelmetParams.style → public/models/gear/helmets/{style}.glb
Origen ≈ centro cabeza; +Y arriba; +Z frente. Escala ~cabeza r≈0.12–0.18.
"""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "gear" / "helmets"
BLEND = ROOT / "tools" / "blender"
SEGS = 40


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


def lathe_y(name, profile, segs, material):
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), y, r * math.sin(a)))
    for ring in range(len(profile) - 1):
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


def hemisphere(name, r, y0, material, segs=SEGS, hemi=0.55, sy=1.0):
    """Cúpula: lathe de arco."""
    prof = []
    steps = max(8, segs // 3)
    for i in range(steps + 1):
        t = i / steps
        ang = t * math.pi * hemi
        prof.append((r * math.sin(ang), y0 + r * math.cos(ang) * sy))
    return lathe_y(name, prof, segs, material)


def disc(name, r, y, th, material, segs=SEGS):
    return lathe_y(name, [(0, y), (r, y), (r, y + th), (0, y + th)], segs, material)


def _apply_mods(ob):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for mod in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            pass


def _solidify(ob, thickness=0.01):
    """Da volumen a shells lathe/cúpula (evita cascos huecos)."""
    _apply_mods(ob)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    mod = ob.modifiers.new(name="sol", type="SOLIDIFY")
    mod.thickness = thickness
    mod.offset = -1.0  # engrosa hacia afuera
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def dump(name):
    OUT.mkdir(parents=True, exist_ok=True)
    for ob in list(bpy.context.scene.objects):
        if ob.type == "MESH":
            _solidify(ob, 0.01)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"helm_{name}.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK helm", name)


# ── builders ─────────────────────────────────────────────


def cloth_cap(style):
    nuke()
    cloth = mat("Cloth", (0.25, 0.35, 0.55), 0.0, 0.85)
    dark = mat("ClothDark", (0.12, 0.14, 0.18), 0.0, 0.88)
    if style == "cap" or style == "ballcap":
        hemisphere("Dome", 0.11, 0.0, cloth, hemi=0.52, sy=0.85)
        box("Peak", -0.07, 0.07, -0.01, 0.01, 0.08, 0.16, dark)
    elif style == "beret":
        lathe_y("Beret", [(0.0, 0.02), (0.12, 0.03), (0.13, 0.05), (0.1, 0.07), (0.04, 0.08), (0, 0.075)], SEGS, cloth)
        box("Stem", -0.008, 0.008, 0.07, 0.095, -0.01, 0.01, dark)
    elif style == "beanie":
        hemisphere("Dome", 0.115, 0.0, cloth, hemi=0.7, sy=1.05)
        lathe_y("Cuff", [(0.1, -0.02), (0.118, -0.015), (0.118, 0.02), (0.1, 0.025)], SEGS, dark)
        lathe_y("Pom", [(0, 0.12), (0.025, 0.13), (0.02, 0.155), (0, 0.16)], 12, cloth)
    elif style == "bandana":
        lathe_y("Wrap", [(0.09, 0.0), (0.12, 0.01), (0.125, 0.04), (0.1, 0.06), (0.06, 0.05)], SEGS, cloth)
        box("Knot", -0.02, 0.02, 0.02, 0.05, -0.13, -0.09, dark)
        box("TailL", -0.04, -0.01, -0.01, 0.02, -0.16, -0.1, cloth)
        box("TailR", 0.01, 0.04, -0.01, 0.02, -0.16, -0.1, cloth)
    elif style == "cowboy":
        leather = mat("Leather", (0.35, 0.22, 0.1), 0.0, 0.75)
        hemisphere("Crown", 0.09, 0.02, leather, hemi=0.55, sy=1.15)
        lathe_y("Brim", [(0.1, 0.0), (0.2, 0.005), (0.21, 0.012), (0.1, 0.018)], SEGS, leather)
        box("Band", -0.09, 0.09, 0.015, 0.035, -0.09, 0.09, dark)
    elif style == "ushanka":
        fur = mat("Fur", (0.55, 0.45, 0.3), 0.0, 0.92)
        hemisphere("Dome", 0.115, 0.0, cloth, hemi=0.6, sy=0.95)
        for sx in (-1, 1):
            lathe_y(f"Ear{sx}", [(0, 0.0), (0.04, 0.01), (0.045, 0.06), (0.03, 0.09), (0, 0.1)], 12, fur)
            bpy.context.scene.objects[-1].location = (sx * 0.11, -0.02, 0)
        box("Flap", -0.06, 0.06, -0.04, 0.02, -0.13, -0.09, fur)
    elif style == "turban":
        wraps = mat("Wrap", (0.7, 0.55, 0.2), 0.0, 0.8)
        for i, (ry, rr) in enumerate([(0.02, 0.11), (0.05, 0.125), (0.08, 0.12), (0.11, 0.1)]):
            lathe_y(f"Coil{i}", [(rr * 0.7, ry), (rr, ry + 0.01), (rr * 0.85, ry + 0.03)], SEGS, wraps)
        lathe_y("Jewel", [(0, 0.12), (0.02, 0.13), (0.015, 0.15), (0, 0.155)], 10, mat("Jewel", (0.8, 0.15, 0.1), 0.3, 0.35))
    elif style == "chef":
        white = mat("Cloth", (0.95, 0.93, 0.88), 0.0, 0.82)
        lathe_y("Pillows", [(0.0, 0.02), (0.1, 0.04), (0.12, 0.1), (0.1, 0.16), (0.06, 0.2), (0, 0.21)], SEGS, white)
        lathe_y("Band", [(0.09, -0.01), (0.11, 0.0), (0.11, 0.03), (0.09, 0.035)], SEGS, white)
    elif style == "tophat":
        black = mat("Felt", (0.08, 0.08, 0.09), 0.02, 0.75)
        lathe_y("Crown", [(0.07, 0.02), (0.075, 0.04), (0.075, 0.16), (0.07, 0.18), (0, 0.18)], SEGS, black)
        lathe_y("Brim", [(0.08, 0.0), (0.14, 0.005), (0.145, 0.015), (0.08, 0.02)], SEGS, black)
        box("Ribbon", -0.076, 0.076, 0.02, 0.045, -0.076, 0.076, mat("Ribbon", (0.7, 0.12, 0.12), 0, 0.7))
    elif style == "mortar":
        black = mat("Felt", (0.1, 0.1, 0.12), 0.02, 0.78)
        disc("Board", 0.14, 0.08, 0.015, black)
        lathe_y("Cap", [(0.0, 0.0), (0.09, 0.01), (0.095, 0.08), (0, 0.085)], SEGS, black)
        box("Tassel", -0.01, 0.01, 0.09, 0.12, 0.12, 0.2, mat("Tassel", (0.75, 0.6, 0.15), 0.2, 0.55))
    elif style == "coif":
        chain = mat("Mail", (0.55, 0.55, 0.58), 0.7, 0.45)
        hemisphere("Hood", 0.12, -0.02, chain, hemi=0.75, sy=1.0)
        lathe_y("Neck", [(0.1, -0.08), (0.13, -0.06), (0.125, -0.02), (0.1, 0.0)], SEGS, chain)
    elif style == "mask":
        lathe_y("Mask", [(0.08, -0.02), (0.1, 0.0), (0.095, 0.04), (0.06, 0.05)], 24, cloth)
        box("StrapL", -0.12, -0.08, 0.0, 0.03, -0.04, 0.04, dark)
        box("StrapR", 0.08, 0.12, 0.0, 0.03, -0.04, 0.04, dark)
    elif style == "earmuffs":
        band = mat("Band", (0.15, 0.15, 0.16), 0.1, 0.6)
        fur = mat("Fur", (0.3, 0.3, 0.32), 0.0, 0.9)
        lathe_y("Headband", [(0.11, 0.02), (0.12, 0.04), (0.12, 0.1), (0.11, 0.12)], 20, band)
        for sx in (-1, 1):
            lathe_y(f"Muff{sx}", [(0, 0), (0.04, 0.01), (0.045, 0.05), (0.03, 0.07), (0, 0.075)], 14, fur)
            bpy.context.scene.objects[-1].location = (sx * 0.12, 0.02, 0)
    dump(style)


def hard_helm(style):
    nuke()
    shell = mat("Shell", (0.15, 0.16, 0.18), 0.15, 0.45)
    dark = mat("Trim", (0.08, 0.08, 0.09), 0.2, 0.5)
    glass = mat("Glass", (0.05, 0.08, 0.12), 0.9, 0.08)
    accent = mat("Accent", (0.75, 0.15, 0.12), 0.1, 0.4)
    steel = mat("Steel", (0.6, 0.62, 0.65), 0.9, 0.28)

    if style in ("moto", "racing", "f1"):
        tall = 1.25 if style != "moto" else 1.0
        hemisphere("Dome", 0.125, 0.0, shell, hemi=0.7, sy=tall)
        lathe_y("Chin", [(0.1, -0.08), (0.12, -0.05), (0.115, 0.0), (0.09, 0.02)], SEGS, shell)
        # visor
        lathe_y("Visor", [(0.09, -0.02), (0.11, 0.0), (0.11, 0.05), (0.08, 0.06)], 24, glass)
        bpy.context.scene.objects[-1].location = (0, 0, 0.04)
        if style == "f1":
            box("Spoiler", -0.06, 0.06, 0.14, 0.17, -0.04, 0.02, accent)
            for i in range(4):
                box(f"Vent{i}", -0.015 + i * 0.01, -0.005 + i * 0.01, 0.08, 0.12, 0.1, 0.12, dark)
        elif style == "racing":
            box("Stripe", -0.02, 0.02, 0.05, 0.16, -0.12, 0.12, accent)
    elif style == "bike":
        hemisphere("Dome", 0.12, 0.0, shell, hemi=0.55, sy=0.9)
        box("Peak", -0.06, 0.06, -0.01, 0.01, 0.09, 0.15, dark)
        for i in range(5):
            a = -0.06 + i * 0.03
            box(f"Vent{i}", a, a + 0.015, 0.08, 0.12, -0.04, 0.04, dark)
    elif style == "construction":
        yel = mat("Shell", (0.9, 0.7, 0.1), 0.05, 0.45)
        hemisphere("Dome", 0.125, 0.0, yel, hemi=0.55, sy=0.95)
        lathe_y("Brim", [(0.12, -0.01), (0.17, 0.0), (0.17, 0.012), (0.12, 0.015)], SEGS, yel)
        box("Ridge", -0.015, 0.015, 0.05, 0.14, -0.1, 0.1, yel)
    elif style in ("riot", "swat"):
        hemisphere("Dome", 0.125, 0.0, shell, hemi=0.65, sy=1.05)
        lathe_y("VisorFrame", [(0.1, -0.02), (0.13, 0.0), (0.13, 0.06), (0.1, 0.07)], SEGS, dark)
        lathe_y("Visor", [(0.095, -0.01), (0.12, 0.01), (0.12, 0.055), (0.09, 0.06)], 24, glass)
        for i in range(5):
            x = -0.05 + i * 0.025
            box(f"Bar{i}", x, x + 0.008, -0.02, 0.05, 0.11, 0.125, steel)
        if style == "swat":
            box("Rail", -0.08, 0.08, 0.1, 0.13, -0.02, 0.05, dark)
            box("Cam", -0.02, 0.02, 0.12, 0.15, 0.04, 0.08, dark)
    elif style == "pilot":
        leather = mat("Leather", (0.25, 0.15, 0.08), 0.0, 0.7)
        hemisphere("Dome", 0.12, 0.0, leather, hemi=0.6, sy=1.0)
        lathe_y("Goggles", [(0.08, 0.0), (0.1, 0.01), (0.1, 0.045), (0.07, 0.05)], 20, glass)
        bpy.context.scene.objects[-1].location = (0, 0.02, 0.05)
        for sx in (-1, 1):
            lathe_y(f"Ear{sx}", [(0, 0), (0.035, 0.01), (0.04, 0.05), (0, 0.06)], 12, leather)
            bpy.context.scene.objects[-1].location = (sx * 0.11, 0.0, 0)
    elif style == "nasa":
        white = mat("Shell", (0.92, 0.92, 0.9), 0.05, 0.35)
        hemisphere("Dome", 0.14, -0.02, white, hemi=0.85, sy=1.05)
        lathe_y("Ring", [(0.13, -0.04), (0.145, -0.03), (0.145, 0.0), (0.13, 0.01)], SEGS, steel)
        lathe_y("Visor", [(0.1, -0.02), (0.125, 0.0), (0.125, 0.08), (0.09, 0.09)], 28, glass)
        bpy.context.scene.objects[-1].location = (0, 0.02, 0.03)
    elif style == "diving":
        copper = mat("Copper", (0.7, 0.45, 0.2), 0.85, 0.35)
        hemisphere("Dome", 0.14, -0.02, copper, hemi=0.9, sy=1.0)
        lathe_y("Window", [(0.06, 0.0), (0.09, 0.01), (0.09, 0.07), (0.06, 0.08)], 20, glass)
        bpy.context.scene.objects[-1].location = (0, 0.02, 0.1)
        for i, ang in enumerate([0, 2.1, 4.2]):
            lathe_y(f"Bolt{i}", [(0, 0.1), (0.02, 0.11), (0.015, 0.14), (0, 0.145)], 8, steel)
            bpy.context.scene.objects[-1].location = (math.cos(ang) * 0.1, 0.05, math.sin(ang) * 0.1)
    elif style == "football":
        hemisphere("Dome", 0.13, 0.0, shell, hemi=0.65, sy=1.1)
        box("Facemask", -0.08, 0.08, -0.06, 0.02, 0.1, 0.14, steel)
        for i in range(4):
            box(f"Bar{i}", -0.07, 0.07, -0.05 + i * 0.02, -0.04 + i * 0.02, 0.11, 0.13, steel)
        box("Logo", -0.03, 0.03, 0.08, 0.12, -0.13, -0.11, accent)
    elif style == "gasmask":
        rubber = mat("Rubber", (0.12, 0.14, 0.12), 0.0, 0.85)
        lathe_y("Face", [(0.08, -0.04), (0.11, -0.02), (0.115, 0.04), (0.09, 0.08), (0.05, 0.09)], SEGS, rubber)
        for sx in (-1, 1):
            lathe_y(f"Lens{sx}", [(0, 0), (0.035, 0.005), (0.035, 0.02), (0, 0.025)], 16, glass)
            bpy.context.scene.objects[-1].location = (sx * 0.04, 0.03, 0.09)
        lathe_y("Filter", [(0.03, -0.02), (0.05, 0.0), (0.05, 0.06), (0.03, 0.07)], 16, dark)
        bpy.context.scene.objects[-1].location = (0, -0.02, 0.12)
    dump(style)


def metal_helm(style):
    nuke()
    steel = mat("Steel", (0.55, 0.57, 0.6), 0.92, 0.28)
    dark = mat("Iron", (0.28, 0.28, 0.3), 0.85, 0.4)
    bronze = mat("Bronze", (0.65, 0.45, 0.2), 0.9, 0.32)
    gold = mat("Gold", (0.85, 0.7, 0.25), 1.0, 0.2)
    leather = mat("Leather", (0.2, 0.12, 0.06), 0.0, 0.75)

    if style == "nasal":
        hemisphere("Dome", 0.12, 0.0, steel, hemi=0.55, sy=1.0)
        box("Nasal", -0.015, 0.015, -0.08, 0.02, 0.1, 0.13, steel)
        lathe_y("Rim", [(0.11, -0.02), (0.125, -0.01), (0.125, 0.01), (0.11, 0.015)], SEGS, dark)
    elif style == "full":
        hemisphere("Dome", 0.125, 0.0, steel, hemi=0.7, sy=1.05)
        lathe_y("Face", [(0.1, -0.1), (0.12, -0.06), (0.12, 0.02), (0.1, 0.04)], SEGS, steel)
        box("Slot", -0.05, 0.05, 0.0, 0.025, 0.11, 0.13, dark)
        box("Nasal", -0.012, 0.012, -0.06, 0.02, 0.11, 0.135, steel)
    elif style == "barbute":
        hemisphere("Dome", 0.125, 0.0, steel, hemi=0.7, sy=1.1)
        lathe_y("Cheek", [(0.1, -0.1), (0.12, -0.05), (0.115, 0.02), (0.09, 0.04)], SEGS, steel)
        # T opening
        box("Opening", -0.04, 0.04, -0.04, 0.05, 0.1, 0.14, dark)
    elif style == "sallet":
        hemisphere("Dome", 0.12, 0.0, steel, hemi=0.55, sy=1.0)
        lathe_y("Tail", [(0.08, -0.02), (0.11, -0.04), (0.1, -0.1), (0.06, -0.12), (0, -0.11)], 24, steel)
        bpy.context.scene.objects[-1].location = (0, 0, -0.04)
        box("Visor", -0.08, 0.08, -0.01, 0.04, 0.1, 0.13, dark)
    elif style == "great":
        lathe_y("Bucket", [(0.11, -0.12), (0.13, -0.1), (0.135, 0.08), (0.1, 0.14), (0, 0.15)], SEGS, steel)
        box("Sight", -0.06, 0.06, 0.02, 0.04, 0.12, 0.14, dark)
        box("Breath", -0.04, 0.04, -0.04, -0.01, 0.12, 0.135, dark)
        for i in range(6):
            box(f"Cross{i}", -0.01, 0.01, -0.08 + i * 0.03, -0.06 + i * 0.03, 0.13, 0.14, dark)
    elif style == "horned":
        hemisphere("Dome", 0.12, 0.0, steel, hemi=0.55, sy=1.0)
        for sx in (-1, 1):
            lathe_y(f"Horn{sx}", [(0.02, 0), (0.035, 0.02), (0.025, 0.08), (0.01, 0.14), (0, 0.16)], 10, dark)
            ob = bpy.context.scene.objects[-1]
            ob.location = (sx * 0.08, 0.1, -0.02)
            ob.rotation_euler = (0.4, 0, sx * 0.5)
    elif style == "kettle":
        hemisphere("Dome", 0.11, 0.02, steel, hemi=0.5, sy=0.9)
        lathe_y("Brim", [(0.1, 0.0), (0.2, -0.02), (0.21, -0.005), (0.1, 0.015)], SEGS, steel)
    elif style == "morion":
        hemisphere("Dome", 0.11, 0.02, steel, hemi=0.55, sy=1.1)
        lathe_y("Brim", [(0.1, 0.0), (0.18, -0.01), (0.19, 0.005), (0.1, 0.015)], SEGS, steel)
        # crest comb
        for i in range(8):
            t = i / 7
            z = -0.08 + t * 0.16
            h = 0.04 + 0.06 * math.sin(t * math.pi)
            box(f"Comb{i}", -0.008, 0.008, 0.1, 0.1 + h, z - 0.01, z + 0.01, steel)
    elif style == "bascinet":
        hemisphere("Dome", 0.12, 0.0, steel, hemi=0.65, sy=1.25)
        lathe_y("Visor", [(0.09, -0.02), (0.12, 0.0), (0.12, 0.06), (0.08, 0.07)], 24, dark)
        bpy.context.scene.objects[-1].location = (0, 0.02, 0.04)
        for i in range(3):
            box(f"Slot{i}", -0.05, 0.05, 0.01 + i * 0.02, 0.02 + i * 0.02, 0.11, 0.13, dark)
    elif style == "bucket":
        lathe_y("Pail", [(0.12, -0.12), (0.13, -0.1), (0.13, 0.1), (0.1, 0.14), (0, 0.15)], SEGS, steel)
        box("Slit", -0.07, 0.07, 0.01, 0.03, 0.12, 0.135, dark)
        box("Handle", -0.01, 0.01, 0.14, 0.18, -0.04, 0.04, dark)
    elif style == "crown":
        lathe_y("Band", [(0.1, 0.0), (0.12, 0.01), (0.12, 0.04), (0.1, 0.05)], SEGS, gold)
        for i in range(8):
            a = (i / 8) * math.tau
            box(f"Point{i}", -0.012, 0.012, 0.04, 0.1 + (0.03 if i % 2 == 0 else 0), -0.012, 0.012, gold)
            bpy.context.scene.objects[-1].location = (math.cos(a) * 0.11, 0, math.sin(a) * 0.11)
            lathe_y(f"Gem{i}", [(0, 0.08), (0.01, 0.085), (0.008, 0.1), (0, 0.105)], 6, mat("Gem", (0.7, 0.1, 0.15), 0.2, 0.3))
            bpy.context.scene.objects[-1].location = (math.cos(a) * 0.11, 0, math.sin(a) * 0.11)
    dump(style)


CLOTH = ["cap", "beret", "bandana", "beanie", "cowboy", "ushanka", "turban", "chef", "tophat", "mortar", "coif", "mask", "earmuffs", "ballcap"]
HARD = ["moto", "bike", "racing", "construction", "riot", "pilot", "swat", "gasmask", "nasa", "f1", "diving", "football"]
METAL = ["nasal", "full", "barbute", "sallet", "great", "horned", "kettle", "morion", "bascinet", "crown", "bucket"]


if __name__ == "__main__":
    for s in CLOTH:
        cloth_cap(s)
    for s in HARD:
        hard_helm(s)
    for s in METAL:
        metal_helm(s)
    print("ALL HELMETS DONE", len(CLOTH) + len(HARD) + len(METAL))
