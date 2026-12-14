import { createShaderMaterial, setShaderFloat, updateMeshNormals, updateMeshPositions } from '@babylonjs/lite';
import { add, cross, mul, radial, seeded, Shape, Studio, sub, TAU, unit, type V } from './geometry';

function horizon(s: Studio) {
  const sea = createShaderMaterial({
    name: 'Lagoon and sky',
    attributes: ['position'], backFaceCulling: false,
    uniforms: ['worldViewProjection', 'cameraPosition', { name: 'clock', type: 'f32' }],
    vertexSource: `
      struct Out { @builtin(position) clip: vec4f, @location(0) world: vec3f }
      @vertex fn mainVertex(i: VertexInput) -> Out {
        return Out(shaderSystem.worldViewProjection * vec4f(i.position, 1.), i.position);
      }`,
    fragmentSource: `
      @fragment fn mainFragment(@location(0) p: vec3f) -> @location(0) vec4f {
        let ray = normalize(p - shaderSystem.cameraPosition.xyz);
        let t = shaderUniforms.clock;
        let sky = mix(vec3f(0.76,0.98,1.),vec3f(0.015,0.52,0.95), smoothstep(-0.06,0.42,ray.y));
        let sun = pow(max(dot(ray, normalize(vec3f(-0.45,0.28,1.))),0.), 22.);
        if (abs(p.y + 0.45) > 0.01) { return vec4f(sky + sun*vec3f(.45,.23,.06),1.); }
        let w = sin(p.x*1.4 + t)*.22 + sin(p.x*.6 + p.z*.8 - t)*.35;
        let d = length(p.xz*vec2f(.79,1.)) + w - 14.5;
        let bands = sin(6.*d - 2.*t + sin(p.x*3.+p.z));
        let depth = smoothstep(0., 17., d + bands*.32);
        var water = mix(vec3f(.12,.91,.83),vec3f(.015,.46,.81),depth);
        water += vec3f(.08,.10,.06)*sin(p.z*3.+w*4.+t)*exp(-abs(d)*.16);
        let glitter = sin(p.z*4.+w*6.-t*2.) + sin(p.z*8.+p.x*2.+t*1.1);
        water += smoothstep(1.69,1.98,glitter)*.57;
        let foam = 1.-smoothstep(.05,.27,abs(d-.58-sin(t*1.6+w)*.34));
        water = mix(water,vec3f(.94,1.,1.),max(foam,1.-smoothstep(-.2,.18,d)));
        return vec4f(mix(water,sky,smoothstep(55.,180.,distance(p,shaderSystem.cameraPosition.xyz))),1.);
      }`
  });
  const background = new Shape();
  background.box([0, 0, 0], [460, 380, 460], 0xffffff);
  background.quad([-220, -0.45, -220], [-220, -0.45, 220], [220, -0.45, 220], [220, -0.45, -220], 0xffffff);
  s.mesh('Trade winds', background, sea, undefined, false).receiveShadows = false;
  return (t: number) => setShaderFloat(sea, 'clock', t);
}

