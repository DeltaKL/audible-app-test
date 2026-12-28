// The CSV export: a table that a spreadsheet can open.
//
// Semicolons between the columns and no decimals, because a Dutch Excel reads
// "1.5" as a date and puts everything in one column when it finds commas.

import { metresToFeet } from '../heights.js';
import { NAMES } from './details.js';

const cell = (value) => {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`; // never a formula
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

const two = (n) => String(n).padStart(2, '0');

function dateAndTime({ utc, offsetMinutes, dayOnly }) {
  if (utc === null) return ['', ''];
  const d = new Date((utc + offsetMinutes * 60) * 1000);
  return [`${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`, dayOnly ? '' : `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`];
}

const SOURCE = { audible: 'audible', calculated: 'calculated', owner: 'you', ask: 'date needed' };

/** One line per jump, oldest first. `jumps` comes from lookAt(). Unit is 'ft' or 'm'. */
export function writeCsv(jumps, unit) {
  const some = (value, work) => (value === null || value === undefined ? '' : work(value));
  const height = (m) => some(m, (v) => (unit === 'ft' ? metresToFeet(v) : v));
  const kmh = (ms) => some(ms, (v) => Math.round(v * 3.6));
  const head = [
    'Jump number', 'Date', 'Time', 'Time comes from', ...Object.values(NAMES), `Exit (${unit})`, `Opening (${unit})`, 'Freefall (s)',
    'Average speed (km/h)', 'Top speed (km/h)', 'Canopy (s)', 'Wind (km/h)', 'Gusts (km/h)', 'Wind from (degrees)', 'Temperature (°C)', 'Clouds (%)',
    'Note', 'Still a guess', 'Corrected by you', 'Number on the audible', 'Preset', 'Altitudes that sounded', 'Last warning (s)',
  ];
  const corrected = { exitHeight: 'Exit', openingHeight: 'Opening', freefallSeconds: 'Freefall' };
  const lines = jumps.toReversed().map(({ number, jumpId, summary: s, exit, facts: f, measured, shown, weather: w, note }) => [
    number, ...dateAndTime(exit), SOURCE[exit.source], ...Object.keys(NAMES).map((k) => shown[k].text),
    height(f.exitHeight), height(f.openingHeight), some(f.freefallSeconds, Math.round), kmh(f.averageSpeed), kmh(f.topSpeed), f.canopySeconds,
    w?.wind, w?.gusts, w?.direction, w?.temperature, w?.clouds,
    note, Object.keys(NAMES).filter((k) => shown[k].guess).map((k) => NAMES[k]).join(', '), Object.keys(measured).map((k) => corrected[k]).join(', '),
    jumpId, s?.preset, s?.freefallAlarms.map((i) => i + 1).join(' and '), some(s?.lastWarningSeconds, Math.ceil),
  ]);
  // The first character tells Excel that this is UTF-8.
  return `\ufeff${[head, ...lines].map((line) => line.map(cell).join(';')).join('\r\n')}\r\n`;
}
