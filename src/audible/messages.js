// The messages between app and audible, exactly as in docs/bluetooth.md of
// DeltaKL/audible (protocol 1.0). Change that text first, then this file.
//
// All numbers are little-endian. Heights are whole metres, speeds 0.1 m/s.

import { crc32 } from './crc32.js';

export const SERVICE = '3f78b39d-64f3-46f8-8298-b1907cd3ec5f';
export const COMMAND = 'ba3e7e7a-3829-4093-91df-b0a7eec9b9e5';
export const ANSWER = '23b68dcc-396d-4574-8821-69d692f710a3';

export const PROTOCOL = { major: 1, minor: 0 };

export const OP = {
  hello: 0x01,
  setTime: 0x02,
  getSummaries: 0x10,
  getCurve: 0x11,
  getSettings: 0x20,
  startSettings: 0x21,
  sendPart: 0x22,
  finishSettings: 0x23,
  notice: 0x7f, // sent by the audible itself, seq 0
};

export const STATUS = {
  done: 0,
  more: 1,
  unknownCommand: 2,
  wrongValue: 3,
  notNow: 4,
  notFound: 5,
  linkTooSmall: 6,
  internalError: 7,
};

/** Results of a settings change, by number. */
export const RESULTS = ['accepted', 'refused', 'not accepted in time', 'climb started', 'writing failed'];

export const SIZE = { hello: 40, summary: 64, general: 8, profile: 48 };

const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

function need(bytes, length, what) {
  if (bytes.length !== length) throw new Error(`${what}: ${bytes.length} bytes, expected ${length}`);
}

/** Builds bytes from [type, value] pairs, for example ['u32', 7]. */
function pack(...fields) {
  const size = { u8: 1, u16: 2, i16: 2, u32: 4 };
  const out = new Uint8Array(fields.reduce((n, [type]) => n + size[type], 0));
  const v = viewOf(out);
  let at = 0;
  for (const [type, value] of fields) {
    if (type === 'u8') v.setUint8(at, value);
    else if (type === 'u16') v.setUint16(at, value, true);
    else if (type === 'i16') v.setInt16(at, value, true);
    else v.setUint32(at, value, true);
    at += size[type];
  }
  return out;
}

