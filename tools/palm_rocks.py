"""Build the low-poly cartoon palm tree and rocks with generated PBR textures.

Run from the project root:
  blender -b --factory-startup -P tools/palm_rocks.py -- [preview.png]
Writes assets/palm_rocks.glb, assets/palm_rocks.fbx, assets/palm_rocks.blend
and assets/palm_rocks_textures/*.png (base color, normal, ORM: R=AO G=roughness B=metallic).
"""
import bpy, bmesh, math, os, random, sys
import numpy as np
from mathutils import Matrix, Vector, noise

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'assets')
TEX = os.path.join(ASSETS, 'palm_rocks_textures')
os.makedirs(TEX, exist_ok=True)
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = 'PalmRocks'


# ---------------------------------------------------------------- textures
def pnoise(h, w, g, seed):
    r = np.random.default_rng(seed).random((g, g))

    def axis(k):
        x = np.arange(k) / k * g
        i0 = np.floor(x).astype(int)
        f = x - i0
        return i0, (i0 + 1) % g, f * f * (3 - 2 * f)

    y0, y1, fy = axis(h)
    x0, x1, fx = axis(w)
    fy, fx = fy[:, None], fx[None, :]
    return ((r[np.ix_(y0, x0)] * (1 - fx) + r[np.ix_(y0, x1)] * fx) * (1 - fy)
            + (r[np.ix_(y1, x0)] * (1 - fx) + r[np.ix_(y1, x1)] * fx) * fy)


def fbm(n, g, seed, octaves=5):
    total, amp, norm = 0, 1, 0
    for o in range(octaves):
        total = total + amp * pnoise(n, n, g * 2 ** o, seed + o)
        norm += amp
        amp *= 0.5
    return total / norm


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    length = np.sqrt(dx * dx + dy * dy + 1)
    return np.stack([-dx / length * 0.5 + 0.5, -dy / length * 0.5 + 0.5, 1 / length * 0.5 + 0.5], -1)


def orm(rough):
    return np.stack([np.ones_like(rough), rough, np.zeros_like(rough)], -1)


def image(name, rgb, alpha=None, data=False):
    h, w = rgb.shape[:2]
    a = np.ones((h, w, 1)) if alpha is None else alpha[..., None]
    img = bpy.data.images.new(name, w, h, alpha=alpha is not None, is_data=data)
    img.pixels.foreach_set(np.concatenate([np.clip(rgb, 0, 1), a], -1).astype(np.float32).ravel())
    img.filepath_raw = os.path.join(TEX, name + '.png')
    img.file_format = 'PNG'
    img.save()
    return img


def mix(a, b, t):
    return np.asarray(a) * (1 - t[..., None]) + np.asarray(b) * t[..., None]


def trunk_textures():
    # One cup-shaped trunk segment per V tile; tiles in U.
    n = 512
    v = np.linspace(0, 1, n, endpoint=False)[:, None] * np.ones((1, n))
    fibres = np.repeat(fbm(n, 32, 30)[0:1, :], n, 0) * 0.6 + fbm(n, 16, 31) * 0.4
    cup = v ** 1.3
    height = cup * 0.8 + fibres * 0.25
    height[v > 0.93] *= 0.6
    base = mix((0.30, 0.17, 0.08), (0.74, 0.50, 0.29), np.clip(cup * 0.9 + 0.25 * (fibres - 0.5) + 0.1, 0, 1))
    base *= (0.85 + 0.3 * (fbm(n, 8, 10) - 0.5))[..., None]
    base[v[:, 0] > 0.95] *= 0.55
    image('Trunk_BaseColor', base)
    image('Trunk_Normal', normal_from_height(height, 6), data=True)
    image('Trunk_ORM', orm(0.75 + 0.2 * (fibres - 0.5)), data=True)


def rock_textures():
    n = 1024
    h1, h2 = fbm(n, 4, 100, 6), fbm(n, 16, 120, 4)
    base = mix((0.40, 0.33, 0.27), (0.76, 0.65, 0.52), np.clip(h1 * 1.2 - 0.1, 0, 1))
    base = mix(base, (0.84, 0.76, 0.62), np.clip((h2 - 0.62) * 4, 0, 1) * 0.5)
    base *= (1 - 0.25 * (pnoise(n, n, 256, 150) > 0.86))[..., None]
    image('Rock_BaseColor', base)
    image('Rock_Normal', normal_from_height(h1 * 0.6 + h2 * 0.4, 14), data=True)
    image('Rock_ORM', orm(np.clip(0.82 - 0.18 * (h2 - 0.5), 0, 1)), data=True)


