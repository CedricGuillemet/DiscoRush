export const END = 10, WALL = 5.5, RED = 1.65, RADIUS = 0.36;
export const HOLD = 2.2, SET_TIME = 30, STEP = 1 / 120;
export const DASH_TIME = 0.16, DASH_COOLDOWN = 0.72;
const LIMIT = WALL - RADIUS;
export type Side = 0 | 1;
export type Shot = 'drive' | 'lob';
export type Input = { x: number; z: number; shot?: Shot; dash?: boolean };
export type Cue = Shot | 'catch' | 'bank' | 'dash' | 'goal' | 'set' | 'ready';
export type Impact = {
  kind: 'bank' | 'catch' | 'goal' | 'drop';
  x: number; y: number; z: number; side: Side;
};
type CueHandler = (cue: Cue, impact?: Impact) => void;
type Phase = 'serve' | 'live' | 'break' | 'over';
const rival = (s: Side) => s === 0 ? 1 : 0;
const dir = (s: Side) => s === 0 ? 1 : -1;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const athlete = (s: Side) => ({
  x: -dir(s) * 6.4, z: 0, vx: 0, vz: 0, dash: 0, cooldown: 0, swing: 0, throwYaw: 0, catch: 0,
  dashFrom: null as { x: number; z: number } | null
});

export function reflect(z: number) {
  const period = 4 * LIMIT;
  return LIMIT - Math.abs(((z + LIMIT) % period + period) % period - 2 * LIMIT);
}

export function lobTarget(input: Input) {
  return { x: 5.65 + 3.2 * input.x, z: input.z * 4.45 };
}

export function driveStart(p: ReturnType<typeof athlete>, side: Side) {
  const speed = Math.hypot(p.vx, p.vz);
  const vx = speed ? p.vx / speed : dir(side), vz = speed ? p.vz / speed : 0;
  const x = clamp(p.x + vx * 0.78, -END + RADIUS, END - RADIUS);
  const z = clamp(p.z + vz * 0.78, -LIMIT, LIMIT);
  return { x, y: 1.05, z, vx, vz, from: side };
}

// The guide walks this same path at unit speed. A step spans at most one rail.
export function advanceDrive(d: ReturnType<typeof driveStart>, dt: number, cue?: CueHandler) {
  const line = Math.sign(d.vx) * END, rail = Math.sign(d.vz) * LIMIT;
  const toGoal = d.vx ? (line - d.x) / d.vx : Infinity;
  const toRail = d.vz ? (rail - d.z) / d.vz : Infinity;
  let travel = Math.min(dt, toGoal);
  if (toRail <= travel) {
    d.x += d.vx * toRail;
    d.z = rail;
    travel -= toRail;
    cue?.('bank', { kind: 'bank', side: d.from, x: d.x, y: d.y, z: Math.sign(rail) * WALL });
    if (!d.vx) {
      // A purely sideways shot leaves its first rail at 45 degrees toward the rival.
      d.vz *= Math.SQRT1_2;
      d.vx = dir(d.from) * Math.abs(d.vz);
    }
    d.vz *= -1;
  }
  d.x = toGoal <= dt ? line : d.x + d.vx * travel;
  d.z += d.vz * travel;
}

export class Match {
  players = [athlete(0), athlete(1)];
  score = [0, 0];
  sets = [0, 0];
  time = SET_TIME;
  phase: Phase = 'serve';
  holder: Side | null = 0;
  held = 0;
  rally = 0;
  disc = {
    x: -5.6, y: 1.05, z: 0, vx: 0, vz: 0, from: 0 as Side, kind: 'drive' as Shot,
    tx: 0, tz: 0, elapsed: 0, duration: 0
  };
  scorer: Side = 0;
  points = 0;
  setEnded = false;
  cut = 0;
  private react = 0;
  private returnDelay = 0;
  private run?: { kind: Shot; x: number; z: number };
  private error = 0;
  private random: () => number;
  private cue: CueHandler;

  constructor(cue: CueHandler = () => {}, random = Math.random) {
    this.cue = cue;
    this.random = random;
  }

  private serve(side: Side) {
    this.players = [athlete(0), athlete(1)];
    this.phase = 'serve';
    this.setEnded = false;
    this.points = 0;
    this.rally = this.held = 0;
    this.holder = side;
    this.run = undefined;
    this.returnDelay = 1.15;
    this.disc.x = this.players[side].x + dir(side) * 0.8;
    this.disc.y = 1.05;
    this.disc.z = 0;
    this.cue('ready');
  }

  private award(side: Side, points: number) {
    this.score[side] += points;
    this.scorer = side;
    this.points = points;
    this.holder = null;
    this.phase = 'break';
    this.cut = 0;
    this.setEnded = this.time <= 0 || this.score[side] >= 12;
    if (this.setEnded) this.sets[side]++;
    const { x, y, z } = this.disc;
    this.cue(this.setEnded ? 'set' : 'goal', points ? {
      kind: points === 2 ? 'drop' : 'goal', side, x, y, z
    } : undefined);
  }

  private launch(side: Side, lob?: ReturnType<typeof lobTarget>) {
    const p = this.players[side], d = this.disc;
    p.swing = 0.36;
    Object.assign(d, driveStart(p, side));
    d.elapsed = 0;
    d.kind = lob ? 'lob' : 'drive';
    if (!lob) {
      const speed = 15.8 + Math.min(this.rally * 1.25, 10);
      d.vx *= speed;
      d.vz *= speed;
    } else {
      d.tx = lob.x;
      d.tz = lob.z;
      d.duration = 0.86 + Math.abs(d.tx - d.x) * 0.031;
      d.vx = (d.tx - d.x) / d.duration;
      d.vz = (d.tz - d.z) / d.duration;
    }
    p.throwYaw = Math.atan2(-d.vx, -d.vz);
    this.phase = 'live';
    this.holder = null;
    this.rally++;
    this.react = 0.13 + 0.13 * this.random();
    this.error = (this.random() - 0.5) * 1.45;
    this.cue(d.kind);
  }

