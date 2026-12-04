"""Sartén antiadherente. Uso:
  blender --background --python tools/blender/export_pan.py
+Y mango origen, bowl al final, cara de cocción +Z.
"""
from __future__ import annotations

import math
import random
import struct
import zlib
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
SEGS = 72
TEX = 512


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, w, h, rgb: bytes):
    raw = b"".join(b"\x00" + rgb[y * w * 3 : (y + 1) * w * 3] for y in range(h))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def speckle_png(path: Path):
    w = h = TEX
    rgb = bytearray(w * h * 3)
    rng = random.Random(7)
    for j in range(h):
        for i in range(w):
            u, v = i / (w - 1) * 2 - 1, j / (h - 1) * 2 - 1
            d = math.sqrt(u * u + v * v)
            base = 0.16 if d < 0.92 else 0.22
            n = 0.04 * math.sin(i * 0.37 + j * 0.21) + 0.03 * math.sin(i * 0.9 - j * 0.5)
            c = max(0.08, min(0.32, base + n))
            k = (j * w + i) * 3
            g = int(c * 255)
            rgb[k : k + 3] = bytes((g, g, g + 2))
    for _ in range(2800):
        x, y = rng.randrange(w), rng.randrange(h)
        u, v = x / (w - 1) * 2 - 1, y / (h - 1) * 2 - 1
        if u * u + v * v > 0.9:
            continue
        br = rng.choice((210, 190, 170, 90, 60))
        rad = rng.choice((0, 0, 1, 1, 2))
        for dy in range(-rad, rad + 1):
            for dx in range(-rad, rad + 1):
                if dx * dx + dy * dy <= rad * rad + 0.2:
                    xx, yy = x + dx, y + dy
                    if 0 <= xx < w and 0 <= yy < h:
                        i = (yy * w + xx) * 3
                        rgb[i : i + 3] = bytes((br, br, min(255, br + 8)))
    write_png(path, w, h, bytes(rgb))


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def mat(name, rgb, metal, rough, img=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b:
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        if img:
            tex = m.node_tree.nodes.new("ShaderNodeTexImage")
            tex.image = img
            m.node_tree.links.new(tex.outputs["Color"], b.inputs["Base Color"])
            b.inputs["Roughness"].default_value = 0.72
            b.inputs["Metallic"].default_value = 0.08
    return m


def shade(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def lathe_z(name, profile, segs, material, oy, uvs=False):
    """Perfil (r, z), revolucionado en Z, centro en (0, oy, 0)."""
    verts, faces, uv_pts = [], [], []
    rs = [p[0] for p in profile]
    rmax = max(rs) or 1
    for r, z in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            x, y = r * math.cos(a), oy + r * math.sin(a)
            verts.append((x, y, z))
            uv_pts.append((0.5 + 0.5 * x / rmax, 0.5 + 0.5 * (y - oy) / rmax))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    # tapa si r inicial ~0
    if profile[0][0] < 1e-4:
        faces.pop(0) if False else None
    ob = mesh(name, verts, faces)
    if uvs:
        uv = ob.data.uv_layers.new(name="UVMap")
        li = 0
        for f in ob.data.polygons:
            for vi in f.vertices:
                uv.data[li].uv = uv_pts[vi]
                li += 1
    ob.data.materials.append(material)
    shade(ob)
    return ob


def lathe_y(name, profile, segs, material, oval=0.7):
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a) * oval, y, r * math.sin(a)))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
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


def main():
    nuke()
    OUT.mkdir(parents=True, exist_ok=True)
    speckle_png(OUT / "pan.png")
    img = bpy.data.images.load(str(OUT / "pan.png"))
    img.pack()

    red = mat("Red", (0.78, 0.10, 0.10), 0.12, 0.32)
    inner_m = mat("Inner", (0.18, 0.18, 0.19), 0.08, 0.7, img)
    black = mat("Handle", (0.08, 0.08, 0.09), 0.04, 0.55)
    red_acc = mat("RedAcc", (0.72, 0.08, 0.08), 0.08, 0.4)
    rim_m = mat("Rim", (0.22, 0.22, 0.23), 0.15, 0.45)

    oy = 0.268
    # exterior rojo
    lathe_z(
        "Outer",
        [
            (0.0, 0.004),
            (0.04, 0.003),
            (0.078, 0.004),
            (0.098, 0.008),
            (0.108, 0.022),
            (0.112, 0.038),
            (0.113, 0.050),
            (0.111, 0.054),
            (0.108, 0.054),
        ],
        SEGS,
        red,
        oy,
    )
    # interior moteado
    lathe_z(
        "Inner",
        [
            (0.0, 0.008),
            (0.038, 0.0075),
            (0.074, 0.009),
            (0.094, 0.014),
            (0.104, 0.028),
            (0.107, 0.044),
            (0.108, 0.052),
        ],
        SEGS,
        inner_m,
        oy,
        uvs=True,
    )
    lathe_z("Rim", [(0.108, 0.052), (0.111, 0.0535), (0.109, 0.0545), (0.107, 0.053)], 48, rim_m, oy)

    # mango
    lathe_y("Handle", [(0.011, 0.012), (0.0135, 0.03), (0.014, 0.08), (0.0135, 0.13), (0.012, 0.155), (0.011, 0.168)], 20, black, oval=0.62)
    lathe_y("Neck", [(0.011, 0.165), (0.014, 0.175), (0.016, 0.182), (0.013, 0.188)], 16, black, oval=0.7)
    # inserto rojo del ojal
    box("SlotRed", -0.005, 0.005, 0.018, 0.048, 0.010, 0.016, red_acc)
    box("SlotHole", -0.0035, 0.0035, 0.022, 0.044, 0.008, 0.017, black)

    bpy.ops.file.pack_all()
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "pan.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "pan.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_materials="EXPORT",
    )
    print("OK pan")


if __name__ == "__main__":
    main()
