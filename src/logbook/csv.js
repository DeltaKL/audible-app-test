// The CSV export: a table that a spreadsheet can open.
//
// Semicolons between the columns and no decimals, because a Dutch Excel reads
// "1.5" as a date and puts everything in one column when it finds commas.

import { metresToFeet } from '../heights.js';

const cell = (value) => {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`; // never a formula
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

const two = (n) => String(n).padStart(2, '0');

function dateAndTime({ utc, offsetMinutes }) {
  if (utc === null) return ['', ''];
  const d = new Date((utc + offsetMinutes * 60) * 1000);
  return [`${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`, `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`];
}

/** One line per jump, oldest first. `jumps` comes from Logbook.list(). Unit is 'ft' or 'm'. */
export function writeCsv(jumps, unit) {
  const height = (m) => (unit === 'ft' ? metresToFeet(m) : m);
  const kmh = (ms) => Math.round(ms * 3.6);
  const head = [
    'Number on the audible', 'Date', 'Time', 'Time comes from', 'Preset', `Exit (${unit})`, `Opening (${unit})`, 'Freefall (s)',
    'Average speed (km/h)', 'Top speed (km/h)', 'Canopy (s)', 'Altitudes that sounded', 'Last warning (s)',
  ];
  const lines = jumps.toReversed().map(({ jumpId, summary: s, exit }) => [
    jumpId, ...dateAndTime(exit), { audible: 'audible', calculated: 'calculated', ask: 'date needed' }[exit.source], s.preset,
    height(s.exitHeight), height(s.openingHeight), Math.round(s.freefallSeconds), kmh(s.averageSpeed), kmh(s.topSpeed), s.canopySeconds,
    s.freefallAlarms.map((i) => i + 1).join(' and '), Math.ceil(s.lastWarningSeconds),
  ]);
  // The first character tells Excel that this is UTF-8.
  return `\ufeff${[head, ...lines].map((line) => line.map(cell).join(';')).join('\r\n')}\r\n`;
}