def leaf_textures():
    # A frond card: rachis on U=0.5, base at V=0, tip at V=1, leaflets cut out with alpha.
    w, h, card_w, card_l = 512, 1024, 1.8, 4.0
    sx, sy = w / card_w, h / card_l
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    mask = np.zeros((h, w), np.float32)
    height = np.zeros((h, w), np.float32)
    along = np.zeros((h, w), np.float32)
    rng = np.random.default_rng(3)
    cx = w / 2
    for side in (-1, 1):
        m = 0.05 + 0.04 * (side > 0)
        while m < card_l - 0.12:
            t = m / card_l
            ell = 0.12 + 0.78 * math.sin(math.pi * min(1, t * 1.02)) ** 0.7
            ang = math.radians(50 + rng.uniform(-6, 6) + 14 * t)
            x0, y0 = cx, m * sy
            x1, y1 = cx + side * ell * math.sin(ang) * sx, (m + ell * math.cos(ang)) * sy
            wb = (0.022 + 0.016 * math.sin(math.pi * t)) * sx
            xa, xb = sorted((x0, x1))
            X0, X1 = int(max(0, xa - wb - 2)), int(min(w, xb + wb + 2))
            Y0, Y1 = int(max(0, y0 - wb - 2)), int(min(h, y1 + wb + 2))
            px, py = xx[Y0:Y1, X0:X1], yy[Y0:Y1, X0:X1]
            dx, dy = x1 - x0, y1 - y0
            s = np.clip(((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy), 0, 1)
            d = np.hypot(px - (x0 + s * dx), py - (y0 + s * dy))
            width = wb * np.maximum(np.sin(np.pi * np.clip(s * 0.92 + 0.08, 0, 1)), 0) ** 0.45
            inside = (d < width) & (width > 0.5)
            prof = np.where(inside, 1 - d / np.maximum(width, 1e-3), 0)
            better = prof > height[Y0:Y1, X0:X1]
            height[Y0:Y1, X0:X1] = np.where(better, prof, height[Y0:Y1, X0:X1])
            along[Y0:Y1, X0:X1] = np.where(better, s, along[Y0:Y1, X0:X1])
            mask[Y0:Y1, X0:X1] = np.maximum(mask[Y0:Y1, X0:X1], inside)
            m += 0.10 + 0.025 * rng.random()
    rw = (0.03 * (1 - yy / h) + 0.011) * sx
    rachis = np.abs(xx - cx) < rw
    mask = np.maximum(mask, rachis)
    height = np.where(rachis, 1.2 - np.abs(xx - cx) / np.maximum(rw, 1), height)
    t = yy / h
    base = mix((0.06, 0.28, 0.06), (0.20, 0.55, 0.12), np.clip(t * 1.8, 0, 1))
    base = mix(base, (0.58, 0.80, 0.22), np.clip((along * 0.8 + t * 0.45 - 0.45) / 0.6, 0, 1))
    base *= (0.68 + 0.5 * height)[..., None] ** 0.6
    base *= (0.9 + 0.2 * pnoise(h, w, 64, 9))[..., None]
    base = np.where(rachis[..., None], np.array((0.55, 0.58, 0.22)), base)
    image('Leaf_BaseColor', base, alpha=mask)
    image('Leaf_Normal', normal_from_height(height, 3), data=True)
    image('Leaf_ORM', orm(0.6 - 0.2 * height), data=True)


trunk_textures()
rock_textures()
leaf_textures()


def material(name, prefix, cutout=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs[0], out.inputs[0])

    def tex(suffix):
        node = nt.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images[prefix + '_' + suffix]
        return node

    color = tex('BaseColor')
    nt.links.new(color.outputs['Color'], bsdf.inputs['Base Color'])
    split = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tex('ORM').outputs['Color'], split.inputs[0])
    nt.links.new(split.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(split.outputs['Blue'], bsdf.inputs['Metallic'])
    nmap = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tex('Normal').outputs['Color'], nmap.inputs['Color'])
    nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Specular IOR Level'].default_value = 0.4
    if cutout:
        clip = nt.nodes.new('ShaderNodeMath')
        clip.operation = 'ROUND'  # exported as glTF alphaMode MASK
        nt.links.new(color.outputs['Alpha'], clip.inputs[0])
        nt.links.new(clip.outputs[0], bsdf.inputs['Alpha'])
        m.use_backface_culling = False
    else:
        m.use_backface_culling = True
    return m


trunk_mat = material('Palm_Trunk', 'Trunk')
leaf_mat = material('Palm_Leaves', 'Leaf', cutout=True)
rock_mat = material('Rock', 'Rock')


# ---------------------------------------------------------------- geometry
def make(name, bm, mat):
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    me.materials.append(mat)
    return ob


HEIGHT = 6.2


def spine(t):
    return Vector((0.9 * t ** 1.6 + 0.18 * math.sin(t * math.pi * 1.3), 0.25 * t ** 2, HEIGHT * t))


