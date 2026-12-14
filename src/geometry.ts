import {
  addToScene, createDirectionalLight, createDynamicTexture, createHemisphericLight,
  createMeshFromData, createPcfDirectionalShadowGenerator, createStandardMaterial,
  enableSkeletonShadows, enableStandardVertexColors, setShadowTaskCasterMeshes, updateDynamicTexture,
  type EngineContext, type Material, type Mesh, type SceneContext, type SceneNode
} from '@babylonjs/lite';

export type V = [number, number, number];
export const TAU = 2 * Math.PI;
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const sub = (a: V, b: V) => add(a, mul(b, -1));
export const unit = (v: V) => mul(v, 1 / (Math.hypot(...v) || 1));
export const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]
];
export const radial = (a: number, r: number, y: number): V => [Math.cos(a) * r, y, Math.sin(a) * r];
export function seeded(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}
const pigment = Array.from({ length: 256 }, (_, i) => (i / 255) ** 1.27);
const spow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;

// One vertex-coloured batch per independently moving part.
export class Shape {
  pos: number[] = [];
  norm: number[] = [];
  colors: number[] = [];
  idx: number[] = [];
  uv: number[] = [];

  vertex(v: V, n: V, c: number) {
    this.pos.push(...v);
    this.norm.push(...n);
    this.colors.push(pigment[c >> 16], pigment[(c >> 8) & 255], pigment[c & 255], 1);
    return this.pos.length / 3 - 1;
  }

  tri(a: V, b: V, c: V, color: number) {
    const n = unit(cross(sub(b, a), sub(c, a)));
    this.idx.push(this.vertex(a, n, color), this.vertex(b, n, color), this.vertex(c, n, color));
  }

  quad(a: V, b: V, c: V, d: V, color: number, textured = false) {
    const n = unit(cross(sub(b, a), sub(c, a)));
    const i = this.vertex(a, n, color);
    for (const v of [b, c, d]) this.vertex(v, n, color);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    if (textured) this.uv.push(0, 0, 0, 1, 1, 1, 1, 0);
  }

  box([x, y, z]: V, [w, h, d]: V, color: number) {
    const v = (i: number): V => [
      x + (i & 1 ? w : -w) / 2, y + (i & 2 ? h : -h) / 2, z + (i & 4 ? d : -d) / 2
    ];
    for (const [a, b, c, e] of [[0, 2, 3, 1], [5, 7, 6, 4], [2, 6, 7, 3],
      [4, 0, 1, 5], [0, 4, 6, 2], [5, 1, 3, 7]]) this.quad(v(a), v(b), v(c), v(e), color);
  }

  private join(start: number, count: number) {
    for (let i = 0; i < count; i++) {
      const a = start + i, b = start + (i + 1) % count;
      this.idx.push(a, a + count, b, b, a + count, b + count);
    }
  }

  // Superellipsoids: power 1 is round, lower values give a rounded moulded shell.
  oval(center: V, r: V, color: number, power = 1, segments = 16, tilt = 0) {
    const rot = ([x, y, z]: V): V =>
      [x * Math.cos(tilt) - y * Math.sin(tilt), y * Math.cos(tilt) + x * Math.sin(tilt), z];
    const rows = Math.ceil(segments / 2);
    for (let j = 0; j <= rows; j++) {
      const lat = (j / rows - 0.5) * Math.PI, start = this.pos.length / 3;
      for (let i = 0; i < segments; i++) {
        const xyz = radial(i * TAU / segments, Math.cos(lat), Math.sin(lat));
        const p = xyz.map((v, k) => r[k] * spow(v, power)) as V;
        const n = xyz.map((v, k) => spow(v, 2 - power) / r[k]) as V;
        this.vertex(add(center, rot(p)), unit(rot(n)), color);
      }
      if (j) this.join(start - segments, segments);
    }
  }

