// A made-up audible: a program that answers like the real one, byte for byte as
// in docs/bluetooth.md of DeltaKL/audible.
//
// It writes and checks its bytes itself, on purpose without src/audible/messages.js.
// If both sides used the same code, a mistake in it would never show.

import { crc32 } from '../src/audible/crc32.js';
import { madeUpJumps } from './jumps.js';

const NAMES = ['Student / AFF', 'Belly', 'Freefly', 'Wingsuit', 'Tandem', 'Hop and pop'];
// Starter heights of docs/requirements.md in DeltaKL/audible, feet.
const STARTER = [
  [6500, 6000, 5000, 3500],
  [6500, 5500, 4000, 2500],
  [7000, 6000, 4000, 2500],
  [7500, 6500, 5500, 3500],
  [7000, 6000, 5500, 4500],
  [0, 0, 0, 2500],
];
const metres = (ft) => Math.round(ft * 0.3048);

function starterSettings() {
  const general = new Uint8Array(8);
  general.set([STARTER.length, 2]);
  const parts = [general];
  STARTER.forEach((feet, i) => {
    const b = new Uint8Array(48);
    const v = new DataView(b.buffer);
    b.set(new TextEncoder().encode(NAMES[i]));
    b[16] = 3;
    b[18] = i === 3 ? 1 : 0; // slow fall for the wingsuit
    for (let a = 0; a < 3; a++) v.setUint16(20 + a * 2, metres(feet[a]), true);
    v.setUint16(36, metres(feet[3]), true);
    v.setUint16(38, metres(1000), true);
    parts.push(b);
  });
  return parts;
}

function curveBytes(jump) {
  if (jump.curveGone) return new Uint8Array();
  // A hole: seconds after exit, from and to, where no heights were saved.
  const [from, to] = jump.hole ?? [];
  const falls = jump.hole
    ? [{ start: 0, step: 250, heights: jump.fall.slice(0, from * 4) }, { start: to * 1000, step: 250, heights: jump.fall.slice(to * 4) }]
    : [{ start: 0, step: 250, heights: jump.fall }];
  const blocks = [
    { start: -(jump.climb.length - 1) * 1000, step: 1000, heights: jump.climb.slice(0, -1) },
    ...falls,
  ];
  const out = new Uint8Array(blocks.reduce((n, b) => n + 8 + b.heights.length * 2, 0));
  const v = new DataView(out.buffer);
  let at = 0;
  for (const b of blocks) {
    v.setInt32(at, b.start, true);
    v.setUint16(at + 4, b.step, true);
    v.setUint16(at + 6, b.heights.length, true);
    at += 8;
    for (const h of b.heights) {
      v.setInt16(at, Math.round(h * 4), true);
      at += 2;
    }
  }
  return out;
}

function summaryBytes(jump, curveLength, settingsNumber) {
  const b = new Uint8Array(64);
  const v = new DataView(b.buffer);
  v.setUint32(0, jump.id, true);
  v.setUint32(4, jump.switchOn, true);
  v.setUint32(8, jump.secondsToExit, true);
  v.setUint32(12, jump.utc, true);
  v.setInt16(16, jump.utc ? 60 : 0, true);
  b[18] = 1;
  b[19] = jump.preset;
  v.setUint16(20, (jump.utc ? 1 : 0) | (jump.fellAgain ? 2 : 0), true);
  b[22] = jump.alarms.reduce((bits, i) => bits | (1 << i), 0);
  v.setUint16(24, Math.round(jump.exit), true);
  v.setUint16(26, Math.round(jump.opening), true);
  v.setUint16(28, jump.climb.length - 1, true);
  v.setUint16(30, Math.round(jump.opened * 10), true);
  v.setUint16(32, Math.round(jump.landed - jump.opened), true);
  v.setUint16(34, Math.round(jump.top * 10), true);
  v.setUint16(36, Math.round(((jump.exit - jump.opening) / jump.opened) * 10), true);
  v.setUint16(42, 3920, true);
  v.setInt16(44, 65, true);
  v.setUint32(48, settingsNumber, true);
  b.set([0, 9, 0], 52);
  v.setUint32(56, curveLength, true);
  v.setUint32(60, crc32(b.subarray(0, 60)), true);
  return b;
}

