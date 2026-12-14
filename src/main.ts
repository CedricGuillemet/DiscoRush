import { createEngine, createSceneContext, onBeforeRender, registerSceneWithShadowSupport, startEngine } from '@babylonjs/lite';
import { Match, STEP, HOLD, DASH_COOLDOWN, type Cue, type Impact, type Input } from './match';
import { Studio } from './geometry';
import { createView } from './view';
import css from './style.css';

document.head.appendChild(document.createElement('style')).textContent = css;
const el = (id: string) => document.getElementById(id)!;
const music = document.querySelector<HTMLAudioElement>('#music')!;
music.volume = 0.05;
const keys = new Set<string>();
const input: Input = { x: 0, z: 0 };
type Screen = 'title' | 'guide' | 'match' | 'pause' | 'end';
let screen: Screen = 'title';
let muted = false;
let sound: AudioContext | undefined;
let output: GainNode | undefined;
function enableSound() {
  if (muted || screen === 'pause') return;
  if ((screen === 'match' || screen === 'end') && music.paused) {
    el('music-error').hidden = true;
    void music.play().catch(error => {
      if (error.name === 'AbortError') return; // Pause or mute during loading.
      console.error('Could not play the soundtrack:', error);
      el('music-error').hidden = false;
    });
  }
  if (!window.AudioContext) return;
  sound ??= new AudioContext();
  if (sound.state === 'suspended') void sound.resume();
  if (!output) {
    output = sound.createGain();
    output.connect(sound.destination);
  }
}
function silence() {
  music.pause();
  output?.disconnect();
  output = undefined;
}

const notes = {
  drive: [530], lob: [390, 660], bank: [880], dash: [180], catch: [220, 330],
  goal: [392, 523, 784], set: [392, 523, 659, 784, 1046], ready: [659, 880]
};
const events: Impact[] = [];
function feedback(cue: Cue, impact?: Impact) {
  if (impact) events.push(impact);
  if (!sound || !output) return;
  const ctx = sound, bus = output;
  const sweep = (from: number, to: number, volume: number, duration: number, delay = 0, type: OscillatorType = 'sine') => {
    const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration * 0.72);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(bus);
    osc.start(t);
    osc.stop(t + duration);
  };
  if (impact?.kind === 'bank') {
    sweep(1960, 380, 0.14, 0.085, 0, 'triangle');
    sweep(300, 94, 0.18, 0.12);
  } else if (impact?.kind === 'catch') {
    sweep(420, 64, 0.23, 0.14, 0, 'triangle');
  } else if (impact) {
    sweep(204, 38, 0.39, 0.42);
    sweep(impact.kind === 'drop' ? 570 : 1240, 140, 0.17, 0.18, 0, 'triangle');
    sweep(65, 49, 0.21, 0.29, 0.115);
  }
  const swoosh = cue === 'drive' || cue === 'dash';
  notes[cue].forEach((hz, i) =>
    sweep(hz, swoosh ? 70 : hz * 1.04, 0.11, 0.24, i * 0.085, swoosh ? 'triangle' : 'sine'));
}

