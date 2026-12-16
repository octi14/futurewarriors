"""Escudos batch 2: viking rotella african traffic pizzaTray manhole toiletLid pallet
realtySign plowDisc carHood hockeyPad turtleShell cowRibs solarPanel subHatch plasticTable potLid."""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "gear" / "shields"
BLEND = ROOT / "tools" / "blender"
SEGS = 40


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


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


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def disc(name, r, z0, z1, segs, material, hole=0.0):
    verts, faces = [], []
    if hole <= 0:
        verts.append((0.0, 0.0, z0))
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), r * math.sin(a), z0))
        verts.append((0.0, 0.0, z1))
        i1 = len(verts) - 1
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), r * math.sin(a), z1))
        for i in range(segs):
            j = (i + 1) % segs
            faces.append((0, 1 + j, 1 + i))
            faces.append((i1, i1 + 1 + i, i1 + 1 + j))
            faces.append((1 + i, 1 + j, i1 + 1 + j, i1 + 1 + i))
    else:
        for zz in (z0, z1):
            for rr in (hole, r):
                for i in range(segs):
                    a = (i / segs) * math.tau
                    verts.append((rr * math.cos(a), rr * math.sin(a), zz))
        for i in range(segs):
            j = (i + 1) % segs
            faces.append((i, j, segs + j, segs + i))
            faces.append((2 * segs + i, 2 * segs + segs + i, 2 * segs + segs + j, 2 * segs + j))
            faces.append((segs + i, segs + j, 2 * segs + segs + j, 2 * segs + segs + i))
            faces.append((i, 2 * segs + i, 2 * segs + j, j))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def box(name, x0, x1, y0, y1, z0, z1, material):
    v = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
    ]
    f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    ob = mesh(name, v, f)
    ob.data.materials.append(material)
    return ob


def lathe_z(name, profile, segs, material):
    verts, faces = [], []
    for r, z in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), r * math.sin(a), z))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def extrude_poly(name, outline_xy, z0, z1, material):
    n = len(outline_xy)
    verts = []
    for x, y in outline_xy:
        verts.append((x, y, z0))
    for x, y in outline_xy:
        verts.append((x, y, z1))
    cx = sum(p[0] for p in outline_xy) / n
    cy = sum(p[1] for p in outline_xy) / n
    i0 = len(verts)
    verts.append((cx, cy, z0))
    i1 = len(verts)
    verts.append((cx, cy, z1))
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((i0, j, i))
        faces.append((i1, n + i, n + j))
        faces.append((i, j, n + j, n + i))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def dump(name):
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"shield_{name}.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK shield", name)


def add_grip(material):
    box("GripBar", -0.09, 0.09, -0.018, 0.018, -0.07, -0.03, material)
    box("GripPostL", -0.085, -0.065, -0.012, 0.012, -0.05, 0.01, material)
    box("GripPostR", 0.065, 0.085, -0.012, 0.012, -0.05, 0.01, material)


def add_rivets(material, radius=0.32, count=8, z=0.035, size=0.014):
    for i in range(count):
        a = (i / count) * math.tau
        x, y = math.cos(a) * radius, math.sin(a) * radius
        lathe_z(f"Rivet{i}", [(0, z - 0.004), (size, z), (size * 0.6, z + 0.01), (0, z + 0.012)], 8, material)
        bpy.context.scene.objects[-1].location = (x, y, 0)


# ── shapes ──────────────────────────────────────────────


