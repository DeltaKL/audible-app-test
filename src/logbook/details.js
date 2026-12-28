// What the owner sees of a jump: what the audible measured, what the owner
// filled in, and guesses for the rest.
//
// Only what the owner confirmed is stored. A guess is worked out again each
// time, so it follows later corrections and can never overwrite anything.

export const KINDS = { place: 'Drop zone', aircraft: 'Aircraft', gear: 'Gear', person: 'People' };
export const TYPES = ['Belly', 'Freefly', 'Angle', 'Tracking', 'Wingsuit', 'Hop and pop', 'Canopy formation', 'Student', 'Tandem', 'Other'];
export const NAMES = { place: 'Drop zone', type: 'Type of jump', aircraft: 'Aircraft', gear: 'Gear', people: 'People' };

const NEAR = 5000; // metres: close enough to be the same drop zone
const HERE = 2 * 3600; // seconds after landing that the phone is still at the drop zone

/** When the jump was. What the owner typed counts before what was calculated. */
export function exitOf(jump) {
  const typed = jump.details?.exit?.value;
  return typed ? { ...typed, source: 'owner' } : jump.exit;
}

/** The day on the calendar at the drop zone, as a number. Null if unknown. */
const dayOf = ({ utc, offsetMinutes }) => (utc === null ? null : Math.floor((utc + offsetMinutes * 60) / 86400));

/**
 * Newest first. A jump without a date takes its place from the number the
 * audible gave it: right after the jump before it.
 */
export function newestFirst(jumps) {
  const place = new Map();
  const last = new Map();
  for (const j of jumps.filter((x) => x.deviceId).sort((a, b) => a.jumpId - b.jumpId)) {
    const exit = exitOf(j);
    const before = last.get(j.deviceId);
    let at = exit.utc ?? before?.at ?? 0;
    // Only a day is known: after the jump before it, or else first of that day.
    if (exit.dayOnly) at = before?.day === dayOf(exit) ? before.at : dayOf(exit) * 86400 - exit.offsetMinutes * 60;
    if (exit.utc !== null) last.set(j.deviceId, { at, day: dayOf(exit) });
    place.set(j, at);
  }
  for (const j of jumps.filter((x) => !x.deviceId)) {
    const exit = exitOf(j);
    place.set(j, exit.dayOnly ? (dayOf(exit) + 1) * 86400 - exit.offsetMinutes * 60 - 1 : exit.utc);
  }
  return jumps.toSorted(
    (a, b) => place.get(b) - place.get(a) || (a.deviceId && a.deviceId === b.deviceId ? b.jumpId - a.jumpId : b.createdAt - a.createdAt),
  );
}