def trunk():
    segs, sides = 11, 8
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    rings = []
    for s in range(segs):
        rings += [(s / segs, 0.0), ((s + 0.92) / segs, 0.93), ((s + 1) / segs - 1e-4, 1.0)]
    rows = []
    for t, v in rings:
        c = spine(t)
        tangent = (spine(min(1, t + 0.01)) - spine(max(0, t - 0.01))).normalized()
        side = tangent.cross(Vector((0, 1, 0))).normalized()
        up = side.cross(tangent)
        radius = 0.30 * (1 - t) ** 0.8 + 0.16 + 0.30 * max(0, 0.10 - t) / 0.10
        radius *= 0.86 if v == 0 else 1.08 if v < 1 else 1.0
        rows.append(([bm.verts.new(c + (side * math.cos(a) + up * math.sin(a)) * radius)
                      for a in (2 * math.pi * j / sides for j in range(sides))], v))
    for (r0, v0), (r1, v1) in zip(rows, rows[1:]):
        if v0 == 1.0:
            v0 = v1 = 0.0  # tuck under the next cup
        for j in range(sides):
            f = bm.faces.new((r0[j], r0[(j + 1) % sides], r1[(j + 1) % sides], r1[j]))
            for loop, (u, vv) in zip(f.loops, [(j, v0), (j + 1, v0), (j + 1, v1), (j, v1)]):
                loop[uv].uv = (u / sides * 2, vv * 0.98 + 0.01)
    cap = bm.faces.new(list(reversed(rows[0][0])))
    for loop in cap.loops:
        loop[uv].uv = (0.5, 0.1)
    ob = make('PalmTrunk', bm, trunk_mat)
    for p in ob.data.polygons:
        p.use_smooth = True


def fronds(top):
    random.seed(11)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    spec = []
    for k in range(10):
        yaw = 2 * math.pi * k / 10 + random.uniform(-.15, .15)
        spec.append((yaw, math.radians(random.uniform(30, 46) - 16 * (k % 2)), random.uniform(3.6, 4.4)))
    spec += [(0.7, math.radians(66), 2.8), (3.5, math.radians(70), 2.5), (5.3, math.radians(62), 2.7)]
    for yaw, pitch, length in spec:
        segs = 8
        d = Vector((math.cos(yaw) * math.cos(pitch), math.sin(yaw) * math.cos(pitch), math.sin(pitch)))
        p, pts = top + Vector((0, 0, 0.05)), []
        for i in range(segs + 1):
            pts.append(p.copy())
            d = (d + Vector((0, 0, -0.30 * (i / segs + 0.2)))).normalized()
            p = p + d * (length / segs)
        lateral = Vector((-math.sin(yaw), math.cos(yaw), 0))
        width = 1.8 * length / 4.0
        roll = random.uniform(-0.25, 0.25)
        rows = []
        for i, c in enumerate(pts):
            t = i / segs
            tangent = (pts[min(segs, i + 1)] - pts[max(0, i - 1)]).normalized()
            sv = lateral * math.cos(roll) + Vector((0, 0, 1)) * math.sin(roll)
            sv = (sv - tangent * sv.dot(tangent)).normalized()
            up = tangent.cross(sv).normalized()
            if up.z < 0:
                up = -up
            droop = 0.14 * width * (1 - t * 0.5)  # leaflets hang below the rachis
            rows.append([bm.verts.new(c - sv * width * 0.5 - up * droop), bm.verts.new(c),
                         bm.verts.new(c + sv * width * 0.5 - up * droop)])
        for i in range(segs):
            for a in range(2):
                f = bm.faces.new((rows[i][a], rows[i][a + 1], rows[i + 1][a + 1], rows[i + 1][a]))
                for loop, (u, v) in zip(f.loops, [(a, i), (a + 1, i), (a + 1, i + 1), (a, i + 1)]):
                    loop[uv].uv = (u / 2, v / segs)
    me = bpy.data.meshes.new('PalmFronds')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('PalmFronds', me)
    scene.collection.objects.link(ob)
    me.materials.append(leaf_mat)
    for p in me.polygons:
        p.use_smooth = True


def coconuts(top):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    for a, dz in [(0.2, 0.3), (2.3, 0.25), (4.2, 0.33), (1.2, 0.38)]:
        r = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=0.27)
        bmesh.ops.scale(bm, vec=(1, 1, 1.12), verts=r['verts'])
        bmesh.ops.translate(bm, verts=r['verts'], vec=top + Vector((math.cos(a) * 0.32, math.sin(a) * 0.32, -dz)))
    for f in bm.faces:
        for loop in f.loops:
            d = loop.vert.co - top
            loop[uv].uv = (0.5 + math.atan2(d.y, d.x) / math.pi, 0.15 + 0.25 * (0.5 + 0.5 * math.sin(d.z * 9)))
    ob = make('Coconuts', bm, trunk_mat)
    for p in ob.data.polygons:
        p.use_smooth = True


