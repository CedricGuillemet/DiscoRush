import { addToScene, createTransformNode } from '@babylonjs/lite';
import { seeded, Shape, Studio, TAU, type V } from './geometry';
import { END, RED, WALL } from './match';

const navy = 0x102644, alloy = 0xe7f6ef, white = 0xffffff;
export const teams = [0x11e1d0, 0xff5149];

function surface(c: CanvasRenderingContext2D) {
  const w = 2400, h = 1320, random = seeded(55);
  const bg = c.createLinearGradient(0, h, w, 0);
  bg.addColorStop(0, '#088eab');
  bg.addColorStop(0.46, '#116595');
  bg.addColorStop(1, '#404b9a');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#071f5050';
  c.fillRect(0, 0, w, 70);
  c.fillRect(0, h - 70, w, 70);
  for (let i = 0; i < w; i += 60) for (let j = 0; j < h; j += 60) {
    c.fillStyle = '#0a3452';
    c.globalAlpha = 0.09 * random();
    c.fillRect(i, j, 60, 60);
    c.globalAlpha = 0.22;
    c.strokeStyle = '#a7edf2';
    c.lineWidth = 1.3;
    c.strokeRect(i, j, 60, 60);
    c.fillStyle = '#8ffdfa';
    c.fillRect(i - 1.5, j - 1.5, 3, 3);
  }
  c.globalAlpha = 1;
  c.translate(w / 2, h / 2);
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    const team = side < 0 ? '#13f9db' : '#ff675e';
    c.fillStyle = team + '36';
    c.beginPath();
    c.arc(1190, 0, 377, Math.PI / 2, 3 * Math.PI / 2);
    c.fill();
    c.strokeStyle = '#d2feff';
    c.lineWidth = 6;
    c.stroke();
    c.strokeStyle = '#c6f8ffac';
    c.strokeRect(0, -590, 776, 1180);
    c.fillStyle = '#c6f8ffac';
    c.fillRect(0, -3, 776, 6);
    c.fillStyle = team;
    for (const z of [-620, 620]) {
      c.fillRect(62, z - 4, 1065, 8);
      for (let i = 0; i < 12; i++) c.fillRect(62 + i * 91, z - 12, 3, 24);
    }
    for (let j = 0; j < 3; j++) {
      const z = j === 1 ? 0 : (j - 1) * 428;
      const col = j === 1 ? '#ff3453' : '#ffca24';
      c.fillStyle = col;
      const hh = j === 1 ? RED * 120 - 6 : 220;
      c.fillRect(1142, z - hh, 58, hh * 2);
      c.save();
      c.translate(1080, z);
      c.scale(side, 1);
      c.fillStyle = '#f4fdfc';
      c.font = 'italic 1000 92px Arial';
      c.textAlign = 'center';
      c.fillText(j === 1 ? '5' : '3', 0, 33);
      c.restore();
    }
    c.restore();
  }
  c.lineWidth = 9;
  c.strokeStyle = '#ecffff';
  c.strokeRect(-1142, -590, 2284, 1180);
  c.setLineDash([25, 18]);
  c.beginPath(); c.moveTo(0, -654); c.lineTo(0, 654); c.stroke();
  c.setLineDash([]);
  for (const r of [202, 184]) {
    c.beginPath(); c.arc(0, 0, r, 0, TAU);
    c.fillStyle = '#12305c'; c.fill();
    c.lineWidth = r === 202 ? 9 : 3; c.stroke();
  }
  c.rotate(-0.23);
  for (let i = 0; i < 3; i++) {
    c.fillStyle = ['#ff6953', '#ffcd30', '#eaffff'][i];
    c.beginPath();
    c.ellipse(0, 29 - 24 * i, 136 - i * 8, 47, 0, 0, TAU);
    c.fill();
  }
  c.fillStyle = '#12305c';
  c.beginPath(); c.ellipse(0, -13, 92, 32, 0, 0, TAU); c.fill();
  c.fillStyle = '#13e5d3';
  c.beginPath(); c.ellipse(0, -8, 71, 24, 0, 0, TAU); c.fill();
}