def viking():
    nuke()
    wood = mat("Wood", (0.62, 0.45, 0.22), 0.0, 0.78)
    wood2 = mat("WoodAlt", (0.78, 0.18, 0.12), 0.0, 0.72)
    iron = mat("Iron", (0.35, 0.36, 0.38), 0.85, 0.45)
    leather = mat("Leather", (0.25, 0.16, 0.08), 0.0, 0.88)
    r = 0.48
    # tablones verticales (butted planks)
    plank_w = (2 * r) / 7
    for i in range(7):
        x0 = -r + i * plank_w + 0.004
        x1 = -r + (i + 1) * plank_w - 0.004
        # recorte circular aproximado: altura según x
        xm = (x0 + x1) * 0.5
        half = math.sqrt(max(0.01, r * r - xm * xm)) - 0.01
        box(f"Plank{i}", x0, x1, -half, half, -0.014, 0.014, wood if i % 2 == 0 else wood2)
    disc("Face", r * 0.98, -0.01, 0.01, SEGS, wood)  # tapa fina unifica
    # cuartos pintados (rojo)
    for qi, (a0, a1) in enumerate([(0, math.pi / 2), (math.pi, math.pi * 1.5)]):
        pts = []
        for s in range(12):
            a = a0 + (a1 - a0) * (s / 11)
            pts.append((math.cos(a) * (r - 0.03), math.sin(a) * (r - 0.03)))
        extrude_poly(f"Paint{qi}", pts, 0.014, 0.019, wood2)
    disc("Rim", r + 0.018, -0.018, 0.018, SEGS, leather, hole=r - 0.012)
    lathe_z(
        "Boss",
        [(0.0, 0.015), (0.055, 0.02), (0.09, 0.055), (0.095, 0.1), (0.06, 0.125), (0.0, 0.13)],
        24,
        iron,
    )
    add_rivets(iron, radius=0.11, count=6, z=0.02, size=0.01)
    add_grip(iron)
    dump("viking")


def rotella():
    nuke()
    steel = mat("Steel", (0.7, 0.72, 0.74), 0.95, 0.28)
    brass = mat("Brass", (0.78, 0.58, 0.22), 0.9, 0.35)
    dark = mat("DarkSteel", (0.25, 0.26, 0.28), 0.9, 0.4)
    # convex dish
    lathe_z(
        "Face",
        [
            (0.0, 0.02),
            (0.08, 0.05),
            (0.2, 0.07),
            (0.35, 0.055),
            (0.42, 0.03),
            (0.44, 0.0),
            (0.44, -0.01),
            (0.35, -0.005),
            (0.2, 0.01),
            (0.08, 0.02),
            (0.0, 0.015),
        ],
        SEGS,
        steel,
    )
    # rope rim
    lathe_z("Rim", [(0.43, -0.01), (0.455, 0.0), (0.455, 0.025), (0.43, 0.03)], 28, dark)
    # spike + sunburst
    lathe_z("Spike", [(0.0, 0.07), (0.02, 0.08), (0.015, 0.16), (0.0, 0.18)], 12, steel)
    for i in range(8):
        a = (i / 8) * math.tau
        box(f"Ray{i}", 0.04, 0.14, -0.012, 0.012, 0.055, 0.07, brass)
        bpy.context.scene.objects[-1].rotation_euler[2] = a
    add_rivets(brass, radius=0.38, count=12, z=0.03, size=0.01)
    add_grip(dark)
    dump("rotella")


def african():
    nuke()
    hide = mat("Hide", (0.55, 0.42, 0.28), 0.0, 0.82)
    hide2 = mat("HideDark", (0.2, 0.14, 0.1), 0.0, 0.85)
    wood = mat("Wood", (0.4, 0.28, 0.14), 0.0, 0.75)
    leather = mat("Leather", (0.35, 0.22, 0.12), 0.0, 0.8)
    # pointed oval outline
    pts = []
    steps = 28
    for i in range(steps):
        t = i / steps
        a = t * math.tau
        # pointed ellipse
        rx, ry = 0.26, 0.58
        # sharpen poles
        sharp = 1.0 + 0.35 * abs(math.sin(a))
        x = math.cos(a) * rx / sharp
        y = math.sin(a) * ry
        # more pointy top/bottom
        y *= 1.0 + 0.15 * (abs(y) / ry)
        pts.append((x, y))
    extrude_poly("Face", pts, -0.012, 0.012, hide)
    # central stick
    box("Staff", -0.018, 0.018, -0.72, 0.72, -0.02, 0.02, wood)
    # woven strips down center
    for i in range(14):
        yy = -0.5 + i * 0.075
        box(f"Weave{i}", -0.1, 0.1, yy - 0.012, yy + 0.012, 0.012, 0.02, leather if i % 2 == 0 else hide2)
    # spot patches
    for i, (cx, cy, rr) in enumerate([(-0.08, 0.2, 0.06), (0.1, -0.15, 0.05), (-0.05, -0.35, 0.07)]):
        disc(f"Spot{i}", rr, 0.012, 0.016, 12, hide2)
        bpy.context.scene.objects[-1].location = (cx, cy, 0)
    add_grip(wood)
    dump("african")


