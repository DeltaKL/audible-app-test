// Adds up all jumps, and finds the milestones.
//
// Milestones count jumps, distance and time only. Never low openings, high
// speeds or last warnings: that would reward risk.

import { NAMES } from './details.js';

const HOUR = 3600;

/** Metres of freefall for a jump that is not in the logbook: from 4,000 to 1,100 m. */
export const GUESSED_FALL = 2900;

// Distances in km, straight lines. Sources: docs/decisions/006-statistics-and-milestones.md.
const PLACES = [
  { id: 'everest', km: 8.849, what: 'down Mount Everest', line: 'Without climbing up first.', from: 'The top', to: 'Sea level' },
  { id: 'trench', km: 10.935, what: 'to the bottom of the Mariana Trench', line: 'And stayed dry.', from: 'The surface', to: 'The bottom' },
  { id: 'marathon', km: 42.195, what: 'a whole marathon', line: 'Without running a single step.', from: 'Start', to: 'Finish' },
  { id: 'space', km: 100, what: 'from the edge of space', line: 'The movies make it look harder.', from: 'Space', to: 'Earth' },
  { id: 'london', km: 358, what: 'from Amsterdam to London', line: 'No boat needed.', from: 'Amsterdam', to: 'London' },
  { id: 'station', km: 400, what: 'from the space station', line: 'The astronauts take a capsule.', from: 'Space station', to: 'Earth' },
  { id: 'paris', km: 430, what: 'from Amsterdam to Paris', line: 'No train needed.', from: 'Amsterdam', to: 'Paris' },
  { id: 'barcelona', km: 1238, what: 'from Amsterdam to Barcelona', line: 'Hand luggage only.', from: 'Amsterdam', to: 'Barcelona' },
  { id: 'reykjavik', km: 2018, what: 'from Amsterdam to Reykjavik', line: 'It got cold on the way.', from: 'Amsterdam', to: 'Reykjavik' },
  { id: 'new-york', km: 5863, what: 'from Amsterdam to New York', line: 'With a lot of stops on the way.', from: 'Amsterdam', to: 'New York' },
  { id: 'centre', km: 6371, what: 'to the centre of the Earth', line: 'It is all uphill from here.', from: 'The surface', to: 'The centre' },
  { id: 'through', km: 12742, what: 'right through the Earth', line: 'Hello, other side.', from: 'This side', to: 'The other side' },
  { id: 'around', km: 40075, what: 'around the world', line: 'And landed where it started.', from: 'Home', to: 'Home again' },
  { id: 'moon', km: 384400, what: 'from the Moon', line: 'Time to go back for another one.', from: 'The Moon', to: 'Earth' },
].map((m) => ({ ...m, kind: 'distance', at: m.km * 1000, you: `You fell ${m.what}`, me: `I fell ${m.what}` }));

const TIMES = [
  { hours: 1, what: 'one hour', line: 'One minute at a time.' },
  { hours: 5, what: 'five hours', line: 'That is a flight to somewhere warm.' },
  { hours: 10, what: 'ten hours', line: 'A long day at the office.' },
  { hours: 24, what: 'a whole day', line: 'And slept through none of it.' },
  { hours: 48, what: 'a whole weekend', line: 'The best kind of weekend.' },
].map((m) => ({ ...m, id: `hours-${m.hours}`, kind: 'time', at: m.hours * HOUR, you: `You spent ${m.what} in freefall`, me: `I spent ${m.what} in freefall` }));

const COUNTS = [
  [10, 'Out of the door ten times.'], [25, 'And landed every time.'], [50, 'Still not bored.'], [100, 'Three digits.'], [200, 'The plane knows the way by now.'],
  [300, 'Perfectly good aeroplanes, all of them.'], [500, 'Halfway to a thousand.'], [1000, 'Four digits.'], [2000, 'And counting.'], [5000, 'The ground is only a visit.'],
].map(([n, line]) => ({ id: `jumps-${n}`, kind: 'count', at: n, line, you: `You made ${n.toLocaleString('en-GB')} jumps`, me: `I made ${n.toLocaleString('en-GB')} jumps` }));

