"""Prepare the supplied Beachside Android T-pose in Blender's background Python."""
import json
import struct
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np


def read_glb(path):
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    return json.loads(raw[20:20 + size]), raw[28 + size:]


def write_glb(path, doc, data):
    doc["buffers"] = [{"byteLength": len(data)}]
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as f:
        f.write(struct.pack("<4s4I", b"glTF", 2, 28 + len(header) + len(data), len(header), 0x4E4F534A))
        f.write(header)
        f.write(struct.pack("<2I", len(data), 0x004E4942))
        f.write(data)


def simplify(source):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source), merge_vertices=True)
    obj, = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.context.view_layer.objects.active = obj
    # Weld split normals before decimation so UV islands cannot pull apart when posed.
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    bmesh.ops.remove_doubles(mesh, verts=list(mesh.verts), dist=0.000002)
    assert all(e.is_manifold for e in mesh.edges)
    mesh.to_mesh(obj.data)
    mesh.free()
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.shade_smooth()
    modifier = obj.modifiers.new("Court resolution", "DECIMATE")
    modifier.ratio = 0.16
    modifier.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "geometry.glb"
        bpy.ops.export_scene.gltf(filepath=str(path), export_materials="NONE", export_animations=False,
                                  export_texcoords=True, export_normals=True)
        return read_glb(path)


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def skin(positions):
    # Coordinates are in the source's Y-up, +Z-forward frame, centered on its belt.
    x, y, z = positions.T
    r = np.abs(x)
    joints, parents, pivots, weights = [], [], [], []

    def bone(name, parent, pivot, weight):
        joints.append(name)
        parents.append(parent)
        pivots.append(pivot)
        weights.append(weight)

    # The bob hangs below the chin, outside the collar. Keep it with the head.
    outer = smooth(.11, .19, np.hypot(x, z))
    head = smooth(.263, .363 - .077 * outer, y)
    head[(z < -.18) & (y > .22)] = 1
    arm = smooth(.139, .235, r) * smooth(.118, .16, y) * (1 - smooth(.244, .291, y))
    arm *= 1 - smooth(.064, .119, np.abs(z + .015))
    arm[(r > .241) & (y > .11) & (y < .265)] = 1
    arm *= 1 - head
    chest = smooth(-.055, .095, y)
    # Let the hem follow both thighs without splitting it at the center seam.
    leg = smooth(-.075, -.29, y)
    seam = .001 + .074 * smooth(-.305, -.245, y)
    left = smooth(-seam, seam, x)
    shin = smooth(-.415, -.56, y)
    foot = smooth(-.765, -.866, y)
    bone("Hips", None, (0, -.098, .015), 1 - chest - leg)
    bone("Spine", "Hips", (0, -.012, .01), chest - head - arm)
    bone("Head", "Spine", (0, .326, 0), head)
    for side, k in [("L", 1), ("R", -1)]:
        sleeve = arm * (k * x > 0)
        elbow = smooth(.30, .422, r)
        hand = smooth(.49, .545, r)
        bone("UpperArm." + side, "Spine", (k * .185, .207, -.014), sleeve * (1 - elbow))
        bone("Forearm." + side, "UpperArm." + side, (k * .362, .199, -.015), sleeve * (elbow - hand))
        bone("Hand." + side, "Forearm." + side, (k * .515, .19, -.014), sleeve * hand)
        thigh = leg * (left if k > 0 else 1 - left)
        bone("Thigh." + side, "Hips", (k * .092, -.155, .018), thigh * (1 - shin))
        bone("Shin." + side, "Thigh." + side, (k * .112, -.49, .023), thigh * (shin - foot))
        bone("Foot." + side, "Shin." + side, (k * .148, -.823, .002), thigh * foot)

    w = np.stack(weights, axis=1).clip(0, 1)
    ids = np.argsort(-w, axis=1)[:, :4]
    w = np.take_along_axis(w, ids, axis=1)
    w /= w.sum(axis=1, keepdims=True)
    ids[w == 0] = 0
    # Quantize cumulative weights so that each vertex sums to exactly 255.
    packed = np.diff(np.rint(np.cumsum(w, axis=1) * 255), axis=1, prepend=0).astype("u1")
    assert np.all(packed.sum(axis=1) == 255) and np.all(np.bincount(ids[packed > 0], minlength=len(joints)))
    ids[packed == 0] = 0
    ground = positions[:, 1].min()
    positions[:, 1] -= ground
    pivots = np.array(pivots, dtype="<f4")
    pivots[:, 1] -= ground
    nodes = []
    for name, parent, pivot in zip(joints, parents, pivots):
        if parent:
            idx = joints.index(parent)
            nodes[idx].setdefault("children", []).append(len(nodes) + 1)
            pivot = pivot - pivots[idx]
        nodes.append({"name": name, "translation": pivot.tolist()})
    inverse = np.tile(np.eye(4, dtype="<f4"), (len(nodes), 1, 1))
    inverse[:, 3, :3] = -pivots
    return nodes, ids.astype("u1"), packed, inverse


