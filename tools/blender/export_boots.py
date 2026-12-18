"""Botas rígidas (todas las BOOT_VISUAL) → public/models/gear/boots/{style}.glb
Frame bootGrip: origen ≈ centro suela; +Y caña; +Z puntera. Largo ~0.26–0.32.
"""
from __future__ import annotations

import math
from pathlib import Path
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "gear" / "boots"
BLEND = ROOT / "tools" / "blender"
SEGS = 28


_solidified: set[str] = set()


def nuke():
    global _solidified
    _solidified = set()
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


def ellipse_loft_xy(name, rings, segs, material):
    """rings: (cx, cy, cz, rx, ry) — elipse vertical XY, loft en +Z (perfil lateral sólido)."""
    verts, faces = [], []
    for cx, cy, cz, rx, ry in rings:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((cx + rx * math.cos(a), cy + ry * math.sin(a), cz))
    for ring in range(len(rings) - 1):
        for i in range(segs):
            n = (i + 1) % segs
            a, b = ring * segs, (ring + 1) * segs
            faces.append((a + i, a + n, b + n, b + i))
    for i in range(1, segs - 1):
        faces.append((0, i, i + 1))
    last = (len(rings) - 1) * segs
    for i in range(1, segs - 1):
        faces.append((last, last + i + 1, last + i))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    me.validate(verbose=False)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if material:
        ob.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    shade(ob)
    return ob


def wall_band(name, stations, segs, material):
    """Pared vertical delgada. stations: (cz, rx, rz, y0, y1)."""
    verts, faces = [], []
    for cz, rx, rz, y0, y1 in stations:
        for i in range(segs):
            a = (i / segs) * math.tau
            x = rx * math.cos(a)
            z = cz + rz * math.sin(a)
            verts.append((x, y0, z))
            verts.append((x, y1, z))

    def idx(st, ang, top):
        return (st * segs + ang) * 2 + (1 if top else 0)

    ns = len(stations)
    for s in range(ns - 1):
        for i in range(segs):
            n = (i + 1) % segs
            a0, a1 = idx(s, i, 0), idx(s, i, 1)
            b0, b1 = idx(s + 1, i, 0), idx(s + 1, i, 1)
            c0, c1 = idx(s, n, 0), idx(s, n, 1)
            d0, d1 = idx(s + 1, n, 0), idx(s + 1, n, 1)
            faces.append((a0, b0, b1, a1))  # panel along length
            faces.append((a0, a1, c1, c0))  # panel at station s
            faces.append((b0, d0, d1, b1))  # panel at station s+1
            faces.append((a0, c0, d0, b0))  # bottom rim
            faces.append((a1, b1, d1, c1))  # top rim
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    me.validate(verbose=False)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if material:
        ob.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.mesh.remove_doubles(threshold=0.0004)
    bpy.ops.object.mode_set(mode="OBJECT")
    shade(ob)
    return ob


def fix_axes_for_yup():
    """
    PRECAUCIÓN: bootGrip (Rx=π/2, Ry=π) ya compensa export_yup sobre geo modelada
    en Blender con +Y altura +Z puntera (como export_sneaker.py). NO usar fix_yup
    para botas rígidas en bootGrip — doble giro ⇒ silueta plana/mal orientada.
    Solo si el consumidor espera GLB ya con +Y=altura +Z=puntera sin ese grip.
    """
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = next(iter(bpy.context.scene.objects))
    bpy.ops.transform.rotate(value=math.pi / 2, orient_axis="X", center_override=(0.0, 0.0, 0.0))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def dump(name, *, fix_yup_axes=False):
    OUT.mkdir(parents=True, exist_ok=True)
    if fix_yup_axes:
        fix_axes_for_yup()
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = next(iter(bpy.context.scene.objects))
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"boot_{name}.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK boot", name)


def sole_stack(leather, mid, out, *, tall=0.0, wide=1.0):
    w = wide
    ellipse_loft(
        "Outsole",
        [
            (0, 0.0, -0.09 * w, 0.048 * w, 0.04 * w),
            (0, 0.008, -0.02, 0.052 * w, 0.05 * w),
            (0, 0.01, 0.06, 0.048 * w, 0.052 * w),
            (0, 0.012, 0.12, 0.04 * w, 0.042 * w),
            (0, 0.008, 0.15, 0.028 * w, 0.028 * w),
        ],
        SEGS,
        out,
    )
    ellipse_loft(
        "Midsole",
        [
            (0, 0.01, -0.088, 0.05 * w, 0.042 * w),
            (0, 0.022 + tall * 0.02, 0.0, 0.053 * w, 0.052 * w),
            (0, 0.024 + tall * 0.02, 0.1, 0.045 * w, 0.048 * w),
            (0, 0.02, 0.145, 0.03 * w, 0.03 * w),
        ],
        SEGS,
        mid,
    )
    for i, (z, x) in enumerate([(-0.05, 0), (0.02, -0.02), (0.02, 0.02), (0.09, 0), (0.13, 0)]):
        box(f"Tread{i}", x - 0.014, x + 0.014, -0.003, 0.005, z - 0.012, z + 0.012, out)


def shaft(leather, *, h=0.18, r0=0.045, flare=1.05):
    lathe_y(
        "Shaft",
        [
            (r0 * 1.05, 0.04),
            (r0 * flare, 0.08),
            (r0 * 0.98, 0.08 + h * 0.45),
            (r0 * 0.95, 0.08 + h * 0.85),
            (r0 * 1.02, 0.08 + h),
            (r0 * 0.9, 0.08 + h + 0.01),
        ],
        20,
        leather,
    )


def vamp_toe(leather, accent=None):
    ellipse_loft(
        "Vamp",
        [
            (0, 0.03, -0.02, 0.05, 0.05),
            (0, 0.055, 0.04, 0.048, 0.052),
            (0, 0.05, 0.1, 0.042, 0.042),
            (0, 0.035, 0.14, 0.03, 0.028),
        ],
        SEGS,
        leather,
    )
    ellipse_loft(
        "ToeCap",
        [
            (0, 0.03, 0.1, 0.042, 0.038),
            (0, 0.048, 0.125, 0.036, 0.034),
            (0, 0.04, 0.15, 0.022, 0.02),
        ],
        20,
        accent or leather,
    )


def laces(n=5, metal=None, lace=None):
    metal = metal or mat("Eyelet", (0.7, 0.7, 0.72), 0.85, 0.3)
    lace = lace or mat("Lace", (0.15, 0.12, 0.1), 0.0, 0.8)
    for i in range(n):
        z = 0.01 + i * 0.018
        y = 0.06 + i * 0.006
        for sx in (-1, 1):
            lathe_y(f"Eyelet{i}{sx}", [(0, y), (0.004, y + 0.003), (0, y + 0.006)], 8, metal)
            bpy.context.scene.objects[-1].location = (sx * 0.02, 0, z + 0.02)
        box(f"Lace{i}", -0.018, 0.018, y + 0.002, y + 0.01, z + 0.01, z + 0.024, lace)


