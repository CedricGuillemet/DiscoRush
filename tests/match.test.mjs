import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Match, STEP, SET_TIME, HOLD, RED, END, WALL, RADIUS } from '../src/match.ts';

const idle = { x: 0, z: 0 };
function until(game, condition, seconds = 5, input = idle) {
  for (let i = 0; i < seconds / STEP && !condition(); i++) game.step(input, STEP);
  assert.ok(condition(), `Timed out during ${game.phase}, score ${game.score}`);
}

test('drives follow the current run at full speed, or go straight ahead after stopping', () => {
  for (const x of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    const game = new Match();
    const p = game.players[0];
    game.step({ x: -1, z: 1 }, STEP);
    const before = { x: p.x, z: p.z };
    game.step({ x, z, shot: 'drive' }, STEP);
    const d = game.disc;
    const dx = p.x - before.x, dz = p.z - before.z;
    const speed = Math.hypot(d.vx, d.vz);
    assert.ok(Math.abs(speed - 15.8) < 1e-9);
    if (x || z) {
      assert.ok(dx * d.vx + dz * d.vz > 0);
      assert.ok(Math.abs(dx * d.vz - dz * d.vx) < 1e-9);
    } else {
      assert.ok(d.vx > 0);
      assert.equal(d.vz, 0);
    }
    assert.ok(Math.abs(d.x - p.x - d.vx * (0.78 / speed + STEP)) < 1e-9);
    assert.ok(Math.abs(d.z - p.z - d.vz * (0.78 / speed + STEP)) < 1e-9);
  }
});

test('a sideways drive banks twice, then the CPU runs and throws along its stride', () => {
  const cues = [], hits = [];
  const game = new Match((cue, hit) => {
    cues.push(cue);
    if (hit) hits.push(hit);
  }, () => 0.5);
  game.step({ x: 0, z: 1, shot: 'drive' }, STEP);
  const { x, z, vx, vz } = game.disc;
  assert.equal(vx, 0);
  assert.ok(vz > 0 && z < WALL - RADIUS);
  until(game, () => hits.length === 1);
  assert.equal(hits[0].x, x);
  assert.ok(game.disc.vx > 0 && game.disc.vz === -game.disc.vx);
  assert.ok(Math.abs(Math.hypot(game.disc.vx, game.disc.vz) - vz) < 1e-9);
  until(game, () => game.holder === 1);
  const cpu = game.players[1], caught = { x: cpu.x, z: cpu.z };
  until(game, () => game.rally === 2);
  assert.deepEqual(cues, ['drive', 'bank', 'bank', 'catch', 'drive']);
  assert.ok(Math.abs(hits[1].x - x - 2 * (WALL - RADIUS)) < 1e-9);
  assert.deepEqual(hits.slice(0, 2).map(hit => hit.z), [WALL, -WALL]);
  assert.equal(hits[2].kind, 'catch');
  assert.equal(hits[2].side, 1);
  assert.ok(cpu.x < caught.x - 1 && game.disc.vx < 0);
  assert.ok(Math.abs((cpu.x - caught.x) * game.disc.vz - (cpu.z - caught.z) * game.disc.vx) < 1e-9);
  until(game, () => game.phase === 'break');
  assert.deepEqual(game.score, [0, 3]);
  const time = game.time;
  until(game, () => game.phase === 'serve');
  assert.equal(game.holder, 0);
  assert.equal(game.time, time);
});

test('backward drives score for the opponent at the cage they enter', () => {
  for (const z of [0, 3]) {
    const hits = [];
    const game = new Match((_, hit) => { if (hit) hits.push(hit); });
    game.players[0].z = z;
    game.step({ x: -1, z: 0, shot: 'drive' }, STEP);
    until(game, () => game.phase === 'break', 0.5);
    assert.deepEqual(game.score, [0, z ? 3 : 5]);
    assert.deepEqual(hits, [{ kind: 'goal', x: -END, y: 1.05, z, side: 1 }]);
  }
});

test('a blocked direction does not turn a run along the rail into a diagonal shot', () => {
  const game = new Match();
  for (let i = 0; i < 90; i++) game.step({ x: 0, z: -1 }, STEP);
  game.step({ x: 1, z: -1, shot: 'drive' }, STEP);
  assert.equal(game.disc.vz, 0);
  assert.ok(game.disc.vx > 0);
  assert.equal(game.disc.z, game.players[0].z);
});

