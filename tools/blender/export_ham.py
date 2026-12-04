"""Jamón serrano HQ. Uso:
  blender --background --python tools/blender/export_ham.py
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
L = 0.82
SEGS = 40
TEX = 512


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def write_png(path: Path, w: int, h: int, rgb: bytes, gray: bool = False) -> None:
    ch = 1 if gray else 3
    raw = b""
    stride = w * ch
    for y in range(h):
        raw += b"\x00" + rgb[y * stride : (y + 1) * stride]
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 0 if gray else 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def hash21(x: float, y: float) -> float:
    n = math.sin(x * 127.1 + y * 311.7) * 43758.5453
    return n - math.floor(n)


def vnoise(x: float, y: float) -> float:
    xi, yi = math.floor(x), math.floor(y)
    xf, yf = x - xi, y - yi
    u = xf * xf * (3 - 2 * xf)
    v = yf * yf * (3 - 2 * yf)
    a = hash21(xi, yi)
    b = hash21(xi + 1, yi)
    c = hash21(xi, yi + 1)
    d = hash21(xi + 1, yi + 1)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v


def fbm(x: float, y: float, octaves: int = 6) -> float:
    a, f, s, n = 0.5, 1.0, 0.0, 0.0
    for _ in range(octaves):
        s += a * vnoise(x * f, y * f)
        n += a
        a *= 0.5
        f *= 2.05
    return s / n


def lerp(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] * (1 - t) + b[i] * t for i in range(3))


def ham_albedo_rough() -> tuple[bytes, bytes]:
    """Piel curada, grasa intramuscular, corteza oscura."""
    skin = (0.48, 0.26, 0.12)
    gold = (0.78, 0.55, 0.28)
    fat = (0.90, 0.82, 0.62)
    crust = (0.22, 0.11, 0.06)
    tendon = (0.62, 0.48, 0.32)
    rgb = bytearray(TEX * TEX * 3)
    rough = bytearray(TEX * TEX)
    for j in range(TEX):
        t = j / (TEX - 1)
        for i in range(TEX):
            u = i / (TEX - 1)
            # coordenadas de “desplegado”
            n = fbm(u * 6.2, t * 9.4, 5)
            n2 = fbm(u * 14.0 + 8, t * 11.0, 4)
            veins = fbm(u * 22.0, t * 4.5, 3)
            wrinkle = fbm(u * 40.0, t * 18.0, 2)
            k = (j * TEX + i) * 3
            if t < 0.07:
                col = lerp((0.16, 0.10, 0.07), (0.28, 0.18, 0.10), n)
                rg = 0.38
            elif t < 0.28:
                col = lerp(tendon, gold, n * 0.55 + 0.2)
                col = lerp(col, (0.75, 0.62, 0.45), max(0, wrinkle - 0.55) * 0.8)
                rg = 0.48
            else:
                body = t - 0.28
                col = lerp(gold, skin, n)
                # corteza / quemado
                if n2 > 0.58:
                    col = lerp(col, crust, min(1.0, (n2 - 0.58) * 2.4))
                # grasa blanca
                if veins > 0.62 and body > 0.15:
                    col = lerp(col, fat, min(1.0, (veins - 0.62) * 2.8))
                # brillo de grasa
                col = lerp(col, gold, wrinkle * 0.18)
                rg = 0.35 + n2 * 0.4
                if veins > 0.65:
                    rg = 0.22
            rgb[k : k + 3] = bytes(max(0, min(255, int(c * 255))) for c in col)
            rough[j * TEX + i] = max(0, min(255, int(rg * 255)))
    return bytes(rgb), bytes(rough)


def load_img(path: Path, name: str) -> bpy.types.Image:
    img = bpy.data.images.load(str(path))
    img.name = name
    img.pack()
    return img


def mat(name, rgb, metal, rough, albedo=None, rough_img=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b:
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        if albedo:
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = albedo
            tex.location = (-400, 280)
            nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
        if rough_img:
            rt = nt.nodes.new("ShaderNodeTexImage")
            rt.image = rough_img
            rt.image.colorspace_settings.name = "Non-Color"
            rt.location = (-400, 40)
            nt.links.new(rt.outputs["Color"], b.inputs["Roughness"])
    return m


def shade(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def ham_mesh(material):
    profile = [
        (0.011, 0.009, 0.052, 0.006),
        (0.014, 0.012, 0.085, 0.010),
        (0.016, 0.014, 0.120, 0.014),
        (0.018, 0.015, 0.165, 0.018),
        (0.020, 0.017, 0.210, 0.022),
        (0.024, 0.020, 0.265, 0.026),
        (0.032, 0.026, 0.330, 0.030),
        (0.046, 0.034, 0.400, 0.032),
        (0.066, 0.046, 0.480, 0.028),
        (0.088, 0.056, 0.555, 0.020),
        (0.104, 0.064, 0.620, 0.012),
        (0.108, 0.066, 0.675, 0.006),
        (0.096, 0.058, 0.730, 0.002),
        (0.068, 0.042, 0.775, 0.000),
        (0.024, 0.016, L, 0.000),
    ]
    verts, faces, uvs = [], [], []
    rings = len(profile)
    for ri, (rx, rz, y, ox) in enumerate(profile):
        t = y / L
        for i in range(SEGS):
            a = (i / SEGS) * math.tau
            lobe = 1.0 + 0.16 * max(0.0, math.cos(a - 0.35)) * (t ** 1.35)
            wr = 1.0 + 0.045 * math.sin(a * 4 + y * 10) * t + 0.03 * math.sin(a * 7 - y * 14) * t
            x = ox + rx * math.cos(a) * lobe * wr
            z = rz * math.sin(a) * wr * (0.86 + 0.14 * t)
            verts.append((x, y, z))
            uvs.append(((i + 0.5) / SEGS, t))
    for ri in range(rings - 1):
        qs(faces, ri * SEGS, (ri + 1) * SEGS, SEGS)
    bot, top = len(verts), len(verts) + 1
    verts += [(profile[0][3], profile[0][2], 0.0), (profile[-1][3], profile[-1][2], 0.0)]
    uvs += [(0.5, 0.06), (0.5, 1.0)]
    last = (rings - 1) * SEGS
    for i in range(SEGS):
        n = (i + 1) % SEGS
        faces.append((bot, n, i))
        faces.append((top, last + i, last + n))
    me = bpy.data.meshes.new("Ham")
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new("Ham", me)
    bpy.context.collection.objects.link(ob)
    uv = me.uv_layers.new(name="UVMap")
    li = 0
    for f in me.polygons:
        for vi in f.vertices:
            uv.data[li].uv = uvs[vi]
            li += 1
    ob.data.materials.append(material)
    shade(ob)
    return ob


def hoof(keratin, bone):
    segs = 14
    for sx, name in ((-1.0, "HoofL"), (1.0, "HoofR")):
        verts, faces = [], []
        rings = [
            (0.008, 0.006, -0.004, sx * 0.007, -0.003),
            (0.010, 0.008, 0.008, sx * 0.008, -0.002),
            (0.009, 0.007, 0.024, sx * 0.007, 0.000),
            (0.006, 0.005, 0.040, sx * 0.005, 0.001),
            (0.004, 0.003, 0.050, sx * 0.003, 0.000),
        ]
        for rx, rz, y, ox, oz in rings:
            for i in range(segs):
                a = (i / segs) * math.tau
                verts.append((ox + rx * math.cos(a), y, oz + rz * math.sin(a)))
        for ri in range(4):
            qs(faces, ri * segs, (ri + 1) * segs, segs)
        tip = len(verts)
        verts.append((sx * 0.006, -0.016, -0.006))
        for i in range(segs):
            faces.append((tip, i, (i + 1) % segs))
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], faces)
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        ob.data.materials.append(keratin)
        shade(ob)
    verts, faces = [], []
    for r, y in [(0.012, 0.042), (0.014, 0.058), (0.015, 0.078), (0.014, 0.095)]:
        for i in range(16):
            a = (i / 16) * math.tau
            verts.append((r * math.cos(a) * 0.88, y, r * math.sin(a)))
    for s in range(3):
        qs(faces, s * 16, (s + 1) * 16, 16)
    me = bpy.data.meshes.new("Tendon")
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new("Tendon", me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(bone)
    shade(ob)


def rope(mat_r):
    sides, n = 8, 40
    verts, faces = [], []
    R, r, y0 = 0.024, 0.0036, 0.010
    for i in range(n + 1):
        t = i / n
        a = t * math.tau * 0.88 + 0.35
        cx = R * math.cos(a)
        cy = y0 + R * math.sin(a) * 0.9 + 0.01
        cz = 0.014
        for j in range(sides):
            b = (j / sides) * math.tau
            stripe = 1.08 if (i // 2 + j) % 3 == 0 else 0.92
            rr = r * stripe
            verts.append((cx + rr * math.cos(b), cy + rr * math.sin(b) * 0.35, cz + rr * math.sin(b)))
        if i < n:
            a0, b0 = i * sides, (i + 1) * sides
            for j in range(sides):
                j2 = (j + 1) % sides
                faces.append((a0 + j, a0 + j2, b0 + j2, b0 + j))
    me = bpy.data.meshes.new("Rope")
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new("Rope", me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat_r)
    shade(ob)


def label(paper):
    segs = 20
    verts, faces = [], []
    y0, y1, r = 0.215, 0.268, 0.023
    for y, rr in ((y0, r * 0.97), (y0, r), (y1, r), (y1, r * 0.97)):
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((0.024 + rr * math.cos(a), y, rr * math.sin(a) * 0.9))
    for s in range(3):
        qs(faces, s * segs, (s + 1) * segs, segs)
    me = bpy.data.meshes.new("Label")
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new("Label", me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(paper)
    shade(ob)


def main():
    nuke()
    OUT.mkdir(parents=True, exist_ok=True)
    alb, rg = ham_albedo_rough()
    write_png(OUT / "ham.png", TEX, TEX, alb)
    write_png(OUT / "ham_rough.png", TEX, TEX, rg, gray=True)
    albedo = load_img(OUT / "ham.png", "HamAlbedo")
    rimg = load_img(OUT / "ham_rough.png", "HamRough")
    meat = mat("HamPaint", (0.62, 0.38, 0.18), 0.02, 0.45, albedo, rimg)
    keratin = mat("HoofKeratin", (0.16, 0.10, 0.07), 0.06, 0.4)
    bone = mat("HoofBone", (0.82, 0.72, 0.55), 0.02, 0.48)
    rope_m = mat("HamRope", (0.58, 0.64, 0.50), 0.0, 0.68)
    paper = mat("HamLabel", (0.93, 0.90, 0.82), 0.0, 0.52)
    ham_mesh(meat)
    hoof(keratin, bone)
    rope(rope_m)
    label(paper)
    bpy.ops.file.pack_all()
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "ham.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "ham.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )
    print("OK ham HQ")


if __name__ == "__main__":
    main()