  private move(side: Side, x: number, z: number, dash: boolean, dt: number) {
    const p = this.players[side];
    const length = Math.max(1, Math.hypot(x, z));
    if (dash && this.holder !== side && !p.cooldown) {
      p.dashFrom = { x: p.x, z: p.z };
      p.dash = DASH_TIME;
      p.cooldown = DASH_COOLDOWN;
      p.vx = (x || z ? x / length : dir(side)) * 19;
      p.vz = z / length * 19;
      this.cue('dash');
    }
    if (!p.dash) {
      const speed = side === 0 ? 8.5 : this.holder === 1 ? 3.2 : 5.35;
      p.vx = speed * x / length;
      p.vz = speed * z / length;
    }
    const nextX = -dir(side) * clamp(-dir(side) * (p.x + p.vx * dt), 0.68, END - 0.63);
    const nextZ = clamp(p.z + p.vz * dt, -WALL + 0.58, WALL - 0.58);
    if (nextX === p.x) p.vx = 0;
    if (nextZ === p.z) p.vz = 0;
    p.x = nextX;
    p.z = nextZ;
  }

  private cpu(dt: number) {
    const p = this.players[1], d = this.disc;
    if (this.holder === 1) {
      if (!this.run) {
        const z = this.players[0].z;
        const sign = Math.abs(z) < 0.65 ? (this.random() < 0.5 ? 1 : -1) : -Math.sign(z);
        const bank = this.random() < 0.36 && p.z * sign < 2.5;
        const lane = sign * (1.15 + this.random() * 3.4);
        this.run = this.random() < 0.22
          ? { kind: 'lob', x: this.players[0].x < -5 ? -2.75 : -8.6, z: sign * 3.8 }
          : { kind: 'drive', x: -END, z: bank ? sign * 2 * LIMIT - lane : lane };
      }
      this.move(1, this.run.x - p.x, this.run.z - p.z, false, dt);
      if (this.held >= this.returnDelay) {
        this.launch(1, this.run.kind === 'lob' ? this.run : undefined);
        this.run = undefined;
      }
      return;
    }
    let x = 6.8, z = 0;
    if (this.holder === null && d.from === 0 && this.react <= 0) {
      if (d.kind === 'lob') {
        x = d.tx;
        z = d.tz + this.error;
      } else if (d.vx > 0) {
        x = clamp(Math.max(p.x, d.x + 0.5), 5.4, 8.8);
        const lookAhead = clamp((x - d.x) / d.vx, 0, 0.32);
        z = reflect(d.z + d.vz * lookAhead) + this.error;
      }
    }
    this.move(1, (x - p.x) * 5, (z - p.z) * 5, false, dt);
  }

  private flight(dt: number) {
    const d = this.disc, side = rival(d.from), p = this.players[side];
    d.elapsed += dt;
    if (d.kind === 'lob') {
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      const t = Math.min(d.elapsed / d.duration, 1);
      if (t === 1) { d.x = d.tx; d.z = d.tz; }
      d.y = 1.05 * (1 - t) + 0.12 * t + 15 * t * (1 - t);
    } else {
      const sideways = !d.vx;
      advanceDrive(d, dt, this.cue);
      if (sideways && d.vx) d.elapsed = 0; // Restart the trail after the angled deflection.
    }
    if (d.y < 1.8 && Math.hypot(d.x - p.x, d.z - p.z) < (p.dash ? 1.48 : 1.14)) {
      this.holder = side;
      this.held = 0;
      p.catch = 0.22;
      p.dashFrom = null;
      p.vx = p.vz = p.dash = 0;
      this.returnDelay = 0.38 + this.random() * 0.41;
      this.cue('catch', { kind: 'catch', side, x: d.x, y: d.y, z: d.z });
    } else if (d.kind === 'lob' && d.elapsed >= d.duration) {
      this.award(d.from, 2);
    } else if (Math.abs(d.x) >= END) {
      this.award(d.x > 0 ? 0 : 1, Math.abs(d.z) < RED ? 5 : 3);
    }
  }

  step(input: Input, dt: number) {
    if (this.phase === 'over') return;
    if (this.phase === 'break') {
      this.cut += dt;
      if (this.cut >= (this.setEnded ? 3.1 : 2.5)) {
        if (this.sets[this.scorer] === 2) {
          this.phase = 'over';
          return;
        }
        if (this.setEnded) {
          this.time = SET_TIME;
          this.score = [0, 0];
        }
        this.serve(rival(this.scorer));
      }
      return;
    }
    if (this.phase === 'live') {
      this.time = Math.max(0, this.time - dt);
      if (!this.time && this.score[0] !== this.score[1]) {
        this.award(this.score[0] > this.score[1] ? 0 : 1, 0);
        return;
      }
    }
    for (const p of this.players) {
      p.dash = Math.max(0, p.dash - dt);
      p.cooldown = Math.max(0, p.cooldown - dt);
      if (!p.cooldown) p.dashFrom = null;
      p.swing = Math.max(0, p.swing - dt);
      p.catch = Math.max(0, p.catch - dt);
    }
    this.react -= dt;
    this.held += dt;
    this.move(0, input.x, input.z, !!input.dash, dt);
    this.cpu(dt);
    if (this.holder === 0 && (input.shot || (this.phase === 'live' && this.held > HOLD))) {
      this.launch(0, input.shot === 'lob' ? lobTarget(input) : undefined);
    }
    if (this.holder === null) this.flight(dt);
  }
}
