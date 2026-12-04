"""Botella ámbar longneck. Uso:
  blender --background --python tools/blender/export_bottle.py
+Y, base en origen.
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
L = 0.30
SEGS = 48
TEX = 512


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, w, h, rgb: bytes):
    raw = b"".join(b"\x00" + rgb[y * w * 3 : (y + 1) * w * 3] for y in range(h))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def fill(rgb, w, x0, y0, x1, y1, c):
    for y in range(max(0, y0), min(TEX, y1)):
        for x in range(max(0, x0), min(w, x1)):
            i = (y * w + x) * 3
            rgb[i : i + 3] = bytes(c)


def label_png(path: Path):
    w = h = TEX
    rgb = bytearray(w * h * 3)
    # transparente-ish ámbar de fondo (etiqueta opaca en el centro)
    for j in range(h):
        for i in range(w):
            k = (j * w + i) * 3
            rgb[k : k + 3] = bytes((40, 22, 8))
    # etiqueta cuerpo: blanco + cyan, borde dorado
    fill(rgb, w, 40, 40, 472, 360, (212, 168, 48))
    fill(rgb, w, 52, 52, 460, 348, (248, 248, 250))
    fill(rgb, w, 52, 200, 460, 348, (40, 168, 214))
    # círculo + espiga
    cx, cy, rr = 256, 100, 22
    for j in range(cy - rr, cy + rr):
        for i in range(cx - rr, cx + rr):
            if (i - cx) ** 2 + (j - cy) ** 2 <= rr * rr:
                fill(rgb, w, i, j, i + 1, j + 1, (230, 190, 70))
    fill(rgb, w, 252, 88, 260, 112, (255, 255, 255))
    fill(rgb, w, 244, 96, 268, 100, (255, 255, 255))
    # “script” azul (bloques)
    fill(rgb, w, 90, 128, 420, 148, (25, 70, 160))
    fill(rgb, w, 110, 152, 400, 178, (30, 80, 175))
    fill(rgb, w, 180, 188, 330, 198, (25, 70, 160))
    fill(rgb, w, 200, 250, 310, 268, (255, 255, 255))
    # cuello: franja beige + auto
    fill(rgb, w, 0, 400, 512, 500, (220, 190, 120))
    fill(rgb, w, 180, 418, 332, 482, (200, 200, 205))
    fill(rgb, w, 200, 430, 250, 470, (30, 30, 35))
    fill(rgb, w, 258, 430, 310, 470, (30, 30, 35))
    fill(rgb, w, 230, 408, 280, 428, (240, 220, 80))
    write_png(path, w, h, bytes(rgb))


def mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def glass_mat():
    m = bpy.data.materials.new("Glass")
    m.use_nodes = True
    m.blend_method = "BLEND"
    b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b:
        b.inputs["Base Color"].default_value = (0.62, 0.32, 0.08, 1)
        b.inputs["Metallic"].default_value = 0.0
        b.inputs["Roughness"].default_value = 0.06
        tw = b.inputs.get("Transmission Weight") or b.inputs.get("Transmission")
        if tw:
            tw.default_value = 0.88
        ior = b.inputs.get("IOR")
        if ior:
            ior.default_value = 1.52
        spec = b.inputs.get("Specular IOR Level") or b.inputs.get("Specular")
        if spec:
            spec.default_value = 0.9
        if "Alpha" in b.inputs:
            b.inputs["Alpha"].default_value = 0.55
    return m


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
    return m


def shade(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def lathe(name, profile, segs, material, uvs=False, u_off=0.0, v0=0.0, v1=1.0):
    verts, faces, uv_c = [], [], []
    for si, (r, y) in enumerate(profile):
        v = v0 + (v1 - v0) * (si / max(len(profile) - 1, 1))
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), y, r * math.sin(a)))
            uv_c.append(((i / segs + u_off) % 1.0, v))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    if uvs:
        uv = ob.data.uv_layers.new(name="UVMap")
        li = 0
        for f in ob.data.polygons:
            for vi in f.vertices:
                uv.data[li].uv = uv_c[vi]
                li += 1
    ob.data.materials.append(material)
    shade(ob)
    return ob


def main():
    nuke()
    OUT.mkdir(parents=True, exist_ok=True)
    label_png(OUT / "bottle.png")
    img = bpy.data.images.load(str(OUT / "bottle.png"))
    img.pack()

    glass = glass_mat()
    lab = mat("Label", (1, 1, 1), 0.0, 0.45, img)
    gold = mat("Cap", (0.78, 0.62, 0.22), 0.95, 0.22)
    foam = mat("Lip", (0.55, 0.32, 0.12), 0.05, 0.25)

    lathe(
        "Glass",
        [
            (0.008, 0.0),
            (0.034, 0.008),
            (0.038, 0.022),
            (0.039, 0.145),
            (0.037, 0.168),
            (0.024, 0.195),
            (0.0145, 0.215),
            (0.0132, 0.248),
            (0.0148, 0.262),
            (0.0125, 0.272),
        ],
        SEGS,
        glass,
    )
    lathe("Label", [(0.0396, 0.038), (0.0398, 0.052), (0.0398, 0.148), (0.0394, 0.155)], SEGS, lab, uvs=True, v0=0.08, v1=0.68)
    lathe("NeckLabel", [(0.0152, 0.218), (0.0154, 0.228), (0.0154, 0.252), (0.0150, 0.258)], SEGS, lab, uvs=True, v0=0.78, v1=0.98)
    lathe("Cap", [(0.013, 0.272), (0.0145, 0.278), (0.0142, 0.292), (0.008, 0.298), (0.002, 0.300)], 16, gold)
    lathe("Collar", [(0.0148, 0.258), (0.0152, 0.265), (0.013, 0.272)], 16, foam)

    bpy.ops.file.pack_all()
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "bottle.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "bottle.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_materials="EXPORT",
    )
    print("OK bottle")


if __name__ == "__main__":
    main()
