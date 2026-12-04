"""Longboard pintail. Uso:
  blender --background --python tools/blender/export_skateboard.py
+Y largo, origen en la nariz, ruedas en −Z.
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
L = 0.80
TH = 0.011
TEX = 512


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, w, h, rgb: bytes):
    raw = b"".join(b"\x00" + rgb[y * w * 3 : (y + 1) * w * 3] for y in range(h))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def maple_png(path: Path):
    w = h = TEX
    rgb = bytearray(w * h * 3)
    for j in range(h):
        for i in range(w):
            u, v = i / (w - 1), j / (h - 1)
            ply = 0.07 * math.sin(v * 42)
            grain = 0.08 * math.sin((u * 22 + v * 1.2) * 8) + 0.03 * math.sin((u * 55 + v * 4) * 5)
            r = max(0.42, min(0.92, 0.78 + grain + ply))
            g = max(0.28, min(0.72, 0.55 + grain * 0.7 + ply * 0.4))
            b = max(0.14, min(0.42, 0.28 + grain * 0.3))
            k = (j * w + i) * 3
            rgb[k : k + 3] = bytes((int(r * 255), int(g * 255), int(b * 255)))
    write_png(path, w, h, bytes(rgb))


def grip_png(path: Path):
    w = h = TEX
    rgb = bytearray(w * h * 3)
    rng = random.Random(11)
    for j in range(h):
        for i in range(w):
            n = 0.04 * math.sin(i * 0.7 + j * 0.5) + rng.random() * 0.06
            c = 0.05 + n
            g = int(max(8, min(32, c * 255)))
            k = (j * w + i) * 3
            rgb[k : k + 3] = bytes((g, g, g + 1))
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
    nt = m.node_tree
    b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b:
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        if img:
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    return m


def shade(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def uv_smart(ob):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def lathe_x(name, profile, segs, material, ox=0.0, oy=0.0, oz=0.0):
    verts, faces = [], []
    for r, x in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((ox + x, oy + r * math.cos(a), oz + r * math.sin(a)))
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


def half_w(t):
    t = max(0.0, min(1.0, t))
    nose, mid, hip = 0.086, 0.068, 0.090
    if t < 0.14:
        u = t / 0.14
        return nose * math.sin(u * math.pi * 0.5) ** 0.72
    if t > 0.80:
        u = (t - 0.80) / 0.20
        return hip * math.cos(u * math.pi * 0.5) ** 1.08
    if t < 0.48:
        u = (t - 0.14) / 0.34
        e = u * u * (3 - 2 * u)
        return nose + (mid - nose) * e
    u = (t - 0.48) / 0.32
    e = u * u * (3 - 2 * u)
    return mid + (hip - mid) * e


def outline():
    n = 36
    pts = []
    for i in range(n):
        t = i / (n - 1)
        pts.append((half_w(t), t * L))
    for i in range(n - 1, -1, -1):
        t = i / (n - 1)
        pts.append((-half_w(t), t * L))
    return pts


def extrude(name, pts, z0, z1, material):
    n = len(pts)
    verts = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def inset(pts, s=0.004):
    out = []
    for x, y in pts:
        ln = math.hypot(x, 0.001) or 1
        out.append((x - s * x / ln, y))
    return out


def truck(tag, y, black, steel, urethane):
    z_deck = -TH
    box(f"Base{tag}", -0.028, 0.028, y - 0.022, y + 0.022, z_deck - 0.007, z_deck, black)
    box(f"King{tag}", -0.006, 0.006, y - 0.006, y + 0.006, z_deck - 0.022, z_deck - 0.006, steel)
    box(f"Hang{tag}", -0.072, 0.072, y - 0.010, y + 0.010, z_deck - 0.028, z_deck - 0.016, black)
    box(f"Axle{tag}", -0.086, 0.086, y - 0.004, y + 0.004, z_deck - 0.024, z_deck - 0.020, steel)
    wr = 0.028
    for side, sx in (("L", -1), ("R", 1)):
        ox = sx * 0.086
        oz = z_deck - 0.022
        lathe_x(
            f"Wheel{tag}{side}",
            [(0.010, -0.014), (0.026, -0.010), (0.030, -0.004), (0.030, 0.004), (0.026, 0.010), (0.010, 0.014)],
            14,
            urethane,
            ox=ox,
            oy=y,
            oz=oz,
        )
        lathe_x(f"Hub{tag}{side}", [(0.0, -0.008), (0.011, -0.006), (0.011, 0.006), (0.0, 0.008)], 10, steel, ox=ox, oy=y, oz=oz)
    _ = wr


def main():
    nuke()
    OUT.mkdir(parents=True, exist_ok=True)
    maple_png(OUT / "skate_maple.png")
    grip_png(OUT / "skate_grip.png")
    img_m = bpy.data.images.load(str(OUT / "skate_maple.png"))
    img_g = bpy.data.images.load(str(OUT / "skate_grip.png"))
    maple = mat("Maple", (0.78, 0.56, 0.28), 0.02, 0.42, img_m)
    grip = mat("Grip", (0.06, 0.06, 0.07), 0.0, 0.92, img_g)
    black = mat("Truck", (0.07, 0.07, 0.08), 0.35, 0.42)
    steel = mat("Steel", (0.62, 0.63, 0.65), 0.85, 0.28)
    urethane = mat("Wheel", (0.72, 0.72, 0.70), 0.04, 0.48)

    pts = outline()
    deck = extrude("Deck", pts, -TH, TH, maple)
    uv_smart(deck)
    tape = extrude("Grip", inset(pts, 0.003), TH - 0.0005, TH + 0.0012, grip)
    uv_smart(tape)

    truck("A", 0.16, black, steel, urethane)
    truck("B", 0.64, black, steel, urethane)

    BLEND.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "skateboard.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "skateboard.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print("OK skateboard")


if __name__ == "__main__":
    main()