/** Correct UTF-8 without control characters, filled up with zeros. */
function nameIsGood(b) {
  const end = b.findLastIndex((x) => x !== 0) + 1;
  try {
    const name = decodeURIComponent([...b.subarray(0, end)].map((x) => `%${x.toString(16).padStart(2, '0')}`).join(''));
    return ![...name].some((c) => c < ' ' || (c >= '\x7f' && c <= '\x9f'));
  } catch {
    return false;
  }
}

/** The checks of step 3 of "Changing the settings". True if the set is good. */
function setIsGood(parts) {
  const general = parts[0];
  if (general?.length !== 8) return false;
  const count = general[0];
  if (count < 1 || count > 8 || parts.length !== count + 1) return false;
  if (general[1] < 1 || general[1] > count) return false;
  const difference = new DataView(general.buffer, general.byteOffset, 8).getInt16(2, true);
  if (difference < -1000 || difference > 1000) return false;
  if (general[4] > 1 || general[5] || general[6] || general[7]) return false;

  for (let p = 1; p <= count; p++) {
    const b = parts[p];
    if (b?.length !== 48) return false;
    const v = new DataView(b.buffer, b.byteOffset, 48);
    if (b[16] > 8 || b[17] > 4 || b[18] > 1 || b[19] !== 0) return false;
    let above = 6001;
    for (let i = 0; i < 8; i++) {
      const h = v.getUint16(20 + i * 2, true);
      if (h === 0) continue; // off, or not used
      if (i >= b[16] || h < 300 || h >= above) return false;
      above = h;
    }
    const last = v.getUint16(36, true);
    if (last < 300 || last >= above) return false; // never off
    const climb = v.getUint16(38, true);
    if (climb !== 0 && (climb < 100 || climb > 6000)) return false;
    if (!nameIsGood(b.subarray(0, 16))) return false;
    above = 1501;
    for (let i = 0; i < 4; i++) {
      const h = v.getUint16(40 + i * 2, true);
      if (i >= b[17]) {
        if (h !== 0) return false;
      } else {
        if (h < 30 || h >= above) return false;
        above = h;
      }
    }
  }
  return true;
}

const COMMAND_LENGTH = { 0x01: 2, 0x02: 6, 0x10: 5, 0x11: 8, 0x20: 1, 0x21: 4, 0x23: 4 };

export class MadeUpAudible {
  /**
   * Everything it can do wrong is in `trouble`:
   *   breakAfter: n         the connection breaks after n messages, counted both ways
   *   damageMessage: n      one byte of the n-th message to the phone arrives wrong
   *   damageSummary: id     that jump's record is always damaged
   *   silent: true          it stops answering
   *   writingFails: true    storing accepted settings fails
   *   powerCut: 'before' | 'after'   power is lost while storing, before or after
   *                         the marker that makes the new set the one in use
   */
  constructor({ nowUtc = () => Math.floor(Date.now() / 1000), secondsOn = 4 * 3600, mtu = 247, acceptMs = 60000, major = 1, trouble = {} } = {}) {
    this.nowUtc = nowUtc;
    this.mtu = mtu;
    this.acceptMs = acceptMs;
    this.major = major;
    this.trouble = trouble;
    this.deviceId = [0xa1, 0xb2, 0xc3, 0xd4, 0x01, 0x02, 0x03, 0x04];
    this.battery = 82;
    this.faults = 0;
    this.switchOn = 7;
    this.switchedOnAt = nowUtc() - secondsOn;
    this.clockShift = null; // unknown until the phone sets the clock
    this.settings = starterSettings();
    this.settingsNumber = 12;
    this.waiting = null; // a change that waits for the button
    this.jumps = madeUpJumps(nowUtc(), secondsOn).map((j) => this.#record(j));
    this.link = null;
  }

  /** Everything to go on with later, for example after the app was closed. */
  save() {
    const { jumps, settings, settingsNumber, switchOn, switchedOnAt, clockShift, battery, faults } = this;
    return { jumps, settings, settingsNumber, switchOn, switchedOnAt, clockShift, battery, faults };
  }

  static restore(saved, options) {
    return Object.assign(new MadeUpAudible(options), saved);
  }

  #record(jump) {
    const curve = curveBytes(jump);
    return { id: jump.id, summary: summaryBytes(jump, curve.length, this.settingsNumber), curve };
  }