def prepare(source, target):
    original, textures = read_glb(source)
    if original["accessors"][0]["count"] != 303783 or "skins" in original:
        raise ValueError("Expected the unrigged Beachside Android Adventure source mesh.")
    doc, geometry = simplify(source)
    data = bytearray(geometry)
    primitive, = doc["meshes"][0]["primitives"]
    attrs = primitive["attributes"]
    assert {"TEXCOORD_0", "NORMAL", "POSITION"} <= attrs.keys()
    pos = doc["accessors"][attrs["POSITION"]]
    view = doc["bufferViews"][pos["bufferView"]]
    vertices = np.frombuffer(geometry, "<f4", pos["count"] * 3, view.get("byteOffset", 0)).reshape(-1, 3).copy()
    vertices -= [.12406, 0, .072]
    nodes, ids, weights, inverse = skin(vertices)
    start = view.get("byteOffset", 0)
    data[start:start + vertices.nbytes] = vertices.tobytes()
    pos.update(min=vertices.min(axis=0).tolist(), max=vertices.max(axis=0).tolist())

    def append(payload):
        views = doc["bufferViews"]
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": len(payload)})
        data.extend(payload)
        data.extend(b"\0" * (-len(data) % 4))
        return len(views) - 1

    def accessor(array, kind, component, **options):
        accessors = doc["accessors"]
        accessors.append(dict(bufferView=append(array.tobytes()), count=len(array), type=kind,
                              componentType=component, **options))
        return len(accessors) - 1

    attrs["JOINTS_0"] = accessor(ids, "VEC4", 5121)
    attrs["WEIGHTS_0"] = accessor(weights, "VEC4", 5121, normalized=True)
    bind = accessor(inverse, "MAT4", 5126)
    doc["skins"] = [{"name": "Beachside", "joints": list(range(1, len(nodes) + 1)),
                     "skeleton": 1, "inverseBindMatrices": bind}]
    doc["nodes"] = [{"mesh": 0, "skin": 0, "name": "Beachside Android"}, *nodes]
    doc["scenes"] = [{"nodes": [0, 1]}]
    doc["scene"] = 0
    primitive["material"] = 0
    for key in ("materials", "textures", "images", "samplers"):
        doc[key] = original[key]
    for image in doc["images"]:
        v = original["bufferViews"][image["bufferView"]]
        offset = v["byteOffset"]
        image["bufferView"] = append(textures[offset:offset + v["byteLength"]])
    write_glb(target, doc, data)
    print(target, len(vertices), "vertices,", len(nodes), "joints,", len(data), "bytes")


if __name__ == "__main__":
    source = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    prepare(source, Path(__file__).resolve().parents[1] / "assets" / "Beachside.glb")
