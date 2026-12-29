// The logbook on the phone, in the browser's own database (IndexedDB).
// What is stored and why: docs/logbook-data.md.

import { newestFirst } from './details.js';
import { makeOwner } from './owner.js';

const VERSION = 2; // 2: drop zones, people, aircraft and gear, and details per jump

export const REAL = 'audible-logbook';
export const PRACTICE = 'audible-practice'; // made-up jumps never mix with real ones
export const BLUETOOTH_TEST = 'audible-bluetooth-test'; // from a board on the table

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function open(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, VERSION);
    request.onupgradeneeded = ({ oldVersion }) => {
      const db = request.result;
      if (oldVersion < 1) {
        db.createObjectStore('jumps', { keyPath: 'id' }).createIndex('device', 'deviceId');
        db.createObjectStore('devices', { keyPath: 'id' });
        db.createObjectStore('settings', { keyPath: ['deviceId', 'number'] });
        db.createObjectStore('meta');
      }
      if (oldVersion < 2) {
        db.createObjectStore('things', { keyPath: 'id' });
        request.transaction.objectStore('jumps').openCursor().onsuccess = ({ target: { result: cursor } }) => {
          if (!cursor) return;
          cursor.update({ ...cursor.value, ...NO_DETAILS });
          cursor.continue();
        };
      }
    };
    request.onsuccess = () => {
      // Another window wants a newer version: let go, or it waits for ever.
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Close the other windows of this app first.'));
  });
}

/** What a jump has before the owner fills in anything. */
export const NO_DETAILS = { details: {}, seenNear: null };

export const jumpKey = (deviceId, jumpId) => `${deviceId}-${jumpId}`;

/** A jump without the audible. Its date and heights are details. */
export function handJump(now = Date.now()) {
  return {
    id: crypto.randomUUID(), deviceId: null, jumpId: null, summary: null, raw: null,
    exit: { utc: null, offsetMinutes: null, source: 'ask' },
    curve: new Uint8Array(), curveState: 'none', ...NO_DETAILS,
    visibleTo: 'me', createdAt: now, changedAt: now, deletedAt: null,
  };
}

export class Logbook {
  #db;

