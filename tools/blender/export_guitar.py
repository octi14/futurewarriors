"""Les Paul cherry sunburst. Uso:
  blender --background --python tools/blender/export_guitar.py
+Y, pala en origen, cuerpo hacia +Y.
"""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
L = 1.00
TEX = 512


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, w, h, rgb: bytes):
    raw = b"".join(b"\x00" + rgb[y * w * 3 : (y + 1) * w * 3] for y in range(h))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def cherry_png(path: Path):
    """Rojo cereza satinado con veta, sin sunburst."""
    w = h = TEX
    rgb = bytearray(w * h * 3)
    for j in range(h):
        for i in range(w):
            u, v = i / (w - 1), j / (h - 1)
            grain = 0.07 * math.sin((u * 14 + v * 1.4) * 9.5) + 0.03 * math.sin((u * 40 + v * 3) * 6)
            shade = 0.04 * math.sin(v * 8 + u * 2)
            r = max(0.18, min(0.78, 0.58 + grain + shade))
            g = max(0.02, min(0.18, 0.07 + grain * 0.25))
            b = max(0.02, min(0.12, 0.06 + grain * 0.1))
            k = (j * w + i) * 3
            rgb[k : k + 3] = bytes((int(r * 255), int(g * 255), int(b * 255)))
    write_png(path, w, h, bytes(rgb))


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def mat(name, rgb, metal, rough, img=None, spec=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b:
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        spec_in = b.inputs.get("Specular IOR Level") or b.inputs.get("Specular")
        if spec_in:
            spec_in.default_value = spec
        if img:
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
            b.inputs["Roughness"].default_value = min(rough, 0.28)
            b.inputs["Metallic"].default_value = 0.12
    m.use_backface_culling = False
    return m


def shade(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def box(name, x0, x1, y0, y1, z0, z1, material):
    v = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
    ]
    f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    ob = mesh(name, v, f)
    ob.data.materials.append(material)
    return ob


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def lathe(name, profile, segs, material, ox=0.0, oy=0.0):
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((ox + r * math.cos(a), oy + y, r * math.sin(a)))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def arc(cx, cy, rx, ry, a0, a1, n):
    pts = []
    for i in range(n):
        t = i / max(n - 1, 1)
        a = a0 + (a1 - a0) * t
        pts.append((cx + rx * math.cos(a), cy + ry * math.sin(a)))
    return pts


def _ang(c, p):
    return math.atan2(p[1] - c[1], p[0] - c[0])


def lp_outline():
    """Silueta LP trazada: culata circular, cintura, bout sup., cuerno y cutaway C."""
    ctrl = [
        (0.00, 0.995),
        (0.075, 0.982),
        (0.130, 0.948),
        (0.158, 0.900),
        (0.165, 0.848),
        (0.148, 0.798),
        (0.118, 0.755),
        (0.100, 0.718),
        (0.108, 0.675),
        (0.122, 0.638),
        (0.118, 0.600),
        (0.092, 0.568),
        (0.055, 0.548),
        (0.028, 0.542),
        (0.018, 0.540),
        (-0.018, 0.540),
        (-0.042, 0.548),
        (-0.085, 0.575),
        (-0.122, 0.618),
        (-0.142, 0.662),
        (-0.148, 0.705),
        (-0.132, 0.745),
        (-0.108, 0.778),
        (-0.125, 0.818),
        (-0.152, 0.862),
        (-0.162, 0.908),
        (-0.142, 0.952),
        (-0.085, 0.984),
    ]
    return _resample(ctrl, 220)


def offset_poly(pts, dist):
    n = len(pts)
    out = []
    for i in range(n):
        p0, p1, p2 = pts[i - 1], pts[i], pts[(i + 1) % n]
        e0 = (p1[0] - p0[0], p1[1] - p0[1])
        e1 = (p2[0] - p1[0], p2[1] - p1[1])

        def nrm(e):
            L = math.hypot(e[0], e[1]) or 1.0
            return (e[1] / L, -e[0] / L)

        n0, n1 = nrm(e0), nrm(e1)
        nx, ny = n0[0] + n1[0], n0[1] + n1[1]
        L = math.hypot(nx, ny) or 1.0
        out.append((p1[0] + nx / L * dist, p1[1] + ny / L * dist))
    return out


def bind_ring(pts, width, z0, z1, material):
    """Canto crema fino, no tapa el cuerpo."""
    inner, outer = pts, offset_poly(pts, width)
    n = len(pts)
    verts = (
        [(x, y, z0) for x, y in inner]
        + [(x, y, z1) for x, y in inner]
        + [(x, y, z0) for x, y in outer]
        + [(x, y, z1) for x, y in outer]
    )
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((n + i, n + j, 3 * n + j, 3 * n + i))
        faces.append((2 * n + i, i, j, 2 * n + j))
        faces.append((2 * n + i, 2 * n + j, 3 * n + j, 3 * n + i))
        faces.append((i, n + i, n + j, j))
    ob = mesh("Bind", verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def _resample(pts, n):
    if len(pts) < 3:
        return pts
    closed = []
    for i, p in enumerate(pts):
        if i == 0 or math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-5:
            closed.append(p)
    if math.hypot(closed[0][0] - closed[-1][0], closed[0][1] - closed[-1][1]) < 1e-5:
        closed.pop()
    seg = []
    acc = [0.0]
    for i in range(len(closed)):
        a, b = closed[i], closed[(i + 1) % len(closed)]
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        acc.append(acc[-1] + d)
        seg.append((a, b, d))
    total = acc[-1] or 1.0
    out = []
    j = 0
    for k in range(n):
        t = (k / n) * total
        while j < len(seg) - 1 and acc[j + 1] < t:
            j += 1
        a, b, d = seg[j]
        u = 0 if d < 1e-9 else (t - acc[j]) / d
        out.append((a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u))
    return out


def neck_taper(y):
    """Ancho medio del mástil: cejuela estrecha → talón ancho."""
    t = (y - 0.108) / (0.575 - 0.108)
    t = max(0.0, min(1.0, t))
    return 0.0205 + 0.008 * t


def neck_mesh(name, material):
    """Mástil C: dorso redondo, tapa plana, se ensancha hacia el cuerpo."""
    ys = [0.108 + i / 40 * (0.575 - 0.108) for i in range(41)]
    segs = 14
    verts, faces = [], []
    for y in ys:
        w = neck_taper(y)
        # perfil C: plano en +Z (diapasón), arco hacia -Z
        for i in range(segs + 1):
            if i == 0 or i == segs:
                x = -w if i == 0 else w
                z = 0.011
            else:
                ang = math.pi * (1 - i / segs)
                x = w * 0.95 * math.cos(ang)
                z = -0.006 - 0.011 * math.sin(ang)
            verts.append((x, y, z))
        verts.append((-w, y, 0.011))
        verts.append((w, y, 0.011))
    stride = segs + 3
    for s in range(len(ys) - 1):
        for i in range(segs):
            a = s * stride + i
            b = a + stride
            faces.append((a, a + 1, b + 1, b))
        # tapa plana
        a0 = s * stride + segs + 1
        faces.append((a0, a0 + 1, a0 + 1 + stride, a0 + stride))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def fretboard_mesh(name, material):
    ys = [0.112 + i / 32 * (0.572 - 0.112) for i in range(33)]
    verts, faces = [], []
    for y in ys:
        w = neck_taper(y) + 0.0018
        z0, z1 = 0.011, 0.0162
        i0 = len(verts)
        verts += [(-w, y, z0), (w, y, z0), (w, y, z1), (-w, y, z1)]
        if y != ys[0]:
            p = i0 - 4
            faces += [
                (p, i0, i0 + 1, p + 1),
                (p + 3, p + 2, i0 + 2, i0 + 3),
                (p, p + 3, i0 + 3, i0),
                (p + 1, i0 + 1, i0 + 2, p + 2),
            ]
    n0 = 0
    n1 = (len(ys) - 1) * 4
    faces.append((n0, n0 + 1, n0 + 2, n0 + 3))
    faces.append((n1 + 3, n1 + 2, n1 + 1, n1))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def headstock_mesh(name, material):
    """Pala Les Paul: ancha arriba, 3+3, punta suave."""
    y0, y1 = 0.0, 0.118
    outline = [
        (-0.028, y0 + 0.012),
        (-0.046, 0.038),
        (-0.050, 0.072),
        (-0.042, 0.108),
        (-0.018, 0.116),
        (0.018, 0.116),
        (0.042, 0.108),
        (0.050, 0.072),
        (0.046, 0.038),
        (0.028, y0 + 0.012),
        (0.020, y0 + 0.006),
        (-0.020, y0 + 0.006),
    ]
    return extrude_outline(name, outline, -0.008, 0.012, material)


def lathe_x(name, profile, segs, material, ox, oy, sx=1.0):
    verts, faces = [], []
    for r, x in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((ox + sx * x, oy + r * math.cos(a), r * math.sin(a)))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def tuner_peg(tag, ox, oy, side, metal):
    """Clavija 3+3: poste en la pala + palometa al costado."""
    box(f"Post{tag}", ox - 0.003, ox + 0.003, oy - 0.003, oy + 0.003, -0.004, 0.016, metal)
    lathe_x(
        f"Shaft{tag}",
        [(0.0028, 0.0), (0.0032, 0.012), (0.0025, 0.018)],
        8,
        metal,
        ox,
        oy,
        sx=side,
    )
    lathe_x(
        f"Key{tag}",
        [(0.004, 0.016), (0.011, 0.019), (0.012, 0.024), (0.008, 0.028), (0.003, 0.030)],
        10,
        metal,
        ox,
        oy,
        sx=side,
    )


def extrude_outline(name, pts, z0, z1, material, uvs=False):
    n = len(pts)
    verts = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    # tapas: fan
    c0, c1 = len(verts), len(verts) + 1
    cx = sum(p[0] for p in pts) / n
    cy = sum(p[1] for p in pts) / n
    verts.append((cx, cy, z0))
    verts.append((cx, cy, z1))
    for i in range(n):
        j = (i + 1) % n
        faces.append((c0, j, i))
        faces.append((c1, n + i, n + j))
    ob = mesh(name, verts, faces)
    if uvs:
        uv = ob.data.uv_layers.new(name="UVMap")
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        minx, maxx, miny, maxy = min(xs), max(xs), min(ys), max(ys)
        def uv_of(x, y):
            return ((x - minx) / (maxx - minx + 1e-6), (y - miny) / (maxy - miny + 1e-6))
        coords = [uv_of(x, y) for x, y in pts] * 2 + [uv_of(cx, cy), uv_of(cx, cy)]
        li = 0
        for f in ob.data.polygons:
            for vi in f.vertices:
                uv.data[li].uv = coords[vi]
                li += 1
    ob.data.materials.append(material)
    shade(ob)
    return ob


def main():
    nuke()
    OUT.mkdir(parents=True, exist_ok=True)
    cherry_png(OUT / "guitar.png")
    img = bpy.data.images.load(str(OUT / "guitar.png"))
    img.pack()

    gloss = mat("Cherry", (0.62, 0.08, 0.07), 0.08, 0.38, img, spec=0.45)
    chrome = mat("Chrome", (0.75, 0.76, 0.78), 1.0, 0.16, spec=1.0)
    dark = mat("Board", (0.12, 0.07, 0.05), 0.05, 0.42)
    black = mat("Black", (0.04, 0.04, 0.045), 0.08, 0.32)
    pup_m = mat("Pup", (0.06, 0.06, 0.07), 0.15, 0.45)
    pearl = mat("Dot", (0.82, 0.78, 0.70), 0.12, 0.35)
    woodn = mat("Neck", (0.32, 0.18, 0.10), 0.05, 0.42)
    str_m = mat("String", (0.7, 0.7, 0.72), 0.9, 0.25)

    outline = lp_outline()
    extrude_outline("Body", outline, -0.022, 0.026, gloss, uvs=True)

    headstock_mesh("Head", black)
    tun_y = (0.040, 0.066, 0.092)
    for side in (-1, 1):
        for i, y in enumerate(tun_y):
            tuner_peg(f"{side}_{i}", side * 0.046, y, side, chrome)

    neck_mesh("Neck", woodn)
    fretboard_mesh("Fretboard", dark)
    # trastes e inlays trapecio
    for k in range(21):
        y = 0.12 + k * 0.0205
        w = neck_taper(y) + 0.001
        box(f"Fret{k}", -w, w, y, y + 0.0012, 0.0158, 0.0172, chrome)
    for k, fy in enumerate((0.155, 0.195, 0.235, 0.275, 0.315, 0.375, 0.435, 0.495)):
        box(f"Dot{k}", -0.0036, 0.0036, fy, fy + 0.007, 0.0162, 0.0176, pearl)

    for i, y in enumerate((0.635, 0.725)):
        box(f"Pup{i}", -0.034, 0.034, y, y + 0.036, 0.026, 0.038, pup_m)
        box(f"PupR{i}", -0.036, 0.036, y - 0.003, y + 0.039, 0.024, 0.027, black)
    box("Bridge", -0.036, 0.036, 0.805, 0.828, 0.026, 0.038, chrome)
    lathe("Knob0", [(0.010, 0.026), (0.012, 0.034), (0.009, 0.040)], 10, black, ox=0.072, oy=0.82)
    lathe("Knob1", [(0.010, 0.026), (0.012, 0.034), (0.009, 0.040)], 10, black, ox=0.078, oy=0.88)
    box("Jack", 0.068, 0.092, 0.848, 0.872, 0.026, 0.029, black)
    lathe("Toggle", [(0.006, 0.026), (0.007, 0.042)], 8, black, ox=-0.088, oy=0.605)

    # cuerdas
    for i, x in enumerate((-0.018, -0.011, -0.004, 0.004, 0.011, 0.018)):
        box(f"Str{i}", x - 0.0005, x + 0.0005, 0.10, 0.86, 0.036, 0.0372, str_m)

    bpy.ops.file.pack_all()
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "guitar.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "guitar.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )
    print("OK guitar")


if __name__ == "__main__":
    main()
