// Figur olahraga yang digambar dari sudut sendi, jadi langkahnya mengikuti gerakan.
const SVG = 'http://www.w3.org/2000/svg';

export function svg(tag, attrs = {}, ...kids) {
  const n = document.createElementNS(SVG, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  n.append(...kids);
  return n;
}

const from = ([x, y], angle, len) => [x + Math.sin(angle) * len, y + Math.cos(angle) * len];

const GAIT = {
  lari: { swing: 0.8, lead: 0.2, bend: 0.25, lift: 1.25, arm: 0.85, elbow: 1.5, lean: 0.22 },
  jalan: { swing: 0.42, lead: 0.05, bend: 0.08, lift: 0.6, arm: 0.4, elbow: 0.35, lean: 0.05 },
};

// Titik sendi untuk satu fase langkah. y = 0 adalah tanah.
export function pose(kind, phase) {
  if (kind === 'sepeda') {
    const hip = [-6, -25];
    const leg = (p) => {
      const foot = [Math.cos(p) * 4, -8 + Math.sin(p) * 4];
      const [dx, dy] = [foot[0] - hip[0], foot[1] - hip[1]];
      const d = Math.min(20.5, Math.hypot(dx, dy));
      const bend = Math.acos(d / 21);
      return [hip, from(hip, Math.atan2(dx, dy) + bend, 10.5), foot];
    };
    const arm = [[5, -34], [8, -28], [11, -23]];
    return { legs: [leg(phase), leg(phase + Math.PI)], arms: [arm, arm], torso: [hip, [5, -35]], head: [9, -40.5] };
  }
  const g = GAIT[kind];
  const leg = (p) => {
    const thigh = g.lead + g.swing * Math.sin(p);
    const knee = from([0, 0], thigh, 10);
    return [[0, 0], knee, from(knee, thigh - g.bend - g.lift * Math.max(0, Math.cos(p)), 10.5)];
  };
  const legs = [leg(phase), leg(phase + Math.PI)];
  const drop = -Math.max(...legs.map((l) => l[2][1]));
  const down = ([x, y]) => [x, y + drop];
  const neck = from([0, 0], Math.PI - g.lean, 15);
  const arm = (p) => {
    const upper = -g.arm * Math.sin(p);
    const elbow = from(neck, upper, 7);
    return [neck, elbow, from(elbow, upper + g.elbow, 7)].map(down);
  };
  return { legs: legs.map((l) => l.map(down)), arms: [arm(phase), arm(phase + Math.PI)], torso: [[0, 0], neck].map(down), head: down(from(neck, Math.PI - g.lean, 6.5)) };
}

const at = (p) => p.map((v) => v.toFixed(1)).join(' ');
const mid = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// Lutut dan siku dibulatkan supaya geraknya terlihat luwes.
const line = ([a, b, c]) => (c ? `M${at(a)}L${at(mid(b, a, 0.55))}Q${at(b)} ${at(mid(b, c, 0.55))}L${at(c)}` : `M${at(a)}L${at(b)}`);

export function createFigure() {
  const limb = (w, o) => svg('path', { fill: 'none', stroke: 'currentColor', 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: o });
  const wheels = svg('path', { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linejoin': 'round' });
  const [backArm, backLeg, torso, leg, arm] = [limb(3.4, 0.6), limb(4.6, 0.6), limb(6.6, 1), limb(4.6, 1), limb(3.4, 1)];
  const head = svg('circle', { r: 4.6, fill: 'currentColor' });
  const node = svg('g', { class: 'figure' }, wheels, backArm, backLeg, torso, leg, arm, head);
  return {
    node,
    set(kind, phase) {
      const p = pose(kind, phase);
      leg.setAttribute('d', line(p.legs[0]));
      backLeg.setAttribute('d', line(p.legs[1]));
      arm.setAttribute('d', line(p.arms[1]));
      backArm.setAttribute('d', line(p.arms[0]));
      torso.setAttribute('d', line(p.torso));
      head.setAttribute('cx', p.head[0].toFixed(1));
      head.setAttribute('cy', p.head[1].toFixed(1));
      let d = '';
      if (kind === 'sepeda') {
        for (const x of [-13, 13]) {
          d += `M${x - 8} -8a8 8 0 1 0 16 0a8 8 0 1 0 -16 0`;
          for (const k of [0, 1, 2]) { const a = phase + (k * Math.PI) / 3; d += `M${(x - Math.cos(a) * 7).toFixed(1)} ${(-8 - Math.sin(a) * 7).toFixed(1)}L${(x + Math.cos(a) * 7).toFixed(1)} ${(-8 + Math.sin(a) * 7).toFixed(1)}`; }
        }
        d += 'M-13 -8L0 -8L10 -20L-6 -20L-13 -8M-6 -20L0 -8M13 -8L10 -23';
      }
      wheels.setAttribute('d', d);
    },
  };
}