  static async open(name) {
    const book = new Logbook();
    book.#db = await open(name);
    if (!(await book.getMeta('owner'))) {
      const owner = await makeOwner();
      // Two windows can start at the same time: the first owner stays.
      await book.#change('meta', async (meta) => {
        if (!(await done(meta.get('owner')))) meta.put(owner, 'owner');
      });
    }
    return book;
  }

  close() {
    this.#db.close();
  }

  static delete(name) {
    return done(indexedDB.deleteDatabase(name));
  }

  /** One change that happens whole or not at all, and is really on the disk. */
  #change(storeName, work) {
    return this.#changeAll([storeName], (at) => work(at(storeName)));
  }

  /** The same, for more than one place at once. */
  #changeAll(names, work) {
    return new Promise((resolve, reject) => {
      const tx = this.#db.transaction(names, 'readwrite', { durability: 'strict' });
      let result;
      let failed;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failed ?? tx.error);
      work((name) => tx.objectStore(name)).then(
        (r) => (result = r),
        (e) => {
          failed = e;
          try {
            tx.abort();
          } catch {
            reject(e);
          }
        },
      );
    });
  }

  #read(storeName) {
    return this.#db.transaction(storeName).objectStore(storeName);
  }

  getMeta(key) {
    return done(this.#read('meta').get(key));
  }

  setMeta(key, value) {
    return this.#change('meta', async (meta) => void meta.put(value, key));
  }

  // ---- used by sync() in src/audible/sync.js ----

  async storedUpTo(deviceId) {
    return (await this.device(deviceId))?.storedUpTo ?? 0;
  }

  setStoredUpTo(deviceId, storedUpTo) {
    return this.#updateDevice(deviceId, { storedUpTo });
  }

  /** Adds a jump. A jump that is already there, also a deleted one, is left as it is. */
  addJump(deviceId, { summary, raw, exit }) {
    const now = Date.now();
    const jump = {
      id: jumpKey(deviceId, summary.id),
      deviceId,
      jumpId: summary.id,
      summary,
      raw, // the bytes as they came, so a later version can read more from them
      exit, // { utc, offsetMinutes, source }
      curve: new Uint8Array(),
      curveState: summary.curveLength ? 'wanted' : 'none',
      ...NO_DETAILS,
      visibleTo: 'me',
      createdAt: now,
      changedAt: now,
      deletedAt: null,
    };
    return this.#change('jumps', async (jumps) => {
      if (await done(jumps.get(jump.id))) return false;
      jumps.add(jump);
      return true;
    });
  }

  jumps(deviceId) {
    return done(this.#read('jumps').index('device').getAll(deviceId));
  }

  setCurve(deviceId, jumpId, curve, curveState) {
    return this.#change('jumps', async (jumps) => {
      const jump = await done(jumps.get(jumpKey(deviceId, jumpId)));
      jumps.put({ ...jump, curve, curveState, changedAt: Date.now() });
    });
  }

  // ---- the audible, as it was at the last contact ----

  device(deviceId) {
    return done(this.#read('devices').get(deviceId));
  }

  async lastDevice() {
    const devices = await done(this.#read('devices').getAll());
    return devices.filter((d) => d.seenAt).sort((a, b) => b.seenAt - a.seenAt)[0];
  }

  #updateDevice(deviceId, change) {
    return this.#change('devices', async (devices) => {
      const old = (await done(devices.get(deviceId))) ?? { id: deviceId, storedUpTo: 0 };
      devices.put({ ...old, ...change });
    });
  }

  saveContact(hello, seenAt) {
    return this.#updateDevice(hello.deviceId, { hello, seenAt });
  }

  /** Where the phone was at a contact, to look for a lost audible. */
  saveLastPlace(deviceId, { lat, lon }, at) {
    return this.#updateDevice(deviceId, { lastPlace: { lat, lon, at } });
  }

  /** The owner's own name for a preset. Only in the app: the audible shows the number. */
  async setLabel(deviceId, preset, text) {
    const labels = { ...(await this.device(deviceId))?.labels, [preset]: text };
    if (!text) delete labels[preset];
    await this.#updateDevice(deviceId, { labels });
  }

  /** Settings the audible reported. Kept by number, because jumps point to them. */
  async saveSettings(deviceId, { number, general, profiles }) {
    await this.#change('settings', async (settings) => void settings.put({ deviceId, number, general, profiles }));
  }

  settings(deviceId, number) {
    return done(this.#read('settings').get([deviceId, number]));
  }

  // ---- for the screens ----

  async jump(id) {
    const jump = await done(this.#read('jumps').get(id));
    return jump?.deletedAt === null ? jump : undefined;
  }

  /** All jumps, also deleted ones, and all things: for lookAt() in details.js. */
  async whole() {
    const tx = this.#db.transaction(['jumps', 'things']);
    const [jumps, things] = await Promise.all(['jumps', 'things'].map((name) => done(tx.objectStore(name).getAll())));
    return { jumps, things };
  }

  // ---- what the owner fills in ----

  /** Saves details, and the things they point to. Without a stored jump `fresh` is added. */
  saveDetails(id, details, things = [], fresh = null) {
    return this.#changeAll(['jumps', 'things'], async (at) => {
      const jump = (await done(at('jumps').get(id))) ?? fresh;
      if (!jump) throw new Error('This jump is no longer in the logbook.');
      for (const thing of things) at('things').put(thing);
      if (fresh || Object.keys(details).length) {
        at('jumps').put({ ...jump, details: { ...jump.details, ...details }, changedAt: Date.now() });
      }
    });
  }

  /** Leaves a marker, so the jump does not come back with a fetch or an old backup. */
  setDeleted(id, deleted) {
    return this.#change('jumps', async (jumps) => {
      const now = Date.now();
      jumps.put({ ...(await done(jumps.get(id))), deletedAt: deleted ? now : null, changedAt: now });
    });
  }

  saveThing(thing) {
    return this.#change('things', async (things) => void things.put({ ...thing, changedAt: Date.now() }));
  }

  // These two come by themselves, so they do not count as a change that needs a new backup.

  saveSeenNear(ids, seenNear) {
    return this.#change('jumps', async (jumps) => {
      for (const id of ids) jumps.put({ ...(await done(jumps.get(id))), seenNear });
    });
  }

  saveWeather(id, value) {
    return this.#change('jumps', async (jumps) => {
      const jump = await done(jumps.get(id));
      const weather = { value, source: 'Open-Meteo', changedAt: Date.now() };
      if (jump) jumps.put({ ...jump, details: { ...jump.details, weather } });
    });
  }

  // ---- backup ----

  /** Everything that belongs in a backup, as it is at one moment. */
  async everything() {
    const tx = this.#db.transaction(['jumps', 'devices', 'settings', 'things', 'meta']);
    const all = (name) => done(tx.objectStore(name).getAll());
    const [jumps, devices, settings, things, owner] = await Promise.all([
      all('jumps'), all('devices'), all('settings'), all('things'), done(tx.objectStore('meta').get('owner')),
    ]);
    return { owner, jumps, devices, settings, things };
  }

  /**
   * Adds a backup to what is here. Nothing is removed. Of two copies of the
   * same jump the last changed one stays, also if that one is deleted.
   * Returns the number of jumps added, and whether the logbook was empty.
   */
  restore({ owner, jumps, devices, settings, things }) {
    return this.#changeAll(['jumps', 'devices', 'settings', 'things', 'meta'], async (at) => {
      const wasEmpty = (await done(at('jumps').count())) === 0;
      let added = 0;
      for (const theirs of jumps) {
        const ours = await done(at('jumps').get(theirs.id));
        if (!ours && theirs.deletedAt === null) added++;
        at('jumps').put(ours ? newestCopy(ours, theirs) : theirs);
      }
      for (const theirs of devices) {
        const ours = (await done(at('devices').get(theirs.id))) ?? theirs;
        const lastSeen = (theirs.seenAt ?? 0) > (ours.seenAt ?? 0) ? theirs : ours;
        // Together they hold every jump up to the highest of the two.
        const labels = ours.labels || theirs.labels ? { labels: { ...theirs.labels, ...ours.labels } } : {};
        at('devices').put({ ...lastSeen, ...labels, storedUpTo: Math.max(ours.storedUpTo, theirs.storedUpTo) });
      }
      for (const theirs of settings) {
        if (!(await done(at('settings').get([theirs.deviceId, theirs.number])))) at('settings').put(theirs);
      }
      for (const theirs of things) {
        const ours = await done(at('things').get(theirs.id));
        if (!ours || theirs.changedAt > ours.changedAt) at('things').put(theirs);
      }
      // A new phone starts with a new owner. The first one counts.
      const ours = await done(at('meta').get('owner'));
      if (wasEmpty || owner.createdAt < ours.createdAt) at('meta').put(owner, 'owner');
      return { added, wasEmpty };
    });
  }

  /** Jumps that changed after `time`, deleted ones too: not in the last backup. */
  async changedSince(time) {
    const jumps = await done(this.#read('jumps').getAll());
    return jumps.filter((j) => j.changedAt > time).length;
  }

  /** Every jump that is not deleted, newest first. */
  async list() {
    const jumps = await done(this.#read('jumps').getAll());
    return newestFirst(jumps.filter((j) => j.deletedAt === null));
  }
}

/**
 * The newest of two copies of a jump. Of every detail the newest stays too,
 * and a whole curve is never lost.
 */
function newestCopy(a, b) {
  const [newest, other] = b.changedAt > a.changedAt ? [b, a] : [a, b];
  const details = { ...newest.details };
  for (const [key, theirs] of Object.entries(other.details)) {
    if (!details[key] || theirs.changedAt > details[key].changedAt) details[key] = theirs;
  }
  const both = { ...newest, details, seenNear: newest.seenNear ?? other.seenNear };
  if (newest.curveState === 'whole' || other.curveState !== 'whole') return both;
  return { ...both, curve: other.curve, curveState: 'whole' };
}