def heel_counter(leather):
    ellipse_loft(
        "HeelCup",
        [
            (0, 0.03, -0.09, 0.048, 0.038),
            (0, 0.07, -0.095, 0.045, 0.032),
            (0, 0.1, -0.07, 0.04, 0.018),
        ],
        20,
        leather,
    )


def build_combat():
    nuke()
    leather = mat("Upper", (0.18, 0.16, 0.12), 0.02, 0.78)
    dark = mat("UpperDark", (0.1, 0.09, 0.07), 0.02, 0.85)
    mid = mat("Midsole", (0.12, 0.11, 0.1), 0.0, 0.7)
    out = mat("Outsole", (0.05, 0.05, 0.05), 0.0, 0.95)
    metal = mat("Buckle", (0.55, 0.5, 0.35), 0.9, 0.35)
    sole_stack(leather, mid, out, tall=0.15, wide=1.05)
    vamp_toe(leather, dark)
    heel_counter(dark)
    shaft(leather, h=0.22, r0=0.048, flare=1.08)
    # speed laces + buckle straps
    laces(6, metal, mat("Lace", (0.08, 0.08, 0.08), 0, 0.85))
    for i, y in enumerate((0.14, 0.18, 0.22)):
        box(f"Strap{i}", -0.055, 0.055, y, y + 0.018, -0.04, 0.02, dark)
        box(f"Buckle{i}", -0.012, 0.012, y + 0.002, y + 0.016, 0.018, 0.032, metal)
    # ankle pad
    ellipse_loft("AnklePad", [(0, 0.12, -0.02, 0.052, 0.04), (0, 0.145, 0.0, 0.05, 0.045), (0, 0.155, 0.02, 0.045, 0.035)], 16, dark)
    dump("combat")


def build_military():
    nuke()
    leather = mat("Upper", (0.28, 0.24, 0.14), 0.02, 0.8)
    dark = mat("UpperDark", (0.16, 0.14, 0.08), 0.02, 0.85)
    mid = mat("Midsole", (0.2, 0.18, 0.12), 0, 0.75)
    out = mat("Outsole", (0.06, 0.06, 0.05), 0, 0.95)
    sole_stack(leather, mid, out, tall=0.1)
    vamp_toe(leather)
    heel_counter(dark)
    shaft(leather, h=0.16, r0=0.046)
    laces(5)
    box("Tongue", -0.025, 0.025, 0.05, 0.12, 0.02, 0.06, leather)
    dump("military")


def build_trail():
    nuke()
    leather = mat("Upper", (0.35, 0.22, 0.1), 0.0, 0.72)
    accent = mat("Accent", (0.85, 0.45, 0.1), 0.0, 0.55)
    mid = mat("Midsole", (0.9, 0.9, 0.88), 0, 0.5)
    out = mat("Outsole", (0.08, 0.08, 0.08), 0, 0.92)
    mesh = mat("Mesh", (0.55, 0.5, 0.45), 0, 0.85)
    sole_stack(leather, mid, out, tall=0.08, wide=1.08)
    vamp_toe(leather, accent)
    heel_counter(leather)
    shaft(leather, h=0.14, r0=0.047, flare=1.1)
    for sx in (-1, 1):
        ellipse_loft(f"Mesh{sx}", [(sx * 0.04, 0.04, 0.0, 0.01, 0.04), (sx * 0.048, 0.07, 0.04, 0.01, 0.045), (sx * 0.04, 0.09, 0.08, 0.008, 0.03)], 12, mesh)
    laces(5, lace=mat("Lace", (0.9, 0.55, 0.1), 0, 0.7))
    box("Rand", -0.055, 0.055, 0.02, 0.032, -0.1, 0.14, accent)
    dump("trail")


def _apply_mods(ob):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    while ob.modifiers:
        bpy.ops.object.modifier_apply(modifier=ob.modifiers[0].name)


def _bool_union(keep, absorb):
    _apply_mods(keep)
    _apply_mods(absorb)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = keep
    keep.select_set(True)
    mod = keep.modifiers.new(name="u", type="BOOLEAN")
    mod.operation = "UNION"
    mod.solver = "EXACT"
    mod.object = absorb
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(absorb, do_unlink=True)


def _bool_union_many(keep, others):
    for ob in others:
        if ob is None or ob.name not in bpy.data.objects:
            continue
        try:
            _bool_union(keep, ob)
        except Exception as e:
            print("bool skip", getattr(ob, "name", "?"), e)
    return keep


def _voxel_remesh(ob, size=0.004):
    """Suaviza uniones booleanas en una forma continua."""
    _apply_mods(ob)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    mod = ob.modifiers.new(name="vox", type="REMESH")
    mod.mode = "VOXEL"
    mod.voxel_size = size
    mod.adaptivity = 0.0
    bpy.ops.object.modifier_apply(modifier=mod.name)
    _cleanup(ob)
    shade(ob)


def _solidify(ob, thickness=0.012):
    _apply_mods(ob)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    mod = ob.modifiers.new(name="sol", type="SOLIDIFY")
    mod.thickness = thickness
    mod.offset = -1.0  # engrosa hacia afuera (macizo, no shell)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    _solidified.add(ob.name)


def _solidify_rest(thickness=0.006, skip_prefixes=("Lace", "Eyelet")):
    """Maciza cualquier mesh que aún no pasó por _solidify (cajas, tiras, etc.)."""
    for ob in list(bpy.context.scene.objects):
        if ob.type != "MESH":
            continue
        if ob.name in _solidified:
            continue
        if any(ob.name.startswith(p) for p in skip_prefixes):
            continue
        _solidify(ob, thickness)
        _cleanup(ob)


def _cleanup(ob):
    _apply_mods(ob)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def _uv_unwrap(ob):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")


