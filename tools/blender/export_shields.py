"""Escudos: round heater kite buckler targe tower pavise lid door shutter cymbal."""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "gear" / "shields"
BLEND = ROOT / "tools" / "blender"
SEGS = 48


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
    """Disco/anillo sólido en plano XY, cara +Z (tapas trianguladas)."""
    verts, faces = [], []
    if hole <= 0:
        # centros + anillo exterior en z0 y z1
        verts.append((0.0, 0.0, z0))
        i0 = 0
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
            faces.append((i0, 1 + j, 1 + i))  # back
            faces.append((i1, i1 + 1 + i, i1 + 1 + j))  # front
            faces.append((1 + i, 1 + j, i1 + 1 + j, i1 + 1 + i))  # rim wall
    else:
        for zz in (z0, z1):
            for rr in (hole, r):
                for i in range(segs):
                    a = (i / segs) * math.tau
                    verts.append((rr * math.cos(a), rr * math.sin(a), zz))
        for i in range(segs):
            j = (i + 1) % segs
            # bottom ring
            faces.append((i, j, segs + j, segs + i))
            # top ring
            faces.append((2 * segs + i, 2 * segs + segs + i, 2 * segs + segs + j, 2 * segs + j))
            # outer wall
            faces.append((segs + i, segs + j, 2 * segs + segs + j, 2 * segs + segs + i))
            # inner wall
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
    """Profile (r,z) revolved around Z — útil para boss/dome."""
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
    """Extruye polígono 2D (lista de (x,y)) a prisma con tapas trianguladas (fan)."""
    n = len(outline_xy)
    verts = []
    for x, y in outline_xy:
        verts.append((x, y, z0))
    for x, y in outline_xy:
        verts.append((x, y, z1))
    # Centros para fan (evita n-gons que glTF deja vacíos)
    cx = sum(p[0] for p in outline_xy) / n
    cy = sum(p[1] for p in outline_xy) / n
    i0 = len(verts)
    verts.append((cx, cy, z0))
    i1 = len(verts)
    verts.append((cx, cy, z1))
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((i0, j, i))  # back (-Z)
        faces.append((i1, n + i, n + j))  # front (+Z)
        faces.append((i, j, n + j, n + i))  # side
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def heater_outline(w=0.42, h=0.55, tip=0.08, steps=24):
    """Silueta heater: top recto, lados curvos, punta abajo."""
    pts = []
    # top edge left→right
    pts.append((-w * 0.5, h * 0.5))
    pts.append((w * 0.5, h * 0.5))
    # right curve down to tip
    for i in range(1, steps):
        t = i / steps
        x = w * 0.5 * (1 - t) ** 0.85
        y = h * 0.5 - t * (h - tip)
        pts.append((x, y))
    pts.append((0.0, -h * 0.5))
    for i in range(steps - 1, 0, -1):
        t = i / steps
        x = -w * 0.5 * (1 - t) ** 0.85
        y = h * 0.5 - t * (h - tip)
        pts.append((x, y))
    return pts


