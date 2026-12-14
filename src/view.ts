import {
  addToScene, createFreeCamera, setFog, setMeshVisible, setThinInstances, type SceneNode
} from '@babylonjs/lite';
import { Shape, Studio, TAU, seeded } from './geometry';
import { beach } from './island';
import { court, teams } from './court';
import { disc, players } from './player';
import { advanceDrive, driveStart, END, lobTarget, RED, WALL, reflect, type Match, type Input, type Impact } from './match';
import { impacts, BURST_TIME } from './impact';

function show(node: SceneNode, visible: boolean) {
  if (node.visible !== visible) setMeshVisible(node, visible);
}

function effects(s: Studio) {
  const shape = new Shape();
  shape.oval([0, 0, 0], [0.047, 0.035, 0.047], 0xc8ffff, 1, 8);
  const dots = s.mesh('Drive guide', shape, s.light, undefined, false);
  const count = 72, matrices = new Float32Array(count * 16);
  for (let k = 0; k < matrices.length; k += 16) {
    matrices[k] = matrices[k + 5] = matrices[k + 10] = matrices[k + 15] = 1;
    matrices[k + 13] = 0.075;
  }
  setThinInstances(dots, matrices, count);
  const ring = new Shape();
  for (let i = 0; i < 8; i++) ring.ring([0, 0, 0], 0.73, 0.037, 0xffef59, 6, 0.58, i * TAU / 8);
  const target = s.mesh('Drop zone', ring, s.light, undefined, false);
  const trail = Array.from({ length: 11 }, (_, i) => {
    const segment = new Shape();
    segment.oval([0, 0, 0], [0.24, 0.038, 0.24], i < 5 ? 0xffdb0c : 0xff8126, 1, 10);
    return s.mesh('Slipstream', segment, s.light, undefined, false);
  });
  const marker = new Shape();
  marker.ring([0, 0, 0], 0.26, 0.025, 0xffef59, 24);
  const projection = s.mesh('Lob projection', marker, s.light, undefined, false);
  const surge = new Shape();
  surge.box([0, 1.69, 0], [0.25, 0.056, 1], 0xffffff);
  surge.box([-0.25, 0.025, 0], [0.46, 0.028, 1], 0xfffcbd);
  const flash = s.mesh('Goal lights', surge, s.light, undefined, false);
  const feet = teams.map(c => {
    const marker = new Shape();
    marker.ring([0, 0, 0], 0.82, 0.047, c);
    return s.mesh('Team circle', marker, s.light, undefined, false);
  });
  const rand = seeded(75);
  const confetti = Array.from({ length: 44 }, (_, i) => {
    const piece = new Shape();
    piece.box([0, 0, 0], [0.147, 0.042, 0.07], [0xffc52b, 0x00efd9, 0xff5160, 0xffffff][i % 4]);
    const m = s.mesh('Confetti', piece, s.light, undefined, false);
    return { m, vx: (rand() - 0.5) * 6, vy: rand() * 5 + 3, vz: rand() * 5 - 2 };
  });
  return (g: Match, t: number, input: Input, title: boolean, cut: boolean) => {
    const d = g.disc, goal = lobTarget(input);
    const guiding = !title && g.holder === 0;
    const inFlight = !title && !cut && g.holder === null;
    show(dots, guiding);
    if (guiding) {
      const path = driveStart(g.players[0], 0);
      for (let i = 0; i < count; i++) {
        const visible = Math.abs(path.x) < END;
        if (visible) advanceDrive(path, 0.52 * (i ? 1 : (t * 2.8) % 1));
        matrices[i * 16 + 12] = path.x;
        matrices[i * 16 + 13] = visible ? 0.075 : -5;
        matrices[i * 16 + 14] = path.z;
      }
      setThinInstances(dots, matrices, count);
    }
    show(target, guiding || (inFlight && d.kind === 'lob'));
    target.position.set(guiding ? goal.x : d.tx, 0.08, guiding ? goal.z : d.tz);
    target.rotation.y = t * 2;
    show(projection, inFlight && d.kind === 'lob');
    projection.position.set(d.x, 0.028, d.z);
    trail.forEach((m, i) => {
      const dt = (i + 1) * 0.014;
      show(m, inFlight && d.elapsed > dt);
      const scale = 1 - i / 12, u = d.kind === 'lob' ? (d.elapsed - dt) / d.duration : 0;
      const h = d.kind === 'drive' ? d.y : 1.05 - 0.93 * u + 15 * u * (1 - u);
      m.scaling.set(scale, scale, scale);
      m.position.set(d.x - d.vx * dt, h, reflect(d.z - d.vz * dt));
    });
    feet.forEach((m, i) => {
      show(m, !title && !cut);
      m.position.set(g.players[i].x, 0.06, g.players[i].z);
    });
    const u = g.cut - BURST_TIME, winner = g.players[g.scorer];
    const scoring = cut && g.points >= 3 && u < 0;
    show(flash, scoring);
    if (scoring) {
      const wing = Math.abs(d.z) >= RED;
      const mid = wing ? Math.sign(d.z) * (WALL + RED) / 2 : 0;
      const radius = wing ? (WALL - RED) / 2 : RED;
      const width = Math.min(1, (g.cut + 0.02) * 7, -u * 6);
      flash.position.set(d.x, 0, mid + (d.z - mid) * (1 - width));
      flash.scaling.set(Math.sign(d.x), 1, radius * 2 * width);
    }
    for (const { m, vx, vy, vz } of confetti) {
      const y = 0.7 + u * vy - 4.3 * u * u;
      show(m, cut && u > 0 && y > 0);
      m.position.set(winner.x + u * vx, y, winner.z + u * vz);
      m.rotation.set(vx * u * 4, u * vy * 4, vz * u * 7);
    }
  };
}