def _subdivide(ob, cuts=1):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.subdivide(number_cuts=cuts)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def build_canvas():
    """Chuck low-top: punta bulbosa suave, foxing, collar, ~15k tris. SIN fix_yup."""
    nuke()
    upper = mat("Upper", (0.15, 0.22, 0.45), 0.0, 0.92)
    upper_d = mat("UpperDark", (0.12, 0.16, 0.32), 0.0, 0.93)
    toe = mat("ToeCap", (0.94, 0.94, 0.92), 0.0, 0.62)
    mid = mat("Midsole", (0.93, 0.93, 0.91), 0.0, 0.7)
    fox_m = mat("Foxing", (0.96, 0.96, 0.94), 0.0, 0.65)
    lace = mat("Lace", (0.95, 0.95, 0.93), 0.0, 0.8)
    tongue_m = mat("Tongue", (0.18, 0.24, 0.42), 0.0, 0.92)
    collar_m = mat("Collar", (0.9, 0.88, 0.82), 0.0, 0.85)
    metal = mat("Eyelet", (0.75, 0.75, 0.78), 0.85, 0.28)
    segs = 56

    # Upper bajo y fluido (silueta Chuck, sin facetas)
    body = ellipse_loft_xy(
        "Upper",
        [
            (0.0, 0.030, -0.100, 0.042, 0.020),
            (0.0, 0.040, -0.078, 0.048, 0.028),
            (0.0, 0.050, -0.052, 0.051, 0.034),
            (0.0, 0.055, -0.025, 0.052, 0.036),
            (0.0, 0.056, 0.000, 0.052, 0.037),
            (0.0, 0.054, 0.028, 0.052, 0.035),
            (0.0, 0.050, 0.055, 0.051, 0.032),
            (0.0, 0.044, 0.080, 0.049, 0.028),
            (0.0, 0.038, 0.100, 0.046, 0.024),
            (0.0, 0.032, 0.118, 0.040, 0.020),
            (0.0, 0.026, 0.135, 0.032, 0.016),
        ],
        segs,
        upper,
    )
    # Talón fino (placa, no bollo)
    heel = ellipse_loft_xy(
        "HeelCup",
        [
            (0.0, 0.032, -0.108, 0.040, 0.018),
            (0.0, 0.048, -0.102, 0.043, 0.026),
            (0.0, 0.058, -0.088, 0.042, 0.028),
            (0.0, 0.055, -0.068, 0.040, 0.024),
            (0.0, 0.048, -0.050, 0.038, 0.020),
        ],
        40,
        upper_d,
    )
    _bool_union(body, heel)
    _solidify(body, 0.007)
    _cleanup(body)
    _uv_unwrap(body)

    # Midsole = solo piso (bajo, plano)
    fox = ellipse_loft_xy(
        "Midsole",
        [
            (0.0, 0.005, -0.110, 0.052, 0.006),
            (0.0, 0.008, -0.050, 0.057, 0.008),
            (0.0, 0.010, 0.010, 0.059, 0.010),
            (0.0, 0.010, 0.070, 0.055, 0.010),
            (0.0, 0.009, 0.120, 0.045, 0.009),
            (0.0, 0.007, 0.155, 0.030, 0.007),
            (0.0, 0.005, 0.180, 0.014, 0.005),
            (0.0, 0.003, 0.190, 0.006, 0.003),
        ],
        44,
        mid,
    )
    _solidify(fox, 0.007)
    _cleanup(fox)
    _uv_unwrap(fox)

    # Foxing = pared vertical delgada y un poco alta (costados + talón)
    # stations: (cz, rx, rz, y0, y1)
    foxing = wall_band(
        "Foxing",
        [
            (-0.110, 0.053, 0.022, 0.008, 0.040),
            (-0.070, 0.057, 0.030, 0.008, 0.042),
            (-0.020, 0.059, 0.034, 0.008, 0.043),
            (0.030, 0.058, 0.034, 0.008, 0.043),
            (0.080, 0.054, 0.030, 0.008, 0.042),
            (0.120, 0.046, 0.026, 0.008, 0.040),
            (0.150, 0.034, 0.020, 0.008, 0.038),
            (0.172, 0.020, 0.014, 0.008, 0.034),
            (0.186, 0.010, 0.008, 0.008, 0.028),
        ],
        48,
        fox_m,
    )
    _solidify(foxing, 0.0025)  # bien delgada
    _cleanup(foxing)
    _uv_unwrap(foxing)

    # Franja arriba del foxing
    stripe = wall_band(
        "Stripe",
        [
            (-0.108, 0.0535, 0.021, 0.038, 0.042),
            (-0.040, 0.058, 0.032, 0.040, 0.044),
            (0.040, 0.057, 0.033, 0.040, 0.044),
            (0.110, 0.048, 0.027, 0.038, 0.042),
            (0.155, 0.032, 0.018, 0.036, 0.040),
            (0.178, 0.014, 0.010, 0.030, 0.034),
        ],
        40,
        mat("Stripe", (0.12, 0.14, 0.28), 0.0, 0.75),
    )
    _solidify(stripe, 0.002)
    _cleanup(stripe)

    # Punta ancha + misma altura de pared que foxing
    toe_ob = ellipse_loft_xy(
        "ToeCap",
        [
            (0.0, 0.024, 0.070, 0.056, 0.016),
            (0.0, 0.032, 0.090, 0.058, 0.022),
            (0.0, 0.040, 0.110, 0.057, 0.028),
            (0.0, 0.046, 0.128, 0.054, 0.034),
            (0.0, 0.048, 0.145, 0.046, 0.036),
            (0.0, 0.044, 0.160, 0.036, 0.032),
            (0.0, 0.034, 0.172, 0.024, 0.024),
            (0.0, 0.022, 0.182, 0.014, 0.015),
            (0.0, 0.010, 0.190, 0.005, 0.006),
        ],
        52,
        toe,
    )
    _solidify(toe_ob, 0.007)
    _cleanup(toe_ob)
    _uv_unwrap(toe_ob)

    # Collar / lining (borde superior blanco)
    collar = ellipse_loft_xy(
        "Collar",
        [
            (0.0, 0.052, -0.055, 0.040, 0.008),
            (0.0, 0.058, -0.030, 0.038, 0.010),
            (0.0, 0.060, -0.005, 0.034, 0.010),
            (0.0, 0.056, 0.020, 0.028, 0.009),
            (0.0, 0.048, 0.040, 0.020, 0.007),
        ],
        32,
        collar_m,
    )
    _solidify(collar, 0.004)
    _cleanup(collar)
    _uv_unwrap(collar)

    # Heel patch vertical
    box("HeelPatch", -0.018, 0.018, 0.028, 0.062, -0.108, -0.092, upper_d)

    # Lengüeta hacia pierna
    tongue = box("Tongue", -0.015, 0.015, 0.048, 0.118, -0.035, 0.028, tongue_m)
    _uv_unwrap(tongue)

    _lace_row_canvas(lace=lace, metal=metal)
    _solidify_rest(0.005)
    dump("canvas")


def _bake_laces_canvas_frame():
    """Mismo bake de cordones que Lona (remap post export_yup)."""
    dy, dz, ls = 0.042, 0.028, 0.85
    by, bz = -dz, dy
    for ob in list(bpy.context.scene.objects):
        if not (ob.name.startswith("Lace") or ob.name.startswith("Eyelet")):
            continue
        ob.scale = (ob.scale.x * ls, ob.scale.y * ls, ob.scale.z * ls)
        ob.location.y += by
        ob.location.z += bz


