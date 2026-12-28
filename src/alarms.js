// Changes to the alarm heights that are being prepared on the phone.
//
// A draft holds only what differs from the audible: { inUse, unit, heights },
// where heights is { '2.1': 1829 } for altitude 1 of preset 2, and 0 is off.
// So it still fits when the heights were changed on the audible meanwhile, and
// it can never be mistaken for what is in use.

import { feetToMetres, metresToFeet } from './heights.js';

export const EMPTY = { inUse: null, unit: null, heights: {} };
export const LAST = 4; // altitude 4 is the last warning, and is always on
const [LOW, HIGH] = [300, 6000]; // metres, from docs/bluetooth.md

/** Altitude 1 to 4 of a preset as the audible has them. 0 is off. */
export const heightsOf = (profile) => [0, 1, 2].map((i) => profile.alarms[i] ?? 0).concat(profile.lastWarning);

/** The draft without what is the same as on the audible, or no longer there. */
export function tidy(draft, settings) {
  const heights = {};
  for (const [key, height] of Object.entries(draft.heights)) {
    const [preset, altitude] = key.split('.').map(Number);
    const profile = settings.profiles[preset - 1];
    if (profile && heightsOf(profile)[altitude - 1] !== height) heights[key] = height;
  }
  const { general } = settings;
  return {
    inUse: draft.inUse !== null && draft.inUse !== general.inUse && settings.profiles[draft.inUse - 1] ? draft.inUse : null,
    unit: draft.unit !== null && draft.unit !== general.unit ? draft.unit : null,
    heights,
  };
}

export const isEmpty = (draft) => draft.inUse === null && draft.unit === null && !Object.keys(draft.heights).length;

/** The whole set to send: what is on the audible, with the draft on top. */
export function withDraft(settings, draft) {
  const { general, profiles } = structuredClone(settings);
  if (draft.inUse !== null) general.inUse = draft.inUse;
  if (draft.unit !== null) general.unit = draft.unit;
  for (const [key, height] of Object.entries(draft.heights)) {
    const [preset, altitude] = key.split('.').map(Number);
    const p = profiles[preset - 1];
    if (altitude === LAST) p.lastWarning = height;
    else {
      while (p.alarms.length < altitude) p.alarms.push(0);
      p.alarms[altitude - 1] = height;
    }
  }
  return { general, profiles };
}

const shown = (metres, unit) => (unit === 'ft' ? metresToFeet(metres) : metres);
const stored = (value, unit) => (unit === 'ft' ? feetToMetres(value) : value);
const STEP = { ft: 100, m: 50 };

const inside = (value, unit) => {
  const low = Math.ceil(shown(LOW, unit) / STEP[unit]) * STEP[unit];
  const high = Math.floor(shown(HIGH, unit) / STEP[unit]) * STEP[unit];
  return Math.max(low, Math.min(high, value));
};

/** One step up (1) or down (-1), to the next round 100 ft or 50 m. */
export function step(metres, direction, unit) {
  const value = shown(metres, unit) / STEP[unit];
  const next = direction > 0 ? Math.floor(value) + 1 : Math.ceil(value) - 1;
  return stored(inside(next * STEP[unit], unit), unit);
}

/** A first height for an altitude that is switched on: between its neighbours. */
export function firstHeight(heights, altitude, unit) {
  const above = heights.slice(0, altitude - 1).findLast((h) => h > 0);
  const below = heights.slice(altitude).find((h) => h > 0);
  const value = above ? shown((above + below) / 2, unit) : shown(below, unit) + 10 * STEP[unit];
  return stored(inside(Math.round(value / STEP[unit]) * STEP[unit], unit), unit);
}

/** Changes one altitude: 'up', 'down', 'on' or 'off'. Returns the new draft. */
export function change(settings, draft, preset, altitude, what, unit) {
  const heights = heightsOf(withDraft(settings, draft).profiles[preset - 1]);
  const now = heights[altitude - 1];
  if (altitude === LAST && what === 'off') return draft;
  const height = { off: () => 0, on: () => firstHeight(heights, altitude, unit), up: () => step(now, 1, unit), down: () => step(now, -1, unit) }[what]();
  return tidy({ ...draft, heights: { ...draft.heights, [`${preset}.${altitude}`]: height } }, settings);
}