export function joinBytes(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---- commands and answers ----

export const command = (op, seq, data = new Uint8Array()) => joinBytes([op, seq], data);

export function readAnswer(bytes) {
  if (bytes.length < 3) throw new Error('Answer is too short');
  return { op: bytes[0], seq: bytes[1], status: bytes[2], data: bytes.slice(3) };
}

export const commandData = {
  hello: () => pack(['u8', PROTOCOL.major], ['u8', PROTOCOL.minor]),
  setTime: (utc, offsetMinutes) => pack(['u32', utc], ['i16', offsetMinutes]),
  getSummaries: (firstId, most) => pack(['u32', firstId], ['u8', most]),
  getCurve: (id, start) => pack(['u32', id], ['u32', start]),
  getSettings: (part) => pack(['u8', part]),
  startSettings: (basedOn) => pack(['u32', basedOn]),
  sendPart: (part, bytes) => joinBytes([part], bytes),
  finishSettings: (crc) => pack(['u32', crc]),
};

export function readNotice(data) {
  need(data, 3, 'Notice');
  return { battery: data[0], faults: readFaults(viewOf(data).getUint16(1, true)) };
}

const readFaults = (bits) => ({
  selfTest: !!(bits & 1),
  pressureSensor: !!(bits & 2),
  memory: !!(bits & 4),
  watchdogRestart: !!(bits & 8),
});

// ---- hello ----

export function readHello(bytes) {
  need(bytes, SIZE.hello, 'Hello');
  const v = viewOf(bytes);
  return {
    major: bytes[0],
    minor: bytes[1],
    program: `${bytes[2]}.${bytes[3]}.${bytes[4]}`,
    battery: bytes[5],
    faults: readFaults(v.getUint16(6, true)),
    deviceId: Array.from(bytes.slice(8, 16), (b) => b.toString(16).padStart(2, '0')).join(''),
    oldestJump: v.getUint32(16, true),
    newestJump: v.getUint32(20, true),
    switchOn: v.getUint32(24, true),
    secondsOn: v.getUint32(28, true),
    settingsNumber: v.getUint32(32, true),
    clock: v.getUint32(36, true),
  };
}

// ---- jumps ----

const bitsOn = (bits) => [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => bits & (1 << i));

export function readSummary(bytes) {
  need(bytes, SIZE.summary, 'Summary');
  const v = viewOf(bytes);
  if (v.getUint32(60, true) !== crc32(bytes.subarray(0, 60))) throw new Error('Summary arrived damaged');
  const flags = v.getUint16(20, true);
  return {
    id: v.getUint32(0, true),
    switchOn: v.getUint32(4, true),
    secondsToExit: v.getUint32(8, true),
    exitUtc: v.getUint32(12, true), // 0 = clock was not set
    offsetMinutes: v.getInt16(16, true),
    recordVersion: bytes[18],
    preset: bytes[19],
    flags: {
      clockSet: !!(flags & 1),
      fellAgain: !!(flags & 2), // possible cutaway
      sensorFault: !!(flags & 4),
      restartedInAir: !!(flags & 8),
      batteryLow: !!(flags & 16),
      rawDataKept: !!(flags & 32),
      logIncomplete: !!(flags & 64),
    },
    freefallAlarms: bitsOn(bytes[22]), // places, counted from 0
    canopyBeeps: bitsOn(bytes[23]),
    exitHeight: v.getUint16(24, true),
    openingHeight: v.getUint16(26, true),
    climbSeconds: v.getUint16(28, true),
    freefallSeconds: v.getUint16(30, true) / 10,
    canopySeconds: v.getUint16(32, true),
    topSpeed: v.getUint16(34, true) / 10, // m/s
    averageSpeed: v.getUint16(36, true) / 10, // m/s
    lastWarningSeconds: v.getUint16(38, true) / 10,
    landingDifference: v.getInt16(40, true),
    batteryMillivolt: v.getUint16(42, true),
    temperature: v.getInt16(44, true) / 10,
    settingsNumber: v.getUint32(48, true),
    program: `${bytes[52]}.${bytes[53]}.${bytes[54]}`,
    curveLength: v.getUint32(56, true), // 0 = no longer kept
  };
}

/**
 * Turns curve bytes into points: { t: seconds after exit, h: metres }. A point
 * with `gap` comes after a hole, where no heights were saved.
 */
export function readCurve(bytes) {
  const v = viewOf(bytes);
  const points = [];
  let at = 0;
  let lastStep = 0;
  while (at < bytes.length) {
    if (at + 8 > bytes.length) throw new Error('Curve stops inside a block');
    const start = v.getInt32(at, true);
    const step = v.getUint16(at + 4, true);
    const count = v.getUint16(at + 6, true);
    at += 8;
    const gap = count > 0 && points.length > 0 && start / 1000 - points.at(-1).t > (Math.max(step, lastStep) / 1000) * 1.5;
    if (count > 0) lastStep = step;
    if (at + count * 2 > bytes.length) throw new Error('Curve stops inside a block');
    for (let i = 0; i < count; i++, at += 2) {
      points.push({ t: (start + i * step) / 1000, h: v.getInt16(at, true) / 4, ...(gap && i === 0 ? { gap } : {}) });
    }
  }
  return points;
}

// ---- settings ----

export function readGeneral(bytes) {
  need(bytes, SIZE.general, 'General settings');
  return {
    profiles: bytes[0],
    inUse: bytes[1],
    landingDifference: viewOf(bytes).getInt16(2, true),
    unit: ['ft', 'm'][bytes[4]],
  };
}

export const writeGeneral = (g) =>
  joinBytes(pack(['u8', g.profiles], ['u8', g.inUse], ['i16', g.landingDifference]), [g.unit === 'm' ? 1 : 0, 0, 0, 0]);

export function readProfile(bytes) {
  need(bytes, SIZE.profile, 'Preset');
  const v = viewOf(bytes);
  const heights = (at, n) => Array.from({ length: n }, (_, i) => v.getUint16(at + i * 2, true));
  return {
    nameBytes: Array.from(bytes.slice(0, 16)), // never shown by the audible, sent back as it came
    slowFall: !!(bytes[18] & 1),
    alarms: heights(20, Math.min(bytes[16], 8)), // 0 = that altitude is off
    lastWarning: v.getUint16(36, true),
    climbBeep: v.getUint16(38, true),
    canopy: heights(40, Math.min(bytes[17], 4)),
  };
}

export function writeProfile(p) {
  const heights = (list, n) => Array.from({ length: n }, (_, i) => ['u16', list[i] ?? 0]);
  return joinBytes(
    p.nameBytes,
    [p.alarms.length, p.canopy.length, p.slowFall ? 1 : 0, 0],
    pack(...heights(p.alarms, 8), ['u16', p.lastWarning], ['u16', p.climbBeep], ...heights(p.canopy, 4)),
  );
}

/** The parts of a whole set, in the order they are sent and checked. */
export const settingsParts = (set) => [writeGeneral(set.general), ...set.profiles.map(writeProfile)];

/** Correct UTF-8 without control characters, filled up with zeros. */
function goodName(bytes) {
  if (bytes.length !== 16) return false;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(bytes)).replace(/\0+$/, '');
    return !/\p{Cc}/u.test(text);
  } catch {
    return false;
  }
}