def _lace_row_canvas(lace=None, metal=None):
    """Cordones exactos de Lona (pos/tamaño + bake)."""
    lace = lace or mat("Lace", (0.95, 0.95, 0.93), 0.0, 0.8)
    metal = metal or mat("Eyelet", (0.75, 0.75, 0.78), 0.85, 0.28)
    y0, y1 = 0.108, 0.124
    for i in range(6):
        zc = -0.008 + i * 0.017
        box(f"Lace{i}", -0.022, 0.022, y0, y1, zc - 0.005, zc + 0.005, lace)
        for sx in (-1.0, 1.0):
            lathe_y(f"Eyelet{i}{int(sx)}", [(0.0, y0 - 0.003), (0.0045, y0 + 0.003), (0.0, y1 - 0.002)], 10, metal)
            bpy.context.scene.objects[-1].location = (sx * 0.019, 0.0, zc)
    for i in range(5):
        z0 = -0.008 + i * 0.017
        z1 = z0 + 0.017
        mid_y = (y0 + y1) * 0.5
        ob = box(f"LaceXA{i}", -0.018, 0.018, mid_y - 0.0035, mid_y + 0.0035, -0.0035, 0.0035, lace)
        ob.location = (0.0, 0.0, (z0 + z1) * 0.5)
        ob.rotation_euler = (0.0, math.atan2(z1 - z0, 0.036), 0.0)
        ob2 = box(f"LaceXB{i}", -0.018, 0.018, mid_y - 0.0035, mid_y + 0.0035, -0.0035, 0.0035, lace)
        ob2.location = (0.0, 0.0, (z0 + z1) * 0.5)
        ob2.rotation_euler = (0.0, -math.atan2(z1 - z0, 0.036), 0.0)
    box("LaceBowL", -0.030, -0.006, 0.112, 0.126, -0.036, -0.010, lace)
    box("LaceBowR", 0.006, 0.030, 0.112, 0.126, -0.036, -0.010, lace)
    box("LaceKnot", -0.008, 0.008, 0.110, 0.128, -0.028, -0.006, lace)
    _bake_laces_canvas_frame()


def build_sneaker():
    """Zapatilla moderna baja. Mismo eje que canvas: +Y altura +Z puntera, SIN fix_yup."""
    nuke()
    upper = mat("Upper", (0.82, 0.18, 0.22), 0.0, 0.62)
    upper_d = mat("UpperDark", (0.55, 0.10, 0.12), 0.0, 0.70)
    mid = mat("Midsole", (0.92, 0.92, 0.90), 0.0, 0.55)
    out = mat("Outsole", (0.08, 0.08, 0.09), 0.0, 0.92)
    lace = mat("Lace", (0.95, 0.95, 0.93), 0.0, 0.75)
    metal = mat("Eyelet", (0.75, 0.75, 0.78), 0.85, 0.28)
    tongue_m = mat("Tongue", (0.75, 0.15, 0.18), 0.0, 0.68)
    mesh_m = mat("Mesh", (0.90, 0.90, 0.88), 0.0, 0.78)
    toe_m = mat("ToeCap", (0.78, 0.16, 0.20), 0.0, 0.58)
    segs = 48

    body = ellipse_loft_xy(
        "Upper",
        [
            (0.0, 0.034, -0.100, 0.044, 0.022),
            (0.0, 0.048, -0.070, 0.050, 0.032),
            (0.0, 0.058, -0.030, 0.053, 0.038),
            (0.0, 0.062, 0.010, 0.054, 0.040),
            (0.0, 0.058, 0.050, 0.052, 0.036),
            (0.0, 0.050, 0.090, 0.048, 0.030),
            (0.0, 0.040, 0.120, 0.042, 0.024),
            (0.0, 0.030, 0.145, 0.032, 0.018),
        ],
        segs,
        upper,
    )
    heel = ellipse_loft_xy(
        "HeelCup",
        [
            (0.0, 0.036, -0.110, 0.042, 0.020),
            (0.0, 0.055, -0.105, 0.046, 0.030),
            (0.0, 0.078, -0.092, 0.044, 0.034),
            (0.0, 0.095, -0.070, 0.040, 0.028),
            (0.0, 0.088, -0.045, 0.038, 0.020),
        ],
        36,
        upper_d,
    )
    _bool_union(body, heel)
    _solidify(body, 0.007)
    _cleanup(body)
    _uv_unwrap(body)

    midsole = ellipse_loft_xy(
        "Midsole",
        [
            (0.0, 0.008, -0.112, 0.054, 0.010),
            (0.0, 0.018, -0.050, 0.058, 0.016),
            (0.0, 0.022, 0.020, 0.060, 0.018),
            (0.0, 0.020, 0.080, 0.056, 0.016),
            (0.0, 0.016, 0.130, 0.046, 0.014),
            (0.0, 0.012, 0.165, 0.030, 0.010),
            (0.0, 0.008, 0.185, 0.014, 0.006),
        ],
        44,
        mid,
    )
    _solidify(midsole, 0.008)
    _cleanup(midsole)
    _uv_unwrap(midsole)

    outsole = ellipse_loft_xy(
        "Outsole",
        [
            (0.0, 0.002, -0.110, 0.052, 0.005),
            (0.0, 0.006, -0.040, 0.056, 0.007),
            (0.0, 0.007, 0.040, 0.058, 0.008),
            (0.0, 0.006, 0.110, 0.050, 0.007),
            (0.0, 0.004, 0.160, 0.034, 0.005),
            (0.0, 0.002, 0.182, 0.014, 0.003),
        ],
        40,
        out,
    )
    _solidify(outsole, 0.005)
    _cleanup(outsole)

    foxing = wall_band(
        "Foxing",
        [
            (-0.108, 0.054, 0.024, 0.014, 0.038),
            (-0.050, 0.058, 0.032, 0.016, 0.040),
            (0.020, 0.060, 0.034, 0.018, 0.040),
            (0.090, 0.054, 0.030, 0.016, 0.038),
            (0.140, 0.042, 0.024, 0.014, 0.036),
            (0.170, 0.024, 0.016, 0.012, 0.030),
        ],
        40,
        mid,
    )
    _solidify(foxing, 0.0025)
    _cleanup(foxing)

    toe = ellipse_loft_xy(
        "ToeCap",
        [
            (0.0, 0.028, 0.080, 0.054, 0.018),
            (0.0, 0.040, 0.105, 0.056, 0.026),
            (0.0, 0.048, 0.130, 0.052, 0.032),
            (0.0, 0.046, 0.150, 0.042, 0.030),
            (0.0, 0.036, 0.168, 0.028, 0.022),
            (0.0, 0.022, 0.180, 0.014, 0.012),
        ],
        44,
        toe_m,
    )
    _solidify(toe, 0.006)
    _cleanup(toe)
    _uv_unwrap(toe)

    collar = ellipse_loft_xy(
        "Collar",
        [
            (0.0, 0.078, -0.060, 0.040, 0.012),
            (0.0, 0.092, -0.035, 0.038, 0.014),
            (0.0, 0.098, -0.005, 0.034, 0.014),
            (0.0, 0.090, 0.025, 0.028, 0.012),
            (0.0, 0.078, 0.045, 0.020, 0.009),
        ],
        32,
        upper_d,
    )
    _solidify(collar, 0.005)
    _cleanup(collar)

    for sx, side in ((-1, "L"), (1, "R")):
        mesh = ellipse_loft_xy(
            f"Mesh{side}",
            [
                (sx * 0.038, 0.042, -0.010, 0.012, 0.014),
                (sx * 0.046, 0.052, 0.030, 0.011, 0.016),
                (sx * 0.044, 0.054, 0.070, 0.010, 0.014),
                (sx * 0.036, 0.046, 0.105, 0.008, 0.011),
            ],
            20,
            mesh_m,
        )
        _solidify(mesh, 0.003)
        _cleanup(mesh)

    box("Tongue", -0.016, 0.016, 0.055, 0.125, -0.020, 0.040, tongue_m)
    box("HeelTab", -0.016, 0.016, 0.090, 0.120, -0.118, -0.098, upper_d)
    for sx in (-1.0, 1.0):
        box(f"Swoosh{int(sx)}", sx * 0.054, sx * 0.046, 0.042, 0.062, -0.015, 0.075, mid)
    for i, (z, x) in enumerate(
        [(-0.06, 0), (-0.02, -0.024), (-0.02, 0.024), (0.04, -0.02), (0.04, 0.02), (0.10, 0), (0.14, 0)]
    ):
        box(f"Tread{i}", x - 0.014, x + 0.014, -0.002, 0.006, z - 0.011, z + 0.011, out)

    _lace_row_canvas(lace=lace, metal=metal)
    _solidify_rest(0.006)
    dump("sneaker")


