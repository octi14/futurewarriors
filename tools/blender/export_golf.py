"""Driver de golf estándar. +Y, grip en origen. L=1.08."""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
SEGS = 20
L = 1.08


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


def qs(faces, a, b, segs):
    for i in range(segs):
        n = (i + 1) % segs
        faces.append((a + i, a + n, b + n, b + i))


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


def box(name, x0, x1, y0, y1, z0, z1, material):
    v = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
    ]
    f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    ob = mesh(name, v, f)
    ob.data.materials.append(material)
    return ob


def dump(name):
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_meshopt_compression_enable=False,
        export_draco_mesh_compression_enable=False,
    )
    print("OK", name)


def main():
    nuke()
    rubber = mat("Grip", (0.07, 0.07, 0.075), 0.02, 0.72)
    cap = mat("Cap", (0.12, 0.12, 0.13), 0.05, 0.55)
    graph = mat("Shaft", (0.22, 0.23, 0.25), 0.35, 0.38)
    ferr = mat("Ferrule", (0.04, 0.04, 0.045), 0.08, 0.42)
    ring = mat("Ring", (0.85, 0.85, 0.86), 0.7, 0.28)
    ti = mat("Head", (0.62, 0.64, 0.66), 0.88, 0.28)
    carbon = mat("Crown", (0.08, 0.08, 0.09), 0.12, 0.48)
    face_m = mat("Face", (0.72, 0.73, 0.74), 0.82, 0.32)
    # grip
    lathe("Butt", [(0.0, 0.0), (0.019, 0.0), (0.019, 0.012), (0.016, 0.014)], SEGS, cap)
    lathe("Grip", [(0.0165, 0.012), (0.0185, 0.04), (0.0175, 0.22), (0.014, 0.255)], SEGS, rubber)
    for i, y in enumerate((0.05, 0.10, 0.15, 0.20)):
        lathe(f"Wrap{i}", [(0.0188, y), (0.0192, y + 0.004), (0.0186, y + 0.008)], 12, cap)
    # shaft graphite
    lathe("Shaft", [(0.0078, 0.248), (0.0072, 0.55), (0.0062, 0.94), (0.0058, 0.972)], SEGS, graph)
    lathe("Ferrule", [(0.0074, 0.968), (0.0082, 0.972), (0.0084, 0.982), (0.0076, 0.986)], SEGS, ferr)
    lathe("FRing", [(0.0085, 0.978), (0.0088, 0.980), (0.0085, 0.982)], 12, ring)
    lathe("Hosel", [(0.008, 0.978), (0.011, 0.988), (0.013, 1.01), (0.011, 1.028)], SEGS, ti, ox=0.012)
    # cabeza pera (driver), offset +X
    lathe(
        "Head",
        [(0.0, 0.995), (0.032, 1.002), (0.058, 1.018), (0.062, 1.042), (0.048, 1.068), (0.0, L)],
        SEGS,
        ti,
        ox=0.052,
    )
    lathe("Crown", [(0.0, 1.04), (0.038, 1.048), (0.042, 1.062), (0.0, 1.072)], 16, carbon, ox=0.048)
    box("Face", 0.092, 0.108, 1.012, 1.062, -0.048, 0.048, face_m)
    for i in range(6):
        y = 1.018 + i * 0.007
        box(f"Groove{i}", 0.106, 0.109, y, y + 0.0014, -0.042, 0.042, ferr)
    box("Pip", 0.038, 0.052, 1.07, 1.076, -0.005, 0.005, ring)
    dump("golf")


if __name__ == "__main__":
    main()