function sponsors(c: CanvasRenderingContext2D) {
  const face = new Path2D('M0 0 L-45 -26 L0 -52 L45 -26 Z');
  c.font = 'italic 1000 106px Arial';
  for (let i = 0; i < 4; i++) {
    const lite = i % 2 === 0;
    const bg = lite ? '#a2fff4' : '#191934';
    const colors = lite ? ['#009ecd', '#155da8', '#142e68'] : ['#ffb34d', '#ff7140', '#f13953'];
    c.save();
    c.translate(i * 768, 0);
    c.fillStyle = bg;
    c.fillRect(0, 0, 768, 128);
    c.fillStyle = lite ? '#092046' : '#ffffff';
    c.fillText(lite ? 'Babylon-lite' : 'Babylon.js', 145, 92, 532);
    c.fillStyle = colors[1];
    c.fillRect(0, 0, 16, 128);
    c.fillRect(752, 0, 16, 128);
    c.save();
    c.transform(1, 0, -0.3, 1, 0, 0);
    for (const x of [720, 739]) c.fillRect(x, 24, 11, 80);
    c.restore();
    c.translate(88, 64);
    c.strokeStyle = bg;
    c.lineWidth = 4;
    for (const color of colors) {
      c.fillStyle = color;
      c.fill(face);
      c.stroke(face);
      c.rotate(TAU / 3);
    }
    c.restore();
  }
}

export function court(s: Studio) {
  const root = createTransformNode('Caldera court');
  const frame = new Shape(), leds = new Shape(), floor = new Shape(), ads = new Shape();
  frame.box([0, -0.24, 0], [20.6, 0.45, 11.7], navy);
  floor.quad([-END, 0, -WALL], [-END, 0, WALL], [END, 0, WALL], [END, 0, -WALL], white, true);
  s.mesh('Acrylic playing deck', floor, s.graphic(2400, 1320, surface), root, false);
  for (const side of [-1, 1]) {
    const z = side * (WALL + 0.15), x = side * END;
    const y = side === 1 ? 0.83 : 0.44;
    frame.box([0, y / 2 - 0.07, z], [20.5, y + 0.14, 0.31], navy);
    frame.box([0, y, z], [20.5, 0.075, 0.36], alloy);
    leds.box([0, y + 0.042, z], [20.05, 0.02, 0.149], 0x49f9ff);
    for (let k = -2; k <= 2; k++) {
      frame.box([k * 5, y / 2, z], [0.2, y + 0.22, 0.47], navy);
      leds.box([k * 5, y + 0.113, z], [0.15, 0.018, 0.35], k ? 0xfcfcfa : 0xffcd32);
    }
    // Tilt the low foreground boards up toward the gameplay camera.
    const top = z - 0.16, bottom = side < 0 ? top - 0.44 : top;
    ads.quad([-9.94, 0.02, bottom], [-9.94, y - 0.055, top], [9.94, y - 0.055, top],
      [9.94, 0.02, bottom], white, true);
    const zone = [-WALL, -RED, RED, WALL];
    const back = x + side * 0.97;
    frame.box([x + side * 0.54, -0.14, 0], [1.2, 0.28, WALL * 2 + 0.34], navy);
    for (const post of zone) {
      const front: V = [x, 1.6, post], rear: V = [back, 1.25, post];
      frame.rod([x, 0, post], front, 0.093, alloy);
      frame.rod(front, rear, 0.094, navy);
      frame.rod([back, 0, post], rear, 0.09, navy);
      frame.rod([x, 0, post], [x, 0.4, post], 0.144, navy);
      leds.oval(front, [0.127, 0.127, 0.127], 0xc2fffc);
    }
    for (let i = 0; i < 3; i++) {
      const start = zone[i], end = zone[i + 1], c = i === 1 ? 0xff294b : 0xffcb1c;
      const mid = (start + end) / 2;
      frame.box([x, 1.57, mid], [0.25, 0.19, end - start], navy);
      leds.box([x, 1.675, mid], [0.21, 0.042, end - start - 0.16], c);
      leds.box([x - side * 0.127, 1.57, mid], [0.02, 0.14, end - start - 0.1], c);
      leds.box([back, 0.12, mid], [0.18, 0.19, end - start], c);
      for (let k = 0; k < 14; k++) {
        const v = start + k / 14 * (end - start);
        frame.rod([back, 0, v], [back, 1.25, v], 0.013, alloy, 0.013, 4);
        frame.rod([back, 1.25, v], [x, 1.57, v], 0.014, alloy, 0.014, 4);
      }
      for (let k = 1; k <= 6; k++) frame.box([back, 0.21 * k, mid], [0.023, 0.023, end - start], alloy);
    }
  }
  const signs = s.graphic(3072, 128, sponsors);
  signs.emissiveColor = [0.38, 0.38, 0.38];
  s.mesh('Sponsor boards', ads, signs, root, false);
  s.mesh('Goals and rebound rails', frame, s.matte, root);
  s.mesh('Scoring strips', leds, s.light, root, false);
  addToScene(s.scene, root);
  return root;
}
