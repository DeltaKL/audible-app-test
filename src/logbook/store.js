// The logbook on the phone, in the browser's own database (IndexedDB).
// What is stored and why: docs/logbook-data.md.

import { makeOwner } from './owner.js';

const VERSION = 1;

export const REAL = 'audible-logbook';
export const PRACTICE = 'audible-practice'; // made-up jumps never mix with real ones

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function open(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('jumps', { keyPath: 'id' }).createIndex('device', 'deviceId');
      db.createObjectStore('devices', { keyPath: 'id' });
      db.createObjectStore('settings', { keyPath: ['deviceId', 'number'] });
      db.createObjectStore('meta');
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

export const jumpKey = (deviceId, jumpId) => `${deviceId}-${jumpId}`;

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
    return new Promise((resolve, reject) => {
      const tx = this.#db.transaction(storeName, 'readwrite', { durability: 'strict' });
      let result;
      let failed;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failed ?? tx.error);
      work(tx.objectStore(storeName)).then(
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

  /** Every jump that is not deleted, newest first. */
  async list() {
    const jumps = await done(this.#read('jumps').getAll());
    return newestFirst(jumps.filter((j) => j.deletedAt === null));
  }
}

/**
 * Newest first. A jump without a date takes its place from the number the
 * audible gave it: right after the jump before it.
 */
export function newestFirst(jumps) {
  const place = new Map();
  const last = new Map();
  for (const j of jumps.toSorted((a, b) => a.jumpId - b.jumpId)) {
    if (j.exit.utc !== null) last.set(j.deviceId, j.exit.utc);
    place.set(j, last.get(j.deviceId) ?? 0);
  }
  return jumps.toSorted((a, b) => place.get(b) - place.get(a) || b.jumpId - a.jumpId);
}
