// Quaternion/matrix helpers and a Verlet spring chain for dynamic hair bones.
export type V3 = [number, number, number];
export type Q = [number, number, number, number];
export type M4 = Float64Array;

export const IDENTITY: Q = [0, 0, 0, 1];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => scale(a, 1 / (len(a) || 1));

export function qmul(a: Q, b: Q): Q {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
}
export const qconj = (a: Q): Q => [-a[0], -a[1], -a[2], a[3]];
export function qrot(q: Q, v: V3): V3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
/** Shortest rotation taking unit vector a onto unit vector b. */
export function qbetween(a: V3, b: V3): Q {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (d < -0.99999) {
    const axis = unit(Math.abs(a[0]) < 0.9 ? [0, -a[2], a[1]] : [a[2], 0, -a[0]]);
    return [axis[0], axis[1], axis[2], 0];
  }
  const c: Q = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + d];
  const n = Math.hypot(...c);
  return [c[0] / n, c[1] / n, c[2] / n, c[3] / n];
}

/** Column-major affine matrix from translation, rotation and scale. */
export function trs(p: V3, q: Q, s: V3): M4 {
  const [x, y, z, w] = q;
  const m = new Float64Array(16);
  m[0] = (1 - 2 * (y * y + z * z)) * s[0]; m[1] = 2 * (x * y + z * w) * s[0]; m[2] = 2 * (x * z - y * w) * s[0];
  m[4] = 2 * (x * y - z * w) * s[1]; m[5] = (1 - 2 * (x * x + z * z)) * s[1]; m[6] = 2 * (y * z + x * w) * s[1];
  m[8] = 2 * (x * z + y * w) * s[2]; m[9] = 2 * (y * z - x * w) * s[2]; m[10] = (1 - 2 * (x * x + y * y)) * s[2];
  m[12] = p[0]; m[13] = p[1]; m[14] = p[2]; m[15] = 1;
  return m;
}
export function mmul(a: M4, b: M4): M4 {
  const m = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    m[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return m;
}
export const point = (m: M4, v: V3): V3 => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]
];
export function invert(m: M4): M4 {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const inv = 1 / (a * A + b * B + c * C);
  const r = new Float64Array(16);
  r[0] = A * inv; r[1] = (c * h - b * i) * inv; r[2] = (b * f - c * e) * inv;
  r[4] = B * inv; r[5] = (a * i - c * g) * inv; r[6] = (c * d - a * f) * inv;
  r[8] = C * inv; r[9] = (b * g - a * h) * inv; r[10] = (a * e - b * d) * inv;
  const t = point(r, [m[12], m[13], m[14]]);
  r[12] = -t[0]; r[13] = -t[1]; r[14] = -t[2]; r[15] = 1;
  return r;
}

export type SpringBone = { pos: V3; rot: Q; length: number; stiffness: number };
export type Collider = { center: V3; radius: number };

const GRAVITY: V3 = [0, -4, 0];
const DRAG = 0.22;
/** Largest angle (radians) a hair bone may swing away from its rest direction. */
const MAX_BEND = 0.5;

/**
 * Point-mass spring chain. One particle sits at each bone tail; particles are solved from the
 * root outward so every bone starts at its (simulated) parent's tail and keeps its length.
 * Each particle is pulled toward the tail its bone would have with its rest rotation
 * relative to the simulated parent, so the chain settles back into its authored shape.
 */
export class SpringChain {
  private tips: { p: V3; prev: V3 }[] = [];
  constructor(readonly bones: SpringBone[]) {}

  reset() { this.tips.length = 0; }

  /**
   * Advance the chain and return each bone's local rotation.
   * @param parentPos Posed model-space position of the bone the chain hangs from.
   * @param parentRot Posed model-space rotation of that bone.
   * @param world Model-to-world matrix. The simulation runs in world space so root motion swings the hair.
   */
  step(dt: number, parentPos: V3, parentRot: Q, world: M4, toModel: M4, collider: Collider, wind: V3): Q[] {
    const reset = this.tips.length !== this.bones.length;
    const worldScale = Math.hypot(world[0], world[1], world[2]);
    const frames = Math.min(dt * 60, 2);
    const center = point(world, collider.center), radius = collider.radius * worldScale;
    const out: Q[] = [];
    let rot = parentRot, head = add(parentPos, qrot(parentRot, this.bones[0].pos));
    this.bones.forEach((bone, k) => {
      const rest = qmul(rot, bone.rot);
      const axis = qrot(rest, [0, 1, 0]);
      const headW = point(world, head);
      const goal = point(world, add(head, scale(axis, bone.length)));
      const lengthW = bone.length * worldScale;
      if (reset) this.tips[k] = { p: goal, prev: goal };
      const tip = this.tips[k];
      if (dt > 0 && !reset) {
        const velocity = scale(sub(tip.p, tip.prev), 1 - DRAG);
        tip.prev = tip.p;
        const force = add(GRAVITY, wind);
        let p = add(add(tip.p, velocity), scale(sub(goal, tip.p), Math.min(1, bone.stiffness * frames)));
        p = add(p, scale(force, dt * dt));
        const away = sub(p, center), d = len(away);
        if (d < radius) p = add(center, scale(away, radius / (d || 1)));
        const restDir = unit(sub(goal, headW));
        let dir = unit(sub(p, headW));
        const cos = Math.max(-1, Math.min(1, dir[0] * restDir[0] + dir[1] * restDir[1] + dir[2] * restDir[2]));
        const angle = Math.acos(cos);
        if (angle > MAX_BEND) {
          // Slerp from the rest direction toward the swing, stopping at the bend limit.
          const sin = Math.sin(angle), t = MAX_BEND / angle;
          const a = Math.sin((1 - t) * angle) / sin, b = Math.sin(t * angle) / sin;
          dir = unit(add(scale(restDir, a), scale(dir, b)));
        }
        tip.p = add(headW, scale(dir, lengthW));
      }
      const tail = point(toModel, tip.p);
      const bent = qmul(qbetween(axis, unit(sub(tail, head))), rest);
      out.push(qmul(qconj(rot), bent));
      rot = bent;
      head = add(head, qrot(bent, [0, bone.length, 0]));
    });
    return out;
  }
}