def traffic():
    nuke()
    metal = mat("Sheet", (0.55, 0.56, 0.58), 0.7, 0.4)
    red = mat("SignFace", (0.85, 0.1, 0.08), 0.05, 0.45)
    yellow = mat("WarnFace", (0.95, 0.82, 0.12), 0.05, 0.45)
    oct_pts = []
    for i in range(8):
        a = math.pi / 8 + i * math.tau / 8
        oct_pts.append((math.cos(a) * 0.36, math.sin(a) * 0.36))
    extrude_poly("FaceOctagon", oct_pts, -0.012, 0.012, red)
    dia = [(0, 0.38), (0.38, 0), (0, -0.38), (-0.38, 0)]
    extrude_poly("FaceDiamond", dia, -0.012, 0.012, yellow)
    tri = [(0, -0.36), (0.34, 0.3), (-0.34, 0.3)]
    extrude_poly("FaceYield", tri, -0.012, 0.012, red)
    box("Back", -0.04, 0.04, -0.04, 0.04, -0.035, -0.012, metal)
    add_grip(metal)
    dump("traffic")


def pizza_tray():
    nuke()
    alu = mat("Aluminum", (0.78, 0.8, 0.82), 0.85, 0.32)
    dark = mat("AluDark", (0.55, 0.56, 0.58), 0.8, 0.4)
    lathe_z(
        "Face",
        [
            (0.0, 0.005),
            (0.35, 0.005),
            (0.38, 0.01),
            (0.42, 0.02),
            (0.46, 0.035),
            (0.46, 0.045),
            (0.42, 0.05),
            (0.38, 0.04),
            (0.35, 0.02),
            (0.0, 0.015),
        ],
        SEGS,
        alu,
    )
    # grease stains as dark rings (named for tint)
    disc("Grease", 0.2, 0.048, 0.05, 20, dark)
    add_grip(dark)
    dump("pizzaTray")


def manhole():
    nuke()
    iron = mat("CastIron", (0.22, 0.22, 0.24), 0.7, 0.55)
    iron2 = mat("IronRim", (0.3, 0.3, 0.32), 0.75, 0.5)
    disc("Face", 0.48, -0.03, 0.03, SEGS, iron)
    disc("Rim", 0.5, -0.035, 0.035, SEGS, iron2, hole=0.46)
    # radial ribs
    for i in range(12):
        a = (i / 12) * math.tau
        box(f"Rib{i}", 0.08, 0.44, -0.015, 0.015, 0.028, 0.04, iron2)
        bpy.context.scene.objects[-1].rotation_euler[2] = a
    # concentric rings
    for ri, rr in enumerate((0.15, 0.28, 0.4)):
        disc(f"Ring{ri}", rr + 0.015, 0.03, 0.038, 24, iron2, hole=rr)
    # pick holes
    for i, a in enumerate((0.4, math.pi + 0.4)):
        disc(f"Pick{i}", 0.025, -0.04, 0.04, 10, iron)
        bpy.context.scene.objects[-1].location = (math.cos(a) * 0.35, math.sin(a) * 0.35, 0)
    add_grip(iron)
    dump("manhole")