def build_sport():
    """Running shoe realista. Mismo eje canvas, SIN fix_yup."""
    nuke()
    upper = mat("Upper", (0.18, 0.42, 0.78), 0.0, 0.58)
    upper_d = mat("UpperDark", (0.08, 0.18, 0.40), 0.0, 0.68)
    mid = mat("Midsole", (0.96, 0.96, 0.94), 0.0, 0.48)
    out = mat("Outsole", (0.08, 0.08, 0.09), 0.0, 0.92)
    lace = mat("Lace", (1.0, 1.0, 1.0), 0.0, 0.72)
    metal = mat("Eyelet", (0.78, 0.78, 0.80), 0.85, 0.28)
    tongue_m = mat("Tongue", (0.20, 0.38, 0.70), 0.0, 0.70)
    mesh_m = mat("Mesh", (0.75, 0.82, 0.92), 0.0, 0.82)
    accent = mat("Accent", (0.95, 0.55, 0.12), 0.0, 0.45)
    segs = 48

    body = ellipse_loft_xy(
        "Upper",
        [
            (0.0, 0.038, -0.105, 0.044, 0.024),
            (0.0, 0.055, -0.070, 0.052, 0.036),
            (0.0, 0.068, -0.025, 0.055, 0.042),
            (0.0, 0.072, 0.020, 0.056, 0.044),
            (0.0, 0.066, 0.065, 0.053, 0.038),
            (0.0, 0.055, 0.105, 0.048, 0.030),
            (0.0, 0.042, 0.135, 0.040, 0.022),
            (0.0, 0.030, 0.158, 0.028, 0.016),
        ],
        segs,
        upper,
    )
    heel = ellipse_loft_xy(
        "HeelCup",
        [
            (0.0, 0.040, -0.115, 0.044, 0.022),
            (0.0, 0.065, -0.110, 0.048, 0.034),
            (0.0, 0.095, -0.095, 0.046, 0.038),
            (0.0, 0.110, -0.070, 0.042, 0.030),
            (0.0, 0.100, -0.040, 0.040, 0.022),
        ],
        36,
        upper_d,
    )
    _bool_union(body, heel)
    _solidify(body, 0.007)
    _cleanup(body)
    _uv_unwrap(body)

    # Midsole chunky con rocker
    midsole = ellipse_loft_xy(
        "Midsole",
        [
            (0.0, 0.010, -0.115, 0.056, 0.014),
            (0.0, 0.028, -0.050, 0.062, 0.024),
            (0.0, 0.034, 0.020, 0.064, 0.028),
            (0.0, 0.030, 0.090, 0.058, 0.024),
            (0.0, 0.022, 0.140, 0.046, 0.018),
            (0.0, 0.014, 0.175, 0.028, 0.012),
            (0.0, 0.008, 0.192, 0.012, 0.006),
        ],
        48,
        mid,
    )
    _solidify(midsole, 0.010)
    _cleanup(midsole)
    _uv_unwrap(midsole)

    outsole = ellipse_loft_xy(
        "Outsole",
        [
            (0.0, 0.002, -0.112, 0.054, 0.006),
            (0.0, 0.008, -0.040, 0.060, 0.010),
            (0.0, 0.010, 0.050, 0.062, 0.012),
            (0.0, 0.008, 0.120, 0.052, 0.010),
            (0.0, 0.005, 0.165, 0.034, 0.007),
            (0.0, 0.002, 0.188, 0.014, 0.004),
        ],
        44,
        out,
    )
    _solidify(outsole, 0.005)
    _cleanup(outsole)

    foxing = wall_band(
        "Foxing",
        [
            (-0.110, 0.056, 0.026, 0.018, 0.042),
            (-0.040, 0.062, 0.034, 0.024, 0.046),
            (0.040, 0.064, 0.036, 0.026, 0.048),
            (0.110, 0.056, 0.030, 0.022, 0.044),
            (0.155, 0.040, 0.022, 0.016, 0.038),
            (0.180, 0.020, 0.014, 0.012, 0.030),
        ],
        44,
        mid,
    )
    _solidify(foxing, 0.0025)
    _cleanup(foxing)

    toe = ellipse_loft_xy(
        "ToeCap",
        [
            (0.0, 0.030, 0.090, 0.056, 0.018),
            (0.0, 0.044, 0.115, 0.058, 0.028),
            (0.0, 0.050, 0.140, 0.052, 0.034),
            (0.0, 0.044, 0.162, 0.038, 0.028),
            (0.0, 0.030, 0.178, 0.022, 0.018),
            (0.0, 0.016, 0.190, 0.010, 0.008),
        ],
        44,
        upper_d,
    )
    _solidify(toe, 0.006)
    _cleanup(toe)

    collar = ellipse_loft_xy(
        "Collar",
        [
            (0.0, 0.090, -0.065, 0.042, 0.014),
            (0.0, 0.108, -0.035, 0.040, 0.016),
            (0.0, 0.114, -0.000, 0.036, 0.016),
            (0.0, 0.105, 0.030, 0.030, 0.014),
            (0.0, 0.090, 0.050, 0.022, 0.010),
        ],
        32,
        upper_d,
    )
    _solidify(collar, 0.006)
    _cleanup(collar)

    for sx, side in ((-1, "L"), (1, "R")):
        mesh = ellipse_loft_xy(
            f"Mesh{side}",
            [
                (sx * 0.040, 0.048, 0.000, 0.014, 0.016),
                (sx * 0.050, 0.060, 0.040, 0.012, 0.018),
                (sx * 0.048, 0.062, 0.080, 0.011, 0.016),
                (sx * 0.038, 0.052, 0.115, 0.009, 0.012),
            ],
            22,
            mesh_m,
        )
        _solidify(mesh, 0.003)
        _cleanup(mesh)
        box(f"Swoosh{side}", sx * 0.056, sx * 0.046, 0.045, 0.068, -0.010, 0.085, accent)

    box("Tongue", -0.017, 0.017, 0.060, 0.135, -0.015, 0.045, tongue_m)
    box("HeelTab", -0.018, 0.018, 0.100, 0.132, -0.122, -0.100, accent)
    for i, (z, x) in enumerate(
        [(-0.07, 0), (-0.03, -0.026), (-0.03, 0.026), (0.03, -0.022), (0.03, 0.022), (0.09, 0), (0.14, -0.015), (0.14, 0.015)]
    ):
        box(f"Tread{i}", x - 0.013, x + 0.013, -0.002, 0.007, z - 0.012, z + 0.012, out)

    _lace_row_canvas(lace=lace, metal=metal)
    _solidify_rest(0.006)
    dump("sport")