/**
 * What the audible would refuse, in plain words. An empty list is good.
 * An altitude that is off (height 0) may stand between two others. That part
 * of docs/bluetooth.md is still marked as proposed.
 */
export function settingsProblems(set) {
  const problems = [];
  const { general, profiles } = set;
  if (profiles.length < 1 || profiles.length > 8) problems.push('There must be 1 to 8 presets.');
  if (general.profiles !== profiles.length) problems.push('The number of presets does not match.');
  if (general.inUse < 1 || general.inUse > profiles.length) problems.push('The preset in use does not exist.');
  if (general.unit !== 'ft' && general.unit !== 'm') problems.push('The unit must be feet or metres.');

  const whole = (x, low, high) => Number.isInteger(x) && x >= low && x <= high;
  const down = (list) => list.every((x, i) => i === 0 || x < list[i - 1]);
  if (!whole(general.landingDifference, -1000, 1000)) problems.push('The landing area may lie at most 1000 m higher or lower.');

  profiles.forEach((p, i) => {
    const say = (text) => problems.push(`Preset ${i + 1}: ${text}`);
    const on = p.alarms.filter((h) => h !== 0);
    if (!goodName(p.nameBytes)) say('the name is not correct.');
    if (p.alarms.length > 8 || p.canopy.length > 4) say('there are too many heights.');
    if (!on.every((h) => whole(h, 300, 6000))) say('an altitude is outside 300 to 6000 m.');
    if (!down(on)) say('each altitude must be lower than the one before it.');
    if (!p.canopy.every((h) => whole(h, 30, 1500))) say('a canopy beep is outside 30 to 1500 m.');
    if (!down(p.canopy)) say('each canopy beep must be lower than the one before it.');
    if (!whole(p.climbBeep, 100, 6000) && p.climbBeep !== 0) say('the climb beep is outside 100 to 6000 m.');
    if (p.lastWarning === 0) say('altitude 4, the last warning, cannot be switched off.');
    else {
      if (!whole(p.lastWarning, 300, 6000)) say('the last warning is outside 300 to 6000 m.');
      if (on.some((h) => h <= p.lastWarning)) say('the last warning must be the lowest.');
    }
  });
  return problems;
}
