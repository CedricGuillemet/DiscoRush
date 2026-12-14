import { createShaderMaterial, setMeshVisible, setShaderFloat, setShaderVector3 } from '@babylonjs/lite';
import { Shape, Studio, TAU, type V } from './geometry';
import type { Impact } from './match';

export const BURST_TIME = 0.56;

// Camera-facing bursts: concentric waves, tapered rays and star particles
// share one quad so a high-speed bank and a catch can overlap cheaply.
const vertexSource = `
  struct Out { @builtin(position) clip: vec4f, @location(0) local: vec2f }
  @vertex fn mainVertex(i: VertexInput) -> Out {
    return Out(shaderSystem.worldViewProjection * vec4f(i.position, 1.), i.position.xz);
  }`;
const fragmentSource = `
  fn hash(x: f32) -> f32 { return fract(sin(x*73.13)*7351.55); }
  fn wave(d:f32, radius:f32, w:f32) -> f32 {
    return 1. - smoothstep(w, w+.012, abs(d-radius));
  }
  @fragment fn mainFragment(@location(0) p: vec2f) -> @location(0) vec4f {
    let t = shaderUniforms.age;
    let tint = shaderUniforms.tint;
    let score = shaderUniforms.score;
    let catching = shaderUniforms.catchIn;
    let d = length(p);
    let angle = atan2(p.y, p.x);
    let f = 1. - t;
    let u = 1. - f*f;
    let a = mix(u, 1. - u, catching);
    let radius = .12 + .51 * a;
    let band = wave(d, radius, (.018+.011*score)*f);
    let sweep = wave(d, radius*.77, .009*f) * (.55+.45*sin(angle*5.+t*12.));
    let aura = exp(-abs(d-radius)*17.) * .52 + exp(-d*4.) * f;
    let spokes = (angle/6.2831853 + .5) * (11. + 6.*score);
    let seed = floor(spokes);
    let span = .44 + hash(seed)*.52;
    let mid = span * (.22+.71*a);
    let along = abs(d-mid) / ((.26+.17*score)*f+.024);
    let across = abs(fract(spokes)-.5) * (3.4 + 7.*d);
    let inward = 1.-smoothstep(.0,.4,p.y*shaderUniforms.rail);
    let ray = (1.-smoothstep(.78,1.,across+along))*inward;
    let sparkCount = 12.+12.*score;
    let sector = floor((angle/6.2831853+.5)*sparkCount);
    let theta = ((sector+.5)/sparkCount-.5)*6.2831853;
    let particle = vec2f(cos(theta),sin(theta))*(.24 + u*(.36+.32*hash(sector+7.)));
    let q = abs(p-particle);
    let star = (1.-smoothstep(.21,.29,(sqrt(q.x)+sqrt(q.y)) / (.44+f))) * inward;
    let flash = exp(-d*d*13.) * pow(f,5.) * (1.8+score);
    let flare = score * exp(-abs(p.y)*39.-abs(p.x)*3.6) * f*f * 3.;
    let energy = (band+sweep*.68+ray+star)*min(1.,f*3.7);
    let shards = mix(tint, vec3f(1.,.72,.04), ray*score*step(.6,hash(seed+8.)));
    let light = mix(shards,vec3f(1.,.99,.81),min(1.,star+band*.72+flash));
    let glow = tint*aura*f + vec3f(1.,.97,.74)*flare;
    return vec4f(light*(energy+flash) + glow, min(1.,energy)*.86);
  }`;

function burst(s: Studio) {
  const m = createShaderMaterial({
    name: 'Impact', vertexSource, fragmentSource, attributes: ['position'],
    uniforms: ['worldViewProjection', { name: 'tint', type: 'vec3<f32>' },
      { name: 'age', type: 'f32' }, { name: 'score', type: 'f32' }, { name: 'catchIn', type: 'f32' },
      { name: 'rail', type: 'f32' }],
    needAlphaBlending: true, depthWrite: false, depthCompare: 'always', backFaceCulling: false,
    // Keep the halo additive, but let the bright shards read against white sand.
    blend: {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'zero', dstFactor: 'one' }
    }
  });
  const face = new Shape();
  face.quad([-1, 0, -1], [-1, 0, 1], [1, 0, 1], [1, 0, -1], 0xffffff);
  const mesh = s.mesh('Impact wave', face, m, undefined, false);
  mesh.rotation.x = -0.55;
  mesh.receiveShadows = false;
  let birth = -1, duration = 0, strength = 0, vertical = false;
  return {
    start({ x, y, z, side, kind }: Impact, time: number) {
      const score = kind === 'goal' || kind === 'drop';
      const caught = kind === 'catch';
      const size = score ? (kind === 'goal' ? 3.94 : 3.12) : caught ? 1.56 : 2.02;
      const team: V = side ? [1, 0.16, 0.075] : [0.015, 0.96, 1];
      const tint: V = kind === 'bank' ? [1, 0.61, 0.025] : kind === 'drop' ? [1, 0.34, 0.055] : team;
      duration = score ? BURST_TIME : caught ? 0.25 : 0.31;
      vertical = kind === 'bank' || kind === 'drop';
      const amplitude = kind === 'goal' ? 0.026 : caught ? 0.002 : 0.013;
      strength = (vertical ? z : x) < 0 ? -amplitude : amplitude;
      birth = time;
      mesh.position.set(x, y, z);
      mesh.scaling.set(size, size, size);
      setShaderVector3(m, 'tint', tint);
      setShaderFloat(m, 'score', Number(score));
      setShaderFloat(m, 'catchIn', Number(caught));
      setShaderFloat(m, 'rail', kind === 'bank' ? Math.sign(z) : 0);
    },
    update(time: number, clear: boolean, shake: { x: number; y: number }) {
      if (clear) birth = -1;
      const age = time - birth;
      const visible = age < duration;
      if (mesh.visible !== visible) setMeshVisible(mesh, visible);
      if (!visible) return;
      const progress = age / duration;
      setShaderFloat(m, 'age', progress);
      // Recoil along the contact normal, with a slower sideways wobble.
      const phase = age * TAU * (vertical ? 14 : 11);
      const envelope = strength * (1 - progress) ** 2;
      const recoil = envelope * Math.cos(phase);
      const wobble = envelope * 0.62 * Math.sin(phase * 0.73);
      shake.x += vertical ? wobble : recoil;
      shake.y += vertical ? recoil : wobble;
    }
  };
}

export function impacts(s: Studio) {
  const pool = [burst(s), burst(s), burst(s)];
  const shake = { x: 0, y: 0 };
  let next = 0;
  return (events: readonly Impact[], time: number, clear: boolean) => {
    for (const event of events) {
      pool[next].start(event, time);
      next = (next + 1) % pool.length;
    }
    shake.x = shake.y = 0;
    for (const effect of pool) effect.update(time, clear, shake);
    return shake;
  };
}