export const MILESTONES = [...COUNTS, ...TIMES, ...PLACES];

const fallOf = ({ facts: { exitHeight, openingHeight } }) => (exitHeight === null || openingHeight === null ? null : Math.max(0, exitHeight - openingHeight));

/** `jumps` comes from lookAt(), newest first. */
export function addUp(jumps) {
  const total = { jumps: jumps.length, metres: 0, freefall: 0, canopy: 0, days: 0, withDistance: 0, withoutDistance: 0, withoutTime: 0, outside: 0 };
  const numbered = jumps.some((j) => j.numberTyped);
  const distance = () => total.metres + total.outside * GUESSED_FALL;
  const years = new Map();
  const days = new Set();
  const names = Object.fromEntries(Object.keys(NAMES).map((key) => [key, new Map()]));
  const reached = [];
  let guesses = 0;
  let before = null; // number of the jump before

  for (const j of jumps.toReversed()) {
    // Jumps that the owner's numbers count, but that are not in this logbook.
    // What was reached before the first jump here is not celebrated.
    const outside = numbered && j.number !== null ? Math.max(0, j.number - (before ?? 0) - 1) : 0;
    if (before === null) total.outside += outside;
    const old = { distance: distance(), time: total.freefall };
    if (before !== null) total.outside += outside;
    const fall = fallOf(j);
    if (fall === null) total.withoutDistance++;
    else {
      total.metres += fall;
      total.withDistance++;
    }
    if (j.facts.freefallSeconds === null) total.withoutTime++;
    total.freefall += j.facts.freefallSeconds ?? 0;
    total.canopy += j.facts.canopySeconds ?? 0;

    if (j.exit.utc !== null) {
      const day = new Date((j.exit.utc + j.exit.offsetMinutes * 60) * 1000).toISOString().slice(0, 10);
      days.add(day);
      years.set(day.slice(0, 4), (years.get(day.slice(0, 4)) ?? 0) + 1);
    }
    for (const [key, counts] of Object.entries(names)) {
      const { text, guess, value } = j.shown[key];
      if (guess || value === null) continue;
      for (const name of key === 'people' ? text.split(', ') : [text]) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    if (j.toCheck) guesses++;

    // Passed on this jump. A logbook that starts at jump 214 did not pass 200.
    const passed = (m) =>
      m.kind === 'count'
        ? j.number !== null && m.at <= j.number && m.at > (before ?? j.number - 1)
        : old[m.kind] < m.at && { distance: distance(), time: total.freefall }[m.kind] >= m.at;
    for (const m of MILESTONES) {
      if (reached.some((r) => r.id === m.id) || !passed(m)) continue;
      reached.push({ ...m, exit: j.exit, metres: distance(), estimated: total.outside > 0, freefall: total.freefall, jumps: total.jumps - jumps.indexOf(j) + total.outside });
    }
    before = j.number ?? before;
  }
  total.days = days.size;

  const ahead = PLACES.find((m) => m.at > distance());
  const average = total.withDistance ? total.metres / total.withDistance : 0;
  const left = ahead ? ahead.at - distance() : 0;
  return {
    total,
    distance: distance(),
    years: [...years].sort((a, b) => b[0].localeCompare(a[0])),
    names: Object.fromEntries(Object.entries(names).map(([key, counts]) => [key, [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))])),
    guesses,
    reached: reached.reverse(), // newest first; of one jump the biggest distance first
    next: ahead && average > 0 ? { ...ahead, left, jumps: Math.ceil(left / average) } : null,
  };
}

/** The milestone to celebrate now: the newest one the owner has not seen. */
export const toCelebrate = (reached, seen) => reached.find((m) => !seen.includes(m.id)) ?? null;