def build_crocs():
    """Clog foam genérico (estilo, no réplica de marca): largo, suela chunky, strap, vents."""
    nuke()
    body = mat("Upper", (0.04, 0.04, 0.045), 0.0, 0.82)
    sole = mat("Outsole", (0.02, 0.02, 0.025), 0.0, 0.95)
    # Ratio largo/alto ~2.4; collar alto → punta ~0.55×; base y=0
    ellipse_loft_xy(
        "Clog",
        [
            (0.0, 0.032, -0.110, 0.048, 0.032),
            (0.0, 0.055, -0.070, 0.058, 0.055),
            (0.0, 0.062, -0.025, 0.066, 0.062),
            (0.0, 0.058, 0.030, 0.070, 0.058),
            (0.0, 0.050, 0.085, 0.066, 0.050),
            (0.0, 0.042, 0.130, 0.056, 0.042),
            (0.0, 0.036, 0.165, 0.044, 0.036),
            (0.0, 0.026, 0.190, 0.028, 0.026),
        ],
        SEGS,
        body,
    )
    ellipse_loft_xy(
        "Outsole",
        [
            (0.0, 0.022, -0.105, 0.054, 0.022),
            (0.0, 0.028, -0.040, 0.068, 0.028),
            (0.0, 0.030, 0.040, 0.072, 0.030),
            (0.0, 0.026, 0.115, 0.062, 0.026),
            (0.0, 0.020, 0.165, 0.046, 0.020),
            (0.0, 0.014, 0.188, 0.028, 0.014),
        ],
        SEGS,
        sole,
    )
    # Banda midfoot (estilo band, sin marca)
    ellipse_loft_xy(
        "Band",
        [
            (0.0, 0.034, -0.020, 0.072, 0.010),
            (0.0, 0.036, 0.040, 0.074, 0.011),
            (0.0, 0.034, 0.100, 0.068, 0.010),
        ],
        20,
        body,
    )
    # Strap detrás del talón (arco YZ, no sobre el vamp)
    for i, (z, y) in enumerate(
        [(0.015, 0.072), (-0.035, 0.100), (-0.090, 0.112), (-0.135, 0.095), (-0.155, 0.062)]
    ):
        box(f"Strap{i}", -0.050, 0.050, y - 0.007, y + 0.007, z - 0.010, z + 0.010, body)
    for sx in (-1, 1):
        lathe_y(f"Pivot{sx}", [(0.0, 0.060), (0.010, 0.066), (0.010, 0.078), (0.0, 0.084)], 10, body)
        bpy.context.scene.objects[-1].location = (sx * 0.068, 0.0, 0.015)
    # Vents pegados al upper + side slots
    for i, (z, y) in enumerate(
        [(0.00, 0.100), (0.035, 0.092), (0.070, 0.082), (0.105, 0.070), (0.135, 0.058)]
    ):
        for sx in (-0.016, 0.016) if i % 2 else (0.0,):
            lathe_y(f"Vent{i}{sx}", [(0.0, y - 0.003), (0.006, y), (0.0, y + 0.003)], 8, body)
            bpy.context.scene.objects[-1].location = (sx, 0.0, z)
    for i, z in enumerate((-0.01, 0.04, 0.09)):
        for sx in (-1, 1):
            box(f"SideSlot{i}{sx}", sx * 0.070, sx * 0.058, 0.026, 0.040, z - 0.012, z + 0.012, body)
    dump("crocs", fix_yup_axes=True)


def solid_ribbon(name, centers, width, height, material):
    """Cinta maciza a lo largo de centers [(x,y,z),…]; width×height en el frame del path."""
    pts = [Vector(c) for c in centers]
    if len(pts) < 2:
        return None
    verts = []
    for i, p in enumerate(pts):
        if i == 0:
            T = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            T = (pts[i] - pts[i - 1]).normalized()
        else:
            T = (pts[i + 1] - pts[i - 1]).normalized()
        up = Vector((0.0, 1.0, 0.0))
        B = T.cross(up)
        if B.length < 1e-5:
            B = T.cross(Vector((1.0, 0.0, 0.0)))
        B.normalize()
        N = B.cross(T).normalized()
        hw, hh = width * 0.5, height * 0.5
        for sb, sn in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            verts.append(tuple(p + B * (sb * hw) + N * (sn * hh)))
    faces = []
    for i in range(len(pts) - 1):
        a, b = i * 4, (i + 1) * 4
        faces.append((a + 0, a + 1, b + 1, b + 0))
        faces.append((a + 1, a + 2, b + 2, b + 1))
        faces.append((a + 2, a + 3, b + 3, b + 2))
        faces.append((a + 3, a + 0, b + 0, b + 3))
    faces.append((0, 3, 2, 1))
    last = (len(pts) - 1) * 4
    faces.append((last + 0, last + 1, last + 2, last + 3))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    me.validate(verbose=False)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if material:
        ob.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    shade(ob)
    _solidified.add(ob.name)
    return ob


def arch_over_foot(z, y_top, x_attach, y_attach, n=12):
    """Arco L→R sobre el pie (fisherman horizontal)."""
    pts = []
    for i in range(n + 1):
        t = i / n
        a = math.pi * t
        x = -x_attach * math.cos(a)
        y = y_attach + (y_top - y_attach) * math.sin(a)
        pts.append((x, y, z))
    return pts