  // ---- what happens to the audible ----

  /** Adds a jump as if it was made just now. `skip` numbers are left out, as after a ride down with the plane. */
  addJump(jump, skip = 0) {
    const id = (this.jumps.at(-1)?.id ?? 0) + 1 + skip;
    const secondsToExit = this.nowUtc() - this.switchedOnAt - 600;
    const utc = this.clockShift === null ? 0 : this.nowUtc() - 600 + this.clockShift;
    this.jumps.push(this.#record({ ...jump, id, switchOn: this.switchOn, secondsToExit, utc }));
  }

  /** The oldest jumps make place for new ones. */
  forgetOldest(count) {
    this.jumps.splice(0, count);
  }

  switchOffAndOn() {
    this.#dropLink();
    this.#endWaiting(null);
    this.staged = null;
    this.switchOn++;
    this.switchedOnAt = this.nowUtc();
    this.clockShift = null;
  }

  /** The radio is off in the air, and a waiting change is thrown away. */
  startClimb() {
    this.#endWaiting(3);
    this.staged = null;
    this.inAir = true;
    this.#dropLink();
  }

  land() {
    this.inAir = false;
  }

  /** Someone changes the preset in use on the audible itself. */
  choosePreset(preset) {
    this.settings = this.settings.map((p) => p.slice());
    this.settings[0][1] = preset;
    this.settingsNumber++;
  }

  setBattery(percent) {
    this.battery = percent;
    this.#notice();
  }

  setFaults(bits) {
    this.faults = bits;
    this.#notice();
  }

  /** 'centre' accepts a waiting change, 'left' refuses it. */
  press(button) {
    if (!this.waiting) return;
    if (button === 'left') this.#endWaiting(1);
    if (button === 'centre') this.#store();
  }

  // ---- the connection ----

  connect() {
    if (this.inAir) throw new Error('The audible cannot be reached. Its Bluetooth is off in the air.');
    if (this.link) throw new Error('Another phone is connected.');
    const link = {
      onMessage: () => {},
      onClose: () => {},
      send: async (bytes) => {
        if (this.link !== link) throw new Error('The connection was lost.');
        if (bytes.length < 2 || bytes[1] === 0) throw new Error('Bluetooth write error');
        const copy = Uint8Array.from(bytes);
        setTimeout(() => {
          if (this.link !== link) return;
          if (this.#countMessage()) this.#receive(copy);
        });
      },
      close: () => this.link === link && this.#dropLink(),
    };
    this.link = link;
    this.messages = 0;
    this.sent = 0;
    this.greeted = null; // major version of the app, after Hello
    return link;
  }

  /** The connection ends, for example because the phone is too far away. */
  hangUp() {
    this.#dropLink();
  }

  #dropLink() {
    const link = this.link;
    if (!link) return;
    this.link = null;
    this.staged = null; // a set that is not finished is thrown away, a waiting one is not
    setTimeout(() => link.onClose());
  }

  /** False if this message is lost because the connection breaks here. */
  #countMessage() {
    if (this.trouble.breakAfter !== undefined && this.messages >= this.trouble.breakAfter) {
      this.#dropLink();
      return false;
    }
    this.messages++;
    return true;
  }

  #send(op, seq, status, data = []) {
    const link = this.link;
    if (!link || this.trouble.silent || !this.#countMessage()) return;
    const bytes = Uint8Array.from([op, seq, status, ...data]);
    if (++this.sent === this.trouble.damageMessage && bytes.length > 8) bytes[8] ^= 0x10;
    setTimeout(() => link.onMessage(bytes)); // sent before a break still arrives
  }