def kite_outline(w=0.38, h=0.85, steps=28):
    pts = []
    # rounded top
    for i in range(steps // 2 + 1):
        a = math.pi * (1 - i / (steps // 2))
        pts.append((math.cos(a) * w * 0.5, h * 0.35 + math.sin(a) * w * 0.28))
    pts.append((0.0, -h * 0.5))
    return pts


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


def add_rivets(material, radius=0.32, count=8, z=0.035, size=0.014):
    for i in range(count):
        a = (i / count) * math.tau
        x, y = math.cos(a) * radius, math.sin(a) * radius
        lathe_z(f"Rivet{i}", [(0, z - 0.004), (size, z), (size * 0.6, z + 0.01), (0, z + 0.012)], 10, material)


def add_grip(material):
    # Asa en -Z
    box("GripBar", -0.09, 0.09, -0.018, 0.018, -0.07, -0.03, material)
    box("GripPostL", -0.085, -0.065, -0.012, 0.012, -0.05, 0.01, material)
    box("GripPostR", 0.065, 0.085, -0.012, 0.012, -0.05, 0.01, material)


# ── shapes ──────────────────────────────────────────────


def round_shield():
    nuke()
    wood = mat("Wood", (0.42, 0.28, 0.14), 0.0, 0.78)
    steel = mat("Steel", (0.62, 0.64, 0.68), 0.92, 0.28)
    dark = mat("DarkWood", (0.22, 0.14, 0.08), 0.0, 0.82)
    disc("Face", 0.48, -0.02, 0.02, SEGS, wood)
    # rim
    lathe_z("Rim", [(0.46, -0.025), (0.5, -0.02), (0.5, 0.025), (0.46, 0.03)], SEGS, steel)
    lathe_z("Boss", [(0.0, 0.02), (0.08, 0.04), (0.1, 0.07), (0.06, 0.1), (0.0, 0.11)], 24, steel)
    add_rivets(steel, 0.4, 12, 0.025)
    # planks hint
    for ox in (-0.16, 0.0, 0.16):
        box(f"Plank{ox}", ox - 0.01, ox + 0.01, -0.35, 0.35, 0.02, 0.028, dark)
    add_grip(dark)
    dump("round")


def ring_poly(name, outer_xy, inner_scale, z0, z1, material):
    """Anillo entre outline y outline*inner_scale (tapas + paredes)."""
    n = len(outer_xy)
    inner_xy = [(x * inner_scale, y * inner_scale) for x, y in outer_xy]
    verts = []
    for x, y in outer_xy:
        verts.append((x, y, z0))
    for x, y in inner_xy:
        verts.append((x, y, z0))
    for x, y in outer_xy:
        verts.append((x, y, z1))
    for x, y in inner_xy:
        verts.append((x, y, z1))
    faces = []
    for i in range(n):
        j = (i + 1) % n
        # bottom ring
        faces.append((i, j, n + j, n + i))
        # top ring
        faces.append((2 * n + i, 2 * n + n + i, 2 * n + n + j, 2 * n + j))
        # outer wall
        faces.append((i, j, 2 * n + j, 2 * n + i))
        # inner wall
        faces.append((n + i, 2 * n + n + i, 2 * n + n + j, n + j))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def heater():
    nuke()
    wood = mat("Wood", (0.38, 0.24, 0.12), 0.0, 0.8)
    steel = mat("Steel", (0.7, 0.72, 0.75), 0.9, 0.3)
    leather = mat("Leather", (0.2, 0.1, 0.06), 0.0, 0.75)
    paint = mat("Paint", (0.45, 0.12, 0.14), 0.0, 0.62)
    outline = heater_outline()
    extrude_poly("Face", outline, -0.03, 0.03, wood)
    ring_poly("Rim", [(x * 1.05, y * 1.04) for x, y in outline], 0.92, -0.036, 0.036, steel)
    mid = [(x * 0.72, y * 0.72) for x, y in outline]
    extrude_poly("Emblem", mid, 0.028, 0.04, paint)
    lathe_z("Boss", [(0, 0.03), (0.055, 0.045), (0.06, 0.07), (0, 0.085)], 20, steel)
    for i, (x, y) in enumerate(
        [(-0.18, 0.28), (0.18, 0.28), (-0.16, 0.05), (0.16, 0.05), (-0.1, -0.18), (0.1, -0.18), (0, -0.3)]
    ):
        lathe_z(f"Rv{i}", [(0, 0.032), (0.014, 0.038), (0.011, 0.048), (0, 0.052)], 8, steel)
        bpy.context.scene.objects[-1].location = (x, y, 0)
    for ox in (-0.12, 0, 0.12):
        box(f"Plank{ox}", ox - 0.012, ox + 0.012, -0.22, 0.32, 0.03, 0.036, mat("DarkWood", (0.22, 0.12, 0.06), 0, 0.85))
    add_grip(leather)
    dump("heater")


def kite():
    nuke()
    wood = mat("Wood", (0.4, 0.26, 0.13), 0.0, 0.78)
    steel = mat("Steel", (0.65, 0.67, 0.7), 0.9, 0.32)
    leather = mat("Leather", (0.18, 0.1, 0.05), 0.0, 0.8)
    paint = mat("Paint", (0.15, 0.25, 0.55), 0.0, 0.6)
    outline = kite_outline()
    extrude_poly("Face", outline, -0.032, 0.032, wood)
    ring_poly("Rim", [(x * 1.06, y * 1.04) for x, y in outline], 0.9, -0.038, 0.038, steel)
    mid = [(x * 0.48, y * 0.48) for x, y in outline]
    extrude_poly("Emblem", mid, 0.03, 0.04, paint)
    lathe_z("Boss", [(0, 0.03), (0.07, 0.05), (0.08, 0.08), (0, 0.09)], 20, steel)
    for i, (x, y) in enumerate([(-0.12, 0.35), (0.12, 0.35), (0, 0.1), (0, -0.25)]):
        lathe_z(f"Rv{i}", [(0, 0.035), (0.012, 0.04), (0.01, 0.05), (0, 0.055)], 8, steel)
        bpy.context.scene.objects[-1].location = (x, y, 0)
    add_grip(leather)
    dump("kite")


def buckler():
    nuke()
    steel = mat("Steel", (0.55, 0.56, 0.58), 0.95, 0.22)
    dark = mat("Iron", (0.28, 0.28, 0.3), 0.9, 0.4)
    disc("Face", 0.28, -0.015, 0.015, 40, steel)
    lathe_z("Rim", [(0.26, -0.02), (0.3, -0.015), (0.3, 0.02), (0.26, 0.025)], 40, dark)
    lathe_z("Boss", [(0, 0.015), (0.06, 0.03), (0.07, 0.055), (0.02, 0.09), (0.0, 0.12)], 20, steel)
    # spike
    lathe_z("Spike", [(0.012, 0.11), (0.006, 0.16), (0.0, 0.2)], 8, steel)
    add_rivets(dark, 0.2, 8, 0.02, 0.01)
    add_grip(dark)
    dump("buckler")


def targe():
    nuke()
    leather = mat("Leather", (0.35, 0.18, 0.08), 0.0, 0.7)
    steel = mat("Steel", (0.6, 0.62, 0.65), 0.88, 0.35)
    disc("Face", 0.4, -0.02, 0.02, SEGS, leather)
    for rr, zz in ((0.35, 0.022), (0.25, 0.024), (0.15, 0.026)):
        lathe_z(f"Ring{rr}", [(rr - 0.012, zz), (rr, zz + 0.004), (rr - 0.012, zz + 0.008)], SEGS, steel)
    lathe_z("Boss", [(0, 0.02), (0.07, 0.04), (0.08, 0.07), (0, 0.085)], 20, steel)
    add_rivets(steel, 0.32, 10, 0.03)
    add_grip(leather)
    dump("targe")


def tower():
    """Scutum / torre: convexo, 8 tablas, 3 bandas, rim con esquinas, umbo + remaches."""
    nuke()
    wood = mat("Wood", (0.42, 0.22, 0.10), 0.0, 0.78)
    woodDark = mat("DarkWood", (0.28, 0.12, 0.06), 0.0, 0.88)
    iron = mat("Iron", (0.32, 0.33, 0.35), 0.72, 0.55)
    ironDark = mat("IronDark", (0.22, 0.22, 0.24), 0.78, 0.62)
    brass = mat("Brass", (0.72, 0.55, 0.22), 0.85, 0.35)
    leather = mat("Leather", (0.14, 0.08, 0.04), 0.0, 0.82)

    w, h = 0.34, 0.92
    th = 0.045
    bow = 0.055  # convexidad hacia +Z
    n_plank = 8
    pw = (2 * w) / n_plank

    # Tablas verticales con leve curva (bow)
    for i in range(n_plank):
        x0 = -w + i * pw
        x1 = x0 + pw * 0.92
        xc = (x0 + x1) * 0.5
        # z frontal crece hacia el centro (cilíndrico suave)
        z_front = 0.02 + bow * (1.0 - (xc / w) ** 2)
        m = wood if i % 2 == 0 else woodDark
        box(f"Plank{i}", x0, x1, -h + 0.02, h - 0.02, z_front - th, z_front, m)

    # Cara de relleno detrás (evita huecos entre tablas)
    box("Face", -w + 0.01, w - 0.01, -h + 0.03, h - 0.03, -0.01, 0.02, woodDark)

    def band_z(yy):
        # misma curva que las tablas
        return 0.02 + bow * 0.85

    # 3 bandas horizontales de hierro
    for bi, yy in enumerate((-0.55, 0.0, 0.55)):
        bh = 0.055
        z0 = band_z(yy)
        box(f"Band{bi}", -w - 0.012, w + 0.012, yy - bh, yy + bh, z0 - 0.008, z0 + 0.028, iron)
        # remaches latón a lo largo de la banda
        for ri in range(7):
            xx = -w * 0.85 + ri * (2 * w * 0.85) / 6
            zf = 0.02 + bow * (1.0 - (xx / w) ** 2) + 0.03
            lathe_z(f"BRv{bi}_{ri}", [(0, zf - 0.004), (0.011, zf), (0.009, zf + 0.012), (0, zf + 0.014)], 8, brass)
            bpy.context.scene.objects[-1].location = (xx, yy, 0)

    # Rim perimetral (top/bottom/sides)
    rw = 0.028
    z_rim = 0.02 + bow * 0.5
    box("RimT", -w - 0.02, w + 0.02, h - rw, h + 0.018, z_rim - 0.02, z_rim + 0.032, iron)
    box("RimB", -w - 0.02, w + 0.02, -h - 0.018, -h + rw, z_rim - 0.02, z_rim + 0.032, iron)
    box("RimL", -w - 0.02, -w + rw, -h + 0.02, h - 0.02, z_rim - 0.02, z_rim + 0.032, iron)
    box("RimR", w - rw, w + 0.02, -h + 0.02, h - 0.02, z_rim - 0.02, z_rim + 0.032, iron)

    # Esquinas L (brackets)
    cw, cl = 0.07, 0.09
    for sx, sy, tag in ((-1, 1, "TL"), (1, 1, "TR"), (-1, -1, "BL"), (1, -1, "BR")):
        cx, cy = sx * (w - 0.02), sy * (h - 0.02)
        zc = 0.02 + bow * 0.4 + 0.03
        box(f"CornerH{tag}", cx - sx * cl, cx + sx * 0.01, cy - sy * cw * 0.35, cy + sy * 0.01, zc - 0.01, zc + 0.02, ironDark)
        box(f"CornerV{tag}", cx - sx * cw * 0.35, cx + sx * 0.01, cy - sy * cl, cy + sy * 0.01, zc - 0.01, zc + 0.02, ironDark)
        for k, (ox, oy) in enumerate(((0.02, 0.02), (0.05, 0.02), (0.02, 0.05))):
            lathe_z(f"CRv{tag}{k}", [(0, zc), (0.008, zc + 0.004), (0.006, zc + 0.01), (0, zc + 0.012)], 6, brass)
            bpy.context.scene.objects[-1].location = (cx - sx * ox, cy - sy * oy, 0)

    # Umbo central
    z_boss = 0.02 + bow + 0.01
    lathe_z(
        "Boss",
        [
            (0.0, z_boss),
            (0.06, z_boss + 0.01),
            (0.09, z_boss + 0.035),
            (0.085, z_boss + 0.07),
            (0.04, z_boss + 0.095),
            (0.0, z_boss + 0.105),
        ],
        28,
        iron,
    )
    # anillo alrededor del umbo
    lathe_z(
        "BossRing",
        [
            (0.095, z_boss + 0.005),
            (0.115, z_boss + 0.008),
            (0.115, z_boss + 0.02),
            (0.095, z_boss + 0.022),
        ],
        28,
        ironDark,
    )
    for i, ang in enumerate((0, math.pi / 2, math.pi, -math.pi / 2)):
        xx, yy = math.cos(ang) * 0.105, math.sin(ang) * 0.105
        lathe_z(f"BossRv{i}", [(0, z_boss + 0.018), (0.01, z_boss + 0.022), (0.008, z_boss + 0.032), (0, z_boss + 0.034)], 8, brass)
        bpy.context.scene.objects[-1].location = (xx, yy, 0)

    # Remaches del rim (espaciados)
    for i in range(10):
        t = i / 9
        yy = -h + 0.06 + t * (2 * h - 0.12)
        for sx in (-1, 1):
            xx = sx * (w - 0.01)
            zf = 0.02 + bow * (1.0 - (xx / w) ** 2) + 0.028
            lathe_z(f"RimRv{i}_{sx}", [(0, zf - 0.002), (0.009, zf), (0.007, zf + 0.01), (0, zf + 0.012)], 6, brass)
            bpy.context.scene.objects[-1].location = (xx, yy, 0)

    add_grip(leather)
    dump("tower")


def _pavise_body(top_mode: str, name: str):
    """
    Pavés faceteado: paneles L/R + cresta central.
    top_mode: notch | arch | crenel
    """
    nuke()
    wood = mat("Wood", (0.45, 0.28, 0.12), 0.0, 0.8)
    paint = mat("Paint", (0.75, 0.72, 0.65), 0.0, 0.55)  # base clara; tint runtime
    paintDark = mat("PaintDark", (0.35, 0.12, 0.1), 0.0, 0.6)
    iron = mat("Iron", (0.4, 0.4, 0.42), 0.75, 0.48)
    leather = mat("Leather", (0.16, 0.09, 0.05), 0.0, 0.78)

    w, h = 0.38, 0.82
    ridge_w = 0.055
    face_z0, face_z1 = -0.02, 0.035
    ridge_z1 = 0.09  # cresta sale hacia +Z

    # Paneles laterales (facetas): inclinados en Z (más atrás en el borde)
    for side, tag in ((-1, "L"), (1, "R")):
        x_in = side * ridge_w
        x_out = side * w
        # trapecio: borde interno más adelantado
        verts = [
            (x_in, -h, face_z1),
            (x_out, -h, face_z0),
            (x_out, h, face_z0),
            (x_in, h, face_z1),
            (x_in, -h, face_z0 - 0.03),
            (x_out, -h, face_z0 - 0.04),
            (x_out, h, face_z0 - 0.04),
            (x_in, h, face_z0 - 0.03),
        ]
        faces = [
            (0, 1, 2, 3),
            (4, 7, 6, 5),
            (0, 4, 5, 1),
            (1, 5, 6, 2),
            (2, 6, 7, 3),
            (3, 7, 4, 0),
        ]
        me = bpy.data.meshes.new(f"Panel{tag}")
        me.from_pydata(verts, [], faces)
        me.update()
        ob = bpy.data.objects.new(f"Panel{tag}", me)
        bpy.context.collection.objects.link(ob)
        ob.data.materials.append(paint)
        shade(ob)

    # Cresta central (prisma)
    box("Ridge", -ridge_w, ridge_w, -h + 0.02, h - 0.02, face_z0, ridge_z1, paintDark)

    # Top profile
    if top_mode == "notch":
        # muesca V en la cresta
        box("TopCapL", -w, -0.04, h - 0.04, h + 0.02, face_z0 - 0.01, face_z1 + 0.02, iron)
        box("TopCapR", 0.04, w, h - 0.04, h + 0.02, face_z0 - 0.01, face_z1 + 0.02, iron)
        # paredes de la muesca
        box("NotchL", -0.05, -0.01, h - 0.08, h + 0.01, face_z1, ridge_z1 + 0.01, iron)
        box("NotchR", 0.01, 0.05, h - 0.08, h + 0.01, face_z1, ridge_z1 + 0.01, iron)
    elif top_mode == "arch":
        # arco suave aproximado con escalones
        for i, (yw, zh) in enumerate(((0.0, 0.06), (0.12, 0.04), (0.22, 0.02), (0.32, 0.0))):
            box(f"Arch{i}", -w + yw, w - yw, h - 0.02 + zh, h + 0.02 + zh, face_z0, face_z1 + 0.015, iron)
    else:  # crenel
        for i, x0 in enumerate((-w, -0.18, 0.02, 0.22)):
            x1 = x0 + 0.14
            if i % 2 == 0:
                box(f"Cren{i}", x0, min(x1, w), h - 0.02, h + 0.05, face_z0, face_z1 + 0.02, iron)
            else:
                box(f"CrenLow{i}", x0, min(x1, w), h - 0.02, h + 0.01, face_z0, face_z1 + 0.01, iron)

    # Rim laterales / base
    box("RimB", -w - 0.015, w + 0.015, -h - 0.02, -h + 0.04, face_z0 - 0.01, face_z1 + 0.02, iron)
    box("RimL", -w - 0.02, -w + 0.025, -h, h - 0.02, face_z0 - 0.01, face_z1 + 0.015, iron)
    box("RimR", w - 0.025, w + 0.02, -h, h - 0.02, face_z0 - 0.01, face_z1 + 0.015, iron)

    # Banda horizontal a media altura (refuerzo)
    box("BandMid", -w + 0.02, w - 0.02, -0.04, 0.04, face_z1, face_z1 + 0.02, iron)
    # remaches en banda
    for i, xx in enumerate((-0.28, -0.14, 0.0, 0.14, 0.28)):
        lathe_z(f"BandRv{i}", [(0, face_z1 + 0.015), (0.01, face_z1 + 0.02), (0.008, face_z1 + 0.03), (0, face_z1 + 0.032)], 6, iron)
        bpy.context.scene.objects[-1].location = (xx, 0, 0)

    # Emblema zones (pintura runtime mapea acá)
    box("EmblemL", -w + 0.04, -ridge_w - 0.01, -h + 0.12, h - 0.12, face_z1 - 0.005, face_z1 + 0.008, paint)
    box("EmblemR", ridge_w + 0.01, w - 0.04, -h + 0.12, h - 0.12, face_z1 - 0.005, face_z1 + 0.008, paint)
    box("EmblemC", -ridge_w * 0.85, ridge_w * 0.85, -h + 0.15, h - 0.15, ridge_z1 - 0.01, ridge_z1 + 0.012, paint)

    add_grip(leather)
    dump(name)


def pavise():
    _pavise_body("notch", "pavise")
    _pavise_body("arch", "pavise1")
    _pavise_body("crenel", "pavise2")


def lid():
    nuke()
    # Tapa de tacho: galvanizado / chapa
    sheet = mat("Sheet", (0.72, 0.74, 0.76), 0.85, 0.45)
    dark = mat("DarkMetal", (0.35, 0.36, 0.38), 0.8, 0.55)
    rubber = mat("Rubber", (0.08, 0.08, 0.08), 0.0, 0.9)
    # dome lid
    lathe_z(
        "Dome",
        [
            (0.0, 0.0),
            (0.35, 0.01),
            (0.42, 0.04),
            (0.45, 0.08),
            (0.46, 0.1),
            (0.45, 0.11),
        ],
        SEGS,
        sheet,
    )
    # outer lip
    lathe_z("Lip", [(0.45, 0.0), (0.5, -0.01), (0.5, 0.02), (0.46, 0.03)], SEGS, dark)
    # handle bridge
    box("HandleBridge", -0.08, 0.08, -0.02, 0.02, 0.1, 0.13, dark)
    lathe_z("HandleKnob", [(0.0, 0.12), (0.035, 0.13), (0.03, 0.16), (0.0, 0.17)], 12, rubber)
    # emboss rings
    for rr in (0.2, 0.32):
        lathe_z(f"Emboss{rr}", [(rr - 0.008, 0.085), (rr, 0.095), (rr - 0.008, 0.1)], SEGS, sheet)
    add_grip(dark)
    dump("lid")


def door():
    nuke()
    sheet = mat("Sheet", (0.55, 0.56, 0.58), 0.75, 0.5)
    dark = mat("Frame", (0.25, 0.25, 0.27), 0.7, 0.55)
    rust = mat("RustHint", (0.45, 0.28, 0.12), 0.4, 0.7)
    w, h = 0.28, 0.72
    box("Panel", -w, w, -h, h, -0.025, 0.025, sheet)
    # recessed panels
    for yy in (-0.35, 0.15):
        box(f"Recess{yy}", -w + 0.04, w - 0.04, yy, yy + 0.35, 0.02, 0.028, dark)
    # hinges
    for yy in (-0.5, 0.0, 0.5):
        box(f"Hinge{yy}", -w - 0.04, -w + 0.02, yy - 0.04, yy + 0.04, -0.01, 0.04, dark)
        lathe_z(f"Pin{yy}", [(0.0, -0.01), (0.012, 0.0), (0.012, 0.05), (0.0, 0.055)], 8, rust)
        bpy.context.scene.objects[-1].location = (-w - 0.01, yy, 0)
    # handle
    box("KnobBase", w - 0.12, w - 0.02, -0.04, 0.04, 0.025, 0.04, dark)
    lathe_z("Knob", [(0, 0.035), (0.025, 0.04), (0.022, 0.07), (0, 0.075)], 10, dark)
    bpy.context.scene.objects[-1].location = (w - 0.07, 0, 0)
    add_grip(dark)
    dump("door")


def shutter():
    """Postigo de UNA hoja: marco grueso + celosías inclinadas + riel medio + bisagras + manija."""
    nuke()
    # Nombres de mat estables para tint runtime (madera vs aluminio)
    frame = mat("Frame", (0.88, 0.88, 0.86), 0.05, 0.55)
    slat = mat("Slat", (0.92, 0.92, 0.9), 0.08, 0.48)
    dark = mat("Hardware", (0.12, 0.12, 0.13), 0.6, 0.45)
    wood = mat("Wood", (0.78, 0.62, 0.38), 0.0, 0.72)

    w, h = 0.32, 0.78
    z0, z1 = -0.028, 0.028
    fw = 0.055  # ancho del marco

    # Marco: stiles + rails (hueco central para celosías)
    box("FrameL", -w, -w + fw, -h, h, z0, z1, frame)
    box("FrameR", w - fw, w, -h, h, z0, z1, frame)
    box("FrameT", -w + fw, w - fw, h - fw, h, z0, z1, frame)
    box("FrameB", -w + fw, w - fw, -h, -h + fw, z0, z1, frame)
    # Riel horizontal medio (refuerzo)
    box("MidRail", -w + fw * 0.85, w - fw * 0.85, -0.035, 0.035, z0 + 0.002, z1 + 0.01, frame)

    # Celosías / louvers: dos bloques (arriba y abajo del mid rail)
    n_each = 10
    slat_h = 0.048
    tilt = 0.42  # inclinación hacia abajo (lluvia)
    inset = fw * 0.92

    def make_slats(y0, y1, prefix):
        span = y1 - y0
        for i in range(n_each):
            t = (i + 0.5) / n_each
            yy = y0 + t * span
            # perfil tipo Z: caja fina rotada en X
            box(
                f"{prefix}{i}",
                -w + inset,
                w - inset,
                yy - slat_h * 0.45,
                yy + slat_h * 0.45,
                z0 + 0.008,
                z1 + 0.018,
                slat,
            )
            ob = bpy.context.scene.objects[-1]
            ob.rotation_euler[0] = tilt
            # tope trasero (da sombra / grosor de celosía)
            box(
                f"{prefix}Back{i}",
                -w + inset,
                w - inset,
                yy - slat_h * 0.2,
                yy + slat_h * 0.15,
                z0 - 0.012,
                z0 + 0.01,
                wood,
            )

    make_slats(-h + fw + 0.02, -0.05, "SlatLo")
    make_slats(0.05, h - fw - 0.02, "SlatHi")

    # Bisagras T negras (lado izquierdo = hoja única)
    for i, yy in enumerate((-0.55, 0.0, 0.55)):
        box(f"HingePlate{i}", -w - 0.01, -w + fw * 0.7, yy - 0.025, yy + 0.025, z1, z1 + 0.012, dark)
        box(f"HingeArm{i}", -w - 0.035, -w + 0.02, yy - 0.012, yy + 0.012, z1 + 0.002, z1 + 0.014, dark)
        lathe_z(f"HingePin{i}", [(0, z1 - 0.01), (0.008, z1), (0.008, z1 + 0.02), (0, z1 + 0.022)], 8, dark)
        bpy.context.scene.objects[-1].location = (-w - 0.02, yy, 0)

    # Manija / pestillo (lado derecho, mitad)
    box("HandleBase", w - fw * 0.85, w - 0.01, -0.04, 0.04, z1, z1 + 0.01, dark)
    box("Handle", w - 0.04, w - 0.005, -0.012, 0.012, z1 + 0.008, z1 + 0.028, dark)

    add_grip(dark)
    dump("shutter")


def cymbal():
    nuke()
    bronze = mat("Bronze", (0.78, 0.58, 0.22), 0.95, 0.28)
    dark = mat("DarkBronze", (0.45, 0.3, 0.12), 0.9, 0.4)
    # thin cymbal dish
    lathe_z(
        "Dish",
        [
            (0.0, 0.02),
            (0.08, 0.035),
            (0.15, 0.03),
            (0.35, 0.015),
            (0.48, 0.005),
            (0.5, 0.0),
            (0.5, -0.004),
            (0.48, -0.002),
            (0.15, 0.01),
            (0.08, 0.02),
            (0.0, 0.015),
        ],
        SEGS,
        bronze,
    )
    lathe_z("Bell", [(0.0, 0.03), (0.06, 0.05), (0.07, 0.08), (0.0, 0.09)], 20, dark)
    add_grip(dark)
    dump("cymbal")


if __name__ == "__main__":
    round_shield()
    heater()
    kite()
    buckler()
    targe()
    tower()
    pavise()
    lid()
    door()
    shutter()
    cymbal()
    print("ALL SHIELDS DONE")
