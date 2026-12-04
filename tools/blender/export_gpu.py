"""GeForce RTX 5090 Founders Edition. +Y largo, I/O en origen, grosor en X."""
from __future__ import annotations

import math
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "weapons"
BLEND = ROOT / "tools" / "blender"
L, H, T = 0.304, 0.137, 0.040
SEGS = 28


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


def box(name, x0, x1, y0, y1, z0, z1, material):
    v = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
    ]
    f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    ob = mesh(name, v, f)
    ob.data.materials.append(material)
    return ob


def disc_x(name, x0, x1, r, oy, oz, segs, material):
    verts, faces = [], []
    for x in (x0, x1):
        for i in range(segs):
            a = i / segs * math.tau
            verts.append((x, oy + r * math.cos(a), oz + r * math.sin(a)))
    qs(faces, 0, segs, segs)
    faces.append(tuple(range(segs - 1, -1, -1)))
    faces.append(tuple(range(segs, 2 * segs)))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    uvl = ob.data.uv_layers.new(name="UVMap")
    for li, loop in enumerate(ob.data.loops):
        v = ob.data.vertices[loop.vertex_index].co
        uvl.data[li].uv = ((v.y - oy) / (2 * r) + 0.5, (v.z - oz) / (2 * r) + 0.5)
    shade(ob)
    return ob


def blades_x(name, x, r0, r1, oy, oz, n, material):
    verts, faces = [], []
    for i in range(n):
        a0 = i / n * math.tau
        a1 = a0 + 0.14
        a2 = a0 + 0.52

        def p(r, a):
            return (x, oy + r * math.cos(a), oz + r * math.sin(a))

        b = len(verts)
        verts += [p(r0, a0), p(r1, a1), p(r1, a2)]
        faces.append((b, b + 1, b + 2))
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    return ob


def ring_x(name, x, r0, r1, oy, oz, segs, material):
    verts, faces = [], []
    for r in (r0, r1):
        for i in range(segs):
            a = i / segs * math.tau
            verts.append((x, oy + r * math.cos(a), oz + r * math.sin(a)))
    qs(faces, 0, segs, segs)
    ob = mesh(name, verts, faces)
    ob.data.materials.append(material)
    shade(ob)
    return ob


def dump(name):
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / f"{name}.blend"))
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
    shroud = mat("Shroud", (0.07, 0.075, 0.08), 0.28, 0.48)
    chrome = mat("Chrome", (0.42, 0.40, 0.36), 0.85, 0.28)
    black = mat("Fan", (0.04, 0.04, 0.045), 0.15, 0.55)
    gold = mat("Gold", (0.72, 0.55, 0.18), 0.95, 0.28)
    steel = mat("IO", (0.35, 0.36, 0.38), 0.8, 0.32)
    back = mat("Back", (0.08, 0.08, 0.09), 0.4, 0.42)
    hz, ht = H * 0.5, T * 0.5
    rw = 0.011
    box("RailY0", -ht, ht, 0.006, 0.006 + rw, -hz, hz, shroud)
    box("RailY1", -ht, ht, L - rw, L, -hz, hz, shroud)
    box("RailZ0", -ht, ht, 0.006, L, -hz, -hz + rw, shroud)
    box("RailZ1", -ht, ht, 0.006, L, hz - rw, hz, shroud)
    box("Spine", -ht * 0.35, ht * 0.35, 0.145, 0.175, -0.018, 0.018, shroud)
    # marco cromado
    box("RimY0", ht - 0.002, ht + 0.0015, 0.004, 0.012, -hz, hz, chrome)
    box("RimY1", ht - 0.002, ht + 0.0015, L - 0.01, L, -hz, hz, chrome)
    box("RimZ0", -ht, ht + 0.001, 0.006, L, -hz - 0.0015, -hz + 0.003, chrome)
    box("RimZ1", -ht, ht + 0.001, 0.006, L, hz - 0.003, hz + 0.0015, chrome)
    # I/O
    box("Bracket", -0.002, 0.022, 0.0, 0.008, -hz - 0.004, hz + 0.008, steel)
    for i, z in enumerate((-0.048, -0.018, 0.012, 0.042)):
        box(f"Port{i}", 0.018, 0.024, 0.001, 0.007, z - 0.008, z + 0.008, black)
    # PCIe
    box("PCIe", 0.006, 0.02, 0.04, 0.20, hz - 0.006, hz + 0.004, gold)
    # 12VHPWR
    box("Pwr", -0.01, 0.01, 0.22, 0.255, hz - 0.002, hz + 0.01, black)
    # double flow-through: fans en ambas caras
    for side, tag in ((1.0, "P"), (-1.0, "N")):
        fx = side * (ht + 0.001)
        x0, x1 = (fx - 0.004, fx + 0.003) if side > 0 else (fx - 0.003, fx + 0.004)
        disc_x(f"FanA{tag}", x0, x1, 0.056, 0.10, 0.016, SEGS, black)
        blades_x(f"BladesA{tag}", fx + side * 0.002, 0.008, 0.052, 0.10, 0.016, 9, chrome)
        ring_x(f"RimA{tag}", fx + side * 0.0015, 0.054, 0.062, 0.10, 0.016, SEGS, chrome)
        disc_x(f"FanB{tag}", x0, x1, 0.056, 0.22, -0.018, SEGS, black)
        blades_x(f"BladesB{tag}", fx + side * 0.002, 0.008, 0.052, 0.22, -0.018, 9, chrome)
        ring_x(f"RimB{tag}", fx + side * 0.0015, 0.054, 0.062, 0.22, -0.018, SEGS, chrome)
        box(f"Split{tag}", min(fx, fx + side * 0.003), max(fx, fx + side * 0.003), 0.12, 0.20, -0.012, 0.012, chrome)
        lg = box(f"Logo{tag}", min(fx + side * 0.002, fx + side * 0.003), max(fx + side * 0.002, fx + side * 0.003), 0.125, 0.195, -0.008, 0.028, black)
        uvl = lg.data.uv_layers.new(name="UVMap")
        for li, loop in enumerate(lg.data.loops):
            v = lg.data.vertices[loop.vertex_index].co
            uvl.data[li].uv = ((v.y - 0.125) / 0.07, (v.z + 0.008) / 0.036)
    dump("gpu")


if __name__ == "__main__":
    main()