test('a short lob clears the opponent and drops for two; a reachable lob is caught on descent', () => {
  const hits = [];
  const game = new Match((_, hit) => { if (hit) hits.push(hit); }, () => 0.8);
  game.step({ x: -1, z: -1, shot: 'lob' }, STEP);
  until(game, () => game.disc.y > 4);
  assert.equal(game.holder, null);
  until(game, () => game.phase === 'break');
  assert.deepEqual(game.score, [2, 0]);
  assert.deepEqual(hits, [{ kind: 'drop', x: game.disc.tx, y: 0.12, z: game.disc.tz, side: 0 }]);
  until(game, () => game.phase === 'serve');
  assert.equal(game.holder, 1);
  const start = game.players[1].x;
  until(game, () => game.phase === 'live');
  assert.ok(game.players[1].x < start && game.disc.vx < 0);
  const defended = new Match(undefined, () => 0.5);
  defended.step({ ...idle, shot: 'lob' }, STEP);
  until(defended, () => defended.holder === 1);
  assert.ok(defended.disc.elapsed > defended.disc.duration * 0.8);
  assert.deepEqual(defended.score, [0, 0]);
});

test('score the actual crossing, not a later position past the goal; stop at two sets', () => {
  const game = new Match();
  for (let set = 1; set <= 2; set++) {
    game.score = [8, 0];
    game.phase = 'live';
    game.holder = null;
    Object.assign(game.disc, { x: END - 0.01, z: RED - 0.02, vx: 18, vz: 12, from: 0, kind: 'drive' });
    game.step(idle, STEP);
    assert.deepEqual(game.score, [13, 0]);
    assert.deepEqual(game.sets, [set, 0]);
    until(game, () => game.phase !== 'break');
    if (set === 1) {
      assert.equal(game.time, SET_TIME);
      assert.deepEqual(game.score, [0, 0]);
    }
  }
  assert.equal(game.phase, 'over');
  game.step({ ...idle, shot: 'lob' }, STEP);
  assert.equal(game.phase, 'over');
});

test('the horn awards a lead, but a tie plays out to the next score', () => {
  for (const tied of [false, true]) {
    const finishes = [];
    const game = new Match((cue, hit) => { if (cue === 'set') finishes.push(hit); }, () => 0.8);
    game.score = [3, tied ? 3 : 5];
    game.players[0].z = 4.8;
    game.step({ x: 1, z: 0, shot: 'drive' }, STEP);
    game.time = STEP / 2;
    game.step(idle, STEP);
    if (tied) {
      assert.equal(game.phase, 'live');
      until(game, () => game.phase === 'break');
      assert.deepEqual(game.sets, [1, 0]);
      assert.equal(finishes[0].kind, 'goal');
      assert.equal(finishes[0].x, END);
    } else {
      assert.deepEqual(finishes, [undefined]);
      assert.equal(game.phase, 'break');
      assert.deepEqual(game.score, [3, 5]);
      assert.deepEqual(game.sets, [0, 1]);
    }
  }
});

test('a dash keeps its launch point through recovery, ignores retriggers and stops on a catch', () => {
  const game = new Match(undefined, () => 0.5);
  const p = game.players[0];
  game.step({ ...idle, shot: 'drive' }, STEP);
  game.step({ x: 0, z: 1, dash: true }, STEP);
  const origin = p.dashFrom;
  assert.deepEqual(origin, { x: p.x, z: 0 });
  until(game, () => !p.dash);
  assert.ok(p.z > 3);
  game.step({ x: 0, z: -1, dash: true }, STEP);
  assert.equal(p.dash, 0);
  assert.equal(p.dashFrom, origin);
  until(game, () => !p.cooldown);
  assert.equal(p.dashFrom, null);
  game.holder = null;
  Object.assign(game.disc, { x: p.x + 1.6, z: p.z, vx: -15, from: 1 });
  game.step({ ...idle, dash: true }, STEP);
  assert.equal(game.holder, 0);
  assert.equal(p.dashFrom, null);
  assert.ok(p.cooldown > 0);
});

test('carry on serve and after a catch, but no dash; the deadline drives along the run', () => {
  const game = new Match(undefined, () => 0.5);
  const p = game.players[0];
  for (let i = 0; i < 400; i++) game.step(idle, STEP);
  until(game, () => p.x >= -2, 1, { x: 1, z: 0, dash: true });
  assert.equal(p.cooldown, 0);
  assert.equal(game.time, SET_TIME);
  assert.equal(game.holder, 0);
  game.step({ x: 1, z: 1, shot: 'drive' }, STEP);
  until(game, () => game.rally === 2);
  until(game, () => game.holder === 0, 2);
  const z = p.z;
  until(game, () => game.held >= HOLD - 0.2);
  assert.equal(game.holder, 0);
  until(game, () => game.holder === null, 0.25, { x: 0, z: -1, dash: true });
  assert.ok(p.z < z - 1);
  assert.equal(p.cooldown, 0);
  assert.ok(game.held >= HOLD && game.held <= HOLD + STEP);
  assert.equal(game.disc.kind, 'drive');
  assert.equal(game.disc.vx, 0);
  assert.ok(game.disc.vz < 0);
});