def toilet_lid():
    nuke()
    plastic = mat("Plastic", (0.92, 0.9, 0.88), 0.05, 0.55)
    hinge = mat("Hinge", (0.4, 0.4, 0.42), 0.7, 0.4)
    # elongated oval
    pts = []
    for i in range(32):
        a = (i / 32) * math.tau
        pts.append((math.cos(a) * 0.28, math.sin(a) * 0.36))
    extrude_poly("Face", pts, -0.018, 0.018, plastic)
    # slight dome
    lathe_z("Dome", [(0.0, 0.018), (0.15, 0.03), (0.22, 0.028), (0.0, 0.02)], 24, plastic)
    # hinge at top
    box("Hinge", -0.12, 0.12, 0.32, 0.4, -0.01, 0.025, hinge)
    box("HingePin", -0.13, 0.13, 0.35, 0.38, 0.01, 0.02, hinge)
    add_grip(hinge)
    dump("toiletLid")


def pallet():
    nuke()
    wood = mat("Wood", (0.62, 0.48, 0.28), 0.0, 0.82)
    wood2 = mat("WoodDark", (0.45, 0.32, 0.18), 0.0, 0.85)
    # 3 stringers
    for i, x in enumerate((-0.4, 0.0, 0.4)):
        box(f"Stringer{i}", x - 0.05, x + 0.05, -0.36, 0.36, -0.05, 0.0, wood2)
    # deck boards
    for i in range(5):
        y = -0.32 + i * 0.16
        box(f"Board{i}", -0.48, 0.48, y - 0.055, y + 0.055, 0.0, 0.035, wood if i % 2 == 0 else wood2)
    # bottom boards
    for i, y in enumerate((-0.3, 0.3)):
        box(f"Bot{i}", -0.48, 0.48, y - 0.04, y + 0.04, -0.08, -0.05, wood2)
    add_grip(wood2)
    dump("pallet")


def realty_sign():
    nuke()
    plastic = mat("SignBoard", (0.9, 0.9, 0.92), 0.05, 0.48)
    frame = mat("Frame", (0.95, 0.95, 0.96), 0.08, 0.42)
    # horizontal board (sin palo) — proporción cartelero
    box("Face", -0.55, 0.55, -0.36, 0.36, -0.01, 0.01, plastic)
    box("BorderT", -0.57, 0.57, 0.34, 0.38, -0.012, 0.014, frame)
    box("BorderB", -0.57, 0.57, -0.38, -0.34, -0.012, 0.014, frame)
    box("BorderL", -0.57, -0.53, -0.36, 0.36, -0.012, 0.014, frame)
    box("BorderR", 0.53, 0.57, -0.36, 0.36, -0.012, 0.014, frame)
    add_grip(frame)
    dump("realtySign")


def plow_disc():
    nuke()
    steel = mat("Steel", (0.55, 0.52, 0.46), 0.88, 0.36)
    rust = mat("Rust", (0.55, 0.28, 0.12), 0.45, 0.62)
    handle = mat("Handle", (0.22, 0.16, 0.1), 0.08, 0.72)
    # Cuenco profundo tipo paellera / disco cóncavo (+Z = boca)
    lathe_z(
        "Face",
        [
            (0.03, 0.14),
            (0.12, 0.1),
            (0.25, 0.04),
            (0.36, 0.0),
            (0.44, -0.01),
            (0.47, 0.02),
            (0.48, 0.06),
            (0.45, 0.08),
            (0.32, 0.05),
            (0.18, 0.1),
            (0.03, 0.15),
        ],
        SEGS,
        steel,
    )
    disc("Hub", 0.08, 0.12, 0.16, 16, rust, hole=0.025)
    # asas en U laterales (muy visibles)
    for side, sx in (("L", -1), ("R", 1)):
        # brazo hacia afuera
        box(f"HandleArm{side}", sx * 0.44, sx * 0.62, -0.04, 0.04, 0.04, 0.09, handle)
        # tramo paralelo al borde
        box(f"HandleOuter{side}", sx * 0.58, sx * 0.78, -0.11, 0.11, 0.05, 0.1, handle)
        # retorno
        box(f"HandleRet{side}", sx * 0.44, sx * 0.62, -0.11, -0.03, 0.04, 0.09, handle)
        box(f"HandleRet2{side}", sx * 0.44, sx * 0.62, 0.03, 0.11, 0.04, 0.09, handle)
        box(f"HandleBrace{side}", sx * 0.4, sx * 0.5, -0.05, 0.05, 0.02, 0.08, rust)
    add_grip(rust)
    dump("plowDisc")


