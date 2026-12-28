// Fetches jumps. Goes on after a broken connection, checks everything that
// arrives, and never asks the audible to erase anything.

import { STATUS, joinBytes, readSummary, readCurve } from './messages.js';
import { crc32 } from './crc32.js';
import { RefusedError } from './client.js';

/**
 * When did the exit happen? The rules of "Date and time" in docs/bluetooth.md.
 * `helloAt` is the phone's time (ms) when `hello` arrived.
 */
export function exitTime(summary, hello, helloAt) {
  if (summary.exitUtc !== 0) {
    return { utc: summary.exitUtc, offsetMinutes: summary.offsetMinutes, source: 'audible' };
  }
  if (summary.switchOn === hello.switchOn) {
    const utc = Math.round(helloAt / 1000) - hello.secondsOn + summary.secondsToExit;
    return { utc, offsetMinutes: 0 - new Date(utc * 1000).getTimezoneOffset(), source: 'calculated' };
  }
  return { utc: null, offsetMinutes: null, source: 'ask' }; // never guess
}

const TRIES = 3;

/**
 * Fetches everything the store lacks. The store is src/logbook/store.js. Throws LinkError if the connection
 * breaks; call it again on a new connection and it goes on from there.
 *
 * Returns { added, curves, missing: [from, to] | null, damaged: [ids], restartedCount }.
 * `missing`: the audible has nothing from these numbers any more. Some may never
 * have been a jump.
 */
export async function sync(client, store, { now = Date.now, onProgress = () => {} } = {}) {
  const hello = await client.hello();
  const helloAt = now();
  await client.setTime(new Date(helloAt));

  const device = hello.deviceId;
  const report = { hello, added: [], curves: 0, missing: null, damaged: [], restartedCount: false };

  let upTo = await store.storedUpTo(device);
  // Should never happen: ids count up for the life of the audible.
  if (hello.newestJump < upTo) report.restartedCount = true;

  if (hello.newestJump > upTo && hello.oldestJump > upTo + 1) {
    report.missing = [upTo + 1, hello.oldestJump - 1];
    upTo = hello.oldestJump - 1;
    await store.setStoredUpTo(device, upTo);
  }

  // The audible can leave out numbers, for example after a ride down with the
  // plane. So a gap is no mistake, but it is asked for once more to be sure.
  let next = upTo + 1;
  let tries = 0;
  let sure = 0; // the audible said twice that this is the first jump from `next`
  let damagedAt = null;
  while (next <= hello.newestJump) {
    const records = [];
    let broken = null;
    try {
      await client.summaries(next, 20, (record) => records.push(record));
    } catch (e) {
      broken = e; // first store what did arrive
    }
    let bad = false;
    for (const raw of records) {
      let summary;
      try {
        summary = readSummary(raw);
        if (summary.id < next || summary.id > hello.newestJump) throw new Error('Not a jump that was asked for');
      } catch {
        bad = true;
        break;
      }
      const { id } = summary;
      if (id > next && id !== sure) {
        sure = id;
        break;
      }
      if (damagedAt !== null) report.damaged.push(damagedAt);
      damagedAt = null;
      const added = await store.addJump(device, { summary, raw, exit: exitTime(summary, hello, helloAt) });
      if (added) report.added.push(id);
      if (!report.damaged.length) {
        upTo = id;
        await store.setStoredUpTo(device, upTo);
      }
      onProgress({ jump: id, of: hello.newestJump });
      next = id + 1;
      tries = 0;
    }
    if (broken) throw broken;
    if (!records.length && ++tries >= TRIES) break; // the audible has nothing more
    if (bad && (damagedAt !== null || ++tries >= TRIES)) {
      // Go on with the others. The next sync asks again from here. The number of
      // a damaged jump is not certain, so step until a good one arrives.
      damagedAt = next;
      next++;
    }
  }
  if (damagedAt !== null) report.damaged.push(damagedAt);

  for (const jump of await store.jumps(device)) {
    if (!jump.deletedAt && jump.curveState === 'wanted' && (await fetchCurve(client, store, device, jump))) report.curves++;
  }
  return report;
}

/** True if the whole curve is in the store now. */
async function fetchCurve(client, store, device, jump) {
  const { id, curveLength } = jump.summary;
  let have = jump.curve;
  for (let tries = 0; tries < TRIES; tries++) {
    const pieces = [have];
    let end;
    try {
      end = await client.curve(id, have.length, (bytes) => pieces.push(bytes));
    } catch (e) {
      if (e instanceof RefusedError && e.status === STATUS.notFound) {
        await store.setCurve(device, id, new Uint8Array(), 'none');
        return false;
      }
      // Keep what arrived, to go on from there on the next connection.
      await store.setCurve(device, id, joinBytes(...pieces), 'wanted');
      throw e;
    }
    have = joinBytes(...pieces);
    if (have.length === end.length && end.length === curveLength && crc32(have) === end.crc) {
      readCurve(have); // throws if the blocks make no sense
      await store.setCurve(device, id, have, 'whole');
      return true;
    }
    have = new Uint8Array(); // damaged somewhere: start this curve again
  }
  await store.setCurve(device, id, have, 'wanted');
  return false;
}

