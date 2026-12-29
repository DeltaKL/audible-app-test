// The backup file: the whole logbook as text, to keep outside the app.
//
// The file is JSON in a .txt file, because Android's share menu in Chrome does
// not take .json. It has a version number, so old files can always be read.

import { crc32 } from '../audible/crc32.js';
import { readCurve, readSummary, settingsProblems } from '../audible/messages.js';
import { KINDS, TYPES } from './details.js';
import { LONGEST } from './form.js';
import { NO_DETAILS, jumpKey } from './store.js';

const FORMAT = 'audible-logbook-backup';
const VERSION = 2; // 2 added details and things

// Bytes are written as { "$bytes": "base64" }.
const toBase64 = (bytes) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return btoa(text);
};
const pack = (key, value) => (value instanceof Uint8Array ? { $bytes: toBase64(value) } : value);
const unpack = (key, value) =>
  typeof value?.$bytes === 'string' ? Uint8Array.from(atob(value.$bytes), (c) => c.charCodeAt(0)) : value;

const KIND_NAMES = { practice: 'practice', test: 'Bluetooth test', real: 'real' };

const checkNumber = (text) => crc32(new TextEncoder().encode(text));

/** Text of a backup file. `kind` is 'practice', 'test' or 'real', `content` comes from Logbook.everything(). */
export function writeBackup(kind, content, madeAt) {
  const text = JSON.stringify(content, pack);
  return JSON.stringify({ format: FORMAT, version: VERSION, kind, madeAt, check: checkNumber(text) }).slice(0, -1) + `,"content":${text}}`;
}

/** Reads and checks a backup file. Throws an Error in plain words if it is not good. */
export function readBackup(text, kind) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('This is not a backup of the logbook, or it is damaged.');
  }
  if (file?.format !== FORMAT) throw new Error('This is not a backup of the logbook.');
  if (!(file.version <= VERSION)) throw new Error('This backup comes from a newer version of the app. Update the app first.');
  if (checkNumber(JSON.stringify(file.content)) !== file.check) throw new Error('This backup is damaged. Nothing was changed.');
  if (file.kind !== kind) {
    throw new Error(`This backup holds ${KIND_NAMES[file.kind] ?? 'other'} jumps, and this logbook ${KIND_NAMES[kind]} jumps. They never mix.`);
  }
  try {
    const content = JSON.parse(JSON.stringify(file.content), unpack);
    if (file.version < 2) {
      content.things = [];
      content.jumps = content.jumps.map((j) => ({ ...j, ...NO_DETAILS }));
    }
    content.jumps = content.jumps.map(checkedJump);
    content.things.forEach(checkThing);
    content.devices.forEach(checkDevice);
    content.settings.forEach(checkSettings);
    if (typeof content.owner.id !== 'string' || !isTime(content.owner.createdAt)) throw new Error('owner');
    return { madeAt: file.madeAt, content };
  } catch (e) {
    throw new Error(`This backup holds something the app cannot read (${e.message}). Nothing was changed.`);
  }
}

// ---- checks: a file can come from anywhere, so nothing in it is trusted ----

const isTime = (x) => Number.isFinite(x) && x >= 0;
const isDevice = (id) => typeof id === 'string' && /^[0-9a-f]{16}$/.test(id);

const isId = (id) => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);
const isWhole = (x, from, to) => Number.isInteger(x) && x >= from && x <= to;
const isPosition = (p) => Math.abs(p?.lat) <= 90 && Math.abs(p?.lon) <= 180;
const isText = (x, longest) => typeof x === 'string' && x.length <= longest;

const DETAILS = {
  number: (v) => isWhole(v, 1, 99999),
  exit: (v) => Number.isInteger(v.utc) && isWhole(v.offsetMinutes, -900, 900) && typeof v.dayOnly === 'boolean',
  place: isId,
  aircraft: isId,
  gear: isId,
  people: (v) => Array.isArray(v) && v.every(isId),
  type: (v) => TYPES.includes(v),
  exitHeight: (v) => isWhole(v, 1, 12000),
  openingHeight: (v) => isWhole(v, 1, 12000),
  freefallSeconds: (v) => isWhole(v, 0, 600),
  note: (v) => isText(v, LONGEST.note),
  weather: (v) =>
    isPosition(v) && Number.isInteger(v.hour) &&
    ['wind', 'gusts', 'direction', 'temperature', 'clouds'].every((k) => v[k] === null || Number.isInteger(v[k])),
};

function checkedJump(j) {
  const byHand = j.deviceId === null;
  const summary = byHand ? null : readSummary(j.raw); // the audible's own bytes, with their check number
  const { utc, offsetMinutes, source } = j.exit;
  const good =
    (byHand
      ? isId(j.id) && j.jumpId === null && j.raw === null && source === 'ask' && j.curveState === 'none' && j.details.exit?.value
      : isDevice(j.deviceId) && j.jumpId === summary.id && j.id === jumpKey(j.deviceId, j.jumpId)) &&
    ['audible', 'calculated', 'ask'].includes(source) &&
    (source === 'ask' ? utc === null : Number.isInteger(utc) && Number.isInteger(offsetMinutes)) &&
    ['wanted', 'whole', 'none'].includes(j.curveState) && j.curve instanceof Uint8Array &&
    isTime(j.createdAt) && isTime(j.changedAt) && (j.deletedAt === null || isTime(j.deletedAt)) && j.visibleTo === 'me' &&
    (j.seenNear === null || isPosition(j.seenNear)) &&
    Object.entries(j.details).every(
      ([key, d]) => Object.hasOwn(DETAILS, key) && isTime(d.changedAt) && isText(d.source, 100) && (d.value === null || DETAILS[key](d.value)),
    );
  if (!good) throw new Error(byHand ? 'a jump added by hand' : `jump ${Number(j.jumpId)}`);
  if (j.curveState === 'whole') readCurve(j.curve);
  return { ...j, summary };
}

function checkThing(t) {
  const good =
    isId(t.id) && Object.hasOwn(KINDS, t.kind) && isText(t.name, LONGEST.name) && t.name.trim() && t.visibleTo === 'me' &&
    isTime(t.createdAt) && isTime(t.changedAt) && (t.deletedAt === null || isTime(t.deletedAt)) &&
    (t.kind !== 'place' || t.position === null || isPosition(t.position)) &&
    (t.kind !== 'person' || t.ownerId === null);
  if (!good) throw new Error('a drop zone, person, aircraft or gear');
}

function checkDevice(d) {
  const h = d.hello;
  const good =
    isDevice(d.id) && Number.isInteger(d.storedUpTo) &&
    Object.entries(d.labels ?? {}).every(([n, text]) => /^[1-8]$/.test(n) && isText(text, 30)) &&
    (!d.lastPlace || (isPosition(d.lastPlace) && isTime(d.lastPlace.at))) &&
    (!h || (isTime(d.seenAt) && h.deviceId === d.id && Number.isInteger(h.battery) && Number.isInteger(h.settingsNumber) && typeof h.program === 'string'));
  if (!good) throw new Error('audible');
}

function checkSettings(s) {
  if (!isDevice(s.deviceId) || !Number.isInteger(s.number) || settingsProblems(s).length) throw new Error('settings');
}