def car_hood():
    """Capó de auto común: trapecio curvo (ancho atrás/parabrisas, estrecho adelante)."""
    nuke()
    paint = mat("Paint", (0.12, 0.32, 0.72), 0.38, 0.32)
    chrome = mat("Chrome", (0.85, 0.86, 0.88), 0.95, 0.2)
    black = mat("Trim", (0.08, 0.08, 0.09), 0.25, 0.5)
    # silueta: y+ = hacia el parabrisas (más ancho), y- = trompa
    # puntos outline (sentido antihorario)
    # trompa estrecha (y-) → hombros anchos hacia parabrisas (y+)
    outline = [
        (-0.22, -0.48),
        (-0.18, -0.5),
        (0.18, -0.5),
        (0.22, -0.48),
        (0.42, -0.15),
        (0.55, 0.2),
        (0.58, 0.42),
        (0.4, 0.5),
        (-0.4, 0.5),
        (-0.58, 0.42),
        (-0.55, 0.2),
        (-0.42, -0.15),
    ]
    # suavizar un poco con más puntos en los laterales
    extrude_poly("Face", outline, -0.02, 0.02, paint)
    # crestas / power bulge
    box("Bulge", -0.16, 0.16, -0.2, 0.28, 0.018, 0.045, paint)
    box("BulgeRidge", -0.04, 0.04, -0.25, 0.32, 0.04, 0.055, paint)
    # toma de aire
    for i, y in enumerate((-0.05, 0.08, 0.2)):
        box(f"Vent{i}", -0.12, 0.12, y - 0.018, y + 0.018, 0.05, 0.058, black)
    # borde delantero (trompa)
    box("FrontLip", -0.26, 0.26, -0.44, -0.38, 0.0, 0.035, black)
    # moldura parabrisas
    box("WiperDeck", -0.4, 0.4, 0.4, 0.48, 0.015, 0.04, black)
    # emblema
    disc("Emblem", 0.045, 0.05, 0.06, 12, chrome)
    bpy.context.scene.objects[-1].location = (0.0, -0.28, 0)
    # líneas de carácter laterales
    for side, sx in (("L", -1), ("R", 1)):
        box(f"CharLine{side}", sx * 0.38, sx * 0.42, -0.25, 0.3, 0.02, 0.035, paint)
    add_grip(black)
    dump("carHood")


def hockey_pad():
    nuke()
    foam = mat("Foam", (0.85, 0.1, 0.12), 0.05, 0.7)
    foam2 = mat("FoamDark", (0.12, 0.12, 0.14), 0.05, 0.65)
    leather = mat("Leather", (0.2, 0.15, 0.1), 0.0, 0.8)
    # rectangular board with rounded top
    box("Face", -0.24, 0.24, -0.48, 0.35, -0.04, 0.04, foam)
    # curved top cap
    pts = []
    for i in range(16):
        a = math.pi * (i / 15)
        pts.append((math.cos(a) * 0.24, 0.35 + math.sin(a) * 0.12))
    extrude_poly("TopCurve", pts, -0.04, 0.04, foam)
    # side board
    box("SideBoard", 0.2, 0.28, -0.4, 0.3, -0.02, 0.08, foam2)
    # cuff
    box("Cuff", -0.15, 0.15, -0.55, -0.42, -0.05, 0.05, leather)
    # logo plate
    box("LogoPlate", -0.12, 0.12, -0.05, 0.2, 0.04, 0.05, foam2)
    add_grip(leather)
    dump("hockeyPad")


