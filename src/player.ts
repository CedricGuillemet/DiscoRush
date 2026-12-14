import {
  addToScene, bakeSkeleton, createTransformNode, enableBoneControl, eulerXYZToQuatTuple,
  getBoneByName, loadGltf, setBonePoseDeferred, setMeshVisible, type Mesh, type SceneNode
} from '@babylonjs/lite';
import beachside from '../assets/Beachside.glb';
import { Shape, Studio, TAU } from './geometry';
import { teams } from './court';
import { DASH_COOLDOWN, DASH_TIME, driveStart, type Match, type Side } from './match';

const ink = 0x1c1c3e, white = 0xfff9ed;

export function disc(s: Studio) {
  const rim = new Shape(), inlay = new Shape();
  rim.rod([0, -0.055, 0], [0, 0.025, 0], 0.38, 0xff7205, 0.375, 56);
  rim.ring([0, 0.015, 0], 0.352, 0.054, 0xffdc08);
  rim.oval([0, 0.042, 0], [0.354, 0.052, 0.354], 0xffea18, 0.78, 36);
  rim.ring([0, 0.082, 0], 0.218, 0.014, 0xff8b08);
  rim.rod([0, 0.09, 0], [0, 0.098, 0], 0.135, ink, 0.13, 32);
  for (let i = 0; i < 3; i++) rim.ring([0, 0.069, 0], 0.28, 0.014, ink, 10, 1.35, i * TAU / 3);
  inlay.ring([0, -0.024, 0], 0.394, 0.014, 0xfffbd4);
  inlay.ring([0, 0.099, 0], 0.089, 0.017, 0x5afff7);
  const root = createTransformNode('Solar disc');
  s.mesh('Carbon rim', rim, s.gloss, root);
  s.mesh('Flight light', inlay, s.light, root, false);
  addToScene(s.scene, root);
  return root;
}

function dashTrail(s: Studio, color: number) {
  const lines = new Shape();
  for (const k of [-1, 1]) {
    for (let j = 0; j < 3; j++) {
      const x = k * (0.21 + j * 0.18), y = 0.43 - j * 0.13;
      const end = 1 - 0.14 * j + k * 0.04;
      lines.tri([x - 0.075, y, 0.04], [x + 0.075, y, 0.04], [x * 1.21, 0.09, end], color);
      lines.tri([x - 0.032, y + 0.02, 0], [x + 0.032, y + 0.02, 0], [x * 1.15, 0.18, end * 0.7], white);
      lines.oval([x * 1.25, 0.11, end + 0.07], [0.05, 0.035, 0.03], j === 1 ? white : color, 1, 6);
    }
  }
  return s.mesh('Dash streaks', lines, s.light, undefined, false);
}

export function players(s: Studio) {
  enableBoneControl();
  return Promise.all([player(s, 0), player(s, 1)]);
}

