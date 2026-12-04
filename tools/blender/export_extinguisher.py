"""Matafuegos rojo con etiqueta. Uso:
  blender --background --python tools/blender/export_extinguisher.py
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
L = 0.54
TEX = 512
SEGS = 28


def nuke():
    bpy.ops.wm.read_homefile(use_empty=True)


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, w, h, rgb: bytes):
    raw = b"".join(b"\x00" + rgb[y * w * 3 : (y + 1) * w * 3] for y in range(h))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def px(rgb, w, x, y, c):
    if 0 <= x < w and 0 <= y < TEX:
        i = (y * w + x) * 3
        rgb[i : i + 3] = bytes(c)


def fill(rgb, w, x0, y0, x1, y1, c):
    for y in range(max(0, y0), min(TEX, y1)):
        for x in range(max(0, x0), min(w, x1)):
            px(rgb, w, x, y, c)


def stick(rgb, w, cx, cy, c=(20, 20, 22)):
    fill(rgb, w, cx - 1, cy - 10, cx + 2, cy + 4, c)
    fill(rgb, w, cx - 5, cy - 2, cx + 6, cy, c)
    fill(rgb, w, cx - 4, cy + 3, cx - 1, cy + 12, c)
    fill(rgb, w, cx + 1, cy + 3, cx + 4, cy + 12, c)
    fill(rgb, w, cx - 2, cy - 14, cx + 3, cy - 10, c)


def label_png(path: Path):
    w = h = TEX
    rgb = bytearray(w * h * 3)
    red = (0.82, 0.07, 0.07)
    for j in range(h):
        for i in range(w):
            k = (j * w + i) * 3
            g = 0.04 * math.sin(i * 0.11) * math.sin(j * 0.07)
            rgb[k : k + 3] = bytes(int(max(0, min(1, red[t] + g)) * 255) for t in range(3))
    # etiqueta frontal (UV v de abajo hacia arriba en blender: j=0 es v=0)
    lx0, lx1 = 118, 400
    ly0, ly1 = 95, 355
    fill(rgb, w, lx0, ly0, lx1, ly1, (228, 226, 220))
    fill(rgb, w, lx0, ly0, lx1, ly0 + 58, (199, 15, 15))
    fill(rgb, w, lx0 + 8, ly0 + 12, lx0 + 48, ly0 + 48, (250, 250, 250))
    fill(rgb, w, lx0 + 14, ly0 + 18, lx0 + 42, ly0 + 42, (180, 20, 20))
    # barras tipo título
    fill(rgb, w, lx0 + 58, ly0 + 16, lx1 - 12, ly0 + 32, (255, 255, 255))
    fill(rgb, w, lx0 + 58, ly0 + 36, lx1 - 80, ly0 + 48, (255, 200, 200))
    fill(rgb, w, lx0 + 10, ly0 + 66, lx1 - 10, ly0 + 82, (40, 40, 42))
    # dos columnas instrucciones
    mid = (lx0 + lx1) // 2
    fill(rgb, w, mid - 1, ly0 + 88, mid + 1, ly1 - 50, (160, 160, 160))
    stick(rgb, w, lx0 + 55, ly0 + 130)
    stick(rgb, w, lx0 + 95, ly0 + 128)
    fill(rgb, w, lx0 + 48, ly0 + 148, lx0 + 110, ly0 + 154, (30, 30, 32))
    fill(rgb, w, lx0 + 16, ly0 + 168, mid - 10, ly0 + 210, (245, 245, 242))
    fill(rgb, w, lx0 + 22, ly0 + 176, lx0 + 90, ly0 + 184, (50, 50, 52))
    fill(rgb, w, lx0 + 22, ly0 + 190, lx0 + 120, ly0 + 198, (50, 50, 52))
    stick(rgb, w, mid + 70, ly0 + 125)
    fill(rgb, w, mid + 40, ly0 + 148, mid + 100, ly0 + 168, (40, 140, 70))
    fill(rgb, w, mid + 48, ly0 + 154, mid + 92, ly0 + 162, (255, 255, 255))
    fill(rgb, w, mid + 16, ly0 + 176, lx1 - 12, ly0 + 210, (245, 245, 242))
    fill(rgb, w, mid + 22, ly0 + 184, lx1 - 24, ly0 + 192, (50, 50, 52))
    fill(rgb, w, lx0 + 10, ly1 - 48, lx1 - 10, ly1 - 8, (236, 236, 232))
    fill(rgb, w, lx0 + 16, ly1 - 40, mid - 8, ly1 - 16, (70, 70, 72))
    fill(rgb, w, mid + 8, ly1 - 40, lx1 - 16, ly1 - 16, (70, 70, 72))
    # sticker circular inferior
    cx, cy, rr = 258, 400, 28
    for j in range(cy - rr, cy + rr):
        for i in range(cx - rr, cx + rr):
            if (i - cx) ** 2 + (j - cy) ** 2 <= rr * rr:
                px(rgb, w, i, j, (235, 235, 230) if (i - cx) ** 2 + (j - cy) ** 2 > (rr - 3) ** 2 else (210, 220, 230))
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
            b.inputs["Metallic"].default_value = 0.18
            b.inputs["Roughness"].default_value = 0.38
    return m


def shade(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.shade_smooth()


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


def lathe_uv(name, profile, segs, material):
    verts, faces, uvs = [], [], []
    ys = [p[1] for p in profile]
    ymin, ymax = min(ys), max(ys)
    for r, y in profile:
        v = (y - ymin) / (ymax - ymin + 1e-6)
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((r * math.cos(a), y, r * math.sin(a)))
            uvs.append((i / segs, v))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    uv = ob.data.uv_layers.new(name="UVMap")
    li = 0
    for f in ob.data.polygons:
        for vi in f.vertices:
            uv.data[li].uv = uvs[vi]
            li += 1
    ob.data.materials.append(material)
    shade(ob)
    return ob


def lathe(name, profile, segs, material, ox=0.0, oz=0.0):
    verts, faces = [], []
    for r, y in profile:
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append((ox + r * math.cos(a), y, oz + r * math.sin(a)))
    for s in range(len(profile) - 1):
        qs(faces, s * segs, (s + 1) * segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def tube_path(name, pts, r, segs, material):
    verts, faces = [], []
    for i, (x, y, z) in enumerate(pts):
        if i == 0:
            dx, dy, dz = pts[1][0] - x, pts[1][1] - y, pts[1][2] - z
        elif i == len(pts) - 1:
            dx, dy, dz = x - pts[i - 1][0], y - pts[i - 1][1], z - pts[i - 1][2]
        else:
            dx, dy, dz = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1], pts[i + 1][2] - pts[i - 1][2]
        ln = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
        dx, dy, dz = dx / ln, dy / ln, dz / ln
        ax, ay, az = (0.0, 1.0, 0.0) if abs(dx) > 0.85 else (1.0, 0.0, 0.0)
        px, py, pz = ay * dz - az * dy, az * dx - ax * dz, ax * dy - ay * dx
        pl = math.sqrt(px * px + py * py + pz * pz) or 1
        px, py, pz = px / pl, py / pl, pz / pl
        qx, qy, qz = dy * pz - dz * py, dz * px - dx * pz, dx * py - dy * px
        for k in range(segs):
            a = k / segs * math.tau
            c, s = math.cos(a), math.sin(a)
            verts.append((x + (px * c + qx * s) * r, y + (py * c + qy * s) * r, z + (pz * c + qz * s) * r))
    for s in range(len(pts) - 1):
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


def hose_pts():
    pts = []
    # sale de la válvula (+Z un poco) y baja por −X
    pts.append((0.02, 0.455, 0.02))
    pts.append((-0.02, 0.46, 0.04))
    pts.append((-0.08, 0.445, 0.03))
    pts.append((-0.105, 0.40, 0.0))
    for i in range(8):
        t = i / 7
        pts.append((-0.108, 0.39 - t * 0.24, 0.0))
    pts.append((-0.108, 0.12, 0.0))
    return pts


def main():
    nuke()
    OUT.mkdir(parents=True, exist_ok=True)
    label_png(OUT / "extinguisher.png")
    img = bpy.data.images.load(str(OUT / "extinguisher.png"))
    img.pack()

    red = mat("Red", (0.82, 0.08, 0.07), 0.2, 0.36, img)
    hose_m = mat("Hose", (0.06, 0.06, 0.07), 0.04, 0.55)
    chrome = mat("Chrome", (0.7, 0.72, 0.74), 0.95, 0.22)
    brass = mat("Brass", (0.62, 0.45, 0.18), 0.9, 0.28)
    green = mat("Green", (0.12, 0.55, 0.18), 0.08, 0.4)
    gauge_m = mat("Gauge", (0.92, 0.92, 0.94), 0.1, 0.25)
    black = mat("Black", (0.08, 0.08, 0.09), 0.2, 0.45)

    lathe_uv(
        "Body",
        [
            (0.02, 0.0),
            (0.072, 0.012),
            (0.082, 0.04),
            (0.084, 0.38),
            (0.078, 0.412),
            (0.055, 0.428),
            (0.028, 0.438),
        ],
        SEGS,
        red,
    )
    lathe("Valve", [(0.016, 0.438), (0.018, 0.455), (0.014, 0.468)], 12, brass)
    # palanca
    box("HandleBase", -0.012, 0.012, 0.465, 0.478, -0.008, 0.008, red)
    box("Lever", 0.004, 0.072, 0.472, 0.488, -0.007, 0.007, red)
    box("LeverTip", 0.058, 0.078, 0.468, 0.492, -0.009, 0.009, red)
    lathe("Pin", [(0.0035, 0.478), (0.004, 0.505)], 8, green, ox=0.012, oz=0.01)
    box("PinRing", 0.008, 0.022, 0.500, 0.508, 0.006, 0.016, green)
    # manómetro
    lathe("Gauge", [(0.012, 0.0), (0.013, 0.006)], 10, gauge_m)
    bpy.context.scene.objects["Gauge"].location = (0.0, 0.452, 0.028)
    bpy.context.scene.objects["Gauge"].rotation_euler = (math.pi / 2, 0, 0)
    lathe("GaugeRim", [(0.013, 0.0), (0.014, 0.004)], 10, chrome)
    bpy.context.scene.objects["GaugeRim"].location = (0.0, 0.452, 0.028)
    bpy.context.scene.objects["GaugeRim"].rotation_euler = (math.pi / 2, 0, 0)

    tube_path("Hose", hose_pts(), 0.011, 8, hose_m)
    lathe("Nozzle", [(0.012, 0.08), (0.013, 0.11), (0.011, 0.125)], 8, black, ox=-0.108)
    lathe("Band", [(0.085, 0.175), (0.088, 0.188), (0.085, 0.198)], 16, black)

    bpy.ops.file.pack_all()
    for ob in bpy.context.scene.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / "extinguisher.blend"))
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "extinguisher.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_materials="EXPORT",
    )
    print("OK extinguisher")


if __name__ == "__main__":
    main()