function caldera(s: Studio) {
  const rand = seeded(179), island = new Shape(), lava = new Shape();
  const summit: V = [4, -0.68, 82];
  const profile = [[36, 0], [31, 1.8], [25, 3.6], [18, 6.5], [12.7, 10.1],
    [8.4, 14.6], [5.5, 19.7], [4.8, 20.5], [3.9, 20.1]];
  const tones = [0x377b87, 0x318172, 0x28636c, 0x45516f, 0x554367, 0x663e61, 0xa75252, 0xff763c];
  const count = 64;
  const spine = Array.from({ length: count }, () => 0.88 + rand() * 0.24);
  const rings = profile.map(([r, y], j) => spine.map((k, i) => {
    const a = TAU * i / count + 0.048 * Math.sin(i * 5 + j * 0.6);
    const h = y + (rand() - 0.5) * (j > 5 ? 1.1 : 1.6);
    return add(summit, radial(a, r * k * (0.96 + 0.08 * rand()), h));
  }));
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < count; i++) {
      const k = (i + 1) % count;
      const a = rings[j][i], b = rings[j + 1][i], c = rings[j + 1][k], d = rings[j][k];
      island.tri(a, b, c, tones[j]);
      island.tri(a, c, d, tones[j] + (rand() < 0.45 ? 0x090303 : 0));
      if (j >= 6 || (j > 2 && [35, 41, 46, 47, 52, 57].includes(i) && (i % 3 || j > 4))) {
        const edge = (p: V): V => add(p, [0, 0.4, -0.45]);
        lava.rod(edge(a), edge(b), j === 6 ? 0.29 : 0.14, 0xff6535, 0.34, 5);
        if (j === 6) lava.rod(edge(b), edge(c), 0.32, 0xffad38, 0.32, 6);
      }
    }
  }
  for (const x of [-63, -49, -31, 38, 49, 68]) {
    island.oval([x, -1, 55 + rand() * 17], [11, 4 + rand() * 6, 9], 0x407c87, 0.76, 9);
    island.oval([x + 2, -2, 44], [10, 4.2, 6], 0x389681, 0.83, 9);
  }
  const sky = new Shape();
  for (let i = 0; i < 28; i++) {
    const p = radial(i * TAU / 28, 111 + rand() * 30, 6 + rand() * 19);
    for (let j = 0; j < 8; j++) {
      const r = rand() * 6 + 3;
      sky.oval(add(p, [rand() * 19, r * 0.45, rand() * 6]), [r * 1.5, r * 0.7, r],
        j % 3 ? 0xfff8ed : 0xe0f5ff, 0.88, 10);
    }
  }
  s.mesh('Cumulus', sky, s.matte, undefined, false);
  s.mesh('Caldera', island, s.matte, undefined, false);
  s.mesh('Magma', lava, s.light, undefined, false);
  const puffs = Array.from({ length: 10 }, (_, i) => {
    const ash = new Shape();
    ash.oval([0, 0, 0], [1.45, 1.15, 1.26], i % 2 ? 0xf6cec1 : 0xe6bdc0, 0.92, 10);
    return s.mesh('Steam', ash, s.matte, undefined, false);
  });
  return (time: number) => puffs.forEach((m, i) => {
    const t = (time * 0.052 + i * 0.1) % 1;
    const r = (1.2 + 4.6 * t) * Math.min(1, (1 - t) * 5);
    m.position.set(4 + 18 * t * t + Math.sin(i) * 0.8, 20 + 15 * t, 82);
    m.scaling.set(r, r, r);
  });
}

