// Draws the height curve from exit to landing.

import { showHeight } from '../heights.js';

/**
 * Where on the curve each altitude was passed: { height, t, h }.
 * Alarm heights count from the landing area, the curve from the take-off point.
 */
export function alarmPoints(points, alarms, landingDifference, openedAt) {
  return alarms.flatMap((height) => {
    const p = points.find((x) => x.t >= 0 && x.h <= height + landingDifference);
    if (p?.gap) return []; // passed where no heights were saved
    return p && p.t <= openedAt ? [{ height, t: p.t, h: p.h }] : [];
  });
}

/** An SVG drawing of `width` by `height` px. `dots` come from alarmPoints. */
export function curveSvg(points, { width, height, unit, dots = [] }) {
  const flight = points.filter((p) => p.t >= 0);
  if (flight.length < 2) return '';
  const end = flight.at(-1).t;
  const room = dots.length ? 26 : 12; // above the highest point
  const highest = Math.max(...flight.map((p) => p.h));
  const x = (t) => (t / end) * width;
  const y = (h) => height - (h / highest) * (height - room);
  // A new piece after every hole: no line where no heights were saved.
  const pieces = [];
  for (const p of flight) {
    if (p.gap || !pieces.length) pieces.push([]);
    pieces.at(-1).push(`${x(p.t).toFixed(1)} ${y(p.h).toFixed(1)}`);
  }
  const line = pieces.map((p) => `M${p.join('L')}`).join('');
  const area = pieces.map((p) => `M${p.join('L')}L${p.at(-1).split(' ')[0]} ${height}L${p[0].split(' ')[0]} ${height}Z`).join('');

  // From low to high, and at least 18 px apart.
  let below = Infinity;
  const labels = dots.toSorted((a, b) => a.h - b.h).map((d) => {
    below = Math.min(y(d.h) + 5, below - 18);
    return `<circle cx="${x(d.t).toFixed(1)}" cy="${y(d.h).toFixed(1)}" r="5"/><text x="${(x(d.t) + 13).toFixed(1)}" y="${below.toFixed(1)}">${showHeight(d.height, unit)}</text>`;
  });
  return `<svg role="img" aria-label="Height from exit to landing" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
    <path d="${area}" fill="#8e3410"/>
    <path d="${line}" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
    <g fill="#fff" font-size="15" font-weight="600">${labels.join('')}</g></svg>`;
}