def build_sandal():
    """Fisherman: tiras visibles + huecos de sandalia, TODO el cuero en 1 sola malla (boolean, sin remesh)."""
    nuke()
    leather = mat("Upper", (0.28, 0.14, 0.07), 0.02, 0.48)
    out_m = mat("Outsole", (0.10, 0.07, 0.04), 0.0, 0.88)
    heel_tap_m = mat("Outsole", (0.04, 0.04, 0.04), 0.0, 0.92)
    metal = mat("Buckle", (0.78, 0.78, 0.80), 0.95, 0.22)

    # Footbed (ancla de todas las tiras)
    body = ellipse_loft_xy(
        "Upper",
        [
            (0.0, 0.010, -0.108, 0.042, 0.008),
            (0.0, 0.014, -0.070, 0.046, 0.010),
            (0.0, 0.016, -0.020, 0.050, 0.011),
            (0.0, 0.017, 0.040, 0.056, 0.012),
            (0.0, 0.016, 0.090, 0.058, 0.011),
            (0.0, 0.014, 0.130, 0.050, 0.010),
            (0.0, 0.011, 0.155, 0.036, 0.008),
            (0.0, 0.008, 0.172, 0.018, 0.005),
        ],
        48,
        leather,
    )
    _solidify(body, 0.011)
    _cleanup(body)

    parts = []

    # Spine central
    spine = solid_ribbon(
        "Spine",
        [
            (0.0, 0.010, 0.160),
            (0.0, 0.028, 0.145),
            (0.0, 0.048, 0.118),
            (0.0, 0.060, 0.088),
            (0.0, 0.064, 0.052),
            (0.0, 0.058, 0.015),
            (0.0, 0.042, -0.020),
        ],
        width=0.018,
        height=0.006,
        material=leather,
    )
    _cleanup(spine)
    parts.append(spine)

    # 4 tiras horizontales (espaciadas → huecos de sandalia)
    for i, (z, yt, xa, sw) in enumerate(
        [
            (0.125, 0.052, 0.050, 0.016),
            (0.088, 0.060, 0.054, 0.017),
            (0.050, 0.064, 0.056, 0.017),
            (0.012, 0.060, 0.052, 0.016),
        ]
    ):
        pts = arch_over_foot(z, yt, xa, 0.012, n=16)
        pts[0] = (-xa * 0.95, 0.008, z)  # enterar en footbed
        pts[-1] = (xa * 0.95, 0.008, z)
        ob = solid_ribbon(f"StrapH{i}", pts, width=sw, height=0.0055, material=leather)
        _cleanup(ob)
        parts.append(ob)

    # Laterales → tobillo
    for sx, side in ((-1.0, "L"), (1.0, "R")):
        ob = solid_ribbon(
            f"StrapSide{side}",
            [
                (sx * 0.050, 0.008, 0.010),
                (sx * 0.054, 0.036, -0.025),
                (sx * 0.050, 0.058, -0.055),
                (sx * 0.040, 0.066, -0.088),
                (sx * 0.024, 0.058, -0.110),
            ],
            width=0.014,
            height=0.005,
            material=leather,
        )
        _cleanup(ob)
        parts.append(ob)

    # Slingback
    heel_pts = [(-0.046, 0.052, -0.048)]
    for i in range(14):
        t = i / 13
        ang = math.pi * t
        heel_pts.append(
            (
                -0.044 * math.cos(ang),
                0.052 + 0.014 * math.sin(ang),
                -0.080 - 0.040 * math.sin(ang),
            )
        )
    heel_pts.append((0.046, 0.052, -0.048))
    heel = solid_ribbon("StrapHeel", heel_pts, width=0.013, height=0.005, material=leather)
    _cleanup(heel)
    parts.append(heel)

    # Correa hebilla
    buckle_strap = solid_ribbon(
        "StrapBuckle",
        [
            (0.050, 0.050, -0.030),
            (0.054, 0.060, -0.055),
            (0.052, 0.064, -0.080),
            (0.038, 0.060, -0.100),
            (0.010, 0.054, -0.112),
        ],
        width=0.012,
        height=0.0045,
        material=leather,
    )
    _cleanup(buckle_strap)
    parts.append(buckle_strap)

    # Soldar tiras + suela → UNA sola malla; remesh fino (~2mm) arregla topología sin tapar huecos ~2cm
    _bool_union_many(body, parts)
    _voxel_remesh(body, size=0.0022)
    _cleanup(body)
    _uv_unwrap(body)
    body.name = "Upper"
    if body.data.materials:
        body.data.materials[0] = leather
    else:
        body.data.materials.append(leather)

    # Outsole más alta/visible (capa bajo el footbed)
    outsole = ellipse_loft_xy(
        "Outsole",
        [
            (0.0, 0.000, -0.106, 0.042, 0.006),
            (0.0, 0.004, -0.050, 0.050, 0.008),
            (0.0, 0.006, 0.030, 0.056, 0.010),
            (0.0, 0.006, 0.100, 0.058, 0.009),
            (0.0, 0.004, 0.145, 0.046, 0.007),
            (0.0, 0.001, 0.168, 0.022, 0.004),
        ],
        44,
        out_m,
    )
    _solidify(outsole, 0.008)
    _cleanup(outsole)
    tap = box("HeelTap", -0.034, 0.034, -0.006, 0.008, -0.110, -0.052, heel_tap_m)
    _solidify(tap, 0.004)
    _cleanup(tap)
    _bool_union(outsole, tap)
    _cleanup(outsole)
    _uv_unwrap(outsole)
    outsole.name = "Outsole"
    if outsole.data.materials:
        outsole.data.materials[0] = out_m
    else:
        outsole.data.materials.append(out_m)

    bx, by, bz = 0.052, 0.062, -0.062
    frame = box("Buckle", bx - 0.002, bx + 0.0035, by - 0.009, by + 0.009, bz - 0.009, bz + 0.009, metal)
    pin = box("BucklePin", bx - 0.001, bx + 0.0025, by - 0.0015, by + 0.0015, bz - 0.008, bz + 0.002, metal)
    _bool_union(frame, pin)
    frame.name = "Buckle"
    _cleanup(frame)

    dump("sandal")


def build_loafer():
    nuke()
    leather = mat("Upper", (0.25, 0.12, 0.06), 0.05, 0.55)
    mid = mat("Midsole", (0.2, 0.15, 0.1), 0, 0.7)
    out = mat("Outsole", (0.08, 0.08, 0.08), 0, 0.9)
    metal = mat("Bit", (0.75, 0.65, 0.3), 0.95, 0.25)
    sole_stack(leather, mid, out, wide=0.95)
    vamp_toe(leather)
    heel_counter(leather)
    ellipse_loft("Collar", [(0, 0.065, -0.05, 0.042, 0.03), (0, 0.075, -0.01, 0.04, 0.032), (0, 0.07, 0.04, 0.036, 0.028)], 20, leather)
    box("PennyBit", -0.03, 0.03, 0.055, 0.07, 0.02, 0.05, metal)
    dump("loafer")


def build_oxford():
    nuke()
    leather = mat("Upper", (0.12, 0.08, 0.05), 0.08, 0.45)
    mid = mat("Midsole", (0.85, 0.8, 0.7), 0, 0.6)
    out = mat("Outsole", (0.05, 0.05, 0.05), 0, 0.9)
    sole_stack(leather, mid, out, wide=0.92)
    vamp_toe(leather)
    heel_counter(leather)
    ellipse_loft("Collar", [(0, 0.06, -0.05, 0.04, 0.028), (0, 0.075, -0.01, 0.038, 0.03), (0, 0.07, 0.04, 0.034, 0.026)], 20, leather)
    laces(4, lace=mat("Lace", (0.05, 0.05, 0.05), 0, 0.8))
    box("Wingtip", -0.04, 0.04, 0.035, 0.045, 0.1, 0.145, leather)
    dump("oxford")


def build_dress():
    nuke()
    leather = mat("Upper", (0.08, 0.08, 0.09), 0.1, 0.4)
    mid = mat("Midsole", (0.15, 0.12, 0.1), 0, 0.65)
    out = mat("Outsole", (0.05, 0.05, 0.05), 0, 0.9)
    sole_stack(leather, mid, out, wide=0.9)
    vamp_toe(leather)
    heel_counter(leather)
    shaft(leather, h=0.08, r0=0.042, flare=1.0)
    laces(4)
    dump("dress")