let game = new Match(feedback);
function resetInput() {
  keys.clear();
  input.dash = false;
  input.shot = undefined;
  input.x = input.z = 0;
}
function renderScreen(next: Screen) {
  resetInput();
  screen = next;
  const title = next === 'title' || next === 'guide';
  if (title || next === 'pause') silence();
  if (next === 'match') enableSound();
  el('hud').classList.toggle('paused', next === 'pause');
  el('hud').hidden = title;
  el('menu').hidden = !title;
  el('pause').hidden = next !== 'match';
  el('overlay').hidden = next === 'title' || next === 'match';
  el('heading').textContent = next === 'guide' ? 'How to play' : next === 'pause' ? 'Paused' :
    game.scorer === 0 ? 'Victory!' : 'Koa wins';
  el('guide').hidden = next !== 'guide';
  el('result').hidden = next !== 'end';
  el('result').textContent = `PIP   ${game.sets[0]}  :  ${game.sets[1]}   KOA`;
  el('continue').textContent = next === 'pause' ? 'Resume' : next === 'end' ? 'Rematch' : 'Play match';
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
function start() {
  events.length = 0;
  game = new Match(feedback);
  renderScreen('match');
  hud();
  feedback('ready');
}
const resume = () => screen === 'pause' ? renderScreen('match') : start();
function toggleAudio() {
  muted = !muted;
  el('audio').setAttribute('aria-pressed', String(muted));
  el('audio').setAttribute('aria-label', muted ? 'Enable sound' : 'Mute sound');
  if (muted) silence();
  else {
    enableSound();
    feedback('bank');
  }
}
function controls() {
  el('play').onclick = start;
  el('rules').onclick = () => renderScreen('guide');
  el('pause').onclick = () => renderScreen('pause');
  el('home').onclick = () => renderScreen('title');
  el('continue').onclick = resume;
  el('audio').onclick = toggleAudio;
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Tab') return;
    if (e.code === 'Enter' && document.activeElement?.matches('button, a')) return;
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'KeyM') toggleAudio();
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (screen === 'match') renderScreen('pause');
      else if (screen === 'pause') resume();
      else if (screen === 'guide' || screen === 'end') renderScreen('title');
      return;
    }
    if (screen !== 'match') {
      if (e.code === 'Enter') resume();
      return;
    }
    keys.add(e.code);
    if (!input.shot && !input.dash) readDirection();
    if (e.code === 'KeyJ' || e.code === 'KeyZ') input.shot = 'drive';
    if (e.code === 'KeyK' || e.code === 'KeyX') input.shot = 'lob';
    if (game.holder !== 0 && (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight')) input.dash = true;
  });
  window.addEventListener('keyup', e => keys.delete(e.code));
  window.addEventListener('blur', () => {
    if (screen === 'match') renderScreen('pause');
  });
}
function readDirection() {
  const down = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
  input.x = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft');
  input.z = down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown');
}
function text(id: string, value: string) {
  const node = el(id);
  if (node.textContent !== value) node.textContent = value;
}
function hud() {
  const g = game, over = g.phase === 'break' || g.phase === 'over';
  text('left', String(g.score[0]));
  text('right', String(g.score[1]));
  el('left').classList.toggle('scored', over && !!g.points && !g.scorer);
  el('right').classList.toggle('scored', over && !!g.points && !!g.scorer);
  text('clock', g.time > 0 ? String(Math.ceil(g.time)).padStart(2, '0') : 'SD');
  text('set', 'SET ' + (g.sets[0] + g.sets[1] + (over && g.setEnded ? 0 : 1)));
  g.sets.forEach((n, i) => {
    const box = el('sets' + i);
    if (box.dataset.count === String(n)) return;
    box.dataset.count = String(n);
    box.setAttribute('aria-label', `${n} sets won`);
    box.innerHTML = [0, 1].map(j => `<i class="${j < n ? 'won' : ''}"></i>`).join('');
  });
  el('banner').hidden = !over;
  el('tips').hidden = over;
  if (over) {
    const who = g.scorer ? 'Koa' : 'Pip';
    const ownGoal = g.points >= 3 && g.disc.from !== g.scorer;
    const result = g.setEnded ? 'Set won' : g.points === 2 ? 'Drop' : 'Goal';
    text('banner', ownGoal ? `Own goal · ${who} +${g.points}${g.setEnded ? ' · Set won' : ''}` :
      `${who}${g.points ? ` +${g.points}` : ''} · ${result}`);
    return;
  }
  const tips = el('tips');
  const state = g.holder === 0 ? 'attack' : 'defend';
  if (tips.dataset.state !== state) {
    tips.dataset.state = state;
    tips.innerHTML = state === 'attack' ?
      '<b></b><span><kbd>WASD</kbd> Move</span><span><kbd>J</kbd> Throw along dots</span><span><kbd>K</kbd> Lob</span>' :
      '<b></b><span><kbd>WASD</kbd> Move</span><span id="dash"><kbd>Shift</kbd> / <kbd>Space</kbd> Dash</span><span>Auto-catch</span>';
  }
  if (state === 'defend') {
    const dash = el('dash'), remaining = g.players[0].cooldown;
    dash.classList.toggle('charging', remaining > 0);
    if (remaining) dash.style.setProperty('--charge', String(1 - remaining / DASH_COOLDOWN));
  }
  const status = tips.firstElementChild!;
  const label = g.holder === 0 ? (g.phase === 'serve' ? 'Your serve' : `Throw · ${Math.max(0, HOLD - g.held).toFixed(1)}s`)
    : g.holder === 1 ? (g.phase === 'serve' ? 'Koa serves' : 'Get ready') :
    g.disc.from === 0 ? 'Recover' : g.disc.kind === 'lob' ? 'Reach the ring' : 'Defend';
  if (status.textContent !== label) status.textContent = label;
}

async function main() {
  if (!navigator.gpu) throw new Error('WebGPU is not available.');
  const engine = await createEngine(document.querySelector('canvas')!);
  const scene = createSceneContext(engine);
  const render = await createView(new Studio(engine, scene));
  let time = 0, pending = 0;
  onBeforeRender(scene, deltaMs => {
    const dt = Math.min(deltaMs / 1000, 0.1);
    if (screen !== 'pause') time += dt;
    if (screen === 'match') {
      if (!input.shot && !input.dash) readDirection();
      pending += dt;
      while (pending >= STEP) {
        game.step(input, STEP);
        pending -= STEP;
        input.shot = undefined;
        input.dash = false;
      }
      hud();
      if (game.phase === 'over') renderScreen('end');
    }
    render(game, time, input, screen === 'title' || screen === 'guide', events);
    events.length = 0;
  });
  await registerSceneWithShadowSupport(scene);
  await startEngine(engine);
  controls();
  renderScreen('title');
  el('ui').hidden = false;
  el('loading').hidden = true;
}
main().catch(error => {
  console.error(error);
  el('loading').textContent = `Couldn't start Disc Rush. ${error.message} Try current Chrome or Edge with graphics acceleration and WebGPU enabled.`;
});
