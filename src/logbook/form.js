// The form of a jump: what is in it at first, and what changes when it is saved.

import { feetToMetres, metresToFeet } from '../heights.js';
import { CORRECTABLE, NAMES, TYPES } from './details.js';

const two = (n) => String(n).padStart(2, '0');
const KIND_OF = { place: 'place', aircraft: 'aircraft', gear: 'gear', people: 'person' };

export const LONGEST = { name: 60, note: 2000 };
export const cleanName = (text) => text.replace(/[,\s]+/g, ' ').trim().slice(0, LONGEST.name);
const sameName = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

export function makeThing(kind, name, now = Date.now()) {
  return {
    id: crypto.randomUUID(), kind, name, visibleTo: 'me', createdAt: now, changedAt: now, deletedAt: null,
    ...(kind === 'place' ? { position: null } : {}),
    ...(kind === 'person' ? { ownerId: null } : {}), // for connecting owners later
  };
}

/** The text in every field. `jump` comes from lookAt(). */
export function formOf(jump, unit) {
  const height = (m) => (m === null ? '' : String(unit === 'ft' ? metresToFeet(m) : m));
  const { utc, offsetMinutes, dayOnly } = jump.exit;
  const at = utc === null ? null : new Date((utc + offsetMinutes * 60) * 1000);
  return {
    number: jump.number === null ? '' : String(jump.number),
    date: at ? `${at.getUTCFullYear()}-${two(at.getUTCMonth() + 1)}-${two(at.getUTCDate())}` : '',
    time: at && !dayOnly ? `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}` : '',
    ...Object.fromEntries(Object.keys(NAMES).map((key) => [key, jump.shown[key].text])),
    exitHeight: height(jump.facts.exitHeight),
    openingHeight: height(jump.facts.openingHeight),
    freefallSeconds: jump.facts.freefallSeconds === null ? '' : String(Math.round(jump.facts.freefallSeconds)),
    note: jump.note,
  };
}

/** A time typed in, in the time zone of the phone. Without a time only the day counts. */
export function typedExit(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time ? time.split(':').map(Number) : [12, 0];
  const at = new Date(y, m - 1, d, hh, mm);
  return { utc: at.getTime() / 1000, offsetMinutes: 0 - at.getTimezoneOffset(), dayOnly: !time };
}

const whole = (text, from, to) => (/^\d+$/.test(text) && +text >= from && +text <= to ? +text : null);

/**
 * What saving the form changes. Guesses that were left as they are become
 * confirmed. `here` is where the phone is, if the owner said that the drop
 * zone is there.
 *
 * Returns { problems, details, things }: problems are [field, text], details
 * go into the jump, things are new or changed drop zones, people and so on.
 */
export function readForm(jump, values, { unit, things, here = null, now = Date.now() }) {
  const before = formOf(jump, unit);
  const text = Object.fromEntries(Object.keys(before).map((k) => [k, (values[k] ?? before[k]).trim()]));
  const details = {};
  const changed = new Map();
  const problems = [];
  const set = (key, value, source = 'owner') => (details[key] = { value, source, changedAt: now });
  const edited = (key) => text[key] !== before[key].trim();

  if (edited('number')) {
    const number = text.number ? whole(text.number, 1, 99999) : null;
    if (text.number && number === null) problems.push(['number', 'The jump number must be a whole number from 1.']);
    else set('number', number);
  }

  if (!text.date && !jump.deviceId) problems.push(['date', 'Fill in the date.']);
  else if (!text.date && text.time) problems.push(['date', 'Fill in the date too.']);
  else if (edited('date') || edited('time')) {
    if (!text.date) set('exit', null);
    else {
      const exit = typedExit(text.date, text.time);
      const day = exit.dayOnly ? exit.utc - 12 * 3600 : exit.utc;
      if (!Number.isFinite(exit.utc) || +text.date.slice(0, 4) < 1950) problems.push(['date', 'This date is not possible.']);
      else if (day > now / 1000) problems.push(['date', 'This is in the future.']);
      else set('exit', exit);
    }
  }

  const find = (kind, name) => {
    const all = [...things.filter((t) => !changed.has(t.id)), ...changed.values()];
    const found = all.find((t) => t.kind === kind && !t.deletedAt && sameName(t.name, name));
    if (found) return found;
    const made = makeThing(kind, name, now);
    changed.set(made.id, made);
    return made;
  };
  for (const key of Object.keys(NAMES)) {
    const { value, guess } = jump.shown[key];
    if (!edited(key)) {
      if (guess) set(key, value, guess);
    } else if (key === 'type') {
      if (text.type && !TYPES.includes(text.type)) problems.push(['type', 'Choose a type from the list.']);
      else set('type', text.type || null);
    } else {
      const names = (key === 'people' ? text[key].split(',') : [text[key]]).map(cleanName).filter(Boolean);
      const ids = [...new Set(names.map((name) => find(KIND_OF[key], name).id))];
      set(key, key === 'people' ? ids : (ids[0] ?? null));
    }
  }

  // The drop zone learns where it is.
  const placeId = details.place ? details.place.value : jump.shown.place.value;
  const place = changed.get(placeId) ?? things.find((t) => t.id === placeId);
  const position = here ?? (place && !place.position ? jump.seenNear : null);
  if (here && !place) problems.push(['place', 'Give the drop zone a name first.']);
  else if (place && position) changed.set(place.id, { ...place, position: { lat: position.lat, lon: position.lon }, changedAt: now });

  const limits = { exitHeight: 12000, openingHeight: 12000, freefallSeconds: 600 };
  const label = { exitHeight: 'exit altitude', openingHeight: 'opening altitude', freefallSeconds: 'freefall time' };
  for (const key of CORRECTABLE) {
    if (!edited(key)) continue;
    if (!text[key]) {
      set(key, null);
      continue;
    }
    const isHeight = key !== 'freefallSeconds';
    const typed = whole(text[key].replace(isHeight ? /[.,\s]/g : /\s/g, ''), 0, 99999);
    const value = typed !== null && isHeight && unit === 'ft' ? feetToMetres(typed) : typed;
    if (value === null || value > limits[key] || (isHeight && value === 0)) problems.push([key, `Check the ${label[key]}.`]);
    else set(key, value);
  }
  const final = (key) => {
    const own = details[key];
    return own ? (own.value ?? jump.summary?.[key] ?? null) : jump.facts[key];
  };
  const [exit, opening] = [final('exitHeight'), final('openingHeight')];
  if ((details.exitHeight || details.openingHeight) && exit !== null && opening !== null && opening >= exit) {
    problems.push(['openingHeight', 'The opening altitude must be lower than the exit altitude.']);
  }

  if (text.note.length > LONGEST.note) problems.push(['note', `The note is longer than ${LONGEST.note} characters.`]);
  else if (edited('note')) set('note', text.note);

  return { problems, details, things: [...changed.values()] };
}
