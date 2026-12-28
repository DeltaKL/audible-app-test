// Reads the alarm settings and offers new ones. New heights count as in use
// only after the audible has said so and they were read back from it.

import { OP, STATUS, RESULTS, PROTOCOL, commandData, readGeneral, readProfile, settingsParts, settingsProblems, sameBytes, joinBytes } from './messages.js';
import { crc32 } from './crc32.js';
import { RefusedError } from './client.js';

/** The settings in use now: { number, general, profiles }. */
export async function readSettings(client) {
  // The settings can change on the audible while they are being read, so the
  // number must be the same before and after.
  for (let tries = 0; tries < 3; tries++) {
    const before = (await client.hello()).settingsNumber;
    const general = readGeneral(await client.settingsPart(0));
    const profiles = [];
    for (let i = 1; i <= general.profiles; i++) profiles.push(readProfile(await client.settingsPart(i)));
    if ((await client.hello()).settingsNumber === before) return { number: before, general, profiles };
  }
  throw new Error('The settings keep changing on the audible.');
}

/**
 * Offers a new set, based on the set with number `basedOn`. `onWaiting` is
 * called when the audible waits for the centre button.
 *
 * Returns { result, inUse }. `inUse` is always what the audible reports, never
 * what was sent. `result` is one of RESULTS, or 'changed meanwhile' when the
 * audible has other settings than `basedOn` or another change is waiting.
 *
 * Throws LinkError if the connection breaks. The change may then still be
 * accepted on the audible, so read the settings again before showing any.
 */
export async function offerSettings(client, set, basedOn, { onWaiting = () => {}, acceptMs = 65000 } = {}) {
  const problems = settingsProblems(set);
  if (problems.length) throw new Error(problems.join(' '));
  if ((await client.hello()).major !== PROTOCOL.major) {
    throw new Error('The audible has a newer version. The app can read jumps, but not send settings.');
  }

  try {
    await client.ask(OP.startSettings, commandData.startSettings(basedOn));
  } catch (e) {
    if (e instanceof RefusedError && e.status === STATUS.notNow) {
      return { result: 'changed meanwhile', inUse: await readSettings(client) };
    }
    throw e;
  }

  const parts = settingsParts(set);
  for (const [i, bytes] of parts.entries()) {
    await client.ask(OP.sendPart, commandData.sendPart(i, bytes));
  }
  const end = await client.ask(OP.finishSettings, commandData.finishSettings(crc32(joinBytes(...parts))), () => {
    onWaiting();
    return acceptMs; // the audible waits 60 seconds for the button
  });
  if (end.length !== 5 || !(end[0] in RESULTS)) throw new Error('The audible gave an unknown result.');

  const inUse = await readSettings(client);
  const result = RESULTS[end[0]];
  if (result === 'accepted' && !sameBytes(joinBytes(...settingsParts(inUse)), joinBytes(...parts))) {
    throw new Error('The audible says accepted, but has other heights in use. Check its screen.');
  }
  return { result, inUse };
}