def turtle_shell():
    nuke()
    shell = mat("Shell", (0.42, 0.55, 0.3), 0.05, 0.52)
    shell2 = mat("ShellDark", (0.28, 0.35, 0.16), 0.05, 0.58)
    edge = mat("ScuteEdge", (0.5, 0.42, 0.22), 0.05, 0.48)
    lathe_z(
        "Dome",
        [
            (0.0, 0.02),
            (0.12, 0.1),
            (0.28, 0.16),
            (0.38, 0.13),
            (0.42, 0.05),
            (0.42, -0.01),
            (0.3, -0.025),
            (0.15, -0.015),
            (0.0, 0.0),
        ],
        36,
        shell,
    )
    # escudos (scutes) hex-ish sobre el caparazón
    scutes = [
        (0.0, 0.02, 0.11),
        (-0.16, 0.08, 0.085),
        (0.16, 0.08, 0.085),
        (-0.22, -0.08, 0.075),
        (0.22, -0.08, 0.075),
        (0.0, -0.18, 0.08),
        (-0.14, 0.22, 0.065),
        (0.14, 0.22, 0.065),
        (0.0, 0.28, 0.055),
        (-0.28, 0.05, 0.06),
        (0.28, 0.05, 0.06),
    ]
    for i, (cx, cy, s) in enumerate(scutes):
        # hexágono extruido
        pts = []
        for k in range(6):
            a = math.pi / 6 + k * math.tau / 6
            pts.append((cx + math.cos(a) * s, cy + math.sin(a) * s * 0.9))
        z_base = 0.08 + 0.04 * math.exp(-(cx * cx + cy * cy) * 4)
        extrude_poly(f"Scute{i}", pts, z_base, z_base + 0.02, shell2 if i % 2 else edge)
    add_grip(edge)
    dump("turtleShell")


def cow_ribs():
    nuke()
    bone = mat("Bone", (0.88, 0.82, 0.7), 0.0, 0.55)
    bone2 = mat("BoneDark", (0.7, 0.6, 0.48), 0.0, 0.6)
    # sternum
    box("Sternum", -0.06, 0.06, -0.45, 0.45, -0.03, 0.03, bone2)
    # curved ribs
    for i in range(8):
        y = -0.35 + i * 0.1
        side = 1 if i % 2 == 0 else -1
        # approximate rib arc with 3 boxes
        box(f"RibA{i}", 0.05 * side, 0.25 * side, y - 0.025, y + 0.025, -0.02, 0.04, bone)
        box(f"RibB{i}", 0.22 * side, 0.4 * side, y - 0.022, y + 0.022, 0.02, 0.08, bone)
        box(f"RibC{i}", 0.35 * side, 0.48 * side, y - 0.02, y + 0.02, 0.05, 0.1, bone)
    add_grip(bone2)
    dump("cowRibs")


def solar_panel():
    nuke()
    frame = mat("Frame", (0.75, 0.75, 0.78), 0.7, 0.35)
    cell = mat("Cell", (0.08, 0.12, 0.28), 0.3, 0.25)
    glass = mat("Glass", (0.15, 0.2, 0.35), 0.1, 0.15)
    box("Frame", -0.36, 0.36, -0.5, 0.5, -0.02, 0.02, frame)
    box("Face", -0.32, 0.32, -0.46, 0.46, 0.018, 0.028, glass)
    # cell grid
    cols, rows = 4, 6
    for c in range(cols):
        for r in range(rows):
            x0 = -0.3 + c * 0.15
            y0 = -0.42 + r * 0.14
            box(f"Cell{c}_{r}", x0 + 0.008, x0 + 0.135, y0 + 0.008, y0 + 0.125, 0.02, 0.026, cell)
    add_grip(frame)
    dump("solarPanel")