async function player(s: Studio, side: Side) {
  const asset = await loadGltf(s.engine, beachside.buffer);
  const model = asset.entities[0];
  if (!model || !('children' in model) || !asset.skeletons?.[0]) throw new Error('Missing Beachside character rig.');
  const [skeleton] = asset.skeletons;
  const root = createTransformNode(side ? 'Koa' : 'Pip');
  model.rotation.y = Math.PI; // Turn the imported +Z T-pose toward the court's local -Z.
  root.children.push(model);
  const nodes = new Map<string, SceneNode>();
  function collect(node: SceneNode) {
    nodes.set(node.name, node);
    node.children.forEach(collect);
  }
  collect(model);
  const mesh = [...nodes.values()].find((n): n is Mesh => 'material' in n && 'skeleton' in n);
  if (!mesh?.skeleton) throw new Error('Beachside mesh is not skinned.');
  mesh.receiveShadows = true;
  s.casters.push(mesh);
  addToScene(s.scene, root);

  // All joints have identity bind rotations. Keep their local offsets, then upload one pose per frame.
  function joint(name: string) {
    const bone = getBoneByName(skeleton, name), rest = nodes.get(name)?.position;
    if (!bone || !rest) throw new Error(`Missing Beachside joint: ${name}`);
    return (x: number, y = 0, z = 0) => {
      setBonePoseDeferred(skeleton, bone, rest.x, rest.y, rest.z, ...eulerXYZToQuatTuple(x, y, z));
    };
  }
  const hips = joint('Hips'), spine = joint('Spine'), head = joint('Head');
  const limbs = (['R', 'L'] as const).map(suffix => ({
    k: suffix === 'L' ? 1 : -1,
    thigh: joint(`Thigh.${suffix}`), shin: joint(`Shin.${suffix}`), foot: joint(`Foot.${suffix}`),
    arm: joint(`UpperArm.${suffix}`), forearm: joint(`Forearm.${suffix}`), hand: joint(`Hand.${suffix}`)
  }));
  const trail = dashTrail(s, teams[side]);
  let trailLength = 0;
  function pose(game: Match, t: number, title: boolean, cut: boolean) {
    const p = game.players[side], sign = side ? -1 : 1;
    const hero = title && side === 0, win = cut && side === game.scorer;
    const age = DASH_COOLDOWN - p.cooldown;
    const fade = !title && !cut && game.phase !== 'break' && p.dashFrom
      ? Math.max(0, Math.min(1, 1 - (age - DASH_TIME) / 0.16)) : 0;
    const lunge = Math.min(1, 0.35 + age * 18) * fade;
    const land = fade * Math.max(0, 1 - Math.abs(age - DASH_TIME) / 0.115);
    if (p.dash && p.dashFrom) {
      const dx = p.dashFrom.x - p.x, dz = p.dashFrom.z - p.z;
      trailLength = Math.hypot(dx, dz);
      trail.rotation.y = trailLength ? Math.atan2(dx, dz) : Math.atan2(-p.vx, -p.vz);
      trail.position.set(p.x, 0, p.z);
    }
    const visible = fade > 0 && trailLength > 0.1;
    if (trail.visible !== visible) setMeshVisible(trail, visible);
    if (visible) trail.scaling.set(fade, fade, trailLength * fade);
    if (title && !hero) return;
    const stride = hero || cut ? 0 : (1 - lunge) * Math.min(1, Math.hypot(p.vx, p.vz) / 7);
    const walk = stride * Math.sin(16 * t), breathe = Math.sin(t * 2.9 + side);
    const swing = cut ? 0 : (1 - lunge) * Math.sin(p.swing * Math.PI / 0.36);
    const ready = !cut && game.holder === side;
    const scale = hero ? 1.78 : 1.25;
    const recoil = !hero && ready ? p.catch / 0.22 : 0;
    root.scaling.set(scale, scale, scale);
    root.position.set(hero ? 1.48 : p.x, hero ? -0.254 : 0.023 + Math.abs(walk) * 0.045 +
      (win ? Math.max(0, Math.sin(game.cut * 7 - 3)) * 0.34 : 0), hero ? 10.1 : p.z);
    root.rotation.y = hero ? 0.24 : cut ? -0.21 * sign : -1.32 * sign - p.vz * 0.019 * sign;
    if (!hero && ready) {
      const { vx, vz } = driveStart(p, side);
      root.rotation.y = Math.atan2(-vx, -vz);
    } else if (!title && !cut && p.swing) {
      const turn = p.throwYaw - root.rotation.y;
      root.rotation.y += Math.min(1, p.swing / 0.16) * Math.atan2(Math.sin(turn), Math.cos(turn));
    }
    if (lunge) {
      const turn = trail.rotation.y - root.rotation.y;
      root.rotation.y += lunge * Math.atan2(Math.sin(turn), Math.cos(turn));
      root.position.y += 0.12 * Math.sin(Math.PI * p.dash / DASH_TIME) - 0.1 * land;
    }

    hips(0, -0.105 * walk, 0.035 * walk);
    spine(0.018 * breathe + 0.17 * stride + 0.8 * lunge - 0.23 * recoil,
      0.23 * walk + 0.52 * swing - 0.26 * lunge);
    head(hero ? -0.06 : cut ? -0.13 : -0.32 - 0.49 * lunge,
      hero ? 0.12 + 0.06 * breathe : -0.13 * walk - 0.36 * swing, 0.05 * breathe);
    for (const { k, thigh, shin, foot, arm, forearm, hand } of limbs) {
      const reach = k < 0;
      const hip = -0.1 - k * walk * 0.72 - (reach ? 1.02 : -0.57) * lunge - 0.45 * land;
      const knee = 0.17 + Math.max(0, -k * walk) * 0.86 + 0.58 * lunge + 0.76 * land;
      thigh(hip, 0, k * 0.045);
      shin(knee);
      foot(-0.8 * (hip + knee), k * 0.08);
      if (hero && reach) {
        arm(-0.45, 0.23, 0.64);
        forearm(0, 0.42, -0.7);
        hand(-1.3);
      } else if (hero) {
        arm(-0.13, -0.18, -0.65);
        forearm(-0.68, 0, -1.62);
        hand(0.73, 0, -0.3);
      } else if (win) {
        arm(0, -k * 0.25, k * (0.29 + 0.13 * Math.sin(9 * t)));
        forearm(0, 0, k * 1.05);
        hand(0, 0, k * 0.18 * Math.sin(13 * t));
      } else {
        const lift = ready ? 0.46 + 0.24 * recoil : -0.08 - k * walk * 0.65 +
          (reach ? 1.58 : 0.51) * swing + (reach ? 2.27 : -0.35) * lunge;
        arm(-lift, 0, -k * (ready ? 1.48 : 1.27 - 0.14 * lunge));
        forearm(0, -k * (ready ? 0.91 : 0.39 + 0.3 * stride - 0.26 * lunge), ready ? -k * 0.3 : 0);
        hand(k * (ready ? 0.83 : 0.2));
      }
    }
    bakeSkeleton(skeleton);
  }
  return { root, pose };
}