  rod(a: V, b: V, r: number, color: number, end = r, sides = 12) {
    const axis = unit(sub(b, a));
    const u = unit(cross(axis, Math.abs(axis[0]) > 0.85 ? [0, 1, 0] : [1, 0, 0]));
    const v = cross(u, axis);
    const slope = (r - end) / Math.hypot(...sub(b, a));
    const start = this.pos.length / 3;
    for (const top of [false, true]) {
      for (let i = 0; i < sides; i++) {
        const t = TAU * i / sides;
        const normal = add(mul(u, Math.cos(t)), mul(v, Math.sin(t)));
        this.vertex(add(top ? b : a, mul(normal, top ? end : r)), unit(add(normal, mul(axis, slope))), color);
      }
    }
    this.join(start, sides);
    for (const top of [false, true]) {
      const from = start + (top ? sides : 0), n = mul(axis, top ? 1 : -1);
      const at = this.pos.length / 3;
      for (let i = 0; i < sides; i++) {
        const k = (from + i) * 3;
        this.vertex([this.pos[k], this.pos[k + 1], this.pos[k + 2]], n, color);
        if (i > 1) this.idx.push(at, at + i - Number(!top), at + i - Number(top));
      }
    }
  }

  ring(center: V, radius: number, tube: number, color: number, steps = 48, arc = TAU, angle = 0) {
    for (let j = 0; j <= steps; j++) {
      const a = angle + arc * j / steps, start = this.pos.length / 3;
      const mid = add(center, radial(a, radius, 0));
      for (let i = 0; i < 8; i++) {
        const b = -i * TAU / 8;
        const n = radial(a, Math.cos(b), Math.sin(b));
        this.vertex(add(mid, mul(n, tube)), n, color);
      }
      if (j) this.join(start - 8, 8);
    }
  }
}

function paint(shine: number) {
  const m = createStandardMaterial();
  m.specularColor = [shine, shine, shine];
  m.specularPower = 48;
  m.backFaceCulling = false;
  return m;
}

export class Studio {
  engine: EngineContext;
  scene: SceneContext;
  matte = paint(0.008);
  gloss = paint(0.24);
  light = paint(0);
  casters: Mesh[] = [];
  constructor(engine: EngineContext, scene: SceneContext) {
    this.engine = engine;
    this.scene = scene;
    enableStandardVertexColors();
    this.light.disableLighting = true;
    this.light.emissiveColor = [1, 1, 1];
  }

  mesh(name: string, shape: Shape, material: Material = this.matte, parent?: SceneNode, casts = true) {
    const m = createMeshFromData(this.engine, name, new Float32Array(shape.pos),
      new Float32Array(shape.norm), new Uint32Array(shape.idx),
      shape.uv.length ? new Float32Array(shape.uv) : undefined, undefined, undefined, new Float32Array(shape.colors));
    m.material = material;
    m.receiveShadows = material !== this.light;
    if (casts) this.casters.push(m);
    if (parent) parent.children.push(m);
    else addToScene(this.scene, m);
    return m;
  }

  graphic(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext('2d')!);
    const m = paint(0.018);
    const texture = createDynamicTexture(this.engine, w, h, { mipMaps: true });
    updateDynamicTexture(this.engine, texture, canvas);
    m.diffuseTexture = texture;
    return m;
  }

  illuminate() {
    const fill = createHemisphericLight([0, 1, 0], 0.68);
    fill.diffuseColor = [0.84, 0.94, 1];
    fill.groundColor = [0.54, 0.50, 0.57];
    fill.specularColor = [0, 0, 0];
    const sun = createDirectionalLight([0.57, -1, 0.45], 0.88);
    sun.position.set(-22.8, 40, -18);
    sun.diffuse = [1, 0.87, 0.69];
    addToScene(this.scene, fill);
    addToScene(this.scene, sun);
    const shadow = createPcfDirectionalShadowGenerator(this.engine, sun, {
      mapSize: 2048, bias: 0.00021, darkness: 0.08,
      orthoMinZ: 0.1, orthoMaxZ: 95, forceRefreshEveryFrame: true
    });
    sun.shadowGenerator = shadow;
    enableSkeletonShadows(shadow);
    setShadowTaskCasterMeshes(shadow, this.casters);
  }
}