def build_work():
    nuke()
    leather = mat("Upper", (0.4, 0.28, 0.12), 0.02, 0.75)
    dark = mat("UpperDark", (0.2, 0.14, 0.06), 0.02, 0.8)
    mid = mat("Midsole", (0.55, 0.4, 0.15), 0, 0.7)
    out = mat("Outsole", (0.1, 0.1, 0.1), 0, 0.95)
    steel = mat("Steel", (0.7, 0.72, 0.75), 0.9, 0.3)
    sole_stack(leather, mid, out, tall=0.05, wide=1.08)
    vamp_toe(leather, steel)  # steel toe look
    heel_counter(dark)
    shaft(leather, h=0.12, r0=0.05)
    laces(5)
    box("SteelToeCap", -0.045, 0.045, 0.03, 0.055, 0.1, 0.155, steel)
    dump("work")


def build_riding():
    nuke()
    leather = mat("Upper", (0.22, 0.1, 0.05), 0.05, 0.5)
    dark = mat("UpperDark", (0.12, 0.06, 0.03), 0.05, 0.55)
    mid = mat("Midsole", (0.15, 0.1, 0.06), 0, 0.7)
    out = mat("Outsole", (0.08, 0.08, 0.08), 0, 0.9)
    sole_stack(leather, mid, out, tall=0.2, wide=0.95)
    vamp_toe(leather)
    heel_counter(dark)
    shaft(leather, h=0.32, r0=0.045, flare=1.02)
    # spur rest
    box("SpurRest", -0.03, 0.03, 0.02, 0.035, -0.12, -0.08, dark)
    dump("riding")


def build_ski():
    nuke()
    shell = mat("Upper", (0.85, 0.15, 0.12), 0.05, 0.45)
    dark = mat("UpperDark", (0.1, 0.1, 0.12), 0.05, 0.5)
    mid = mat("Midsole", (0.2, 0.2, 0.22), 0.1, 0.4)
    out = mat("Outsole", (0.05, 0.05, 0.05), 0.2, 0.5)
    buckle = mat("Buckle", (0.8, 0.8, 0.82), 0.95, 0.2)
    sole_stack(shell, mid, out, tall=0.25, wide=1.1)
    vamp_toe(shell, dark)
    heel_counter(dark)
    shaft(shell, h=0.28, r0=0.055, flare=1.12)
    for i, y in enumerate((0.12, 0.18, 0.24, 0.3)):
        box(f"BuckleStrap{i}", -0.06, 0.06, y, y + 0.02, -0.05, 0.04, dark)
        box(f"Buckle{i}", -0.015, 0.015, y + 0.002, y + 0.018, 0.035, 0.05, buckle)
    dump("ski")


def build_cleats():
    nuke()
    upper = mat("Upper", (0.9, 0.9, 0.92), 0, 0.55)
    dark = mat("UpperDark", (0.1, 0.1, 0.1), 0, 0.6)
    mid = mat("Midsole", (0.15, 0.15, 0.15), 0, 0.5)
    out = mat("Outsole", (0.08, 0.08, 0.08), 0, 0.85)
    sole_stack(upper, mid, out, wide=1.0)
    vamp_toe(upper, dark)
    heel_counter(dark)
    ellipse_loft("Collar", [(0, 0.07, -0.04, 0.04, 0.028), (0, 0.09, 0.0, 0.038, 0.03), (0, 0.085, 0.04, 0.034, 0.026)], 18, dark)
    laces(6)
    # studs
    for i, (z, x) in enumerate([(-0.05, -0.02), (-0.05, 0.02), (0.0, -0.03), (0.0, 0.03), (0.05, -0.02), (0.05, 0.02), (0.1, 0), (0.13, -0.015), (0.13, 0.015)]):
        lathe_y(f"Stud{i}", [(0, -0.01), (0.006, -0.002), (0.004, 0.008), (0, 0.01)], 6, out)
        bpy.context.scene.objects[-1].location = (x, 0, z)
    dump("cleats")


def build_greaves():
    nuke()
    metal = mat("Upper", (0.55, 0.55, 0.58), 0.85, 0.35)
    dark = mat("UpperDark", (0.25, 0.22, 0.18), 0.7, 0.45)
    leather = mat("Leather", (0.2, 0.12, 0.06), 0.05, 0.75)
    mid = mat("Midsole", (0.15, 0.12, 0.1), 0.2, 0.6)
    out = mat("Outsole", (0.1, 0.1, 0.1), 0.3, 0.7)
    sole_stack(leather, mid, out, tall=0.15)
    vamp_toe(metal, dark)
    heel_counter(dark)
    shaft(metal, h=0.26, r0=0.05, flare=1.05)
    for i, y in enumerate((0.12, 0.18, 0.24)):
        box(f"Ridge{i}", -0.052, 0.052, y, y + 0.012, -0.05, 0.05, dark)
    box("ShinPlate", -0.04, 0.04, 0.1, 0.3, 0.03, 0.055, metal)
    dump("greaves")


def build_plate():
    nuke()
    metal = mat("Upper", (0.65, 0.62, 0.55), 0.92, 0.28)
    dark = mat("UpperDark", (0.3, 0.28, 0.25), 0.85, 0.4)
    mid = mat("Midsole", (0.2, 0.2, 0.22), 0.5, 0.5)
    out = mat("Outsole", (0.15, 0.15, 0.15), 0.6, 0.55)
    sole_stack(metal, mid, out, tall=0.12, wide=1.05)
    vamp_toe(metal, dark)
    heel_counter(dark)
    shaft(metal, h=0.2, r0=0.052, flare=1.08)
    # articulated plates
    for i, y in enumerate((0.08, 0.12, 0.16, 0.2, 0.24)):
        box(f"Plate{i}", -0.055, 0.055, y, y + 0.028, -0.06, 0.06, metal if i % 2 == 0 else dark)
    box("KneeWingL", -0.08, -0.045, 0.22, 0.3, -0.02, 0.05, metal)
    box("KneeWingR", 0.045, 0.08, 0.22, 0.3, -0.02, 0.05, metal)
    dump("plate")


BUILDERS = {
    "combat": build_combat,
    "military": build_military,
    "trail": build_trail,
    "canvas": build_canvas,
    "sneaker": build_sneaker,
    "sport": build_sport,
    "crocs": build_crocs,
    "sandal": build_sandal,
    "loafer": build_loafer,
    "oxford": build_oxford,
    "dress": build_dress,
    "work": build_work,
    "riding": build_riding,
    "ski": build_ski,
    "cleats": build_cleats,
    "greaves": build_greaves,
    "plate": build_plate,
}


if __name__ == "__main__":
    import sys
    want = [a for a in sys.argv[sys.argv.index("--") + 1 :] if not a.startswith("-")] if "--" in sys.argv else []
    styles = want or list(BUILDERS.keys())
    for s in styles:
        fn = BUILDERS.get(s)
        if not fn:
            print("skip unknown", s)
            continue
        fn()
    print("BOOTS DONE", len(styles))