  #notice() {
    if (this.greeted === null) return;
    this.#send(0x7f, 0, 0, [this.battery, this.faults & 255, this.faults >> 8]);
  }

  // ---- the commands ----

  #receive(bytes) {
    const [op, seq] = bytes;
    const data = bytes.slice(2);
    const v = new DataView(data.buffer);
    const answer = (status, reply) => this.#send(op, seq, status, reply);

    if (this.mtu < 100) return answer(6);
    if (op !== 0x22 && !(op in COMMAND_LENGTH)) return answer(2);
    if (op !== 0x22 && data.length !== COMMAND_LENGTH[op]) return answer(3);

    switch (op) {
      case 0x01:
        this.greeted = data[0];
        return answer(0, this.#hello());
      case 0x02:
        if (v.getUint32(0, true) === 0 || Math.abs(v.getInt16(4, true)) > 14 * 60) return answer(3);
        this.clockShift = v.getUint32(0, true) - this.nowUtc();
        return answer(0);
      case 0x10: {
        const from = v.getUint32(0, true);
        if (data[4] === 0) return answer(3);
        for (const j of this.jumps.filter((x) => x.id >= from).slice(0, data[4])) {
          const record = j.summary.slice();
          if (j.id === this.trouble.damageSummary) record[24] ^= 1;
          answer(1, record);
        }
        return answer(0);
      }
      case 0x11: {
        const jump = this.jumps.find((x) => x.id === v.getUint32(0, true));
        const start = v.getUint32(4, true);
        if (!jump || jump.curve.length === 0) return answer(5);
        if (start > jump.curve.length) return answer(3);
        const room = this.mtu - 3 - 3 - 4; // Bluetooth's own 3 bytes, op/seq/status, position
        for (let at = start; at < jump.curve.length; at += room) {
          answer(1, [...u32(at), ...jump.curve.subarray(at, at + room)]);
        }
        return answer(0, [...u32(jump.curve.length), ...u32(crc32(jump.curve))]);
      }
      case 0x20:
        if (this.settingsNumber === 0) return answer(7);
        return data[0] < this.settings.length ? answer(0, this.settings[data[0]]) : answer(5);
      case 0x21:
        if (this.waiting || this.greeted !== this.major) return answer(4);
        if (this.settingsNumber === 0 || v.getUint32(0, true) !== this.settingsNumber) return answer(4);
        this.staged = [];
        this.basedOn = this.settingsNumber;
        return answer(0);
      case 0x22:
        if (!this.staged) return answer(4);
        if (data[0] > 8 || data.length !== (data[0] === 0 ? 9 : 49)) return answer(3);
        this.staged[data[0]] = data.slice(1);
        return answer(0);
      case 0x23: {
        if (!this.staged || this.inMenu) return answer(4); // from the menu the set stays
        if (this.basedOn !== this.settingsNumber) {
          this.staged = null;
          return answer(4);
        }
        const parts = Array.from(this.staged, (p) => p ?? new Uint8Array());
        this.staged = null;
        const whole = Uint8Array.from(parts.flatMap((p) => [...p]));
        if (crc32(whole) !== v.getUint32(0, true) || !setIsGood(parts)) return answer(3);
        this.waiting = { parts, seq, link: this.link, timer: setTimeout(() => this.#endWaiting(2), this.acceptMs) };
        this.waiting.timer.unref?.();
        return answer(1);
      }
    }
  }

  #hello() {
    const b = new Uint8Array(40);
    const v = new DataView(b.buffer);
    b.set([this.major, 0, 0, 9, 0, this.battery]);
    v.setUint16(6, this.faults, true);
    b.set(this.deviceId, 8);
    v.setUint32(16, this.jumps[0]?.id ?? 0, true);
    v.setUint32(20, this.jumps.at(-1)?.id ?? 0, true);
    v.setUint32(24, this.switchOn, true);
    v.setUint32(28, this.nowUtc() - this.switchedOnAt, true);
    v.setUint32(32, this.settingsNumber, true);
    v.setUint32(36, this.clockShift === null ? 0 : this.nowUtc() + this.clockShift, true);
    return b;
  }

  /** Stores the waiting set. Changing the marker is the one step that counts. */
  #store() {
    const { parts } = this.waiting;
    if (this.trouble.writingFails || this.basedOn !== this.settingsNumber) return this.#endWaiting(4);
    if (this.trouble.powerCut === 'before') return this.switchOffAndOn();
    this.settings = parts;
    this.settingsNumber++;
    if (this.trouble.powerCut === 'after') return this.switchOffAndOn();
    this.#endWaiting(0);
  }

  #endWaiting(result) {
    if (!this.waiting) return;
    const { seq, link, timer } = this.waiting;
    clearTimeout(timer);
    this.waiting = null;
    // After a new connection nobody waits for this answer any more.
    if (result !== null && link === this.link) this.#send(0x23, seq, 0, [result, ...u32(this.settingsNumber)]);
  }
}

const u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24];