def rocks():
    layout = [((2.1, -1.0), 1.0, (1.35, 1.05, 0.85), 0.4, 2), ((1.0, -1.95), 0.62, (1.1, 1.2, 0.8), 1.7, 2),
              ((3.05, 0.15), 0.48, (1.2, 0.95, 0.9), 2.6, 2), ((-0.55, -1.25), 0.34, (1, 1.1, 0.85), 4.0, 1),
              ((2.7, -2.15), 0.26, (1, 1, 0.8), 5.5, 1)]
    for idx, ((x, y), size, stretch, seed, sub) in enumerate(layout):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
        off = Vector((seed * 3.1, seed * 1.7, seed * 2.3))
        rnd = random.Random(int(seed * 100))
        planes = [(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.3, 1))).normalized(),
                   rnd.uniform(0.62, 0.85)) for _ in range(8)]
        for v in bm.verts:
            n = v.co.normalized()
            p = n * (1 + 0.12 * noise.noise(n * 1.3 + off))
            for pn, dist in planes:  # chiselled facets
                e = p.dot(pn) - dist
                if e > 0:
                    p = p - pn * e * 0.9
            p = Vector((p.x * stretch[0], p.y * stretch[1], p.z * stretch[2]))
            if p.z < -0.3:
                p.z = -0.3 + (p.z + 0.3) * 0.12
            v.co = p * size
        zmin = min(v.co.z for v in bm.verts)
        for v in bm.verts:
            v.co += Vector((x, y, -zmin - 0.06 * size))
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(x, y, 0), matrix=Matrix.Rotation(seed, 3, 'Z'))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle() > math.radians(50):
                e.smooth = False
        uv = bm.loops.layers.uv.new('UVMap')
        k, shift = 0.45, (seed * 0.37) % 1
        for f in bm.faces:
            axis = max(range(3), key=lambda i: abs(f.normal[i]))
            for loop in f.loops:
                c = loop.vert.co
                u, v = [(c.y, c.z), (c.x, c.z), (c.x, c.y)][axis]
                loop[uv].uv = (u * k + shift, v * k + shift)
        make(f'Rock_{idx + 1}', bm, rock_mat)


trunk()
top = spine(1.0)
fronds(top)
coconuts(top)
rocks()
assets = list(scene.collection.objects)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in assets)
print('PALM_ROCKS objects', len(assets), 'triangles', tris)

# ---------------------------------------------------------------- export
for o in assets:
    o.select_set(True)
bpy.context.view_layer.objects.active = assets[0]
bpy.ops.export_scene.gltf(filepath=os.path.join(ASSETS, 'palm_rocks.glb'), export_format='GLB',
                          use_selection=True, export_apply=True, export_yup=True)
bpy.ops.export_scene.fbx(filepath=os.path.join(ASSETS, 'palm_rocks.fbx'), use_selection=True,
                         path_mode='COPY', embed_textures=True, apply_scale_options='FBX_SCALE_ALL',
                         axis_forward='-Z', axis_up='Y', mesh_smooth_type='FACE', use_tspace=True)

# Preview-only staging (not exported): sand, sun, sky and camera.
stage = bpy.data.collections.new('Preview_NotExported')
scene.collection.children.link(stage)
bpy.ops.mesh.primitive_circle_add(vertices=48, radius=7, fill_type='NGON', location=(1, -0.5, 0))
sand = bpy.context.active_object
sand.name = 'PreviewSand'
for c in sand.users_collection:
    c.objects.unlink(sand)
stage.objects.link(sand)
sm = bpy.data.materials.new('PreviewSand')
sm.use_nodes = True
sm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.93, 0.74, 0.45, 1)
sand.data.materials.append(sm)
sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
stage.objects.link(sun)
sun.data.energy = 4.5
sun.data.color = (1, 0.93, 0.82)
sun.data.angle = math.radians(4)
sun.rotation_euler = (math.radians(50), 0, math.radians(35))
world = bpy.data.worlds.new('Sky')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.42, 0.66, 1.0, 1)
scene.world = world
cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
stage.objects.link(cam)
scene.camera = cam
cam.data.lens = 32
cam.location = (7.5, -9.0, 2.4)
cam.rotation_euler = (Vector((1.4, -0.6, 3.0)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x, scene.render.resolution_y = 1280, 960
scene.view_settings.view_transform = 'Standard'
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, 'palm_rocks.blend'))
if args:
    scene.render.filepath = os.path.abspath(args[0])
    bpy.ops.render.render(write_still=True)
print('PALM_ROCKS done')