export async function createView(s: Studio) {
  const camera = createFreeCamera({ x: 0, y: 2, z: -10 }, { x: 0, y: 1, z: 0 });
  camera.nearPlane = 0.07;
  camera.farPlane = 450;
  addToScene(s.scene, camera);
  setFog(s.scene, { mode: 3, start: 28, end: 208, color: [0.46, 0.8, 1], density: 0.006 });
  const wind = beach(s);
  const arena = court(s);
  const actors = await players(s), puck = disc(s), fx = effects(s), hit = impacts(s);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  s.illuminate();
  return (g: Match, t: number, input: Input, title: boolean, events: readonly Impact[]) => {
    const ratio = innerWidth / innerHeight;
    const cut = !title && (g.phase === 'break' || g.phase === 'over');
    const cinema = cut && g.cut >= BURST_TIME;
    const shake = hit(events, t, title || cinema || g.phase === 'serve');
    const d = g.disc;
    const winner = g.players[g.scorer];
    show(arena, !title);
    if (title) {
      camera.fov = 0.855;
      const portrait = ratio <= 0.8;
      const distance = portrait ? Math.max(7.6, 4.35 / ratio) : Math.max(4.48, 7.28 / ratio);
      const cx = portrait ? 0.86 : 1.48 - Math.min(2.35, distance * ratio * 0.214);
      camera.position.set(cx + Math.sin(t * 0.28) * 0.09, 1.59 + Math.sin(t * 0.47) * 0.044, 10.1 - distance);
      camera.target.set(cx, portrait ? 1.39 + 0.076 * distance : 1.39, 10.1);
    } else if (cinema && g.setEnded && g.cut > 1.65) {
      const distance = Math.max(20, 29 / ratio);
      camera.fov = 0.91;
      camera.position.set(Math.sin(t * 0.46) * 4, 5.2 + 0.6 * g.cut, -distance);
      camera.target.set(0, 2.65, 0);
    } else if (cinema) {
      const wide = g.setEnded || g.phase === 'over';
      const side = g.scorer === 0 ? -1 : 1;
      const x = winner.x - (wide ? side * 0.62 : 0);
      const drift = Math.sin(t * 0.8);
      const dist = (wide ? 5.6 : 4.87) * Math.max(1, 1.2 / ratio);
      camera.fov = 0.82;
      const lift = Math.max(0, -winner.z - 2.65) * 0.82;
      camera.position.set(x - side * (1.22 + lift) + drift * 0.83, 1.24 + g.cut * 0.29 + lift, winner.z - dist);
      camera.target.set(x, 1.27, winner.z);
    } else {
      camera.fov = 0.642;
      // Ease into the zoom so the first recoil isn't lost in the pan.
      const focus = cut && g.points && !reduced.matches ? g.cut / BURST_TIME : 0;
      const push = focus * focus * (3 - 2 * focus);
      const dist = Math.max(22.9, 3.9 + 37.45 / ratio) * (1 - 0.18 * push);
      // Translate both ends of the camera in its view plane, even during the scoring zoom.
      const span = reduced.matches ? 0 : 2 * dist * Math.tan(camera.fov / 2) * Math.min(1, ratio);
      const x = d.x * 0.42 * push + shake.x * span;
      const y = shake.y * span * 0.525, z = d.z * 0.48 * push + shake.y * span * 0.851;
      camera.position.set(x, y + dist * 0.851, z - dist * 0.525);
      camera.target.set(x, y + 0.12, z - 0.18);
    }
    wind(t);
    actors.forEach((actor, i) => {
      show(actor.root, !title || !i);
      actor.pose(g, t, title, cinema);
    });
    show(puck, !cut || (!cinema && g.points > 0));
    const size = title ? 1.33 : 1;
    puck.scaling.set(size, size, size);
    if (title) {
      const [px, py, pz] = actors[0].palm;
      puck.position.set(px, py + 0.09, pz);
      puck.rotation.set(-0.36, 1.8 * t, -0.14);
    } else if (g.holder !== null) {
      const p = g.players[g.holder];
      const reach = Math.min(g.held / 0.1, 1);
      const pull = p.catch ? (1 - reach) ** 2 : 0;
      const { x, y, z } = driveStart(p, g.holder);
      puck.position.set(x + (d.x - x) * pull, y + (d.y - y) * pull, z + (d.z - z) * pull);
      puck.rotation.set(0, 2 * t, pull * 0.4);
    } else {
      puck.position.set(d.x, d.y, d.z);
      puck.rotation.set(0, t * 19, d.kind === 'lob' ? -0.23 * Math.sin(d.elapsed * 5) : 0.08);
    }
    fx(g, t, input, title, cut);
  };
}