/** Metres between two positions on earth. */
export function distance(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function nearestPlace(position, things) {
  return things
    .filter((t) => t.kind === 'place' && t.position && !t.deletedAt)
    .map((place) => ({ place, metres: distance(position, place.position) }))
    .filter((x) => x.metres <= NEAR)
    .sort((a, b) => a.metres - b.metres)[0]?.place;
}

/** Did the jump land so short before `now` (ms) that the phone is still there? */
export function landedJustNow(jump, now) {
  const { utc } = exitOf(jump);
  if (utc === null || !jump.summary) return false;
  const since = now / 1000 - (utc + jump.summary.freefallSeconds + jump.summary.canopySeconds);
  return since > -600 && since <= HERE;
}

/**
 * The owner's own jump numbers. The owner types one, the others count on from
 * it in both directions. Jumps that the audible had and the app never got are
 * counted, jumps that the owner deleted are not.
 */
function giveNumbers(oldestFirst) {
  const steps = [];
  const audibles = new Map(); // of each: its last jump id, and jumps typed in since
  const kept = [];
  let extra = 0;
  for (const j of oldestFirst) {
    const seen = audibles.get(j.deviceId);
    if (j.deviceId && seen) extra += Math.max(0, j.jumpId - seen.id - 1 - seen.typed);
    if (j.deviceId) audibles.set(j.deviceId, { id: j.jumpId, typed: 0 });
    if (j.deletedAt !== null) continue;
    if (!j.deviceId) for (const a of audibles.values()) a.typed++;
    steps.push(1 + extra);
    extra = 0;
    kept.push(j);
  }
  const typed = kept.map((j) => j.details?.number?.value ?? null);
  const numbers = [...typed];
  const first = typed.findIndex((n) => n !== null);
  if (first < 0 && kept.length) numbers[0] = kept[0].jumpId ?? 1;
  for (let i = first - 1; i >= 0; i--) numbers[i] = numbers[i + 1] - steps[i + 1];
  for (let i = 1; i < kept.length; i++) numbers[i] ??= numbers[i - 1] + steps[i];
  return new Map(
    kept.map((j, i) => [j, { number: numbers[i] > 0 ? numbers[i] : null, numberTyped: typed[i] !== null, numberOdd: i > 0 && numbers[i] <= numbers[i - 1] }]),
  );
}

function typeFromSpeed({ exitHeight, freefallSeconds, averageSpeed, topSpeed }) {
  if (exitHeight < 2000 && freefallSeconds < 15) return 'Hop and pop';
  if (freefallSeconds >= 20 && averageSpeed * 3.6 < 130) return 'Wingsuit';
  return topSpeed * 3.6 >= 225 ? 'Freefly' : 'Belly';
}

const most = (counts) => [...(counts ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0];

/**
 * Every jump as the screens show it, newest first. Takes everything that is
 * stored, also deleted jumps. Each jump gets:
 *   number, dayNumber   the owner's number, and which jump of that day it was
 *   exit                when, see exitOf()
 *   facts, measured     the numbers of the jump, and what the audible measured where the owner corrected it
 *   shown               of each detail in NAMES: { value, text, guess }; guess says where a guess comes from
 *   toCheck             true if there is a guess to confirm
 *   note, weather
 */
export function lookAt({ jumps, things }) {
  const oldestFirst = newestFirst(jumps).reverse();
  const numbers = giveNumbers(oldestFirst);
  const kept = oldestFirst.filter((j) => j.deletedAt === null);
  const thing = new Map(things.filter((t) => !t.deletedAt).map((t) => [t.id, t]));
  const confirmed = (j, key) => {
    const value = j.details?.[key]?.value;
    if (key === 'people') return value?.filter((id) => thing.has(id));
    return thing.has(value) ? value : undefined;
  };

  const planes = new Map(); // aircraft at each drop zone, with how often
  const laterThatDay = new Map(); // for a jump whose neighbour was filled in first
  for (const j of kept) {
    const [place, aircraft, day] = [confirmed(j, 'place'), confirmed(j, 'aircraft'), dayOf(exitOf(j))];
    if (place && aircraft) {
      if (!planes.has(place)) planes.set(place, new Map());
      planes.get(place).set(aircraft, (planes.get(place).get(aircraft) ?? 0) + 1);
    }
    if (day !== null) laterThatDay.set(day, { place, aircraft, ...clean(laterThatDay.get(day)) });
  }

  const typeOfPreset = new Map();
  let gear;
  let today = {};
  let dayNumber = 0;
  const seen = [];
  for (const j of kept) {
    const exit = exitOf(j);
    const day = dayOf(exit);
    if (day === null || day !== today.day) {
      today = { day };
      dayNumber = 0;
    }
    dayNumber++;

    const guesses = {};
    const near = j.seenNear && nearestPlace(j.seenNear, things);
    if (near) guesses.place = [near.id, 'from the location of your phone'];
    else if (today.place) guesses.place = [today.place, 'same as earlier that day'];
    else if (laterThatDay.get(day)?.place) guesses.place = [laterThatDay.get(day).place, 'same as later that day'];
    if (j.summary) {
      const { preset } = j.summary;
      guesses.type = typeOfPreset.has(preset)
        ? [typeOfPreset.get(preset), `same as your last jump with Preset ${preset}`]
        : [typeFromSpeed(j.summary), 'from the fall speed'];
    }
    const place = j.details?.place ? confirmed(j, 'place') : guesses.place?.[0];
    if (today.aircraft) guesses.aircraft = [today.aircraft, 'same as earlier that day'];
    else if (laterThatDay.get(day)?.aircraft) guesses.aircraft = [laterThatDay.get(day).aircraft, 'same as later that day'];
    else if (most(planes.get(place))) guesses.aircraft = [most(planes.get(place)), 'most used at this drop zone'];
    if (gear) guesses.gear = [gear, 'same as your last jump'];
    if (today.people?.length) guesses.people = [today.people, 'same as the jump before'];

    const shown = {};
    for (const key of Object.keys(NAMES)) {
      const own = j.details?.[key];
      const value = own ? (key === 'type' ? own.value : confirmed(j, key)) : guesses[key]?.[0];
      shown[key] = {
        value: value ?? null,
        text: value === undefined || value === null ? '' : key === 'type' ? value : [value].flat().map((id) => thing.get(id).name).join(', '),
        guess: own ? null : (guesses[key]?.[1] ?? null),
      };
    }

    seen.push({
      ...j, exit, ...numbers.get(j), dayNumber: day === null ? null : dayNumber, ...factsOf(j), shown,
      toCheck: Object.values(shown).some((d) => d.guess),
      note: j.details?.note?.value ?? '',
      ...weatherOf(j, exit, j.details?.place && thing.get(shown.place.value)),
    });

    // What this jump teaches about the next ones.
    gear = confirmed(j, 'gear') ?? gear;
    today.place = confirmed(j, 'place') ?? today.place;
    today.aircraft = confirmed(j, 'aircraft') ?? today.aircraft;
    today.people = confirmed(j, 'people') ?? today.people;
    if (j.summary && j.details?.type?.value) typeOfPreset.set(j.summary.preset, j.details.type.value);
  }
  return seen.reverse();
}

const clean = (x) => Object.fromEntries(Object.entries(x ?? {}).filter(([, v]) => v !== undefined));

export const CORRECTABLE = ['exitHeight', 'openingHeight', 'freefallSeconds'];

function factsOf({ summary, details }) {
  const facts = {};
  const measured = {};
  for (const key of ['exitHeight', 'openingHeight', 'freefallSeconds', 'averageSpeed', 'topSpeed', 'canopySeconds']) facts[key] = summary?.[key] ?? null;
  for (const key of CORRECTABLE) {
    const own = details?.[key]?.value ?? null;
    if (own === null) continue;
    if (summary) measured[key] = summary[key];
    facts[key] = own;
  }
  const { exitHeight, openingHeight, freefallSeconds } = facts;
  if (!summary || Object.keys(measured).length) {
    const known = exitHeight !== null && openingHeight !== null && freefallSeconds > 0;
    facts.averageSpeed = known ? (exitHeight - openingHeight) / freefallSeconds : null;
  }
  return { facts, measured };
}

/** Weather is asked for one place, to about a kilometre, and one hour. */
function weatherOf(j, exit, place) {
  if (!place?.position || exit.utc === null || exit.dayOnly) return { weather: null, weatherFor: null };
  const round = (x) => Math.round(x * 100) / 100;
  const weatherFor = { lat: round(place.position.lat), lon: round(place.position.lon), hour: Math.round(exit.utc / 3600) * 3600 };
  const have = j.details?.weather?.value;
  const same = have && ['lat', 'lon', 'hour'].every((k) => have[k] === weatherFor[k]);
  return { weather: same ? have : null, weatherFor };
}
