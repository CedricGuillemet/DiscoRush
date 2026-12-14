import {
  addToScene, bakeSkeleton, createTransformNode, enableBoneControl, eulerXYZToQuatTuple,
  loadGltf, setBonePoseDeferred, setMeshVisible, type Mesh, type SceneNode
} from '@babylonjs/lite';
import droid from '../assets/droid1-hair.glb';
import { Shape, Studio, TAU } from './geometry';
import { teams } from './court';
import { DASH_COOLDOWN, DASH_TIME, driveStart, type Match, type Side } from './match';
import {
  IDENTITY, SpringChain, add, invert, mmul, point, qconj, qmul, qrot, sub, trs, type M4, type Q, type V3
} from './hair';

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

const vec = (n: SceneNode): V3 => [n.position.x, n.position.y, n.position.z];
const quat = (n: SceneNode): Q => [n.rotationQuaternion.x, n.rotationQuaternion.y, n.rotationQuaternion.z, n.rotationQuaternion.w];
const local = (n: SceneNode) => trs(vec(n), quat(n), [n.scaling.x, n.scaling.y, n.scaling.z]);
const STRANDS = ['Hair_L', 'Hair_R', 'Hair_Back'];

async function player(s: Studio, side: Side) {
  const asset = await loadGltf(s.engine, droid.buffer);
  const model = asset.entities[0];
  if (!model || !('children' in model) || !asset.skeletons?.[0]) throw new Error('Missing droid1 character rig.');
  const [skeleton] = asset.skeletons;
  const root = createTransformNode(side ? 'Koa' : 'Pip');
  model.rotation.y = Math.PI; // Turn the imported +Z T-pose toward the court's local -Z.
  root.children.push(model);
  const nodes = new Map<string, SceneNode>();
  const parents = new Map<SceneNode, SceneNode>();
  function collect(node: SceneNode) {
    nodes.set(node.name, node);
    node.children.forEach(child => {
      parents.set(child, node);
      collect(child);
    });
  }
  collect(model);
  const mesh = [...nodes.values()].find((n): n is Mesh => 'material' in n && 'skeleton' in n);
  if (!mesh?.skeleton) throw new Error('droid1 mesh is not skinned.');
  mesh.receiveShadows = true;
  s.casters.push(mesh);
  addToScene(s.scene, root);

  // Rest pose, in the frame of the node that holds the skeleton.
  const bones = skeleton.bones.map(bone => {
    const node = nodes.get(bone.name);
    if (!node) throw new Error(`Missing droid1 joint: ${bone.name}`);
    return { bone, node, parent: bone.parent ? skeleton.bones.indexOf(bone.parent) : -1,
      pos: vec(node), rot: quat(node), global: IDENTITY, at: [0, 0, 0] as V3 };
  });
  const index = (name: string) => {
    const i = bones.findIndex(b => b.bone.name === name);
    if (i < 0) throw new Error(`Missing droid1 joint: ${name}`);
    return i;
  };
  const restDone = new Set<number>();
  function rest(i: number) {
    if (restDone.has(i)) return;
    const b = bones[i], p = b.parent;
    if (p >= 0) rest(p);
    const prot = p >= 0 ? bones[p].global : IDENTITY, ppos = p >= 0 ? bones[p].at : [0, 0, 0] as V3;
    b.global = qmul(prot, b.rot);
    b.at = add(ppos, qrot(prot, b.pos));
    restDone.add(i);
  }
  const order: number[] = [];
  bones.forEach((_, i) => rest(i));
  for (let i = 0; i < bones.length; i++) order.push(i);
  const depth = (i: number): number => bones[i].parent < 0 ? 0 : 1 + depth(bones[i].parent);
  order.sort((a, b) => depth(a) - depth(b));
  const hips = index('mixamorig:Hips');
  const rig = parents.get(bones[hips].node)!;
  const path: SceneNode[] = [];
  for (let n: SceneNode | undefined = rig; n && n !== model; n = parents.get(n)) path.unshift(n);
  path.unshift(model);

  // Each pose sets a rotation in the rest-aligned model frame, like an identity-rest rig.
  const delta = bones.map(() => IDENTITY);
  const joint = (name: string) => {
    const i = index(name);
    return (x: number, y = 0, z = 0) => { delta[i] = eulerXYZToQuatTuple(x, y, z); };
  };
  const hip = joint('mixamorig:Hips'), spine = joint('mixamorig:Spine'), head = joint('mixamorig:Head');
  const limbs = (['Right', 'Left'] as const).map(name => ({
    k: name === 'Left' ? 1 : -1,
    thigh: joint(`mixamorig:${name}UpLeg`), shin: joint(`mixamorig:${name}Leg`), foot: joint(`mixamorig:${name}Foot`),
    arm: joint(`mixamorig:${name}Arm`), forearm: joint(`mixamorig:${name}ForeArm`), hand: joint(`mixamorig:${name}Hand`)
  }));

  const headIndex = index('mixamorig:Head');
  const strands = STRANDS.map(strand => {
    const ids = [1, 2, 3].map(i => index(`${strand}_0${i}`));
    const chain = new SpringChain(ids.map((id, k) => ({
      pos: bones[id].pos, rot: bones[id].rot,
      length: Math.hypot(...bones[ids[Math.min(k + 1, 2)]].pos),
      stiffness: [0.5, 0.4, 0.32][k]
    })));
    return { ids, chain };
  });
  const hairIds = new Set(strands.flatMap(c => c.ids));
  const roots = strands.map(c => bones[c.ids[0]].at);
  const crown = roots.reduce((a, b) => add(a, b), [0, 0, 0] as V3).map(v => v / roots.length) as V3;
  const skull = bones[headIndex].at;
  // A sphere inside the bob keeps swinging strands out of the face and skull.
  const collider = {
    center: [skull[0], skull[1] + 0.6 * (crown[1] - skull[1]), skull[2] + 0.5 * (crown[2] - skull[2])] as V3,
    radius: 0.21
  };
  const posed = bones.map(() => ({ rot: IDENTITY, at: [0, 0, 0] as V3 }));
  const palm: V3 = [0, 0, 0];
  let last = -1, anchor: V3 | null = null;

  function solve(t: number, hero: boolean) {
    for (const i of order) {
      if (hairIds.has(i)) continue;
      const b = bones[i];
      const pose = qmul(qmul(b.rot, qconj(b.global)), qmul(delta[i], b.global));
      const p = b.parent >= 0 ? posed[b.parent] : { rot: IDENTITY, at: [0, 0, 0] as V3 };
      posed[i] = { rot: qmul(p.rot, pose), at: add(p.at, qrot(p.rot, b.pos)) };
      setBonePoseDeferred(skeleton, b.bone, ...b.pos, ...pose);
    }
    let world: M4 = local(root);
    for (const n of path) world = mmul(world, local(n));
    const dt = last < 0 ? 0 : Math.max(0, Math.min(t - last, 1 / 20));
    last = t;
    const here: V3 = [world[12], world[13], world[14]];
    if (!anchor || Math.hypot(...sub(here, anchor)) > 1.2) strands.forEach(c => c.chain.reset());
    anchor = here;
    const h = posed[headIndex], toModel = invert(world);
    const center = add(h.at, qrot(qmul(h.rot, qconj(bones[headIndex].global)), sub(collider.center, skull)));
    const breeze: V3 = hero ? [0.8 * Math.sin(t * 1.3), 0, 0.45 * Math.sin(t * 0.8 + 1)] : [0, 0, 0];
    for (const { ids, chain } of strands) {
      chain.step(dt, h.at, h.rot, world, toModel, { center, radius: collider.radius }, breeze)
        .forEach((q, k) => setBonePoseDeferred(skeleton, bones[ids[k]].bone, ...bones[ids[k]].pos, ...q));
    }
    const hand = posed[index('mixamorig:RightHand')];
    palm.splice(0, 3, ...point(world, add(hand.at, qrot(hand.rot, [0, 0.05, 0]))));
    bakeSkeleton(skeleton);
  }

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
    // Title groove: a bounce on every beat, a slow sway and a hop every few seconds.
    const groove = hero ? Math.abs(Math.sin(t * Math.PI * 1.1)) : 0;
    const dip = hero ? 1 - groove : 0;
    const sway = hero ? Math.sin(t * Math.PI * 0.55) : 0;
    const cycle = t % 4.6, hopU = (cycle - 3.55) / 0.5;
    const hop = hero && hopU > 0 && hopU < 1 ? Math.sin(Math.PI * hopU) : 0;
    const crouch = hero ? Math.max(0, 1 - Math.abs(cycle - 3.45) / 0.18) + Math.max(0, 1 - Math.abs(cycle - 4.12) / 0.16) : 0;
    const flip = hero ? Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (cycle - 3.6) / 0.9)))) : 0;
    root.scaling.set(scale, scale, scale);
    root.position.set(hero ? 1.48 + 0.05 * sway : p.x, hero ? -0.254 + 0.045 * groove + 0.32 * hop - 0.05 * crouch :
      0.023 + Math.abs(walk) * 0.045 + (win ? Math.max(0, Math.sin(game.cut * 7 - 3)) * 0.34 : 0), hero ? 10.1 : p.z);
    root.rotation.y = hero ? 0.24 + 0.26 * sway + 0.42 * flip : cut ? -0.21 * sign : -1.32 * sign - p.vz * 0.019 * sign;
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

    hip(0, -0.105 * walk + 0.14 * sway, 0.035 * walk + 0.09 * sway);
    spine(0.018 * breathe + 0.17 * stride + 0.8 * lunge - 0.23 * recoil + 0.06 * dip + 0.12 * crouch,
      0.23 * walk + 0.52 * swing - 0.26 * lunge - 0.1 * sway, -0.12 * sway);
    head(hero ? -0.06 + 0.07 * dip - 0.12 * hop : cut ? -0.13 : -0.32 - 0.49 * lunge,
      hero ? 0.12 + 0.22 * Math.sin(t * 1.2) - 0.55 * flip : -0.13 * walk - 0.36 * swing,
      hero ? 0.18 * Math.sin(t * Math.PI * 0.55 + 0.6) + 0.05 * breathe : 0.05 * breathe);
    for (const { k, thigh, shin, foot, arm, forearm, hand } of limbs) {
      const reach = k < 0;
      const bend = hero ? 0.28 * dip + 0.6 * crouch + 0.35 * hop - k * 0.08 * sway : 0;
      const leg = -0.1 - k * walk * 0.72 - (reach ? 1.02 : -0.57) * lunge - 0.45 * land - bend;
      const knee = 0.17 + Math.max(0, -k * walk) * 0.86 + 0.58 * lunge + 0.76 * land + 2 * bend;
      thigh(leg, 0, k * 0.045);
      shin(knee);
      foot(-0.8 * (leg + knee), k * 0.08);
      if (hero && reach) {
        arm(-0.45, 0.23, 0.64 + 0.05 * dip);
        forearm(0, 0.42, -0.7);
        hand(-1.3);
      } else if (hero) {
        arm(-0.13 - 0.1 * flip, -0.18, -0.65 + 0.14 * dip);
        forearm(-0.68, 0, -1.62 - 0.1 * dip);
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
    solve(t, hero);
  }
  return { root, pose, palm };
}