def sub_hatch():
    nuke()
    steel = mat("Steel", (0.4, 0.42, 0.45), 0.88, 0.38)
    dark = mat("DarkSteel", (0.2, 0.21, 0.22), 0.9, 0.45)
    brass = mat("Brass", (0.7, 0.55, 0.25), 0.85, 0.4)
    disc("Face", 0.42, -0.025, 0.025, SEGS, steel)
    disc("Rim", 0.45, -0.03, 0.03, SEGS, dark, hole=0.4)
    add_rivets(dark, radius=0.4, count=16, z=0.028, size=0.012)
    # wheel handle
    disc("Wheel", 0.14, 0.03, 0.045, 20, brass, hole=0.04)
    for i in range(6):
        a = (i / 6) * math.tau
        box(f"Spoke{i}", 0.03, 0.13, -0.015, 0.015, 0.035, 0.05, brass)
        bpy.context.scene.objects[-1].rotation_euler[2] = a
    lathe_z("Hub", [(0, 0.03), (0.04, 0.04), (0.04, 0.08), (0, 0.09)], 12, brass)
    # hinge
    box("Hinge", -0.48, -0.4, -0.08, 0.08, -0.02, 0.04, dark)
    add_grip(dark)
    dump("subHatch")


def plastic_table():
    nuke()
    plastic = mat("Plastic", (0.92, 0.93, 0.9), 0.05, 0.5)
    plastic2 = mat("PlasticRim", (0.85, 0.86, 0.84), 0.05, 0.55)
    box("Face", -0.48, 0.48, -0.36, 0.36, -0.015, 0.015, plastic)
    # molded rim lip
    box("RimT", -0.5, 0.5, 0.34, 0.38, -0.02, 0.025, plastic2)
    box("RimB", -0.5, 0.5, -0.38, -0.34, -0.02, 0.025, plastic2)
    box("RimL", -0.5, -0.46, -0.36, 0.36, -0.02, 0.025, plastic2)
    box("RimR", 0.46, 0.5, -0.36, 0.36, -0.02, 0.025, plastic2)
    # underside ribs
    for i in range(5):
        x = -0.35 + i * 0.175
        box(f"Rib{i}", x - 0.015, x + 0.015, -0.3, 0.3, -0.04, -0.015, plastic2)
    add_grip(plastic2)
    dump("plasticTable")


def pot_lid():
    nuke()
    steel = mat("Steel", (0.72, 0.74, 0.76), 0.9, 0.3)
    black = mat("Knob", (0.12, 0.12, 0.12), 0.2, 0.5)
    glass = mat("Glass", (0.6, 0.7, 0.8), 0.05, 0.2)
    lathe_z(
        "Face",
        [
            (0.0, 0.01),
            (0.15, 0.02),
            (0.28, 0.03),
            (0.34, 0.025),
            (0.36, 0.01),
            (0.36, -0.005),
            (0.28, 0.0),
            (0.15, 0.005),
            (0.0, 0.008),
        ],
        SEGS,
        steel,
    )
    disc("Window", 0.12, 0.028, 0.032, 20, glass)
    lathe_z("Knob", [(0.0, 0.03), (0.035, 0.04), (0.04, 0.07), (0.03, 0.09), (0.0, 0.095)], 14, black)
    add_grip(black)
    dump("potLid")


if __name__ == "__main__":
    viking()
    rotella()
    african()
    traffic()
    pizza_tray()
    manhole()
    toilet_lid()
    pallet()
    realty_sign()
    plow_disc()
    car_hood()
    hockey_pad()
    turtle_shell()
    cow_ribs()
    solar_panel()
    sub_hatch()
    plastic_table()
    pot_lid()
    print("ALL EXTRA SHIELDS DONE")