// Bind each vertex to two neighbouring bones. The crown has a separate
// hinge per frond; deform from the immutable bind pose, never last frame.
function palm(s: Studio, x: number, z: number, h: number, lean: number, seed: number) {
  const random = seeded(seed), tree = new Shape();
  const path = (t: number): V => [lean * t * t, h * t, 0.46 * Math.sin(t * 2)];
  const crown = path(1);
  const pivots: V[] = [[0, 0, 0], path(0.15), path(0.48), path(0.79)];
  const joints: number[] = [], weights: number[] = [];
  function bind(j: number, k: number, weight: (p: V) => number) {
    for (let i = weights.length * 3; i < tree.pos.length; i += 3) {
      const p: V = [tree.pos[i], tree.pos[i + 1], tree.pos[i + 2]];
      joints.push(j, k);
      weights.push(Math.min(1, Math.max(0, weight(p))));
    }
  }
  for (let i = 0; i < 19; i++) {
    const t = i / 19, r = (0.047 - t * 0.023) * h;
    tree.rod(path(t), path((i + 1.22) / 19), r, [0xac613a, 0xc17443, 0xa45a3a][i % 3], r * 0.81, 9);
    tree.rod(path(t), path(t + 0.013), r * 1.02, 0xe69a52, r * 0.97, 9);
    const j = Math.min(2, Math.floor((i + 0.5) * 3 / 19));
    bind(j, j + 1, p => p[1] / h * 3 - j);
  }
  for (let j = 0; j < 6; j++) {
    tree.oval(add(crown, radial(j * 1.91, 0.3, -0.2 - 0.32 * random())), [0.19, 0.24, 0.19], 0x85472a, 1, 8);
  }
  bind(3, 3, () => 1);
  for (let j = 0; j < 13; j++) {
    const a = j * 2.4, len = h * (0.42 + random() * 0.22);
    const rise = j < 8 ? -0.23 - random() * 0.32 : 0.19 + random() * 0.29;
    const c = [0x0ba777, 0x34bf62, 0x16985a, 0x6ac53b, 0x128660][j % 5];
    const spine = (t: number) => add(crown, radial(a, t * len, len * t * (rise + 1.08 * (1 - t))));
    const blade = (t: number, side: number) => {
      const w = Math.pow(Math.max(0, Math.sin(t * Math.PI)), 0.55);
      return add(spine(t), add(radial(a + Math.PI / 2, side * w * len * 0.135, -w * len * 0.085),
        radial(a, w * len * 0.12, 0)));
    };
    for (let i = 0; i < 13; i++) {
      const u = i / 13, v = (i + 1) / 13;
      for (const side of [-1, 1]) {
        const b = blade(u, side), d = blade(v - (i % 3 ? 0.006 : 0.027), side);
        const tone = side === 1 ? c : c + 0x182413;
        if (side === 1) tree.quad(spine(u), b, d, spine(v), tone);
        else tree.quad(spine(v), d, b, spine(u), tone);
      }
    }
    pivots.push(crown);
    bind(3, j + 4, p => Math.hypot(...sub(p, crown)) / len);
  }
  const mesh = s.mesh('Wind palm', tree);
  mesh.position.set(x, -0.25, z);
  const pos = new Float32Array(tree.pos), norms = new Float32Array(tree.norm);
  const bones = pivots.map(() => new Float32Array(4));
  return (t: number) => {
    const wind = Math.sin(t * 1.31 + x * 0.31 + z * 0.2) + 0.34 * Math.sin(t * 2.5 + z);
    for (let j = 0; j < bones.length; j++) {
      const angle = j < 4 ? j * wind * 0.013 : Math.sin(t * 2.3 + j + x) * 0.066 + wind * 0.056;
      const [px, py] = pivots[j], m = bones[j];
      m[0] = Math.cos(angle); m[1] = Math.sin(angle);
      m[2] = px - m[0] * px + m[1] * py;
      m[3] = py - m[1] * px - m[0] * py;
      if (j > 1) {
        const parent = bones[Math.min(j - 1, 3)];
        m[2] += (parent[0] - 1) * px - parent[1] * py + parent[2];
        m[3] += parent[1] * px + (parent[0] - 1) * py + parent[3];
      }
    }
    for (let i = 0; i < weights.length; i++) {
      const a = bones[joints[i * 2]], b = bones[joints[i * 2 + 1]], w = weights[i], k = i * 3;
      const c = a[0] * (1 - w) + b[0] * w, sn = a[1] * (1 - w) + b[1] * w;
      pos[k] = tree.pos[k] * c - tree.pos[k + 1] * sn + a[2] * (1 - w) + b[2] * w;
      pos[k + 1] = tree.pos[k] * sn + tree.pos[k + 1] * c + a[3] * (1 - w) + b[3] * w;
      norms[k] = tree.norm[k] * c - tree.norm[k + 1] * sn;
      norms[k + 1] = tree.norm[k] * sn + tree.norm[k + 1] * c;
    }
    updateMeshPositions(s.engine, mesh, pos);
    updateMeshNormals(s.engine, mesh, norms);
  };
}

export function beach(s: Studio) {
  const rand = seeded(12345), sand = new Shape(), jungle = new Shape();
  const tick = [horizon(s), caldera(s)];
  sand.oval([0, -1.48, 0], [20, 1.36, 16], 0xffda91, 0.64, 80);
  for (let i = 0; i < 3200; i++) {
    const x = 34 * rand() - 17, z = 26 * rand() - 13;
    if ((Math.abs(x) < 10 && Math.abs(z) < 5.6) || Math.hypot(x * 0.8, z) > 13.4) continue;
    const y = -0.104 - 0.42 * ((Math.abs(x) / 20) ** 3.125 + (Math.abs(z) / 16) ** 3.125);
    const r = rand() ** 3 * 0.11 + 0.02;
    sand.tri([x - r, y, z], [x, y + 0.01, z + r * 0.6], [x + r, y, z], rand() < 0.55 ? 0xe9b66d : 0xffefbd);
  }
  s.mesh('Sunbleached sand', sand, s.matte, undefined, false);

  const palms = [[-12, 6, 7.1, 1.3], [-8, 10, 5.4, 1.8], [-13, -2, 5, -1.5],
    [12.5, 6.6, 6.4, -1.4], [14, 1, 5, 1], [5.2, 11.8, 4.6, -0.9], [8.6, 10.8, 4.1, 1.1],
    [-13.7, -6, 4, -1.1], [13.5, -7, 3.9, 1.2], [-5.6, 12, 4.35, 0.65]];
  for (const [x, z, h, lean] of palms) tick.push(palm(s, x, z, h, lean, rand() * 1e6));

  function plant(base: V, size: number) {
    const colors = [0x0b8764, 0x13b979, 0x86cf37, 0x4eb938, 0x129a7c];
    for (let j = 0; j < 12; j++) {
      const a = j * 2.41, length = size * (0.5 + rand() * 0.72);
      const c = colors[Math.floor(rand() * colors.length)];
      const tip = add(base, radial(a, length * 0.8, length * (0.4 + rand())));
      const mid = add(mul(add(tip, base), 0.5), [0, length * 0.25, 0]);
      const side = mul(unit(cross([0, 1, 0], sub(tip, base))), length * 0.22);
      const ridge = add(mid, [0, size * 0.1, 0]);
      jungle.quad(base, ridge, tip, add(mid, side), c);
      jungle.quad(base, sub(mid, side), tip, ridge, c + 0x102006);
    }
    if (rand() > 0.45) {
      const p = add(base, [0, size * 0.94, 0]);
      for (let k = 0; k < 5; k++) jungle.oval(add(p, radial(k * TAU / 5, 0.13, 0)),
        [0.13, 0.09, 0.13], 0xff4059, 1, 6);
      jungle.oval(add(p, [0, 0.07, 0]), [0.08, 0.08, 0.08], 0xffcd22, 1, 6);
    }
  }
  for (const [x, z] of [...palms, [-10, 8], [10, 9], [-5, -8.5], [6.7, -8.5], [-3.4, 10.4], [3.6, 10.5]]) {
    for (let j = 0; j < 6; j++) {
      const r = (0.22 + rand() ** 2 * 1.14) * (Math.abs(x) < 5 ? 0.42 : 1);
      jungle.oval([x + rand() * 2.3 - 1.15, -0.24, z + rand() - 0.5],
        [r * 1.32, r, r * 0.88], [0x465873, 0x776379, 0x576687][j % 3], 0.7, 7, rand() - 0.5);
      plant([x + rand() * 3.2 - 1.6, -0.34, z + rand() * 2.6 - 1.3], 0.62 + rand() * 0.74);
    }
  }
  s.mesh('Basalt, bromeliads and hibiscus', jungle);
  const sails = new Shape();
  for (const [x, z, c] of [[-13, 31, 0xff6944], [15, 37, 0xffba22], [-5, 42, 0xff4269]]) {
    sails.oval([x, -0.38, z], [1.5, 0.22, 0.4], 0xffffff, 0.73, 9);
    sails.tri([x, 0, z], [x, 3.5, z], [x + 1.28, 0, z], 0xfff7e2);
    sails.tri([x - 1.4, 0.1, z], [x - 0.12, 3.4, z], [x - 0.12, 0.1, z], c);
  }
  s.mesh('Regatta', sails, s.matte, undefined, false);
  return (t: number) => tick.forEach(fn => fn(t));
}
